// jutsu-engine.js — Sign confirmation + jutsu activation
import { ENGINE } from './config.js';
import { log } from './log.js';

export default class JutsuEngine {
  constructor() {
    // Hold meter: how long the current candidate seal has been held (ms, leaky).
    this._holdClass   = ENGINE.NONE_CLASS;
    this._heldMs      = 0;
    this._holdFrames  = 0;
    this._lastFrameAt = 0;
    // A seal that has just been counted is ignored until the hands leave it.
    this._spentClass  = null;
    this._awayMs      = 0;
    this._handlers    = {};                       // jutsuName → callback
    this._active      = false;
    this._activeTimer = null;
    this._SHADOW_CLONE_CLASS = ENGINE.SHADOW_CLONE_CLASS;
    this._NONE_CLASS         = ENGINE.NONE_CLASS;
    this._CONF_MIN           = ENGINE.CONF_MIN;  // minimum per-frame confidence to accept a prediction

    // Sequence jutsu support
    this._sequences     = {};     // jutsuName → { sequence: int[], timeoutMs: number }
    this._seqBuffer     = [];     // confirmed signs so far in active sequence
    this._seqLastTime   = 0;      // timestamp of last confirmed sign
    this._seqActive     = null;   // jutsuName currently in progress
    this._seqCooldownUntil = 0;   // anti-cross-seed: no NEW sequence may start before this (B6/§A)
    this._frozenAt      = 0;      // >0 while sequence-timeout clock is paused (carousel open)
    this._ready         = null;   // name of a mode:'ready' sequence awaiting its activation gesture
    this._readyAt       = 0;
    this._character     = null;   // 'naruto' | 'sasuke' | null — gates jutsu activation
    this._activeJutsu   = null;   // name of currently active jutsu, or null
  }

  onActivation(jutsuName, callback) {
    this._handlers[jutsuName] = callback;
  }

  /**
   * @param {string} jutsuName
   * @param {number[]} sequence
   * @param {number|{timeoutMs?:number, mode?:'activate'|'ready'}} [opts]
   *   mode 'activate' (default) fires onActivation immediately on completion;
   *   mode 'ready' instead raises a READY signal (getReady) so the caller can gate
   *   activation on a further gesture (Chidori right palm, Fireball mouth). A plain
   *   number is treated as timeoutMs for backward compatibility.
   */
  registerSequence(jutsuName, sequence, opts = {}) {
    const o = typeof opts === 'number' ? { timeoutMs: opts } : opts;
    this._sequences[jutsuName] = {
      sequence,
      timeoutMs: o.timeoutMs ?? ENGINE.SEQ_TIMEOUT_MS,
      mode:      o.mode ?? 'activate',
    };
  }

  /** Gate jutsu to character. null disables all jutsu (selection pending). */
  setCharacter(character) {
    this._character = character;
  }

  /**
   * Feed one frame. Holding is measured in time, not frames, so a seal takes equally long
   * on a 60 fps desktop and a 10 fps laptop. The meter is leaky: an unreadable or different
   * frame drains it at HOLD_DRAIN times the speed a matching one fills it. Brief tracking
   * flicker therefore costs a moment, while a signal that is right less than
   * HOLD_DRAIN / (1 + HOLD_DRAIN) of the time never confirms.
   */
  update(classId, confidence) {
    if (this._active) return;
    const now = performance.now();
    const gap = this._lastFrameAt ? now - this._lastFrameAt : 0;
    this._lastFrameAt = now;
    const stalled = gap > ENGINE.MAX_FRAME_GAP_MS;   // hidden tab or camera stall: not holding time
    const dt = stalled ? 0 : gap;
    if (stalled) this._clearHold();

    const enough = this._isExpected(classId) ? ENGINE.CONF_EXPECTED : this._CONF_MIN;
    const seal = classId === this._NONE_CLASS || !(confidence >= enough) ? null : classId;

    // Re-arm a counted seal once the hands have left it for a moment.
    if (this._spentClass !== null) {
      this._awayMs = seal === this._spentClass ? 0 : this._awayMs + dt;
      if (this._awayMs >= ENGINE.REARM_MS) this._spentClass = null;
      // Still holding the seal that just counted: the time limit starts when they let go.
      else if (this._awayMs === 0 && this._seqActive) this._seqLastTime = now;
    }
    const candidate = seal !== null && seal === this._spentClass ? null : seal;

    // The right seal never has to wait for a wrong one to drain away first.
    if (candidate !== this._holdClass && this._isExpected(candidate) && !this._isExpected(this._holdClass)) {
      this._clearHold();
      this._holdClass = candidate;
    }

    if (candidate !== null && candidate === this._holdClass) {
      this._heldMs += dt;
      this._holdFrames++;
    } else {
      this._heldMs -= dt * ENGINE.HOLD_DRAIN;
      if (this._heldMs <= 0) {
        this._clearHold();
        if (candidate !== null) { this._holdClass = candidate; this._holdFrames = 1; }
        // Nothing held at all clears the anti-cross-seed cooldown (§A).
        else if (seal === null && !this._seqActive) this._seqCooldownUntil = 0;
      }
    }

    this._expireSequence(now);

    if (this._heldMs >= this._holdNeeded(this._holdClass) && this._holdFrames >= ENGINE.HOLD_MIN_FRAMES) {
      const confirmed = this._holdClass;
      this._clearHold();
      this._spentClass = confirmed;
      this._awayMs = 0;
      this._checkActivation(confirmed);
    }
  }

  /** Is this the seal the player is most likely trying to make right now? */
  _isExpected(classId) {
    if (this._character !== 'sasuke') return false;
    if (this._seqActive) return classId === this._sequences[this._seqActive].sequence[this._seqBuffer.length];
    return Object.values(this._sequences).some(def => def.sequence[0] === classId);
  }

  /**
   * Hands pass through other seals on the way to the next one, and the network misreads some
   * frames. So breaking a sequence takes a deliberate hold, much longer than continuing it.
   */
  _holdNeeded(classId) {
    return this._seqActive && !this._isExpected(classId) ? ENGINE.WRONG_HOLD_MS : ENGINE.HOLD_MS;
  }

  _clearHold() {
    this._holdClass  = this._NONE_CLASS;
    this._heldMs     = 0;
    this._holdFrames = 0;
  }

  /**
   * Drop an abandoned sequence. Checked every frame: waiting for the next seal to notice
   * the timeout kept the app in SEQUENCE mode (menu locked) for as long as nobody made one.
   * The clock does not run out on someone already holding the correct next seal.
   */
  _expireSequence(now) {
    if (!this._seqActive) return;
    const def = this._sequences[this._seqActive];
    if (now - this._seqLastTime <= def.timeoutMs) return;
    if (this._holdClass === def.sequence[this._seqBuffer.length]) return;
    log.info('engine', `sequence ${this._seqActive} timed out`);
    this._seqBuffer = [];
    this._seqActive = null;
  }

  _checkActivation(classId) {
    if (!this._character) return;  // no character selected — no jutsu

    // Shadow Clone — single sign, no sequence
    if (classId === this._SHADOW_CLONE_CLASS) {
      if (this._character === 'naruto') this._activate('shadowClone');
      return;
    }

    // Sequence jutsu — Sasuke only
    if (this._character !== 'sasuke') return;

    const now = performance.now();
    this._seqLastTime = now;

    // Anti-cross-seed (§A): while cooling down, no NEW sequence may start.
    // A sequence already in progress (seqActive) is unaffected.
    const startingNew = !this._seqActive;
    if (startingNew && now < this._seqCooldownUntil) return;

    // Find matching sequence prefix (lock to active sequence once started)
    for (const [name, def] of Object.entries(this._sequences)) {
      if (this._seqActive && name !== this._seqActive) continue;
      const expected = def.sequence[this._seqBuffer.length];
      if (classId === expected) {
        this._seqBuffer.push(classId);
        this._seqActive = name;
        log.info('engine', `sequence ${name}: ${this._seqBuffer.length}/${def.sequence.length}`);

        if (this._seqBuffer.length === def.sequence.length) {
          this._seqBuffer = [];
          this._seqActive = null;
          if (def.mode === 'ready') {
            // Signal READY; the app gates final activation on a further gesture.
            this._ready   = name;
            this._readyAt = performance.now();
            log.info('engine', `READY: ${name}`);
          } else {
            this._activate(name);
          }
        }
        return;
      }
    }

    // The seal just made, seen again (hands dipped out of view for a moment): not a mistake.
    if (this._seqActive && classId === this._seqBuffer[this._seqBuffer.length - 1]) return;

    // Wrong sign mid-sequence → reset + start anti-cross-seed cooldown (§A)
    if (this._seqActive) {
      log.info('engine', 'wrong sign — sequence reset');
      this._seqBuffer = [];
      this._seqActive = null;
      this._seqCooldownUntil = now + ENGINE.SEQ_COOLDOWN_MS;
    }
  }

  _activate(jutsuName) {
    if (this._active) return;
    this._active     = true;
    this._activeJutsu = jutsuName;
    this._clearHold();
    log.info('engine', `ACTIVATE: ${jutsuName}`);
    if (this._handlers[jutsuName]) this._handlers[jutsuName]();
    // Shadow Clone persists until manual Release gesture — no auto-reset.
    // All other jutsu auto-reset after 8s as a safety net.
    if (jutsuName !== 'shadowClone') {
      this._activeTimer = setTimeout(() => { this.reset(); }, ENGINE.AUTO_RESET_MS);
    }
  }

  isActive()      { return this._active; }
  getActiveJutsu() { return this._activeJutsu; }

  /** @returns {string|null} name of a sequence that completed in mode:'ready', or null. */
  getReady() { return this._ready; }
  /** Consume the READY signal (call once the app has transitioned to the READY state). */
  clearReady() { this._ready = null; this._readyAt = 0; }

  /**
   * Pause the sequence-timeout clock (call when carousel opens — §A freeze, B6).
   * While frozen the caller must also skip engine.update() entirely.
   */
  freezeTimeout() {
    if (!this._frozenAt) this._frozenAt = performance.now();
  }

  /** Resume the clock, crediting the frozen interval so mid-sequence progress survives. */
  unfreezeTimeout() {
    if (this._frozenAt) {
      const elapsed = performance.now() - this._frozenAt;
      this._seqLastTime += elapsed;
      this._seqCooldownUntil += elapsed;
      this._frozenAt = 0;
    }
  }

  getSequenceState() {
    if (!this._seqActive) return { jutsuName: null, completed: [], pending: [] };
    const def = this._sequences[this._seqActive];
    return {
      jutsuName: this._seqActive,
      completed: this._seqBuffer.slice(),
      pending:   def.sequence.slice(this._seqBuffer.length)
    };
  }

  /** What is being held and how close it is to counting, for the HUD. */
  getHoldProgress() {
    return { classId: this._holdClass, ratio: Math.min(1, this._heldMs / this._holdNeeded(this._holdClass)) };
  }

  reset() {
    clearTimeout(this._activeTimer);
    this._active      = false;
    this._activeJutsu = null;
    this._seqBuffer   = [];
    this._seqActive   = null;
    this._seqLastTime = 0;
    this._seqCooldownUntil = 0;
    this._frozenAt    = 0;
    this._ready       = null;
    this._readyAt     = 0;
    this._clearHold();
    this._lastFrameAt = 0;
    this._spentClass  = null;
    this._awayMs      = 0;
    log.info('engine', 'reset');
  }
}
