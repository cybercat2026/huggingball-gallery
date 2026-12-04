// Writes the packs listed in app-bundle.json, with the occasion catalog, into a cybercat-source
// checkout as apps/desktop/src-tauri/gallery/bundled.json. The app compiles it in, so these
// pieces work on first launch and offline; downloads only add and update.

import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ROOT, bundleOf, loadOccasions, loadPack, pageProblems, validateManifest } from "./lib.mjs";

const app = resolve(process.argv[2] ?? join(ROOT, "..", "cybercat-source"));
const { packs: ids } = JSON.parse(await readFile(join(ROOT, "app-bundle.json"), "utf8"));
const { catalog, ids: occasionIds, problems } = await loadOccasions();
const packs = [];
for (const id of ids) {
  const pack = await loadPack(id);
  problems.push(...validateManifest(pack, occasionIds), ...pageProblems(pack));
  packs.push(bundleOf(pack));
}
if (problems.length) {
  for (const problem of problems) console.error(`error ${problem}`);
  process.exit(1);
}
const target = join(app, "apps/desktop/src-tauri/gallery/bundled.json");
const json = JSON.stringify({ format: 1, occasions: catalog.occasions, packs });
await writeFile(target, `${json}\n`);
console.log(`wrote ${packs.length} packs (${(json.length / 1024).toFixed(0)} KB) to ${target}`);
