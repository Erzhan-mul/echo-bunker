// Снимает кадры витрины модели существа (showcase.html) для согласования.
// Нужен запущенный dev-сервер: npm run dev. Запуск: node scripts/showcase-shots.mjs [папка] [url]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const outDir = process.argv[2] || 'playtest-output/creature';
const base = process.argv[3] || 'http://localhost:5173/showcase.html';
const exe = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((p) => fs.existsSync(p));
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 900, height: 1000 } });
const shots = [
  ['1-patrol-studio', 'patrol', 'studio', 0.75],
  ['2-profile-studio', 'patrol', 'studio', 1.57],
  ['3-listen-lamp', 'listen', 'lamp', 0.4],
  ['4-hunt-lamp', 'hunt', 'lamp', 0.3],
  ['5-hunt-dark', 'hunt', 'dark', 0.15],
];
for (const [name, pose, light, angle] of shots) {
  await page.goto(`${base}?pose=${pose}&light=${light}&angle=${angle}&spin=0`);
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.getElementById('bar').style.display = 'none');
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  console.log('saved', name);
}
await browser.close();
