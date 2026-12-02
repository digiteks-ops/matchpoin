// Render docs/design/layout-board.html menjadi PNG untuk dibagikan.
// Jalankan: node scripts/render-design-board.mjs
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const fileUrl = "file:///" + path.join(root, "docs/design/layout-board.html").replace(/\\/g, "/");
const outDir = path.join(root, "docs/design/preview");
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const shots = [
  {
    name: "desktop-full",
    viewport: { width: 1240, height: 1000 },
    fullPage: true,
  },
  {
    name: "mobile-full",
    viewport: { width: 390, height: 900 },
    fullPage: true,
    mobile: true,
  },
];

for (const shot of shots) {
  const context = await browser.newContext({
    viewport: shot.viewport,
    deviceScaleFactor: 2,
    colorScheme: "light",
    ...(shot.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  await page.goto(fileUrl, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(outDir, `${shot.name}.png`),
    fullPage: shot.fullPage,
  });
  // Potret tiap seksi supaya bisa dilihat satu per satu.
  const sections = await page.$$(".board > section");
  for (let i = 0; i < sections.length; i += 1) {
    await sections[i].screenshot({
      path: path.join(outDir, `${shot.name}-sec${i + 1}.png`),
    });
  }
  await context.close();
  console.log(`${shot.name}: ${sections.length} seksi`);
}

await browser.close();
console.log("Selesai ->", outDir);
