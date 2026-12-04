// Renders preview.jpg for packs through the dev harness with Playwright: npm run previews
// [pack-id …]. Each pack's sample.json may carry "preview": {"wait": ms, "click": [selectors],
// "after": ms} to step past an intro before the shot.

import { join } from "node:path";
import { serve } from "../harness/server.mjs";
import { PACKS, loadPack, packIds } from "./lib.mjs";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("Playwright is needed: npm install --no-save playwright && npx playwright install chromium");
  process.exit(1);
}
const wanted = process.argv.slice(2);
const ids = wanted.length ? wanted : await packIds();
const server = await serve(0);
const port = server.address().port;
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  for (const id of ids) {
    const { manifest, sample } = await loadPack(id);
    const viewport = manifest.surface === "desktop" ? manifest.size : { width: 1440, height: 900 };
    const page = await browser.newPage({ viewport, deviceScaleFactor: manifest.surface === "desktop" ? 2 : 1 });
    const lang = sample?.preview?.lang ?? "en";
    await page.goto(`http://localhost:${port}/p/${id}/?fresh&lang=${lang}`);
    const steps = sample?.preview ?? {};
    // Stage pieces mark their intro data-waiting until three.js has loaded and the scene runs.
    await page
      .waitForFunction(() => !document.querySelector("[data-waiting]") || document.body.hasAttribute("data-flat"), null, { timeout: 30000 })
      .catch(() => console.warn(`${id}: never became ready`));
    await page.waitForTimeout(steps.wait ?? 3000);
    for (const selector of steps.click ?? []) {
      await page.click(selector, { timeout: 5000 }).catch(() => console.warn(`${id}: could not click ${selector}`));
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(steps.after ?? 1500);
    await page.screenshot({ path: join(PACKS, id, "preview.jpg"), type: "jpeg", quality: 82 });
    await page.close();
    console.log(`rendered packs/${id}/preview.jpg`);
  }
} finally {
  await browser.close();
  server.close();
}
