// Copies the Studio kit from a cybercat-source checkout into harness/kit, so the dev harness and
// previews render packs exactly as the app does. Run after the kit changes in the app.

import { copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ROOT } from "./lib.mjs";

const app = resolve(process.argv[2] ?? join(ROOT, "..", "cybercat-source"));
const kit = join(app, "apps/desktop/src/display/generated-content/studio-kit");
for (const name of ["kit.css", "kit.js"]) {
  await copyFile(join(kit, name), join(ROOT, "harness/kit", name));
  console.log(`synced harness/kit/${name}`);
}
