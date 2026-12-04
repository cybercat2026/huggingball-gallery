// Dev harness: serves each pack with the Studio kit, a stand-in for the app runtime and the
// slots from its sample.json, the way the app reveals it. `npm run dev`, then open the URL.
// ?lang=zh-CN switches the language; ?fresh clears the piece's saved state.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { PACKS, ROOT, loadPack, packIds } from "../scripts/lib.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

// What the app's runtime offers a page, reduced to what packs use: storage and lifecycle.
const runtime = (id) => `
<script>
  window.huggingball = {
    init() {},
    ready() {},
    say() { return Promise.resolve(); },
    look() { return Promise.resolve(); },
    storage: {
      async get(key) { const v = localStorage.getItem(${JSON.stringify(id)} + ":" + key); return v === null ? null : JSON.parse(v); },
      async set(key, value) { localStorage.setItem(${JSON.stringify(id)} + ":" + key, JSON.stringify(value)); },
      async remove(key) { localStorage.removeItem(${JSON.stringify(id)} + ":" + key); },
    },
  };
</script>`;

const escapeJson = (value) => JSON.stringify(value).replace(/</g, "\\u003c");

async function page(id, url) {
  const pack = await loadPack(id);
  const [css, js] = await Promise.all([
    readFile(join(ROOT, "harness/kit/kit.css"), "utf8"),
    readFile(join(ROOT, "harness/kit/kit.js"), "utf8"),
  ]);
  const slots = { ...(pack.sample?.slots ?? {}) };
  const lang = url.searchParams.get("lang");
  if (lang) slots.lang = lang;
  slots.lang ??= "en";
  const fresh = url.searchParams.has("fresh") ? `<script>Object.keys(localStorage).filter(k=>k.startsWith(${JSON.stringify(id)}+":")).forEach(k=>localStorage.removeItem(k))</script>` : "";
  const head = `${fresh}<style>${css}</style>${runtime(id)}<script>${js}</script><script type="application/json" id="hb-piece">${escapeJson(slots)}</script>`;
  const html = pack.files["index.html"];
  const at = html.search(/<head[^>]*>/i);
  if (at < 0) return head + html;
  const end = html.indexOf(">", at) + 1;
  return html.slice(0, end) + head + html.slice(end);
}

async function home() {
  const items = [];
  for (const id of await packIds()) {
    const { manifest } = await loadPack(id);
    items.push(
      `<li><a href="/p/${id}/">${manifest.title}</a> <small>${manifest.surface} · ${manifest.occasions.join(", ") || "evergreen"}</small> · <a href="/p/${id}/?lang=zh-CN">zh-CN</a> · <a href="/p/${id}/?fresh">fresh</a></li>`,
    );
  }
  return `<!doctype html><meta charset="utf-8"><title>Gallery</title><style>body{font:15px system-ui;margin:40px;line-height:2}small{color:#888}</style><h1>HuggingBall gallery</h1><ul>${items.join("")}</ul>`;
}

export function serve(port = Number(process.env.PORT ?? 4173)) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      const match = /^\/p\/([a-z0-9-]+)\/(.*)$/.exec(url.pathname);
      if (url.pathname === "/") {
        response.writeHead(200, { "Content-Type": TYPES[".html"] }).end(await home());
      } else if (match && (match[2] === "" || match[2] === "index.html")) {
        response.writeHead(200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-store" }).end(await page(match[1], url));
      } else if (match) {
        // A pack's own file, or a shared one it includes (the stage engine).
        const pack = await loadPack(match[1]);
        const name = decodeURIComponent(match[2]);
        if (!Object.hasOwn(pack.files, name)) {
          const path = normalize(join(PACKS, match[1], name));
          if (!path.startsWith(join(PACKS, match[1]))) throw new Error("outside the pack");
          response.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" }).end(await readFile(path));
          return;
        }
        response.writeHead(200, { "Content-Type": TYPES[extname(name)] ?? "text/plain", "Cache-Control": "no-store" }).end(pack.files[name]);
      } else response.writeHead(404).end("Not found");
    } catch (error) {
      response.writeHead(500, { "Content-Type": "text/plain" }).end(String(error?.stack ?? error));
    }
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = await serve();
  console.log(`Gallery harness at http://localhost:${server.address().port}/`);
}
