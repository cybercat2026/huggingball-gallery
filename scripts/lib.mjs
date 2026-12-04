// Shared pack model for the gallery tooling: loading, validation, page checks, bundles and
// signatures. The app (`apps/desktop/src-tauri/src/gallery/` in cybercat-source) enforces the
// same limits when it loads a pack; keep the two in step.

import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const PACKS = join(ROOT, "packs");

/** The pack contract version the app understands (`hb.piece()` and the slot sources). */
export const SDK = 1;
export const SURFACES = ["stage", "desktop", "wallpaper"];
export const STYLES = ["ember", "pine", "aurora", "paper", "sunlit", "candy", "noir", "custom"];
export const LOCALES = ["en", "zh-CN", "ja", "ko", "de", "fr", "es"];
/** Facts the host fills in itself; everything personal comes from the companion (`from: "ai"`). */
export const HOST_FIELDS = [
  "user.language",
  "character.name",
  "date.iso",
  "date.year",
  "date.month",
  "date.day",
  "date.weekday",
  "bond.days",
  "occasion.id",
  "occasion.title",
  "work.end",
  "region",
];
export const LIMITS = {
  files: 64,
  fileBytes: 262_144,
  sourceBytes: 1_048_576,
  previewBytes: 400_000,
  textMax: 2_000,
  listItems: 12,
  slots: 16,
};
const NON_SOURCE = new Set(["piece.json", "sample.json", "README.md"]);
const PREVIEW = /^preview\.(jpg|png|webp)$/;
const MIME = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

export async function loadOccasions() {
  const catalog = JSON.parse(await readFile(join(ROOT, "occasions.json"), "utf8"));
  const problems = [];
  const ids = new Set();
  if (catalog.format !== 1) problems.push("occasions.json: format must be 1");
  for (const occasion of catalog.occasions ?? []) {
    const where = `occasions.json ${occasion.id ?? "?"}`;
    if (!/^[a-z][a-z0-9-]{1,47}$/.test(occasion.id ?? "")) problems.push(`${where}: invalid id`);
    if (ids.has(occasion.id)) problems.push(`${where}: duplicate id`);
    ids.add(occasion.id);
    if (!occasion.title || occasion.title.length > 60) problems.push(`${where}: title required (≤ 60)`);
    const rule = occasion.rule ?? {};
    const kinds = ["date", "holiday", "dayKind", "weekday", "signal", "calendar", "bondDays"].filter(
      (key) => key in rule,
    );
    if (!kinds.length) problems.push(`${where}: rule needs date, holiday, dayKind, weekday, signal, calendar or bondDays`);
    if (rule.date && !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(rule.date))
      problems.push(`${where}: date must be MM-DD`);
    if (rule.weekday && !["mon", "tue", "wed", "thu", "fri", "sat", "sun"].includes(rule.weekday))
      problems.push(`${where}: weekday must be mon…sun`);
    if (rule.after && !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.after)) problems.push(`${where}: after must be HH:MM`);
    if (rule.dayKind && !["holiday", "makeup"].includes(rule.dayKind))
      problems.push(`${where}: dayKind must be holiday or makeup`);
    if (rule.signal && !/^[a-z0-9.-]+:[a-z0-9._-]+$/.test(rule.signal))
      problems.push(`${where}: signal must be <skill>:<kind>`);
    for (const key of ["holiday", "calendar", "match"])
      if (key in rule && (!Array.isArray(rule[key]) || !rule[key].length || rule[key].some((v) => typeof v !== "string" || !v.trim())))
        problems.push(`${where}: ${key} must be a list of words`);
    if ("bondDays" in rule && (!Array.isArray(rule.bondDays) || rule.bondDays.some((v) => !Number.isInteger(v) || v < 1)))
      problems.push(`${where}: bondDays must be whole days`);
    for (const tag of Object.keys(occasion.locales ?? {}))
      if (!LOCALES.includes(tag)) problems.push(`${where}: unknown locale ${tag}`);
    if (typeof occasion.stage !== "boolean") problems.push(`${where}: stage must be true or false`);
  }
  return { catalog, ids, problems };
}

export async function packIds() {
  const entries = await readdir(PACKS, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}

async function walk(directory) {
  const out = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path)));
    else out.push(path);
  }
  return out;
}

/** Reads one pack: its manifest, source files and preview. */
export async function loadPack(id) {
  const directory = join(PACKS, id);
  const manifest = JSON.parse(await readFile(join(directory, "piece.json"), "utf8"));
  const files = {};
  let preview = null;
  for (const path of await walk(directory)) {
    const name = relative(directory, path).split(sep).join("/");
    if (NON_SOURCE.has(name)) continue;
    if (PREVIEW.test(name)) {
      const bytes = await readFile(path);
      preview = { name, bytes, mime: MIME[extname(name)] };
      continue;
    }
    files[name] = await readFile(path, "utf8");
  }
  // Shared files (the stage engine) are copied in under their own name.
  for (const path of manifest.include ?? []) {
    if (!/^shared\/[a-z0-9-]+\.(js|css)$/.test(path)) throw new Error(`${id}: include only shared/*.js or *.css`);
    files[path.slice("shared/".length)] = await readFile(join(ROOT, path), "utf8");
  }
  let sample = null;
  try {
    sample = JSON.parse(await readFile(join(directory, "sample.json"), "utf8"));
  } catch {
    /* a sample is optional */
  }
  return { id, directory, manifest, files, preview, sample };
}

const text = (value, max) => typeof value === "string" && value.trim().length > 0 && [...value].length <= max;

export function validateManifest(pack, occasionIds) {
  const { manifest: m, id } = pack;
  const problems = [];
  const fail = (message) => problems.push(`${id}/piece.json: ${message}`);
  const allowed = ["id", "version", "sdk", "surface", "title", "about", "locales", "occasions", "art", "size", "slots", "regions", "preferredRegions", "include"];
  for (const key of Object.keys(m)) if (!allowed.includes(key)) fail(`unknown field ${key}`);
  if (m.id !== id) fail(`id must match its folder (${id})`);
  if (!/^[a-z][a-z0-9-]{1,47}$/.test(m.id ?? "")) fail("id must be lowercase words joined by hyphens");
  if (!/^\d+\.\d+\.\d+$/.test(m.version ?? "")) fail("version must be MAJOR.MINOR.PATCH");
  if (m.sdk !== SDK) fail(`sdk must be ${SDK}`);
  if (!SURFACES.includes(m.surface)) fail(`surface must be ${SURFACES.join(", ")}`);
  if (!text(m.title, 60)) fail("title required (≤ 60 characters)");
  if (!text(m.about, 300)) fail("about required (≤ 300 characters)");
  for (const [tag, value] of Object.entries(m.locales ?? {})) {
    if (!LOCALES.includes(tag) || tag === "en") fail(`locales: ${tag} is not a translation locale`);
    if (!text(value?.title, 60) || !text(value?.about, 300)) fail(`locales.${tag} needs title and about`);
  }
  if (!Array.isArray(m.occasions)) fail("occasions must be a list (empty for evergreen pieces)");
  for (const occasion of m.occasions ?? []) if (!occasionIds.has(occasion)) fail(`unknown occasion ${occasion}`);
  if (!STYLES.includes(m.art)) fail(`art must be one of ${STYLES.join(", ")}`);
  if (m.surface === "desktop") {
    const ok = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
    if (!ok(m.size?.width, 160, 1200) || !ok(m.size?.height, 120, 1000)) fail("desktop pieces need size {width 160–1200, height 120–1000}");
  } else if (m.size) fail("size is only for desktop pieces");
  for (const key of ["regions", "preferredRegions"])
    if (key in m && (!Array.isArray(m[key]) || m[key].some((r) => !/^[A-Z]{2}$/.test(r)))) fail(`${key} must be ISO region codes`);
  const slots = Object.entries(m.slots ?? {});
  if (slots.length > LIMITS.slots) fail(`at most ${LIMITS.slots} slots`);
  for (const [name, slot] of slots) {
    const where = `slots.${name}`;
    if (!/^[a-z][a-zA-Z0-9]{0,31}$/.test(name)) fail(`${where}: name must be camelCase`);
    if (!["text", "number", "list"].includes(slot.type)) fail(`${where}: type must be text, number or list`);
    if (slot.from === "host") {
      if (!HOST_FIELDS.includes(slot.host)) fail(`${where}: host must be one of ${HOST_FIELDS.join(", ")}`);
    } else if (slot.from === "ai") {
      if (!text(slot.about, 240)) fail(`${where}: tell the companion what to write in about (≤ 240)`);
    } else fail(`${where}: from must be ai or host`);
    if (slot.type !== "number" && !(Number.isInteger(slot.max) && slot.max > 0 && slot.max <= LIMITS.textMax))
      fail(`${where}: max characters required (1–${LIMITS.textMax})`);
    if (slot.type === "list" && !(Number.isInteger(slot.items) && slot.items > 0 && slot.items <= LIMITS.listItems))
      fail(`${where}: items required (1–${LIMITS.listItems})`);
  }
  return problems;
}

/** Problems that block a pack, mirroring the studio's page_finish checks. */
export function pageProblems(pack) {
  const { id, files, manifest } = pack;
  const problems = [];
  const fail = (message) => problems.push(`${id}: ${message}`);
  const html = files["index.html"];
  if (!html) return [`${id}: index.html is required`];
  const names = Object.keys(files);
  if (names.length > LIMITS.files) fail(`at most ${LIMITS.files} files`);
  let total = 0;
  for (const [name, contents] of Object.entries(files)) {
    const bytes = Buffer.byteLength(contents);
    total += bytes + Buffer.byteLength(name);
    if (bytes > LIMITS.fileBytes) fail(`${name} exceeds 256 KB`);
    if (!/\.(html|js|css|svg|json|txt)$/i.test(name)) fail(`${name}: only HTML, JS, CSS, SVG, JSON and text files are packed`);
    if (/\.(mjs|cjs|ts|tsx|jsx)$/i.test(name)) fail(`${name}: use plain .js files`);
  }
  if (total > LIMITS.sourceBytes) fail("source exceeds 1 MB");
  const lower = html.toLowerCase();
  if (!lower.includes("<html") || !lower.includes("</html>")) fail("index.html is not a complete document");
  if (!/data-hb-style=/.test(html)) fail("no art direction: data-hb-style on <html>");
  if (!html.includes(`data-hb-style="${manifest.art}"`)) fail(`data-hb-style must match art (${manifest.art})`);
  if (!html.includes("hb.ready(")) fail("start with hb.ready(…)");
  if (!html.includes("hb.piece(") && Object.keys(manifest.slots ?? {}).length) fail("read the slots with hb.piece(defaults)");
  const minimum = manifest.surface === "desktop" ? 150 : 200;
  const lines = Object.entries(files)
    .filter(([name]) => /\.(html|js|css)$/.test(name))
    .reduce((sum, [, contents]) => sum + contents.split("\n").length, 0);
  if (lines < minimum) fail(`only ${lines} lines: a sketch, not a finished piece`);
  for (const [name, contents] of Object.entries(files)) {
    const crammed = contents.split("\n").findIndex((line) => line.length > 1600 && !line.includes("data:"));
    if (crammed >= 0 && /\.(html|js|css)$/.test(name)) fail(`${name}:${crammed + 1} is minified; write formatted code`);
    const low = contents.toLowerCase();
    for (const [needle, why] of [
      ["alert(", "alert() is blocked in the sandbox"],
      ["confirm(", "confirm() is blocked in the sandbox"],
      ["prompt(", "prompt() is blocked in the sandbox"],
      ["<form", "forms cannot submit in the sandbox"],
      ["lorem ipsum", "placeholder text left in"],
      ["fonts.googleapis.com", "web fonts are not used"],
      ["fonts.gstatic.com", "web fonts are not used"],
    ])
      if (low.includes(needle)) fail(`${name}: ${why}`);
  }
  for (const name of Object.keys(manifest.slots ?? {}))
    if (!html.includes(name) && !Object.values(files).some((c) => c.includes(name))) fail(`slot ${name} is never used`);
  return problems;
}

/** Craft notes that do not block. */
export function pageNotes(pack) {
  const all = Object.values(pack.files).join("\n").toLowerCase();
  const notes = [];
  if (!all.includes("prefers-reduced-motion") && !all.includes("reduced")) notes.push("respect prefers-reduced-motion");
  if (!all.includes("store.set")) notes.push("nothing is saved with hb.store.set");
  if (!pack.preview) notes.push("no preview image (npm run previews)");
  if (pack.preview && pack.preview.bytes.length > LIMITS.previewBytes) notes.push("preview is larger than 400 KB");
  if (!pack.sample) notes.push("no sample.json for the dev harness and previews");
  return notes.map((note) => `${pack.id}: ${note}`);
}

/** Remote libraries the pack loads; each must answer for the piece to work. */
export function remoteResources(pack) {
  const found = new Set();
  for (const contents of Object.values(pack.files)) {
    for (const match of contents.matchAll(/https:\/\/[^\s"'`()<>\\]+/g)) {
      const url = match[0].replace(/&amp;/g, "&");
      const path = url.split(/[?#]/)[0];
      if (/\.(m?js|css)$/.test(path) && !url.includes("${")) found.add(url);
    }
  }
  return [...found];
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The manifest the app receives: tooling-only fields stay behind. */
export function publicManifest(manifest) {
  const { include: _include, ...rest } = manifest;
  return rest;
}

export function bundleOf(pack) {
  return {
    format: 1,
    manifest: publicManifest(pack.manifest),
    source: { format: "html", sdkVersion: 1, entry: "index.html", files: pack.files },
    preview: pack.preview ? `data:${pack.preview.mime};base64,${pack.preview.bytes.toString("base64")}` : null,
  };
}

export function bundleName(manifest) {
  return `${manifest.id}-${manifest.version}.json`;
}

/** Signs bytes with the gallery's Ed25519 key (base64 PKCS#8 DER, as keygen prints it). */
export function signBytes(bytes, secret) {
  const key = createPrivateKey({ key: Buffer.from(secret.trim(), "base64"), format: "der", type: "pkcs8" });
  return sign(null, bytes, key).toString("base64");
}

/** The key id the app knows a key by: the first 16 hex digits of SHA-256 of the raw public key. */
export function keyIdOf(secret) {
  const key = createPrivateKey({ key: Buffer.from(secret.trim(), "base64"), format: "der", type: "pkcs8" });
  const raw = Buffer.from(createPublicKey(key).export({ format: "jwk" }).x, "base64url");
  return createHash("sha256").update(raw).digest("hex").slice(0, 16);
}

export async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
