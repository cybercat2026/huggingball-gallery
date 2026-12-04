// Validates the occasion catalog and every pack. Exits non-zero on any blocking problem.
// --network also fetches every remote library a pack loads.

import { loadOccasions, loadPack, packIds, pageNotes, pageProblems, remoteResources, validateManifest } from "./lib.mjs";

const network = process.argv.includes("--network");
const { ids, problems } = await loadOccasions();
const notes = [];
const seen = new Map();
for (const id of await packIds()) {
  const pack = await loadPack(id);
  problems.push(...validateManifest(pack, ids), ...pageProblems(pack));
  notes.push(...pageNotes(pack));
  if (network) {
    for (const url of remoteResources(pack)) {
      if (seen.has(url)) continue;
      const ok = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000) })
        .then((response) => response.ok)
        .catch(() => false);
      seen.set(url, ok);
      if (!ok) problems.push(`${id}: unreachable ${url}`);
    }
  }
}
for (const note of notes) console.log(`note  ${note}`);
for (const problem of problems) console.error(`error ${problem}`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`\nAll packs pass${network ? `, ${seen.size} remote resources answered` : ""}.`);
