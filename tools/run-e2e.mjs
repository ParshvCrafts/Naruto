// End-to-end runs of the real app with a simulated camera and the keyboard controls.
//   python serve.py &  then  node tools/run-e2e.mjs      (same setup as run-tests.mjs)
// The hand tracker is replaced by a stub that reports "no hands", so this checks everything
// after tracking: seal engine, state machine, effects, menu and error handling.
import { chromium } from 'playwright';

const ROOT = process.env.BASE_URL || 'http://localhost:8765';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const problems = [];

async function open(name, { character = 'sasuke', fps = 30 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`${name}: pageerror ${e.message}`));
  await page.addInitScript(({ character, fps }) => {
    localStorage.setItem('selectedCharacter', character);
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const x = c.getContext('2d'); let f = 0;
    setInterval(() => { x.fillStyle = `hsl(${f++ % 360},40%,20%)`; x.fillRect(0, 0, 1280, 720); }, 33);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
    class Stub {
      setOptions() {} onResults(cb) { this.cb = cb; }
      async send() { await new Promise(r => setTimeout(r, 1000 / fps)); this.cb({ segmentationMask: null }); }
    }
    for (const k of ['Holistic', 'SelfieSegmentation']) Object.defineProperty(window, k, { get: () => Stub, set() {} });
  }, { character, fps });
  await page.goto(`${ROOT}/app/?debug=1`);
  await page.waitForFunction(() => window.__naruto?.state.mode === 'IDLE' && document.getElementById('status-overlay').hidden, null, { timeout: 20000 });
  return page;
}
const mode = (page, want, timeout = 8000) =>
  page.waitForFunction(m => window.__naruto.state.mode === m, want, { timeout, polling: 30 });

/** The jutsu sounds running right now, e.g. "chidori". Waits, because they follow the next frame. */
const sound = (page, want) => page.waitForFunction(w => Object.keys(window.__naruto.fx._loops).join() === w, want, { timeout: 3000 });

const runs = {
  async 'chidori cast and release'() {
    const p = await open('chidori');
    for (const k of ['2', '4', '9']) await p.keyboard.press(k);
    await mode(p, 'CHIDORI_READY'); await p.keyboard.press('p');
    await mode(p, 'JUTSU_CHIDORI'); await sound(p, 'chidori'); await p.keyboard.press('p');
    await mode(p, 'IDLE');
  },
  async 'fireball at 6 fps'() {
    const p = await open('fireball', { fps: 6 });
    for (const k of ['6', '8', '9', '=', '7', '3']) await p.keyboard.press(k);
    await mode(p, 'FIREBALL_READY', 14000); await p.keyboard.press('m');
    await mode(p, 'JUTSU_FIREBALL'); await sound(p, 'fireball'); await p.keyboard.press('m');
    await mode(p, 'IDLE');
  },
  async 'rasengan and shadow clones'() {
    const p = await open('naruto', { character: 'naruto' });
    await p.keyboard.press('g'); await mode(p, 'RASENGAN_ARMED');
    await p.keyboard.press('p'); await mode(p, 'JUTSU_RASENGAN'); await sound(p, 'rasengan');
    await p.keyboard.press('p'); await mode(p, 'IDLE');
    await p.keyboard.press('k'); await mode(p, 'JUTSU_SHADOW_CLONE');
    await p.keyboard.press('g'); await mode(p, 'IDLE');
    await sound(p, '');
  },
  async 'sound stops when the picture does'() {
    const p = await open('silence');
    const missing = await p.evaluate(() => ['activation', 'clone_pop', 'kage_bunshin_no_jutsu', 'sharingan', 'chidori', 'rasengan', 'fireball'].filter(n => !window.__naruto.fx._sounds[n]));
    if (missing.length) throw new Error(`sounds not loaded: ${missing}`);
    for (const k of ['2', '4', '9']) await p.keyboard.press(k);
    await mode(p, 'CHIDORI_READY'); await p.keyboard.press('p'); await sound(p, 'chidori');
    await p.evaluate(() => { window.__naruto.fx.render = () => {}; });
    await sound(p, '');
  },
  async 'abandoned sequence frees the menu'() {
    const p = await open('abandon');
    await p.keyboard.press('2'); await mode(p, 'SEQUENCE');
    await mode(p, 'IDLE', 12000);
    await p.keyboard.press('c'); await mode(p, 'CAROUSEL', 3000);
  },
  async 'repeated drawing failure is reported'() {
    const p = await open('broken');
    await p.evaluate(() => { window.__naruto.fx.render = () => { throw new Error('test: canvas lost'); }; });
    await p.waitForFunction(() => !document.getElementById('status-overlay').hidden &&
      /stopped working/.test(document.getElementById('status-overlay').innerText), null, { timeout: 15000 });
  },
};
await Promise.all(Object.entries(runs).map(async ([name, run]) => {
  try { await run(); console.log(`ok    ${name}`); }
  catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); console.log(`FAIL  ${name}`); }
}));
await browser.close();
if (problems.length) { console.log(problems.map(p => `  ${p}`).join('\n')); process.exit(1); }
console.log('All good.');
