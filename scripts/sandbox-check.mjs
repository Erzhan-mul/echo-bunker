// Открывает страницу внутри iframe с sandbox="allow-scripts" (без allow-same-origin),
// как это делает просмотр артефактов Claude, и проверяет, что игра запустилась.
// Использование: node scripts/sandbox-check.mjs <url страницы-обёртки> [screenshot.png]
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const url = process.argv[2];
const shot = process.argv[3];
const candidates = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const exe = candidates.find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const problems = [];
page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
await page.goto(url);
await page.waitForTimeout(8000);
const frame = page.frames().find((f) => f !== page.mainFrame());
const state = frame
  ? await frame.evaluate(() => ({
      origin: String(self.origin),
      menuVisible: getComputedStyle(document.getElementById('menu')).display !== 'none',
      loadStatus: document.getElementById('load-status')?.textContent ?? null,
      canvas: (() => { const c = document.getElementById('view'); return c ? `${c.width}x${c.height}` : null; })(),
      playEnabled: !document.getElementById('btn-play')?.disabled,
    }))
  : null;
let started = null;
if (frame) {
  await frame.click('#btn-play').catch((e) => problems.push('click play: ' + e.message));
  await page.waitForTimeout(1500);
  started = await frame.evaluate(() => ({
    menuHidden: getComputedStyle(document.getElementById('menu')).display === 'none',
    hud: document.getElementById('objective')?.textContent ?? null,
    notice: document.getElementById('notice')?.textContent ?? null,
  }));
}
if (shot) await page.screenshot({ path: shot });
console.log(JSON.stringify({ state, started, problems }, null, 2));
await browser.close();
