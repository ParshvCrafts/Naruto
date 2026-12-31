// clip-hud.js — paints the guide into a recording, in the same places and colours as app.css.
// The page's guide is HTML and can't be captured. Runs only while recording. Key names, buttons
// and help are left out: a clip is for people watching.
import { GUIDE, DEMO } from './config.js';

const INK = '#12100f', PLATE = '#1b1510';
const MAIN = { naruto: '#ff6b00', sasuke: '#b99cff' };
const SKEW = Math.tan(9 * Math.PI / 180);
const DISPLAY = '"Dela Gothic One", sans-serif', TEXT = '"M PLUS 1", sans-serif';
const IN_MS = 380, OUT_MS = 200;

export default class ClipHud {
  constructor() { this._imgs = {}; this._parts = {}; this._view = null; this._menu = null; this._castAt = 0; }

  /** What to show from now on: the same two objects hud.js gets. */
  set(view, menu, now = performance.now()) {
    if (view.phase === 'cast' && this._view?.phase !== 'cast') this._castAt = now;
    this._view = view; this._menu = menu;
  }

  paint(c, w, h, now = performance.now()) {
    const v = this._view;
    if (!v) return;
    const u = h > w ? w / 760 : Math.min(w / 1440, h / 810);
    const main = MAIN[v.who] ?? MAIN.naruto;
    c.save();
    c.textBaseline = 'middle';
    this._now = now; this._u = u; this._main = main;
    if (v.letterbox) {
      const bar = Math.max(0, (h - w / DEMO.LETTERBOX_ASPECT) / 2);
      c.fillStyle = '#000'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    }
    const learn = v.phase === 'learn', ready = v.phase === 'ready', cast = v.phase === 'cast';
    this._part(c, 'title', learn || ready, v, 500, p => this._slab(c, p.name.toUpperCase(), { y: 40, h: 65, size: 36, font: DISPLAY, back: INK, ink: '#fff' }));
    this._part(c, 'pic', learn || ready, v, 330, p => {
      this._box(c, 0, 112, 330, 304, main); this._box(c, 0, 124, 318, 280, PLATE);
      this._img(c, p.pic, 18, 126, 276);
    });
    this._part(c, 'seal', learn, v, 372, p => {
      const size = p.label.length > 8 ? 36 : 52, y = 424, H = 88;
      this._box(c, 0, y, 372, H, INK);
      this._words(c, p.label.toUpperCase(), 44, y + H / 2, size, DISPLAY, '#fff');
      if (p.fill > 0) {
        c.save(); this._path(c, 0, y, 372 * p.fill, H); c.clip();
        this._box(c, 0, y, 372, H, '#fff'); this._words(c, p.label.toUpperCase(), 44, y + H / 2, size, DISPLAY, INK);
        c.restore();
      }
    });
    this._part(c, 'steps', learn && v.steps.length > 1, v, 900, p => p.steps.forEach((s, i) => {
      const step = Math.min(150, (w / u - 16) / p.steps.length), x = 8 + i * step, y = h / u - 60, now_ = s.state === 'now', done = s.state === 'done';
      this._box(c, x, y, step - 6, 60, done ? main : now_ ? '#fff' : INK, false);
      this._img(c, s.pic, x + 12, y + 8, 44);
      if (step > 140) this._words(c, s.name, x + 64, y + 30, 17, TEXT, done || now_ ? INK : '#fff', 800);
    }));
    this._part(c, 'ready', ready, v, 640, p => {
      this._slab(c, p.say.toUpperCase(), { y: h / u - 158, h: 110, size: 44, font: DISPLAY, back: main, ink: INK });
    });
    this._part(c, 'cast', cast && !v.leaving && now - this._castAt < GUIDE.TITLE_MS, v, 900, p => {
      const long = p.name.length > 8;
      this._slab(c, p.name.toUpperCase(), { y: h / u - 222, h: 110, size: long ? 58 : 78, font: DISPLAY, back: main, ink: INK });
    });
    this._drawMenu(c, w / u, h / u);
    c.restore();
  }

  /** Slide a part in or out along the left edge. While it leaves it keeps showing its last view. */
  _part(c, name, on, view, width, draw) {
    const p = this._parts[name] ??= { on: false, at: -1e9, view: null };
    if (p.on !== on) { p.on = on; p.at = this._now; }
    if (on) p.view = view;
    if (!p.view) return;
    const t = Math.min(1, (this._now - p.at) / (on ? IN_MS : OUT_MS));
    if (!on && t === 1) { p.view = null; return; }
    const out = on ? (1 - t) ** 3 : t * t;
    c.save(); c.translate(-out * (width + 60) * this._u, 0);
    draw(p.view);
    c.restore();
  }

  // Everything below takes design units (1 unit = 1 px on a 1440 x 810 picture).
  _path(c, x, y, w, h, bleed = true) {
    const u = this._u, s = h * SKEW / 2;
    c.beginPath();
    c.moveTo((bleed ? -60 : x + s) * u, y * u); c.lineTo((x + w + s) * u, y * u);
    c.lineTo((x + w - s) * u, (y + h) * u); c.lineTo((bleed ? -60 : x - s) * u, (y + h) * u); c.closePath();
  }
  _box(c, x, y, w, h, colour, bleed = true) { this._path(c, x, y, w, h, bleed); c.fillStyle = colour; c.fill(); }
  _words(c, s, x, y, size, font, colour, weight = 400) {
    c.font = `${weight} ${size * this._u}px ${font}`; c.fillStyle = colour; c.fillText(s, x * this._u, y * this._u);
  }
  _slab(c, s, { y, h, size, font, back, ink }) {
    c.font = `400 ${size * this._u}px ${font}`;
    this._box(c, 0, y, 44 + c.measureText(s).width / this._u + 34, h, back);
    this._words(c, s, 44, y + h / 2, size, font, ink);
  }
  _pic(path) {
    let i = this._imgs[path];
    if (!i) { i = this._imgs[path] = new Image(); i.src = `../assets/${path}`; }
    return i.complete && i.naturalWidth ? i : null;
  }
  _img(c, path, x, y, size) { const i = this._pic(path), u = this._u; if (i) c.drawImage(i, x * u, y * u, size * u, size * u); }

  _drawMenu(c, W, H) {
    const m = this._menu;
    this._part(c, 'menu', !!m?.open, m, 0, menu => {
      const p = this._parts.menu, t = Math.min(1, (this._now - p.at) / (p.on ? IN_MS : OUT_MS)), out = p.on ? (1 - t) ** 3 : t * t, u = this._u;
      for (const [id, name, size] of [['naruto', 'Naruto', 0.6], ['sasuke', 'Sasuke', 0.84]]) {
        const on = menu.id === id, left = id === 'naruto', wide = W * (on ? 0.25 : 0.18), pic = this._pic(`characters/${id}.webp`);
        c.save();
        c.translate((left ? -1 : 1) * out * W * 0.35 * u, 0);
        if (!on) c.filter = 'brightness(0.62) saturate(0.7)';   // as in app.css
        this._box(c, left ? -200 : W - wide, 0, left ? wide + 200 : wide + 200, H, MAIN[id], false);
        if (pic) { const ph = H * size, pw = ph * pic.naturalWidth / pic.naturalHeight; c.drawImage(pic, (left ? -40 : W + 50 - pw) * u, (H - ph) * u, pw * u, ph * u); }
        c.font = `400 ${36 * u}px ${DISPLAY}`;
        const tw = c.measureText(name.toUpperCase()).width / u + 48, x = left ? 34 : W - 34 - tw;
        this._box(c, x, H - 114, tw, 66, INK, false);
        this._box(c, x, H - 55, tw * (on ? menu.ratio : 0), 7, '#fff', false);
        this._words(c, name.toUpperCase(), x + 24, H - 83, 36, DISPLAY, '#fff');
        c.restore();
      }
      c.save(); c.translate(-out * 700 * u, 0);
      this._slab(c, 'CHOOSE YOUR NINJA', { y: 40, h: 63, size: 34, font: DISPLAY, back: INK, ink: '#fff' });
      c.restore();
    });
  }
}
