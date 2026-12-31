// status-overlay.js — one message for loading and trouble (libraries offline, camera blocked or
// lost, model missing). 'band' leaves the picture visible; 'full' replaces it. One slot: a newer
// message replaces the current one; hide(id) only hides the message it names, so a stale
// "hide loading" can't dismiss a camera error shown in the meantime.

export default class StatusOverlay {
  /** @param {HTMLElement|null} el  #status-overlay (see index.html) */
  constructor(el) {
    this._el = el;
    this._id = null;
    if (!el) return;
    this._title  = el.querySelector('.so-title');
    this._detail = el.querySelector('.so-detail');
    this._btns   = [el.querySelector('.so-action'), el.querySelector('.so-second')];
    this._on     = [null, null];
    this._btns.forEach((b, i) => b?.addEventListener('click', () => { b.blur(); this._on[i]?.(); }));
  }

  /** Id of the message on screen, or null. */
  get current() { return this._id; }

  /**
   * @param {{id:string, title:string, detail?:string, tone?:'info'|'warn'|'error', place?:'band'|'full', busy?:boolean,
   *          action?:string|null, onAction?:Function|null, second?:string|null, onSecond?:Function|null}} m
   */
  show({ id, title, detail = '', tone = 'info', place = 'band', busy = false, action = null, onAction = null, second = null, onSecond = null }) {
    const isNew = id !== this._id;
    this._id = id;
    if (!this._el) return;
    this._title.textContent  = title;
    this._detail.textContent = detail;
    this._el.dataset.tone = tone;
    this._el.dataset.place = place;
    this._el.classList.toggle('busy', busy);
    this._on = [onAction, onSecond];
    [action, second].forEach((text, i) => { if (this._btns[i]) { this._btns[i].hidden = !text; this._btns[i].textContent = text ?? ''; } });
    this._el.hidden = false;
    // Nothing else can be used under a full message: put the keyboard on its button.
    if (isNew && place === 'full' && action) this._btns[0]?.focus({ preventScroll: true });
  }

  /** Hide the message; with an id, only if that message is the one showing. */
  hide(id) {
    if (id && id !== this._id) return;
    this._id = null;
    this._on = [null, null];
    if (this._el) this._el.hidden = true;
  }
}
