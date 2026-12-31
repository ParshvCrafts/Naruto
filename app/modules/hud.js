// hud.js — puts the guide (guide.js) and the ninja menu (character-select.js) on the page.
// Only writes to the page when something changed: hand tracking needs the time more.
import { GUIDE } from './config.js';
import { SEALS, JUTSU } from './guide.js';

const ASSETS = '../assets/';
const $ = id => document.getElementById(id);
const LONG = 8;   // names longer than this get the smaller size

export default class Hud {
  /** @param {{onKey: (key:string) => void, onEnd: () => void, onPick: (jutsu:string) => void}} on  what a click does */
  constructor({ onKey, onEnd, onPick }) {
    this._el = Object.fromEntries(['hud', 'g-name', 'g-others', 'g-pic', 'g-img', 'g-label', 'g-fill', 'g-hint', 'g-steps', 'g-ready',
      'g-say', 'g-key', 'g-cast', 'g-end', 'g-end-img', 'g-end-say', 'g-end-key', 'live', 'menu', 'btn-ninja', 'ninja-img'].map(id => [id, $(id)]));
    this._last = {};          // what each part shows now
    this._view = null;
    this._castAt = 0;
    const press = () => { const v = this._view; if (v?.phase === 'learn') onKey(v.key); else if (v?.phase === 'ready') onKey(JUTSU[v.id].cast.key); };
    this._el['g-pic'].addEventListener('click', press);
    this._el['g-ready'].addEventListener('click', press);
    this._el['g-end'].addEventListener('click', onEnd);
    this._el['g-others'].addEventListener('click', e => { const id = e.target.closest('button')?.dataset.jutsu; if (id) onPick(id); });
    this._sides = [...this._el.menu.querySelectorAll('.m-side')];
  }

  /** Fetch every picture early, so the next seal never appears late. */
  preload() {
    this._pictures = [...SEALS.filter(Boolean).map(s => s.pic), ...Object.values(JUTSU).flatMap(j => [j.cast?.pic, j.end.pic])]
      .filter((p, i, all) => p && all.indexOf(p) === i)
      .map(p => { const img = new Image(); img.src = ASSETS + p; return img; });
    return this._pictures;
  }

  /** Run `write` only if `value` differs from the last one stored under `name`. */
  _set(name, value, write) {
    if (this._last[name] === value) return false;
    this._last[name] = value;
    write(value);
    return true;
  }
  _text(id, value) { this._set(id, value, v => { this._el[id].textContent = v; }); }
  _key(id, value) { this._set(id, value ?? '', v => { this._el[id].hidden = !v; this._el[id].textContent = v && `or press ${v.toUpperCase()}`; }); }

  setNinja(who) {
    this._set('ninja', who, () => {
      if (who) { document.body.dataset.ninja = who; this._el['ninja-img'].src = `${ASSETS}characters/${who}.webp`; }
    });
  }

  /** @param {ReturnType<import('./guide.js').guideView>} v */
  update(v, now = performance.now()) {
    const hud = this._el.hud, was = this._view;
    this._view = v;
    if (v.phase === 'cast' && was?.phase !== 'cast') this._castAt = now;
    this._set('phase', v.phase, p => { hud.dataset.phase = p; });
    this._set('leaving', !!v.leaving, on => hud.toggleAttribute('data-leaving', on));
    this._set('title', v.phase === 'cast' && !v.leaving && now - this._castAt < GUIDE.TITLE_MS, on => hud.toggleAttribute('data-title', on));
    this._set('letterbox', !!v.letterbox, on => document.body.classList.toggle('letterbox', on));
    // Parts that are leaving keep their last words while they slide out.
    if (v.phase === 'learn' || v.phase === 'ready') {
      this._text('g-name', v.name);
      this._set('others', (v.others ?? []).join(), () => {
        this._el['g-others'].replaceChildren(...(v.others ?? []).map(id => {
          const b = document.createElement('button');
          b.type = 'button'; b.dataset.jutsu = id; b.textContent = `Try ${JUTSU[id].name}`;
          return b;
        }));
      });
      this._set('pic', v.pic, p => {
        const img = this._el['g-img'];
        img.src = ASSETS + p;
        img.classList.remove('swap'); void img.offsetWidth; img.classList.add('swap');
      });
    }
    if (v.phase === 'learn') this._learn(v);
    if (v.phase === 'ready') {
      this._text('g-say', v.say);
      this._key('g-key', v.key);
      this._set('readyMs', v.readyMs, ms => hud.style.setProperty('--ready', `${ms}ms`));
      this._set('picLabel', v.say, s => this._el['g-pic'].setAttribute('aria-label', s));
    }
    if (v.phase === 'cast') {
      this._set('castName', v.name, n => { this._el['g-cast'].textContent = n; this._el['g-cast'].classList.toggle('long', n.length > LONG); });
      this._text('g-end-say', v.end.say);
      this._key('g-end-key', v.endKey);
      this._set('endPic', v.end.pic ?? '', p => { this._el['g-end-img'].hidden = !p; if (p) this._el['g-end-img'].src = ASSETS + p; });
    }
    this._set('said', v.phase === 'learn' ? `${v.name}. Next seal: ${v.label}` : v.phase === 'ready' ? `${v.name} is ready. ${v.say}`
      : v.phase === 'cast' ? (v.leaving ? '' : `${v.name}!`) : '', s => { this._el.live.textContent = s; });
  }

  _learn(v) {
    this._set('label', v.label, name => {
      this._el['g-label'].textContent = this._el['g-fill'].textContent = name;
      this._el['g-label'].parentElement.classList.toggle('long', name.length > LONG);
      this._el['g-pic'].setAttribute('aria-label', `Hold ${name} with the keyboard`);
      this._last.picLabel = null;
    });
    this._set('fill', Math.round(v.fill * 100), f => {
      this._el['g-fill'].style.setProperty('--a', `${f}%`);
      this._el['g-fill'].style.setProperty('--b', `${Math.max(0, f - 3.7)}%`);   // the same slant as the slab
    });
    this._text('g-hint', v.hint);
    const steps = this._el['g-steps'];
    this._set('steps', v.steps.map(s => s.id).join(), () => {
      steps.dataset.n = v.steps.length;
      steps.replaceChildren(...v.steps.map(s => {
        const li = document.createElement('li'), img = new Image(), name = document.createElement('span');
        img.src = ASSETS + s.pic; img.alt = ''; name.textContent = s.name;
        li.append(img, name);
        return li;
      }));
      this._last.states = null;
    });
    this._set('states', v.steps.map(s => s.state).join(), () => v.steps.forEach((s, i) => {
      steps.children[i].className = s.state;
      if (s.state === 'now') steps.children[i].setAttribute('aria-current', 'step'); else steps.children[i].removeAttribute('aria-current');
    }));
  }

  /** @param {{open:boolean, id:string, ratio:number}} m */
  menu(m) {
    const el = this._el.menu;
    const highlight = () => this._sides.find(s => s.dataset.ninja === m.id);
    const focusInside = el.contains(document.activeElement);
    this._set('menuOn', m.id, () => {
      this._sides.forEach(s => { s.classList.toggle('on', s.dataset.ninja === m.id); if (s.dataset.ninja === m.id) s.setAttribute('aria-current', 'true'); else s.removeAttribute('aria-current'); });
      if (focusInside && m.open) highlight()?.focus();
    });
    this._set('menuOpen', m.open, open => {
      const fromButton = document.activeElement === this._el['btn-ninja'];
      el.inert = !open;
      el.classList.toggle('open', open);
      if (open && fromButton) highlight()?.focus();
      else if (!open && focusInside) this._el['btn-ninja'].focus();
    });
    this._set('menuHold', Math.round(m.ratio * 50), () => this._sides.forEach(s => s.style.setProperty('--hold', s.dataset.ninja === m.id ? m.ratio : 0)));
  }
}
