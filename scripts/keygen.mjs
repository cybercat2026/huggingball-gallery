// Creates the gallery's Ed25519 signing key. The secret goes to the GALLERY_SIGNING_KEY
// repository secret (and a local file outside the repository); the public key is committed
// in keys/ and compiled into the app.

import { createHash, generateKeyPairSync } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT, exists } from "./lib.mjs";

const out = process.argv[2];
if (!out) {
  console.error("usage: node scripts/keygen.mjs <secret-file-outside-the-repo>");
  process.exit(1);
}
if (await exists(out)) {
  console.error(`${out} already exists; refusing to overwrite a signing key.`);
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const raw = Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url");
const keyId = createHash("sha256").update(raw).digest("hex").slice(0, 16);
const secret = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
await writeFile(out, `${secret}\n`, { mode: 0o600 });
await writeFile(join(ROOT, "keys", `${keyId}.pub.json`), `${JSON.stringify({ keyId, publicKey: raw.toString("base64") }, null, 2)}\n`);
console.log(`key ${keyId}\npublic key: keys/${keyId}.pub.json\nsecret: ${out}`);
