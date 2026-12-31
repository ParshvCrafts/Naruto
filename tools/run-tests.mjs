// Headless runner for the browser test pages (used by CI, works locally too).
//
//   python serve.py &                 # port 8765, from the repo root
//   npm i playwright && npx playwright install chromium
//   node tools/run-tests.mjs          # optional: CHROME_PATH=/path/to/chrome
//
// Opens every app/tests/test-*.html page, reads its "N passed, M failed" line, then loads
// /app/ with a fake camera and checks the model loads with no console errors.
// Also checks that everything a visitor can read is in English letters. Any failure exits 1.
import { chromium } from 'playwright';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BASE_URL || 'http://localhost:8765';
const PARALLEL = 4;   // pages are independent; more than this only adds load
const testsDir = fileURLToPath(new URL('../app/tests/', import.meta.url));

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const problems = [];
let total = 0;
/** Playwright closes popups silently, so a visitor could see one that no test noticed. */
const failOnPopup = (page, name) => page.on('dialog', d => { problems.push(`${name}: popup "${d.message()}"`); d.dismiss(); });

async function runPage(file) {
  const page = await browser.newPage();
  page.on('pageerror', e => problems.push(`${file}: pageerror ${e.message}`));
  failOnPopup(page, file);
  await page.goto(`${ROOT}/app/tests/${file}`);
  let text = '';
  try {
    await page.waitForFunction(() => /\d+ passed, \d+ failed/.test(document.body.innerText), null, { timeout: 60000 });
    text = await page.evaluate(() => document.body.innerText);
  } catch {
    problems.push(`${file}: no result within 60 s`);
  }
  const m = text.match(/(\d+) passed, (\d+) failed/);
  if (m) total += +m[1];
  console.log(`${file}: ${m ? m[0] : 'NO RESULT'}`);
  text.split('\n').filter(l => l.includes('✗')).forEach(l => problems.push(`${file}: ${l.trim()}`));
  await page.close();
}

const queue = readdirSync(testsDir).filter(f => /^test-.*\.html$/.test(f)).sort();
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  while (queue.length) await runPage(queue.shift());
}));

// Text on the page, in the guide and in the README stays in the Latin alphabet.
const root = fileURLToPath(new URL('../', import.meta.url));
for (const dir of ['', 'app', 'app/modules', 'trainer', 'trainer/modules']) {
  let files = [];
  try { files = readdirSync(root + dir); } catch { continue; }
  for (const f of files.filter(f => /\.(html|js|css|md|svg)$/.test(f) && f !== 'CLAUDE.md')) {
    const at = readFileSync(`${root}${dir}/${f}`, 'utf8').split('\n').findIndex(l => /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/.test(l));
    if (at >= 0) problems.push(`${dir}/${f}:${at + 1}: Japanese or Chinese characters`);
  }
}

// App smoke test: fake camera, real model and CDN libraries.
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => problems.push(`app: pageerror ${e.message}`));
failOnPopup(page, 'app');
page.on('console', msg => { if (msg.type() === 'error') problems.push(`app: console ${msg.text()}`); });
page.on('response', r => { if (r.status() >= 400) problems.push(`app: HTTP ${r.status()} ${r.url()}`); });
await page.addInitScript(() => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const x = c.getContext('2d'); let f = 0;
  (function draw() { x.fillStyle = `hsl(${f++ % 360},40%,20%)`; x.fillRect(0, 0, 1280, 720); requestAnimationFrame(draw); })();
  navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
});
await page.goto(`${ROOT}/app/`);
try {
  await page.waitForFunction(() => document.documentElement.dataset.model === 'ready', null, { timeout: 90000 });
  console.log('app: model loaded');
} catch {
  problems.push('app: the seal model never loaded');
}

await browser.close();
console.log(`\n${total} assertions passed.`);
if (problems.length) {
  console.log(`${problems.length} problem(s):`);
  problems.forEach(p => console.log(`  ${p}`));
  process.exit(1);
}
console.log('All good.');
