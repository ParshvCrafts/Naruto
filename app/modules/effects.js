// effects.js — Canvas rendering (layers 1-7)
import { log } from './log.js';
import { RASENGAN, CHIDORI, FIREBALL, SHARINGAN, CHAKRA_DEFAULT, AUDIO } from './config.js';
import { normGain } from './audio-norm.js';
import { frameK } from './anim.js';
import { drawChidori, drawFire, drawPuff, drawRasengan, glow } from './fx-draw.js';
import { startLoop } from './loop-sound.js';
import { withRetry } from './retry.js';

const ONE_SHOTS = ['activation', 'clone_pop', 'kage_bunshin_no_jutsu', 'sharingan'];
const LOOPS     = ['rasengan', 'chidori', 'fireball'];   // each runs as long as its effect does

/**
 * AnchoredFX — an effect that follows a body point: grows in, tracks a smoothed anchor, and
 * shrinks away on release. The picture itself comes from `paint` (fx-draw.js). Drawn inside
 * the mirrored transform, so a raw normalized landmark lands on the mirrored hand.
 */
export class AnchoredFX {
  /** @param {object} cfg  RASENGAN | CHIDORI | FIREBALL
   *  @param {(ctx, x:number, y:number, size:number, t:number) => void} paint  t = seconds active */
  constructor(cfg, paint) {
    this._cfg = cfg;
    this._paint = paint;
    this._active = false;
    this._releasing = false;
    this._scale = cfg.SCALE_START;
    this._startedAt = 0;
    this._releaseStart = 0;
    this._ax = null; this._ay = null;   // EMA-smoothed anchor (normalized 0-1)
  }

  /** Growth steps since the previous draw (frame-rate independent, see anim.js). */
  _stepK() {
    const now = performance.now();
    const k = frameK(this._lastStep ? now - this._lastStep : NaN);
    this._lastStep = now;
    return k;
  }

  activate() {
    this._lastStep = 0;
    this._active = true;
    this._releasing = false;
    this._scale = this._cfg.SCALE_START;
    this._ax = this._ay = null;
    this._startedAt = performance.now();
    return true;
  }

  /** Seconds since activation. */
  age() { return (performance.now() - this._startedAt) / 1000; }

  release() {
    if (this._active && !this._releasing) { this._releasing = true; this._releaseStart = performance.now(); }
  }

  forceStop() { this._active = false; this._releasing = false; }
  isActive() {
    // The fade normally ends inside draw(). If nothing was drawn (no anchor yet, camera
    // lost) it must still end, or the app would wait in RELEASING forever.
    if (this._releasing && performance.now() - this._releaseStart > this._cfg.RELEASE_MS + 500) this.forceStop();
    return this._active;
  }
  isReleasing() { return this._releasing; }

  setAnchor(nx, ny) {
    const a = this._cfg.ANCHOR_EMA;
    this._ax = this._ax == null ? nx : this._ax + a * (nx - this._ax);
    this._ay = this._ay == null ? ny : this._ay + a * (ny - this._ay);
  }

  anchorPx(w, h) { return this._ax == null ? null : { x: this._ax * w, y: this._ay * h }; }

  /** Current draw size (width, px) accounting for growth + release shrink. */
  drawSize(h) {
    let shrink = 1;
    if (this._releasing) {
      const p = Math.min(1, (performance.now() - this._releaseStart) / this._cfg.RELEASE_MS);
      shrink = 1 - 0.7 * p;               // 1 → 0.3
    }
    return this._cfg.BASE_FRAC * h * this._scale * shrink;
  }

  /** Draw inside the already-mirrored ctx. Returns false when fully released. */
  draw(ctx, w, h) {
    if (!this._active || this._ax == null) return false;
    let alpha = 1;
    if (this._releasing) {
      const p = (performance.now() - this._releaseStart) / this._cfg.RELEASE_MS;
      if (p >= 1) { this.forceStop(); return false; }
      alpha = 1 - p;
    } else if (this._scale < this._cfg.SCALE_MAX) {
      this._scale = Math.min(this._cfg.SCALE_MAX, this._scale + this._cfg.SCALE_RAMP * this._stepK());
    }
    if (alpha > 0.02) this._paint(ctx, this._ax * w, this._ay * h, this.drawSize(h), this.age());
    return true;
  }
}

// Set to true to replay activation sounds when clones are dismissed.
// Set to false to release silently.
const PLAY_RELEASE_SOUND = true;

export default class Effects {
  constructor() {
    this._chakraColor    = CHAKRA_DEFAULT;
    this._particles      = [];
    this._flashOpacity   = 0;
    this._personCanvas   = null;
    this._canvas         = null;
    this._ctx            = null;
    this._chakraActive   = false;
    this._cloneStartTime = null;

    // xFrac is a fraction of (w/2) — clone body center lands at (w/2 + xFrac*(w/2)).
    // This scales correctly for any camera resolution (640p, 720p, 1080p, etc.).
    // xFrac 1.0 = body center exactly at the screen edge; >1.0 = partially off-screen.
    this._CLONE_DEFS = [
      // Pair 1 — closest to real person
      { xFrac: -0.125, y:  10, scale: 0.88, delay:  800 },
      { xFrac:  0.125, y:  10, scale: 0.88, delay: 1000 },
      // Pair 2
      { xFrac: -0.250, y:  20, scale: 0.86, delay: 1200 },
      { xFrac:  0.250, y:  20, scale: 0.86, delay: 1400 },
      // Pair 3
      { xFrac: -0.375, y:   5, scale: 0.84, delay: 1600 },
      { xFrac:  0.375, y:   5, scale: 0.84, delay: 1800 },
      // Pair 4
      { xFrac: -0.500, y: -10, scale: 0.82, delay: 2000 },
      { xFrac:  0.500, y: -10, scale: 0.82, delay: 2200 },
      // Pair 5
      { xFrac: -0.625, y:  15, scale: 0.80, delay: 2400 },
      { xFrac:  0.625, y:  15, scale: 0.80, delay: 2600 },
      // Pair 6
      { xFrac: -0.750, y:  -5, scale: 0.79, delay: 2800 },
      { xFrac:  0.750, y:  -5, scale: 0.79, delay: 2800 },
      // Pair 7
      { xFrac: -0.875, y:   0, scale: 0.78, delay: 2950 },
      { xFrac:  0.875, y:   0, scale: 0.78, delay: 2950 },
      // Pair 8 — body center ~40px from screen edge at 1280px
      { xFrac: -0.938, y:  10, scale: 0.77, delay: 3100 },
      { xFrac:  0.938, y:  10, scale: 0.77, delay: 3100 },
      // Pair 9 — body center just past edge; partial silhouette for "army beyond" effect
      { xFrac: -1.031, y:  -5, scale: 0.76, delay: 3250 },
      { xFrac:  1.031, y:  -5, scale: 0.76, delay: 3250 },
    ];

    this._activeSmokes  = [];

    this._sounds   = {};
    this._norm     = {};     // name → loudness-normalising gain (measured at decode)
    this._audioCtx = null;
    this._master   = null;   // all SFX → master gain → compressor → speakers (+ recorder tap)
    this._loops    = {};     // name → stop() of a jutsu sound that is running now
    this._cloneTimeouts = [];

    // Sequential release animation state
    this._releasePending       = false;
    this._releaseStartTime     = 0;
    this._releaseOnComplete    = null;
    this._maxDisappearDelay    = 0;

    // Jutsu effects. Raw x runs right-to-left on the mirrored canvas, so a jet pointing at
    // raw -x (angle π) leaves the mouth towards the viewer's right.
    this._rasengan = new AnchoredFX(RASENGAN, (c, x, y, size, t) => drawRasengan(c, x, y, size, t));
    this._chidori  = new AnchoredFX(CHIDORI,  (c, x, y, size, t) => drawChidori(c, x, y, size, t, { rgb: _rgb(this._chakraColor) }));
    this._fireball = new AnchoredFX(FIREBALL, (c, x, y, size, t) => drawFire(c, x, y, size, t, { angle: Math.PI, age: t }));
    this._shakeStart = 0;  // Fireball ignition shake start (ms), 0 = none

    // Sharingan procedural eyes (S18)
    this._face          = null;   // latest Holistic faceLandmarks
    this._sharinganOn   = false;  // Sasuke selected → draw eyes
    this._sharinganAt   = 0;      // activation time (scale-in)
    this._tomoeAngle    = 0;      // spinning tomoe rotation
    this._eyeC          = { r: null, l: null };  // EMA-smoothed eye centers
  }

  // ── Sharingan (procedural eyes) API (S18) ────────────────────────────────────
  setFace(faceLandmarks) { this._face = faceLandmarks || null; }
  setSharingan(on) {
    on = !!on;
    if (on && !this._sharinganOn) this._sharinganAt = performance.now();
    if (!on) this._eyeC = { r: null, l: null };  // reset smoothing when off
    this._sharinganOn = on;
  }
  isSharinganOn() { return this._sharinganOn; }

  /**
   * Whether the person cutout (selfie-segmentation mask) is needed THIS frame.
   * Only Shadow Clone composites effects BEHIND the person (clones/smoke/aura); every
   * other state shows the raw webcam (Layer 1) with orbs drawn in front, so the mask
   * is unnecessary. Gating segmentation on this (S18 perf) skips an expensive
   * per-frame ML pass in IDLE / carousel / Rasengan / Chidori / Fireball / Sharingan.
   */
  needsSegmentation() {
    return this._chakraActive || this._releasePending ||
           this._cloneStartTime !== null || this._activeSmokes.length > 0;
  }

  // ── Rasengan API ─────────────────────────────────────────────────
  rasenganActivate()          { return this._rasengan.activate(); }
  rasenganRelease()           { this._rasengan.release(); }
  rasenganForceStop()         { this._rasengan.forceStop(); }
  setRasenganAnchor(nx, ny)   { this._rasengan.setAnchor(nx, ny); }
  isRasenganActive()          { return this._rasengan.isActive(); }

  // ── Chidori API ───────────────────────────────────────
  chidoriActivate()           { return this._chidori.activate(); }
  chidoriRelease()            { this._chidori.release(); }
  chidoriForceStop()          { this._chidori.forceStop(); }
  setChidoriAnchor(nx, ny)    { this._chidori.setAnchor(nx, ny); }
  isChidoriActive()           { return this._chidori.isActive(); }

  // ── Fireball API — mouth-anchored directional flame (S17) ────────
  fireballActivate() {
    const ok = this._fireball.activate();
    if (ok) this._shakeStart = performance.now();   // ignition shake (owner decision 2026-11-08)
    return ok;
  }
  fireballRelease()           { this._fireball.release(); }
  fireballForceStop()         { this._fireball.forceStop(); }
  setFireballAnchor(nx, ny)   { this._fireball.setAnchor(nx, ny); }
  isFireballActive()          { return this._fireball.isActive(); }

  init(canvas) {
    this._canvas = canvas;
    this._ctx    = canvas.getContext('2d');
  }

  /** Prepare the sounds. Audio is optional: without it the app runs silent rather than failing. */
  async preload(assetsBase = '../assets') {
    try {
      this._audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      this._audioCtx = null;
      log.warn('effects', `audio unavailable: ${e?.message ?? e}`);
    }
    if (this._audioCtx) {
      // Master bus: a compressor keeps stacked SFX (18 clone pops) from clipping.
      const comp = this._audioCtx.createDynamicsCompressor();
      comp.threshold.value = AUDIO.COMP_THRESHOLD_DB;
      comp.ratio.value     = AUDIO.COMP_RATIO;
      this._master = this._audioCtx.createGain();
      this._master.gain.value = AUDIO.MASTER_GAIN;
      this._master.connect(comp);
      comp.connect(this._audioCtx.destination);
    }
    // One missing sound must not cost the others, or the app.
    if (this._audioCtx) await Promise.all([...ONE_SHOTS, ...LOOPS].map(async name => {
      try {
        const bytes = await withRetry(async () => {
          const res = await fetch(`${assetsBase}/sounds/${name}.mp3`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        });
        const buf = await this._audioCtx.decodeAudioData(bytes);
        this._sounds[name] = buf;
        this._norm[name] = normGain(buf.getChannelData(0), AUDIO);
      } catch (e) {
        log.warn('effects', `sound failed: ${name} (${e?.message ?? e})`);
      }
    }));
    log.info('effects', 'ready');
  }

  /** Audio graph for the recorder: { ctx, node } (node = master bus), or null without audio. */
  audioOutput() { return this._audioCtx && this._master ? { ctx: this._audioCtx, node: this._master } : null; }

  /** Sharingan activation sound (Sasuke confirmed). */
  playSharingan() { this._playSound('sharingan', AUDIO.SHARINGAN_VOL); }

  /** Resume audio after a user gesture (browser autoplay policy). Safe to call often. */
  resumeAudio() {
    if (this._audioCtx?.state === 'suspended') this._audioCtx.resume().catch(() => {});
  }

  /** Cancel scheduled clone-pop sounds (spawn or release). */
  _clearCloneTimers() {
    this._cloneTimeouts.forEach(id => clearTimeout(id));
    this._cloneTimeouts = [];
  }

  render(videoEl, segMask, { canvas, jutsuActive }) {
    if (!this._canvas) this.init(canvas);
    this._syncLoops();
    const ctx = this._ctx;
    const w = canvas.width, h = canvas.height;
    // Camera not delivering frames yet (or lost): a 0×0 canvas makes drawImage throw.
    if (!w || !h || videoEl.readyState < 2) return;
    const nowR = performance.now();
    this._k = frameK(this._lastRender ? nowR - this._lastRender : NaN);   // steps this frame
    this._lastRender = nowR;

    // Reset visual state when jutsu ends (engine reset / release complete)
    if (!jutsuActive && this._chakraActive) {
      this._clearCloneTimers();
      this._releasePending    = false;
      this._releaseOnComplete = null;
      this._chakraActive   = false;
      this._cloneStartTime = null;
      this._activeSmokes   = [];
      this._particles      = [];
    }

    ctx.clearRect(0, 0, w, h);

    // Mirror all layers so the canvas shows selfie orientation.
    // MediaPipe receives the raw video DOM element — CSS/canvas transforms
    // are invisible to it. Landmark coords and detection logic are unaffected.
    ctx.save();
    // Fireball ignition shake: whole frame jitters, zoomed just enough to hide the edges.
    const shake = this._shakeStart ? shakeAt(performance.now() - this._shakeStart, FIREBALL, h / 720, Math.random, w, h) : null;
    if (shake) {
      ctx.translate(w / 2 + shake.x, h / 2 + shake.y);
      ctx.scale(shake.k, shake.k);
      ctx.translate(-w / 2, -h / 2);
    } else {
      this._shakeStart = 0;
    }
    ctx.translate(w, 0);
    ctx.scale(-1, 1);

    // Layer 1: raw webcam frame
    ctx.drawImage(videoEl, 0, 0, w, h);

    // Extract person once per frame (reused by _drawClones and layer 6)
    const person = segMask ? this._extractPerson(videoEl, segMask, w, h) : null;

    // Layers 2-3: clones + smoke (pass pre-extracted person)
    this._drawClones(person, w, h);
    if (this._releasePending) this._checkReleaseComplete();

    // Layer 4: chakra aura
    if (this._chakraActive) this._drawAura(segMask, w, h);

    // Layer 5: particles
    this._updateParticles(ctx, w, h);

    // Layer 6: main person on top
    if (person) ctx.drawImage(person, 0, 0);

    // Layer 6.5: jutsu orb at the right palm — drawn in front of the person
    if (this._rasengan.isActive()) this._rasengan.draw(ctx, w, h);
    if (this._chidori.isActive())  this._chidori.draw(ctx, w, h);
    if (this._fireball.isActive()) { this._drawBurst(ctx, w, h); this._fireball.draw(ctx, w, h); }

    // Sharingan eyes — on top of the person's face, follows head via landmarks.
    if (SHARINGAN.ENABLED && this._sharinganOn && this._face) this._drawSharingan(ctx, w, h);

    // Screen flash (activation)
    if (this._flashOpacity > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this._flashOpacity})`;
      ctx.fillRect(0, 0, w, h);
      this._flashOpacity = Math.max(0, this._flashOpacity - 0.05 * this._k);
    }

    ctx.restore();  // remove mirror transform
  }

  triggerClones() {
    // Cancel stale clone_pop timeouts from previous trigger
    this._cloneTimeouts.forEach(id => clearTimeout(id));
    this._cloneTimeouts = [];
    // Abort any in-flight release animation
    this._releasePending    = false;
    this._releaseOnComplete = null;

    // Reset per-clone state so smokes spawn fresh on re-trigger
    this._CLONE_DEFS.forEach(def => { def._smokeDone = false; def._notYetSpawned = false; });
    this._activeSmokes   = [];
    this._cloneStartTime = performance.now();
    this._flashOpacity   = 0.8;
    this._chakraActive   = true;
    this._playSound('activation', 0.8);
    this._playSound('kage_bunshin_no_jutsu', 0.9, this._sounds.activation?.duration);
    this._CLONE_DEFS.forEach(def => {
      const id = setTimeout(() => this._playSound('clone_pop', 0.3), def.delay);
      this._cloneTimeouts.push(id);
    });
    console.log('[effects] clones triggered');
  }

  /**
   * Begin sequential clone disappearance in reverse spawn order.
   * Clones with the highest spawn delay (last to appear) vanish first.
   * Calls onComplete() after all clones have faded (~2450ms).
   * @param {function} onComplete  Called when animation ends — caller should call engine.reset() here
   */
  /** @returns {boolean} true if a release animation started; false if nothing to release. */
  triggerRelease(onComplete) {
    if (!this._chakraActive || this._releasePending) return false;  // nothing to release, or already releasing

    // Cancel pending clone-pop sounds from initial spawn
    this._cloneTimeouts.forEach(id => clearTimeout(id));
    this._cloneTimeouts = [];

    const maxDelay = Math.max(...this._CLONE_DEFS.map(d => d.delay));
    const minDelay = Math.min(...this._CLONE_DEFS.map(d => d.delay));
    const elapsedAtRelease = this._cloneStartTime ? performance.now() - this._cloneStartTime : 0;
    this._CLONE_DEFS.forEach(def => {
      def._disappearDelay   = maxDelay - def.delay;   // 0 = vanish immediately
      def._releaseSmokeDone = false;
      def._notYetSpawned    = def.delay > elapsedAtRelease;  // skip clones not yet visible
    });
    this._maxDisappearDelay  = maxDelay - minDelay;   // = 2250
    this._releaseStartTime   = performance.now();
    this._releasePending     = true;
    this._releaseOnComplete  = onComplete;
    if (PLAY_RELEASE_SOUND) {
      // Play clone_pop for each visible clone at the moment it starts disappearing.
      // This reuses _cloneTimeouts so they can be cancelled on re-trigger.
      this._CLONE_DEFS.forEach(def => {
        if (!def._notYetSpawned) {
          const id = setTimeout(() => this._playSound('clone_pop', 0.4), def._disappearDelay);
          this._cloneTimeouts.push(id);
        }
      });
    }
    console.log('[effects] release triggered — clones fading in reverse order');
    return true;
  }

  _checkReleaseComplete() {
    const releaseElapsed = performance.now() - this._releaseStartTime;
    if (releaseElapsed < this._maxDisappearDelay + 200) return;

    // All clones faded — clean up and notify caller
    this._releasePending   = false;
    this._chakraActive     = false;
    this._cloneStartTime   = null;
    this._activeSmokes     = [];
    this._particles        = [];
    if (this._releaseOnComplete) {
      this._releaseOnComplete();
      this._releaseOnComplete = null;
    }
    console.log('[effects] release animation complete');
  }

  /** Cancel any in-flight release animation without calling onComplete. */
  abortRelease() {
    this._clearCloneTimers();
    this._releasePending    = false;
    this._releaseOnComplete = null;
  }

  _extractPerson(videoEl, segMask, w, h) {
    // NOTE on coordinate space: _personCanvas is drawn in raw (unmirrored) space.
    // In render(), ctx.drawImage(person, 0, 0) is called inside the ctx.save()/scale(-1,1) block,
    // which mirrors it a second time — resulting in a correctly-mirrored person layer.
    // If you ever add a mirror transform to pctx here, the person layer in render() will break.
    if (!this._personCanvas) {
      this._personCanvas = document.createElement('canvas');
    }
    // Resizing a canvas reallocates its backing store — only do it when the size changes.
    if (this._personCanvas.width !== w || this._personCanvas.height !== h) {
      this._personCanvas.width  = w;
      this._personCanvas.height = h;
    }
    const pctx = this._personCanvas.getContext('2d');
    pctx.clearRect(0, 0, w, h);
    pctx.drawImage(segMask, 0, 0, w, h);
    pctx.globalCompositeOperation = 'source-in';
    pctx.drawImage(videoEl, 0, 0, w, h);
    pctx.globalCompositeOperation = 'source-over';
    return this._personCanvas;
  }

  _drawClones(person, w, h) {
    if (!this._cloneStartTime) return;
    const now     = performance.now();
    const elapsed = now - this._cloneStartTime;
    const ctx     = this._ctx;
    const S       = h / 720;              // vertical px offsets authored at 720p
    const smokeDX = 40 * S;               // smoke L/R offset from clone center

    const releaseElapsed = this._releasePending ? now - this._releaseStartTime : -1;

    this._CLONE_DEFS.forEach(def => {
      if (elapsed < def.delay) return;

      const cx = w / 2 + def.xFrac * (w / 2);  // screen x of this clone's body center
      const cy = h / 2 + def.y * S;            // body center y (def.y scaled)

      const fadeElapsed = elapsed - def.delay;
      let   opacity     = Math.min(1, fadeElapsed / 300);   // 300ms fade-in per clone

      if (this._releasePending) {
        if (def._notYetSpawned) return;   // skip clones that hadn't appeared when release triggered
        // Fade out in reverse order: each clone starts fading at its _disappearDelay
        const fadeOutElapsed = releaseElapsed - def._disappearDelay;
        const fadeOut        = Math.max(0, Math.min(1, fadeOutElapsed / 200));
        opacity              = opacity * (1 - fadeOut);

        // Spawn dismissal smoke once when this clone's fade-out begins
        if (!def._releaseSmokeDone && releaseElapsed >= def._disappearDelay) {
          def._releaseSmokeDone = true;
          this._spawnSmoke(cx - smokeDX, cy, def.scale, now);
          this._spawnSmoke(cx + smokeDX, cy, def.scale, now);
        }
      } else {
        // Normal spawn: spawn smoke once when clone first appears
        if (!def._smokeDone) {
          def._smokeDone = true;
          this._spawnSmoke(cx - smokeDX, cy, def.scale, now);
          this._spawnSmoke(cx + smokeDX, cy, def.scale, now);
        }
      }

      if (opacity <= 0 || !person) return;
      ctx.save();
      ctx.globalAlpha = opacity * 0.85;
      ctx.translate(cx, cy);
      ctx.scale(def.scale, def.scale);
      ctx.drawImage(person, -w / 2, -h / 2);
      ctx.restore();
    });

    this._drawSmokes(now, w, h);
  }

  _spawnSmoke(x, y, scale, now) {
    this._activeSmokes.push({ x, y, scale, seed: Math.floor(Math.random() * 1e6), startTime: now });
  }

  _drawSmokes(now, w, h) {
    const LIFE_MS = 700, SIZE = 230;       // px at 720p
    const S = h / 720;
    this._activeSmokes = this._activeSmokes.filter(smoke => {
      const u = (now - smoke.startTime) / LIFE_MS;
      if (u >= 1) return false;
      drawPuff(this._ctx, smoke.x, smoke.y, SIZE * smoke.scale * S, u, smoke.seed);
      return true;
    });
  }

  /** Ignition: a quick warm flash from the mouth outwards. */
  _drawBurst(ctx, w, h) {
    const p = this._fireball.age() * 1000 / FIREBALL.BURST_MS;
    const a = this._fireball.anchorPx(w, h);
    if (!a || p >= 1) return;
    const env = p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85;   // quick attack, slow fade
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    glow(ctx, a.x, a.y, w * (0.25 + 0.6 * p), '255,150,60', FIREBALL.BURST_ALPHA * env);
    ctx.restore();
  }

  // ── Sharingan procedural eyes (S18) ──────────────────────────────────────────
  // Eye-contour landmark sets (MediaPipe FaceMesh 468). Center/size approximated
  // from corners + lids since Holistic exposes no iris refinement by default.
  _drawSharingan(ctx, w, h) {
    const f = this._face;
    // [outerCorner, innerCorner, upperLid, lowerLid]
    const R_EYE = [33, 133, 159, 145];
    const L_EYE = [362, 263, 386, 374];
    if (f.length <= 386) return;

    const scaleIn = Math.min(1, (performance.now() - this._sharinganAt) / SHARINGAN.SCALE_IN_MS);
    this._tomoeAngle += SHARINGAN.SPIN * (this._k ?? 1);

    for (const [key, idx] of [['r', R_EYE], ['l', L_EYE]]) {
      const [c1, c2, up, lo] = idx.map(i => f[i]);
      if (!c1 || !c2 || !up || !lo) continue;
      const cx = (c1.x + c2.x) / 2, cy = (c1.y + c2.y) / 2;
      const eyeW = Math.hypot(c1.x - c2.x, c1.y - c2.y);
      const eyeH = Math.hypot(up.x - lo.x, up.y - lo.y);
      if (eyeW <= 0 || eyeH / eyeW < SHARINGAN.BLINK_RATIO) continue;  // blinking → skip

      // EMA-smooth the center (normalized space) to kill landmark jitter.
      const prev = this._eyeC[key];
      const sx = prev ? prev.x + SHARINGAN.EMA * (cx - prev.x) : cx;
      const sy = prev ? prev.y + SHARINGAN.EMA * (cy - prev.y) : cy;
      this._eyeC[key] = { x: sx, y: sy };

      const px = sx * w, py = sy * h;
      const irisR = SHARINGAN.IRIS_FRAC * (eyeW * 0.5) * w * scaleIn;
      const rx = eyeW * 0.5 * w, ry = Math.max(eyeH * 0.5 * h, irisR * 0.35);
      if (irisR < 1) continue;

      ctx.save();
      ctx.globalAlpha = SHARINGAN.ALPHA;
      // Clip to the eye opening so the iris stays within the lids (blink-natural).
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();

      // Iris disc (red radial gradient)
      const grad = ctx.createRadialGradient(px, py, irisR * 0.2, px, py, irisR);
      grad.addColorStop(0, '#e0402e');
      grad.addColorStop(0.7, SHARINGAN.IRIS_COLOR);
      grad.addColorStop(1, SHARINGAN.RING_COLOR);
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(px, py, irisR, 0, Math.PI * 2); ctx.fill();

      // Pupil (small, so the tomoe read as separate commas around it)
      ctx.fillStyle = '#0a0a0a';
      ctx.beginPath(); ctx.arc(px, py, irisR * 0.2, 0, Math.PI * 2); ctx.fill();

      // Spinning tomoe (3, evenly spaced, orbiting well outside the pupil)
      ctx.fillStyle = '#0a0a0a';
      for (let i = 0; i < 3; i++) {
        const a = this._tomoeAngle + i * (Math.PI * 2 / 3);
        const ox = px + Math.cos(a) * irisR * 0.6;
        const oy = py + Math.sin(a) * irisR * 0.6;
        _tomoe(ctx, ox, oy, irisR * 0.14, a + Math.PI / 2);
      }

      // Dark outer ring at the iris edge — clipped, so it never bleeds onto skin.
      ctx.strokeStyle = SHARINGAN.RING_COLOR;
      ctx.lineWidth = Math.max(1, irisR * 0.09);
      ctx.beginPath(); ctx.arc(px, py, irisR * 0.97, 0, Math.PI * 2); ctx.stroke();

      ctx.restore();
    }
  }

  _drawAura(segMask, w, h) {
    if (!segMask) return;
    const ctx = this._ctx;
    const S   = h / 720;
    ctx.save();
    ctx.shadowColor = this._chakraColor;
    ctx.shadowBlur  = (20 + 8 * Math.sin(performance.now() / 200)) * S;  // pulsing glow
    ctx.globalAlpha = 0.6;
    ctx.drawImage(segMask, 0, 0, w, h);
    ctx.restore();
  }

  burstParticles(cx, cy) {
    const S = (this._canvas?.height ?? 720) / 720;   // scale burst to resolution
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const speed = (2 + Math.random() * 3) * S;
      this._particles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 0.1 * S,
        life: 1.0,
        radius: (4 + Math.random() * 4) * S
      });
    }
  }

  _updateParticles(ctx, w, h) {
    const S = h / 720;
    this._particles = this._particles.filter(p => {
      const k = this._k ?? 1;
      p.x  += p.vx * k;
      p.y  += p.vy * k;
      p.vy += p.gravity * k;   // gravity
      p.life -= 0.025 * k;
      if (p.life <= 0) return false;
      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.fillStyle   = this._chakraColor;
      ctx.shadowColor = this._chakraColor;
      ctx.shadowBlur  = 8 * S;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return true;
    });
  }

  _playSound(name, volume = 1.0, delay = 0) {
    const buf = this._sounds[name];
    if (!buf || !this._audioCtx) return;
    this.resumeAudio();
    const src  = this._audioCtx.createBufferSource();
    const gain = this._audioCtx.createGain();
    gain.gain.value = volume * (this._norm[name] ?? 1);
    src.buffer = buf;
    src.connect(gain);
    gain.connect(this._master ?? this._audioCtx.destination);
    src.start(this._audioCtx.currentTime + delay);
  }

  /**
   * Match the running sounds to the running effects. Called every frame, so no path can leave one
   * on. If frames stop coming (hidden tab, lost camera), a timer silences them until they resume.
   */
  _syncLoops() {
    clearTimeout(this._loopWatch);
    this._loopWatch = setTimeout(() => this._stopLoops(), 700);
    for (const name of LOOPS) {
      const fx = this[`_${name}`], on = fx.isActive() && !fx.isReleasing();
      if (on && !this._loops[name] && this._sounds[name] && this._audioCtx) {
        this.resumeAudio();
        this._loops[name] = startLoop(this._audioCtx, this._master, this._sounds[name], AUDIO.JUTSU_VOL * this._norm[name]);
      } else if (!on && this._loops[name]) {
        this._loops[name]();
        delete this._loops[name];
      }
    }
  }

  _stopLoops() {
    for (const stop of Object.values(this._loops)) stop();
    this._loops = {};
  }

  setChakraColor(hex) { this._chakraColor = hex; }
}

/**
 * Screen-shake offset at `t` ms after ignition: uniform ±SHAKE_PX·S on each axis, decaying
 * linearly to 0 over SHAKE_MS, plus the zoom `k` that keeps the frame edges covered.
 * @returns {{x:number, y:number, k:number}|null} null when no shake applies
 */
export function shakeAt(t, cfg, S = 1, rng = Math.random, w = 1280, h = 720) {
  if (!cfg.SHAKE || t < 0 || t >= cfg.SHAKE_MS) return null;
  const amp = cfg.SHAKE_PX * S * (1 - t / cfg.SHAKE_MS);
  const k = 1 + (2 * cfg.SHAKE_PX * S) / Math.min(w, h);
  return { x: (rng() * 2 - 1) * amp, y: (rng() * 2 - 1) * amp, k };
}

/** '#RRGGBB' → 'r,g,b'. */
function _rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${n >> 16},${(n >> 8) & 255},${n & 255}`;
}

// A single Sharingan tomoe (comma): round head + curved tapering tail.
// Drawn at (cx,cy), head radius r, rotated by `rot`. Uses current fillStyle.
function _tomoe(ctx, cx, cy, r, rot) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);                 // head
  ctx.fill();
  ctx.beginPath();                                   // tail curling off the head
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 2.6, r * 0.1, r * 0.15, r * 2.2);
  ctx.quadraticCurveTo(r * 0.5, r * 0.4, 0, r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
