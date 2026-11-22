// Headless runner for the browser test pages (used by CI, works locally too).
//
//   python serve.py &                 # port 8765, from the repo root
//   npm i playwright && npx playwright install chromium
//   node tools/run-tests.mjs          # optional: CHROME_PATH=/path/to/chrome
//
// Opens every app/tests/test-*.html page, reads its "N passed, M failed" line, then loads
// /app/ with a fake camera and checks the model loads with no console errors.
// KNOWN_FAIL lists fixtures that are failing on purpose (see README "Training story"):
// they are reported but don't fail the run. Any other failure, or a known failure that
// starts passing (so the list can be trimmed), exits 1.
import { chromium } from 'playwright';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.BASE_URL || 'http://localhost:8765';
const KNOWN_FAIL = { 'test-sign-refinement.html': ['T4', 'T5', 'T7'] };
const testsDir = fileURLToPath(new URL('../app/tests/', import.meta.url));

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const problems = [];
let total = 0;

for (const file of readdirSync(testsDir).filter(f => /^test-.*\.html$/.test(f)).sort()) {
  const page = await browser.newPage();
  page.on('pageerror', e => problems.push(`${file}: pageerror ${e.message}`));
  await page.goto(`${ROOT}/app/tests/${file}`);
  let text = '';
  try {
    await page.waitForFunction(() => /\d+ passed, \d+ failed/.test(document.body.innerText), null, { timeout: 60000 });
    text = await page.evaluate(() => document.body.innerText);
  } catch {
    problems.push(`${file}: no result within 60 s`);
  }
  const m = text.match(/(\d+) passed, (\d+) failed/);
  const failed = text.split('\n').filter(l => l.includes('✗')).map(l => l.trim());
  const known = KNOWN_FAIL[file] || [];
  const unexpected = failed.filter(l => !known.some(id => l.startsWith(`✗ ${id}:`)));
  const nowPassing = known.filter(id => !failed.some(l => l.startsWith(`✗ ${id}:`)));
  if (m) total += +m[1];
  console.log(`${file}: ${m ? m[0] : 'NO RESULT'}${failed.length && !unexpected.length ? ' (known failures only)' : ''}`);
  failed.forEach(l => console.log(`   ${l}`));
  unexpected.forEach(l => problems.push(`${file}: ${l}`));
  if (m) nowPassing.forEach(id => problems.push(`${file}: known failure ${id} now passes; remove it from KNOWN_FAIL`));
  await page.close();
}

// App smoke test: fake camera, real model and CDN libraries.
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => problems.push(`app: pageerror ${e.message}`));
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
  await page.waitForFunction(() => document.body.innerText.includes('Model loaded'), null, { timeout: 90000 });
  console.log('app: model loaded');
} catch {
  problems.push('app: "Model loaded" never appeared');
}

await browser.close();
console.log(`\n${total} assertions passed.`);
if (problems.length) {
  console.log(`${problems.length} problem(s):`);
  problems.forEach(p => console.log(`  ${p}`));
  process.exit(1);
}
console.log('All good (known failures excluded).');
