// End-to-end runs of the real app with a simulated camera and the keyboard controls.
//   python serve.py &  then  node tools/run-e2e.mjs      (same setup as run-tests.mjs)
// The hand tracker is replaced by a stub that reports "no hands" (except in the graphics runs), so this
// checks everything after tracking: seal engine, state machine, effects, menu and error handling.
import { AsyncLocalStorage } from 'node:async_hooks';
import { chromium } from 'playwright';

const ROOT = process.env.BASE_URL || 'http://localhost:8765';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const problems = [];
const opened = new AsyncLocalStorage();   // the browser contexts of the flow that is running

async function open(name, { character = 'sasuke', fps = 30, tracking = true, camera = 'ok', cdn = true, wait = tracking, realTracker = false, graphics = 'ok', path = '/app/?debug=1' } = {}) {
  // A returning visitor has allowed the camera before; a new one (no character) has not.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: character ? ['camera'] : [] });
  opened.getStore().push(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`${name}: pageerror ${e.message}`));
  page.on('dialog', d => { problems.push(`${name}: popup "${d.message()}"`); d.dismiss(); });   // Playwright would close it silently
  page.on('crash', () => problems.push(`${name}: the browser tab crashed`));
  if (!cdn) await page.route('**/cdn.jsdelivr.net/**', r => r.abort());
  await page.addInitScript(({ character, fps, tracking, camera, cdn, realTracker, graphics }) => {
    if (character) localStorage.setItem('selectedCharacter', character);
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const x = c.getContext('2d'); let f = 0;
    setInterval(() => { x.fillStyle = `hsl(${f++ % 360},40%,20%)`; x.fillRect(0, 0, 1280, 720); x.fillStyle = '#fff'; x.fillRect(0, 200, 200, 200); }, 33);   // white mark on the camera's left
    window.__camera = camera;   // 'ok', or the name of the error to fail with
    navigator.mediaDevices.getUserMedia = async () => {
      if (window.__camera === 'silent') return window.__stream = document.createElement('canvas').captureStream(0);   // opens, sends nothing
      if (window.__camera === 'slow') { const s = document.createElement('canvas'); s.width = 1280; s.height = 720; const g = s.getContext('2d'); window.__opened = (window.__opened ?? 0) + 1; setTimeout(() => setInterval(() => g.drawImage(c, 0, 0), 33), 8000); return window.__stream = s.captureStream(30); }
      if (window.__camera !== 'ok') throw new DOMException('test', window.__camera);
      return window.__stream = c.captureStream(30);
    };
    class Stub {
      setOptions() {} onResults(cb) { this.cb = cb; }
      async send() { await new Promise(r => setTimeout(r, 1000 / fps)); if (tracking) this.cb({ segmentationMask: null }); }
    }
    // What a browser does after its graphics process crashed: no WebGL ('off'), and every context that was open is dead.
    window.__graphics = graphics;
    const contexts = new Set(), getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (!/webgl/.test(type)) return getContext.call(this, type, ...rest);
      if (window.__graphics !== 'ok') return null;
      const gl = getContext.call(this, type, ...rest);
      if (gl) contexts.add(gl);
      return gl;
    };
    window.__crash = () => { for (const gl of contexts) gl.getExtension('WEBGL_lose_context')?.loseContext(); contexts.clear(); };
    if (cdn && !realTracker) for (const k of ['Holistic', 'SelfieSegmentation']) Object.defineProperty(window, k, { get: () => Stub, set() {} });
  }, { character, fps, tracking, camera, cdn, realTracker, graphics });
  await page.goto(ROOT + path);
  if (wait) await playing(page);
  return page;
}
const playing = page => page.waitForFunction(() => window.__naruto?.state.mode === 'IDLE' && document.getElementById('status-overlay').hidden, null, { timeout: 20000 });
const title = (page, want, timeout = 15000) => page.waitForFunction(w => !document.getElementById('status-overlay').hidden && document.querySelector('.so-title').textContent === w, want, { timeout })
  .catch(async () => { throw new Error(`no message "${want}", last one: "${await page.evaluate(() => document.querySelector('.so-title').textContent)}"`); });
const same = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
const mode = (page, want, timeout = 8000) =>
  page.waitForFunction(m => window.__naruto.state.mode === m, want, { timeout, polling: 30 });

/** The jutsu sounds running right now, e.g. "chidori". Waits, because they follow the next frame. */
const sound = (page, want) => page.waitForFunction(w => Object.keys(window.__naruto.fx._loops).join() === w, want, { timeout: 3000 });

/** Which side of the page is the camera's left-hand mark on? Read from a screenshot, so from what a person sees. */
const markSide = async page => {
  await page.addStyleTag({ content: '#hud, #start, #status-overlay { display: none !important; }' });   // only the camera picture
  await page.waitForTimeout(400);
  const png = (await page.screenshot({ clip: { x: 0, y: 200, width: 1280, height: 200 } })).toString('base64');
  return page.evaluate(async src => {
    const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode();
    const c = document.createElement('canvas'); c.width = 1280; c.height = 200;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const light = at => { const d = x.getImageData(at, 60, 60, 60).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s; };
    return light(60) > light(1160) ? 'left' : 'right';
  }, png);
};

const runs = {
  async 'the first picture is already mirrored'() {
    const early = await open('early', { tracking: false });
    await early.waitForFunction(() => document.getElementById('video').currentTime > 0);
    const before = await markSide(early), after = await markSide(await open('late'));
    if (before !== 'right' || after !== 'right') throw new Error(`mark: ${before} before tracking, ${after} after`);
  },
  async 'the Rasengan stays about hand-sized'() {
    const p = await open('orb', { character: 'naruto' });
    // Palm first: on a slow machine the four seconds to open it can pass between two key presses.
    await p.keyboard.press('p'); await p.keyboard.press('g'); await mode(p, 'JUTSU_RASENGAN', 20000);
    await p.waitForTimeout(3000);
    const ball = await p.evaluate(() => window.__naruto.fx._rasengan.drawSize(1) * 0.72);
    if (!(ball > 0.2 && ball < 0.32)) throw new Error(`ball is ${ball.toFixed(2)} of the picture height`);
  },
  async 'the Chidori stays about half its old size'() {
    const p = await open('chidori size');
    for (const k of ['2', '4', '9']) await p.keyboard.press(k);
    await mode(p, 'CHIDORI_READY'); await p.keyboard.press('p'); await mode(p, 'JUTSU_CHIDORI');
    await p.waitForTimeout(3000);
    const size = await p.evaluate(() => window.__naruto.fx._chidori.drawSize(1));
    if (!(size > 0.3 && size < 0.85)) throw new Error(`the Chidori is ${size.toFixed(2)} of the picture height`);
  },
  async 'every guide picture loads'() {
    const p = await open('pictures');
    await p.waitForFunction(() => { const i = window.__naruto.hud._pictures; return i.length >= 16 && i.every(x => x.complete && x.naturalWidth > 0); }, null, { timeout: 5000 });
  },
  async 'a first visitor picks a ninja and casts'() {
    const p = await open('first visit', { character: null, wait: false });
    same('screen', await p.evaluate(() => document.body.dataset.screen), 'start');
    await p.click('[data-start=naruto]'); await playing(p);
    same('first seal', await p.textContent('#g-label'), 'Clone');
    await p.keyboard.press('k'); await mode(p, 'JUTSU_SHADOW_CLONE');
    await p.click('#g-end'); await mode(p, 'IDLE');
    same('next jutsu', await p.textContent('#g-name'), 'Rasengan');
  },
  async 'the whole game works by mouse, without a camera'() {
    const p = await open('stand-in', { character: null, wait: false, camera: 'NotFoundError' });
    await p.click('#btn-stand-in'); await playing(p);
    await p.click('#btn-ninja'); await mode(p, 'CAROUSEL');
    await p.click('[data-ninja=sasuke]'); await mode(p, 'IDLE');
    for (const seal of ['Ox', 'Hare', 'Monkey']) {
      await p.waitForFunction(s => document.getElementById('g-label').textContent === s, seal, { timeout: 5000 });
      await p.click('#g-pic');
    }
    await mode(p, 'CHIDORI_READY'); await p.click('#g-ready'); await mode(p, 'JUTSU_CHIDORI');
    await p.click('#g-end'); await mode(p, 'IDLE');
    // The next one must wait for its own palm.
    for (const k of ['2', '4', '9']) await p.keyboard.press(k);
    await mode(p, 'CHIDORI_READY'); await p.waitForTimeout(1200); await mode(p, 'CHIDORI_READY', 200);
  },
  async 'a blocked camera offers the keyboard'() {
    const p = await open('blocked', { wait: false, camera: 'NotAllowedError' });
    await title(p, 'The camera is blocked');
    await p.click('.so-second'); await playing(p);
    await p.keyboard.press('2'); await mode(p, 'SEQUENCE');
  },
  async 'switching to the keyboard drops a pending camera request'() {
    const p = await open('pending', { character: null, wait: false });
    await p.evaluate(() => { navigator.mediaDevices.getUserMedia = () => new Promise(r => { window.__allow = () => r(document.createElement('canvas').captureStream()); }); });
    await p.click('[data-start=naruto]'); await title(p, 'Allow the camera');
    await p.click('.so-second'); await playing(p);
    const before = await p.evaluate(() => document.getElementById('video').srcObject.id);
    await p.evaluate(() => window.__allow()); await p.waitForTimeout(500);
    same('the figure stays', await p.evaluate(() => document.getElementById('video').srcObject.id), before);
    await p.keyboard.press('k'); await mode(p, 'JUTSU_SHADOW_CLONE');
  },
  async 'nothing under a full message can be reached, and a double click still casts'() {
    const blocked = await open('covered', { wait: false, camera: 'NotAllowedError' });
    await title(blocked, 'The camera is blocked');
    same('reachable', await blocked.evaluate(() => [...document.querySelectorAll('#hud button, #controls button, #menu button')].filter(b => b.checkVisibility({ visibilityProperty: true })).length), 0);
    const p = await open('double');
    for (const k of ['2', '4', '9']) await p.keyboard.press(k);
    await mode(p, 'CHIDORI_READY'); await p.dblclick('#g-ready'); await mode(p, 'JUTSU_CHIDORI');
  },
  async 'the guide fits every window'() {
    const p = await open('windows');
    await p.keyboard.press('ArrowRight');   // Fireball: six seals
    for (const [width, height] of [[1920, 1080], [1366, 768], [1024, 768], [900, 560], [844, 390], [600, 960], [390, 844], [320, 568]]) {
      await p.setViewportSize({ width, height }); await p.waitForTimeout(500);
      const bad = await p.evaluate(() => {
        const box = s => document.querySelector(s).getBoundingClientRect(), all = ['.g-title', '.g-pic', '.g-seal', '.g-hint', '.g-steps'].map(box);
        const out = all.some(b => b.bottom > innerHeight + 1), clash = all.some((b, i) => i && b.top < all[i - 1].bottom - 1);
        return out ? 'off screen' : clash ? 'overlap' : '';
      });
      if (bad) throw new Error(`${width}x${height}: ${bad}`);
    }
  },
  async 'a blocked camera can be tried again'() {
    const p = await open('retry', { wait: false, camera: 'NotAllowedError' });
    await title(p, 'The camera is blocked');
    await p.evaluate(() => { window.__camera = 'ok'; });
    await p.click('.so-action'); await playing(p);
  },
  async 'offline still offers the keyboard'() {
    const p = await open('offline', { wait: false, cdn: false });
    await title(p, 'Hand tracking could not load');
    await p.click('.so-second'); await playing(p);
    await p.keyboard.press('2'); await mode(p, 'SEQUENCE');
  },
  async 'no graphics: a clear message before the camera is asked for, never a popup'() {
    const p = await open('no graphics', { character: null, wait: false, realTracker: true, graphics: 'off' });
    await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { window.__asked = true; throw new Error('asked'); }; });
    await p.click('[data-start=naruto]'); await title(p, 'Graphics are off in this browser');
    same('camera asked for', await p.evaluate(() => !!window.__asked), false);
    await p.click('.so-second'); await playing(p);
    await p.keyboard.press('k'); await mode(p, 'JUTSU_SHADOW_CLONE');
  },
  async 'a graphics crash while playing: tracking comes back by itself'() {
    const p = await open('crash', { realTracker: true, wait: false });
    await p.waitForFunction(() => window.__naruto?.tracking(), null, { timeout: 60000 });
    const first = await p.evaluate(() => window.__naruto.trackerStarts());
    await p.evaluate(() => { window.__graphics = 'off'; window.__crash(); });
    await p.waitForTimeout(1500); await p.evaluate(() => { window.__graphics = 'ok'; });   // the browser needs a moment
    await p.waitForFunction(n => window.__naruto.trackerStarts() > n && document.getElementById('status-overlay').hidden, first, { timeout: 60000 });   // only an answer from the new tracker hides the message
  },
  async 'a camera lost during a graphics crash is still noticed'() {
    const p = await open('crash and camera', { realTracker: true, wait: false });
    await p.waitForFunction(() => window.__naruto?.tracking(), null, { timeout: 60000 });
    await p.evaluate(() => { window.__crash(); window.__camera = 'NotFoundError'; window.__stream.getTracks().forEach(t => t.stop()); });
    await title(p, 'The camera is gone', 40000);
    await p.evaluate(() => { window.__camera = 'ok'; });
    await p.waitForFunction(() => document.getElementById('status-overlay').hidden, null, { timeout: 30000 });
  },
  async 'a graphics crash for good is explained, and the keyboard still plays'() {
    const p = await open('dead graphics', { realTracker: true, wait: false });
    await p.waitForFunction(() => window.__naruto?.tracking(), null, { timeout: 60000 });
    await p.evaluate(() => { window.__graphics = 'off'; window.__crash(); });
    await title(p, 'Graphics are off in this browser', 20000);
    await p.click('.so-second'); await playing(p);
    await p.keyboard.press('2'); await mode(p, 'SEQUENCE');
  },
  async 'the trainer says when graphics are off'() {
    const p = await open('trainer', { wait: false, realTracker: true, graphics: 'off', path: '/trainer/' });
    await p.waitForFunction(() => /Graphics are off/.test(document.getElementById('train-status').textContent), null, { timeout: 20000 });
  },
  async 'an unplugged camera is noticed and comes back'() {
    const p = await open('unplugged');
    await p.evaluate(() => { window.__camera = 'NotFoundError'; window.__stream.getTracks().forEach(t => t.stop()); });
    await title(p, 'The camera is gone', 10000);
    await p.evaluate(() => { window.__camera = 'ok'; });
    await playing(p);
  },
  async 'a camera that comes back without a picture is tried again'() {
    const p = await open('silent camera');
    await p.evaluate(() => { window.__camera = 'silent'; window.__stream.getTracks().forEach(t => t.stop()); });
    await title(p, 'The camera is gone', 10000);
    await p.waitForFunction(() => window.__stream.getVideoTracks()[0].readyState === 'live', null, { timeout: 10000 });   // it did reopen
    await p.evaluate(() => { window.__camera = 'ok'; });
    await playing(p);
  },
  async 'a camera that needs 8 seconds to wake up is left alone until it does'() {
    const p = await open('slow camera', { camera: 'slow', wait: false });
    await playing(p);
    same('times the camera was opened', await p.evaluate(() => window.__opened), 1);
    await p.keyboard.press('2'); await mode(p, 'SEQUENCE');
  },
  async 'a recording shows the guide'() {
    const p = await open('recording');
    await p.evaluate(() => { const make = URL.createObjectURL; URL.createObjectURL = b => (window.__clip = make.call(URL, b)); });
    await p.click('#btn-record'); await p.waitForTimeout(1800);
    if (!/^Stop 0:0[1-9]/.test(await p.textContent('#rec-text'))) throw new Error('the button does not count');
    const file = p.waitForEvent('download'); await p.click('#btn-record');
    if (!/^naruto-jutsu-.*\.(webm|mp4)$/.test((await file).suggestedFilename())) throw new Error('odd file name');
    // The picture frame in Sasuke's colour, read from the saved video.
    const colour = await p.evaluate(async () => {
      const v = document.createElement('video'); v.muted = true; v.src = window.__clip; await v.play();
      await new Promise(r => setTimeout(r, 900));
      const c = document.createElement('canvas'); c.width = 1440; c.height = 810;
      const x = c.getContext('2d'); x.drawImage(v, 0, 0, 1440, 810);
      return [...x.getImageData(100, 118, 1, 1).data].slice(0, 3);
    });
    if (colour.some((v, i) => Math.abs(v - [185, 156, 255][i]) > 30)) throw new Error(`no guide in the clip, found rgb ${colour}`);
  },
  async 'demo mode, sound, help and arrows'() {
    const p = await open('controls');
    await p.keyboard.press('d');
    await p.waitForFunction(() => getComputedStyle(document.getElementById('controls')).visibility === 'hidden', null, { timeout: 2000 });
    await p.keyboard.press('d');
    await p.keyboard.press('s');
    same('speaker', await p.evaluate(() => window.__naruto.fx._speaker.gain.value), 0);
    await p.keyboard.press('ArrowRight');
    same('next jutsu', await p.textContent('#g-name'), 'Fireball');
    await p.keyboard.press('h');
    same('help', await p.evaluate(() => [document.getElementById('help').open, document.querySelectorAll('.h-jutsu').length]), [true, 4]);
    await p.keyboard.press('2');   // keys do nothing behind the help
    await p.waitForTimeout(1500);
    same('mode', await p.evaluate(() => window.__naruto.state.mode), 'IDLE');
    await p.keyboard.press('Escape');
    same('help closed', await p.evaluate(() => document.getElementById('help').open), false);
  },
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
    await p.keyboard.press('p'); await p.keyboard.press('g'); await mode(p, 'JUTSU_RASENGAN', 20000); await sound(p, 'rasengan');
    await p.keyboard.press('p'); await mode(p, 'IDLE');
    await p.keyboard.press('k'); await mode(p, 'JUTSU_SHADOW_CLONE');
    await p.waitForTimeout(2400);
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
      /stopped working/.test(document.querySelector('.so-title').textContent), null, { timeout: 15000 });
  },
};
// A few at a time: every page draws effects, and an overloaded computer makes timings meaningless.
// The graphics runs use the real, heavy tracker, so they come last and one at a time.
const only = process.argv[2];   // part of a name, to run just those
const all = Object.entries(runs).filter(([name]) => !only || name.includes(only));
const FLOW_MS = 150000;   // a crashed or frozen page answers nothing, and would hold up the run for ever
const inTime = (work, ms) => { let timer; return Promise.race([work, new Promise((_, no) => { timer = setTimeout(no, ms, new Error(`stuck for ${ms / 1000} s (page frozen or crashed?)`)); })]).finally(() => clearTimeout(timer)); };
const heavy = ([name]) => /graphics/.test(name);
for (const [todo, atOnce] of [[all.filter(r => !heavy(r)), 3], [all.filter(heavy), 1]]) {
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (todo.length) {
      const [name, run] = todo.shift(), mine = [];
      try { await inTime(opened.run(mine, run), FLOW_MS); console.log(`ok    ${name}`); }
      catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); console.log(`FAIL  ${name}`); }
      await inTime(Promise.all(mine.map(c => c.close())), 10000).catch(() => {});   // a finished page would keep drawing and slow the others
    }
  }));
}
await inTime(browser.close(), 10000).catch(() => {});
if (problems.length) { console.log(problems.map(p => `  ${p}`).join('\n')); process.exit(1); }
console.log('All good.');
process.exit(0);
