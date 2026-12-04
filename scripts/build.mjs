// Builds dist/: one JSON bundle per pack, the catalog (gallery-index.json) and its signature
// (gallery-index.sig). The app downloads the index, checks the signature against the public
// key it was built with, and accepts a bundle only when its SHA-256 matches the index.
//
// Signing key: GALLERY_SIGNING_KEY (base64 PKCS#8), or --key <file>. --require-signature fails
// the build without one (CI releases).

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ROOT,
  bundleName,
  bundleOf,
  exists,
  keyIdOf,
  loadOccasions,
  loadPack,
  packIds,
  pageProblems,
  publicManifest,
  sha256,
  signBytes,
  validateManifest,
} from "./lib.mjs";

const args = process.argv.slice(2);
const keyFile = args.includes("--key") ? args[args.indexOf("--key") + 1] : null;
const secret = keyFile ? await readFile(keyFile, "utf8") : process.env.GALLERY_SIGNING_KEY;
if (!secret && args.includes("--require-signature")) {
  console.error("No signing key: set GALLERY_SIGNING_KEY or pass --key <file>.");
  process.exit(1);
}

const { catalog, ids, problems } = await loadOccasions();
const packs = [];
for (const id of await packIds()) {
  const pack = await loadPack(id);
  problems.push(...validateManifest(pack, ids), ...pageProblems(pack));
  packs.push(pack);
}
if (problems.length) {
  for (const problem of problems) console.error(`error ${problem}`);
  process.exit(1);
}

const dist = join(ROOT, "dist");
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
const revokedPath = join(ROOT, "revoked.json");
const revoked = (await exists(revokedPath)) ? JSON.parse(await readFile(revokedPath, "utf8")).revoked ?? [] : [];

const entries = [];
for (const pack of packs) {
  const bytes = Buffer.from(JSON.stringify(bundleOf(pack)));
  const name = bundleName(pack.manifest);
  await writeFile(join(dist, name), bytes);
  entries.push({ ...publicManifest(pack.manifest), bundle: name, sha256: sha256(bytes), bytes: bytes.length });
  console.log(`packed ${name} (${(bytes.length / 1024).toFixed(0)} KB)`);
}
const index = Buffer.from(
  `${JSON.stringify(
    {
      format: 1,
      generatedAt: new Date().toISOString(),
      occasions: catalog.occasions,
      packs: entries,
      revoked,
    },
    null,
    2,
  )}\n`,
);
await writeFile(join(dist, "gallery-index.json"), index);
if (secret) {
  const keyId = keyIdOf(secret);
  if (!(await exists(join(ROOT, "keys", `${keyId}.pub.json`)))) {
    console.error(`keys/${keyId}.pub.json is missing: commit the public key of this signing key.`);
    process.exit(1);
  }
  await writeFile(
    join(dist, "gallery-index.sig"),
    `${JSON.stringify({ format: 1, keyId, signature: signBytes(index, secret) })}\n`,
  );
  console.log(`signed gallery-index.json with key ${keyId}`);
} else {
  console.warn("unsigned build: the app will refuse this index");
}
console.log(`\n${entries.length} packs in dist/`);
