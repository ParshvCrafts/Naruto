// app.js — wires the page, the camera, hand tracking and the jutsu together, and runs every frame.
// CDN globals: Holistic, SelfieSegmentation, tf

import Detector      from './modules/detector.js';
import JutsuEngine   from './modules/jutsu-engine.js';
import Effects       from './modules/effects.js';
import Hud           from './modules/hud.js';
import ClipHud       from './modules/clip-hud.js';
import StandIn       from './modules/stand-in.js';
import { SEALS, JUTSU, Coach, SteadySeal, guideView } from './modules/guide.js';
import Recorder          from './modules/recorder.js';
import SignRefinement    from './modules/sign-refinement.js';
import GestureClassifier, { mouthAspectRatio } from './modules/gesture-classifier.js';
import CharacterSelect   from './modules/character-select.js';
import { isReleaseSign, SpeechListener } from './modules/release-detector.js';
import { CHAKRA, RELEASE, SEQUENCES, RASENGAN, CHIDORI, MOUTH, PERF, CAMERA, SHARINGAN, ENGINE, DEMO, cameraDims } from './modules/config.js';
import { log } from './modules/log.js';
import AppState, { Mode } from './modules/app-state.js';
import DebugInput, { SEAL_KEYMAP } from './modules/debug-input.js';
import PalmReleaseTracker from './modules/palm-release.js';
import HoldTimer from './modules/hold-timer.js';
import CameraLoop from './modules/camera-loop.js';
import StatusOverlay from './modules/status-overlay.js';
import { FrameWatchdog, FpsFallback, describeCameraError } from './modules/camera-health.js';
import { watchGraphics, noTrackerPopups, GRAPHICS_OFF } from './modules/graphics.js';

const video       = document.getElementById('video');
const canvas      = document.getElementById('canvas');
const canvasWrap  = document.querySelector('.canvas-wrap');
const overlay     = new StatusOverlay(document.getElementById('status-overlay'));

// Match the letterbox wrapper's aspect ratio to the REAL camera aspect (S12/§E),
// so canvas px ↔ CSS px is a pure uniform scale — no object-fit crop or stretch.
let _lastAspect = 0;
function updateAspect(vw, vh) {
  if (!vw || !vh) return;
  const ar = vw / vh;
  if (Math.abs(ar - _lastAspect) < 1e-4) return;
  _lastAspect = ar;
  canvasWrap?.style.setProperty('--ar', String(ar));
  document.documentElement.style.setProperty('--cam', String(ar));   // tall windows put the guide under the picture
}
video.addEventListener('loadedmetadata', () => updateAspect(video.videoWidth, video.videoHeight));

const detector = new Detector();
const engine   = new JutsuEngine();
const fx       = new Effects();
const recorder       = new Recorder();
const refinement     = new SignRefinement();
const gc             = new GestureClassifier();
const cs             = new CharacterSelect();
const speechListener = new SpeechListener();
const state          = new AppState();   // central mode gate (B6/B14)
const debug          = new DebugInput(); // keyboard-simulated detector inputs (§G)
const coach          = new Coach();
const steady         = new SteadySeal();
const clip           = new ClipHud();
let selectedCharacter = null;
let standIn = null;          // the drawn figure, when playing without a camera

// localStorage throws in some locked-down/private browsers; preferences are optional.
const store = {
  get(k)    { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

// B1: voice-triggered release is a FUTURE feature, not wired by default. The
// SpeechListener class stays, but only starts when the page URL has ?speech=1.
const SPEECH_ENABLED = (() => {
  try { return new URLSearchParams(window.location.search).get('speech') === '1'; }
  catch { return false; }
})();

/** Resolves once the CDN scripts in index.html have run or failed. */
const scriptsDone = new Promise(done => {
  if (document.readyState === 'complete') done();
  else document.addEventListener('DOMContentLoaded', done, { once: true });
});

async function init() {
  window.__narutoBooted = true;   // read by the boot guard in index.html

  /** Play one key: from the keyboard, or from a click on the guide. */
  function pressKey(key) {
    if (Object.prototype.hasOwnProperty.call(SEAL_KEYMAP, key)) { debug.injectSign(SEAL_KEYMAP[key]); byKeys = true; }
    if (key === 'k') { debug.injectSign(ENGINE.SHADOW_CLONE_CLASS); byKeys = true; }
    if (key === 'g') { debug.pulseReleaseSign(); byKeys = true; }
    if (key === 'p') debug.toggleRightPalm();
    if (key === 'm') debug.toggleMouthOpen();
    if (key === 'r') releaseActiveJutsu();
  }
  const hud = new Hud({
    // A click only opens the palm or mouth: the second half of a double click must not close it again.
    onKey: key => { if (!(key === 'p' && debug.isRightPalmSim()) && !(key === 'm' && debug.isMouthOpenSim())) pressKey(key); },
    onEnd: () => pressKey('r'),
    onPick: id => { coach.pick(id); showGuide(); },
  });

  let byKeys = false;        // the last seal came from the keyboard, so name the keys
  let cameraOn = false;      // the camera has started at least once
  let tracking = false;      // the first frame has been through hand tracking
  let lastHandAt = -Infinity;
  let letterbox = false;

  /** Show the next thing to do, on the page and in a running recording. */
  function showGuide(classId = ENGINE.NONE_CLASS, confidence = 0, now = performance.now()) {
    const hold = engine.getHoldProgress();
    const seq = engine.getSequenceState();
    const view = guideView({
      mode: state.mode, who: selectedCharacter, hold, letterbox,
      coach: coach.update({ who: selectedCharacter, mode: state.mode, seqName: seq.jutsuName, hold, now }),
      done: seq.completed.length,
      seen: steady.step(confidence >= ENGINE.CONF_MIN ? classId : ENGINE.NONE_CLASS),
      hands: now - lastHandAt < 1500,
      keys: !!standIn || byKeys,
      waiting: !tracking && (cameraOn ? 'loading' : 'camera'),
    });
    const menu = cs.view(now);
    hud.update(view, now);
    hud.menu(menu);
    if (recorder.isRecording) clip.set(view, menu, now);
    
  }

  /** Gate the engine to the character and apply its colour (D-03). */
  function applyCharacter(char) {
    selectedCharacter = char;
    engine.setCharacter(char);
    fx.setChakraColor(CHAKRA[char] ?? CHAKRA.naruto);
    hud.setNinja(char);
    standIn?.setNinja(char);
  }
  applyCharacter(cs.getSelectedCharacter());   // the character saved on an earlier visit, or none

  // Browsers keep audio suspended until a user gesture; resume on the first key/click.
  const resumeAudio = () => fx.resumeAudio();
  document.addEventListener('keydown', resumeAudio);
  document.addEventListener('pointerdown', resumeAudio);

  // Register jutsu activation handlers
  engine.onActivation('shadowClone', () => {
    fx.resumeAudio();  // best-effort; only succeeds if user has interacted first
    fx.triggerClones();
    fx.burstParticles(canvas.width / 2, canvas.height * 0.6);
    state.activateShadowClone();
    // B1: voice release is a future feature (gated behind ?speech=1) — do not auto-start here.
    if (SPEECH_ENABLED) speechListener.start();
    log.info('app', 'Shadow Clone active — hold release sign to dismiss');
  });

  // Fireball — Serpent→Ram→Monkey→Boar→Horse→Tiger → READY (mouth open breathes it). S17.
  // Ready-mode like Chidori; B4 placeholder (triggerClones) removed.
  engine.registerSequence('fireball', SEQUENCES.fireball, { mode: 'ready' });

  // Chidori — Ox→Hare→Monkey → READY (right open palm activates). Sasuke-only (engine-gated).
  engine.registerSequence('chidori', SEQUENCES.chidori, { mode: 'ready' });

  // Selfie segmentation — runs independently from Holistic for cleaner API
  let segmentation = null;
  let latestMask = null;
  let segPending = false;
  let segRetryAt = 0;      // after a failure, wait before trying again (doubles each time)
  let segFailures = 0;
  // How long each gesture has been held (time-based: same feel at any frame rate)
  const releaseHold   = new HoldTimer(RELEASE.HOLD_MS);        // release sign → dismiss clones
  const armHold       = new HoldTimer(RASENGAN.ARM_HOLD_MS);   // left release sign → arm Rasengan
  const rasenganOpen  = new HoldTimer(RASENGAN.PALM_OPEN_MS);  // right palm while ARMED → activate
  const chidoriOpen   = new HoldTimer(CHIDORI.PALM_OPEN_MS);   // right palm while READY → activate
  const fireballOpen  = new HoldTimer(MOUTH.OPEN_MS);          // mouth open while READY → activate
  const fireballClose = new HoldTimer(MOUTH.CLOSE_MS);         // mouth closed while active → release
  const rasenganRelease = new PalmReleaseTracker(RASENGAN);    // closed palm / hand lost → release
  const chidoriRelease  = new PalmReleaseTracker(CHIDORI);
  let rightHandSeenThisJutsu = false;  // a real right hand was tracked since activation
  let fireballStartedAt   = 0;  // activation timestamp (for the MAX_MS breath cap)

  // B7: single release path for ANY active jutsu — always the reverse-fade animation
  // (never the hard-cut abortRelease). Used by both the release-sign hold and the 'r' key.
  function releaseActiveJutsu() {
    if (state.is(Mode.RELEASING)) return;
    // Rasengan/Chidori are engine-independent — release their effect (shrink+fade).
    if (fx.isRasenganActive()) {
      state.beginRelease();
      fx.rasenganRelease();
      log.info('app', 'rasengan released');
      return;
    }
    if (fx.isChidoriActive()) {
      state.beginRelease();
      fx.chidoriRelease();
      log.info('app', 'chidori released');
      return;
    }
    if (fx.isFireballActive()) {
      state.beginRelease();
      fx.fireballRelease();
      log.info('app', 'fireball released');
      return;
    }
    if (!engine.isActive()) return;
    if (SPEECH_ENABLED) speechListener.stop();
    state.beginRelease();
    const done = () => {
      engine.reset();
      log.info('app', 'jutsu released (fade complete)');
    };
    // triggerRelease returns false when there is no clone animation to fade —
    // in that case reset immediately so the engine never stays wedged active.
    if (!fx.triggerRelease(done)) done();
  }

  // FPS tracking
  let _lastFrameTs = 0;
  const watchdog = new FrameWatchdog(CAMERA.LOST_MS);
  let fpsFallback = null;       // set per camera start (only when running above 720p)
  let fallbackPending = false;  // fps too low → switch at the next IDLE frame
  let sendErrors = 0;           // consecutive Holistic failures
  let _fpsAvg = 0;   // EMA-smoothed fps (the instantaneous 1000/dt jumps every frame)
  let _fps = 0;      // rounded value for the debug strip and the 720p fallback
  let jutsuWasOn = false;

  // Per-frame pipeline
  function onResults(results) {
    const _now = performance.now();
    watchdog.frame(_now);
    if (['loading', 'camera-lost', 'tracking', 'graphics'].includes(overlay.current)) overlay.hide();
    if (!tracking) firstFrame();
    const _dt = _now - _lastFrameTs;
    // A long gap (tab hidden, camera stall) is not a frame-rate sample: skip it.
    if (_lastFrameTs > 0 && _dt > 0 && _dt < 1000) {
      const inst = 1000 / _dt;
      _fpsAvg = _fpsAvg ? _fpsAvg + PERF.FPS_EMA * (inst - _fpsAvg) : inst;
      _fps = Math.round(_fpsAvg);
    }
    // 1080p too slow on this machine → drop to 720p, but only at a calm moment (IDLE),
    // never mid-jutsu (a camera restart freezes the picture for ~1 s).
    if (fpsFallback?.step(_now, _fps)) fallbackPending = true;
    if (fallbackPending && state.is(Mode.IDLE)) {
      fallbackPending = false;
      setTimeout(() => fallbackTo720(), 0);   // not from inside Holistic's own callback
    }
    _lastFrameTs = _now;
    const vw = video.videoWidth, vh = video.videoHeight;
    if (canvas.width !== vw || canvas.height !== vh) {
      canvas.width = vw; canvas.height = vh;
      updateAspect(vw, vh);   // keep letterbox aspect locked to actual backing store
    }
    // Fire-and-forget selfie segmentation (1-frame lag acceptable).
    // S18 perf: only run it when the person cutout is actually needed (Shadow Clone
    // composites effects behind the person). Otherwise Layer 1 (raw webcam) already
    // shows the person and orbs draw in front — so skip the expensive per-frame pass.
    // B11: guard against send() rejection so a segmentation failure doesn't wedge
    // segPending=true forever (which would freeze the person cutout silently).
    if (standIn) {
      latestMask = fx.needsSegmentation() ? standIn.mask : null;
    } else if (fx.needsSegmentation()) {
      if (segmentation && graphics?.alive() && !segPending && _now >= segRetryAt) {
        segPending = true;
        Promise.resolve(segmentation.send({ image: video })).catch(err => {
          segPending = false;
          segRetryAt = performance.now() + Math.min(30000, 1000 * 2 ** segFailures++);  // no cutout meanwhile
          log.error('seg', `selfie segmentation failed: ${err?.message ?? err}`);
        });
      }
    } else {
      latestMask = null;  // no cutout needed → raw webcam shows through, no stale mask
    }

    // ── Gesture classification (runs every frame, independent of MLP) ──────────────
    const gesture = gc.detect(results.rightHandLandmarks, results.leftHandLandmarks);

    if (results.rightHandLandmarks || results.leftHandLandmarks) lastHandAt = _now;

    // Release sign — real detector OR keyboard sim ('g'). Computed once/frame so the
    // debug pulse decrements exactly once (used by both the seal bypass and release check).
    const releaseSignActive =
      isReleaseSign(results.leftHandLandmarks, results.rightHandLandmarks) || debug.consumeReleaseSign();

    // ── Carousel gating (B6): only feed the carousel when it may open, or while
    //    it is already open. Blocks opening mid-sequence / mid-jutsu. ─────────────
    //    The menu shows a mirrored picture, so its left is the camera's right.
    if (state.canOpenCarousel() || cs.isActive()) cs.update({ ...gesture, leftHandX: 1 - gesture.leftHandX });

    // Sync carousel open/close edges → state + freeze/unfreeze the engine's
    // sequence-timeout clock so partial sequences survive the carousel (B6/§A).
    const csActive = cs.isActive();
    if (csActive && !state.isCarouselOpen() && state.canOpenCarousel()) {
      state.openCarousel();
      engine.freezeTimeout();
      debug.clear();   // a seal injected just before opening must not fire after closing
    } else if (!csActive && state.isCarouselOpen()) {
      state.closeCarousel();
      engine.unfreezeTimeout();
    }

    // ── Character sync (engine + theme) ───────────────────────────────────────────
    const newChar = cs.getSelectedCharacter();
    if (newChar !== selectedCharacter) {
      applyCharacter(newChar);
      if (newChar === 'sasuke' && SHARINGAN.ENABLED) fx.playSharingan();   // eyes ignite (S18)
    }

    // ── MLP detection + engine update — gated by state (B14) ──────────────────────
    // Seal signs only feed the engine in IDLE/SEQUENCE (canRunEngine). While the
    // carousel is open the engine is FROZEN (not fed 13,0 — that was B6). While a
    // jutsu/READY state is active, seals are ignored at the call site.
    let classId = 13, confidence = 0;
    if (state.canRunEngine()) {
      const inject = debug.consumeSignOverride();  // keyboard seal injection (§G)
      if (inject) {
        // Debug-injected seal goes through the SAME engine path as a real prediction.
        ({ classId, confidence } = inject);
      } else if (releaseSignActive) {
        // Release sign priority: bypass MLP entirely to prevent mis-classification as Tiger.
        // isReleaseSign = left index+middle up, ring+pinky curled — geometrically identical to half-Tiger.
        classId = 14;
        confidence = 1.0;
      } else {
        const aspect = vw / vh;
        const p = detector.predict(results.rightHandLandmarks, results.leftHandLandmarks, aspect);
        ({ classId, confidence } = refinement.refine(p.classId, p.confidence,
          results.rightHandLandmarks, results.leftHandLandmarks, p.probabilities, aspect));
        if (classId !== ENGINE.NONE_CLASS && confidence >= ENGINE.CONF_MIN) byKeys = false;   // real hands are playing
      }
      engine.update(classId, confidence);

      // A mode:'ready' sequence completed → transition to its READY state (S16).
      const ready = engine.getReady();
      const seq = engine.getSequenceState();
      if (ready === 'chidori') {
        state.chidoriReady();
        engine.clearReady();
        log.info('app', 'CHIDORI READY — open right palm');
      } else if (ready === 'fireball') {
        state.fireballReady();
        engine.clearReady();
        log.info('app', 'FIREBALL READY — open mouth to breathe fire');
      } else if (seq.jutsuName && state.is(Mode.IDLE)) {
        state.enterSequence(seq.jutsuName);
      } else if (!seq.jutsuName && state.is(Mode.SEQUENCE)) {
        state.exitSequence();
      }
    }

    // ── Shadow Clone Release check ─────────────────────────────────────────────────
    // Triggered only when Shadow Clone is the active jutsu.
    // Requires release sign held for RELEASE.HOLD_MS.
    // No voice required — sign hold is sufficient to prevent accidental dismissal.
    if (engine.getActiveJutsu() === 'shadowClone') {
      if (releaseHold.step(releaseSignActive, _now)) releaseActiveJutsu();  // same fade as the 'r' key (B7)
    } else {
      releaseHold.reset();
      // Clean up speech listener if jutsu ended by other means
      if (!engine.isActive() && SPEECH_ENABLED && speechListener.isSupported) {
        speechListener.stop();
      }
    }

    // ── Rasengan flow (Naruto, S15) — engine-independent ──────────────────────────
    // Right open palm = real detector OR the 'p' debug toggle (same downstream path).
    const rightPalmOpen = gesture.isRightOpenPalm || debug.isRightPalmSim();
    // Keyboard-only users have no tracked hand: if 'p' has been used and no real right
    // hand was seen during this jutsu, toggling 'p' off counts as a present, closed palm
    // (quick release) instead of a lost hand. Once a real hand is seen, real tracking
    // rules apply, so a camera user's dropout is still tolerated.
    if (gesture.rightHandPresent) rightHandSeenThisJutsu = true;
    const rightPresent = gesture.rightHandPresent ||
      (debug.isRightPalmSimUsed() && !rightHandSeenThisJutsu);

    // Arm: IDLE + Naruto + left release sign held (no clone active). State machine
    // guarantees carousel/sequence/jutsu modes can't arm (armRasengan only from IDLE).
    const arming = state.is(Mode.IDLE) && selectedCharacter === 'naruto' &&
      releaseSignActive && engine.getActiveJutsu() !== 'shadowClone';
    if (armHold.step(arming, _now)) { state.armRasengan(); log.info('app', 'RASENGAN ARMED'); }

    // Armed → activate on a sustained right open palm, or expire after the timeout.
    if (state.is(Mode.RASENGAN_ARMED)) {
      if (state.armedElapsed() > RASENGAN.ARMED_TIMEOUT_MS) {
        state.disarm(); rasenganOpen.reset(); log.info('app', 'rasengan disarmed (timeout)');
      } else if (rightPalmOpen) {
        if (rasenganOpen.step(true, _now)) {
          if (fx.rasenganActivate()) {
            state.activateRasengan();
            rasenganRelease.reset(); rightHandSeenThisJutsu = false;
            log.info('app', 'RASENGAN active');
          } else {
            state.disarm(); log.warn('app', 'rasengan effect unavailable');
          }
        }
      } else {
        rasenganOpen.reset();
      }
    } else {
      rasenganOpen.reset();
    }

    // Active → follow the right palm; release when the fist closes or the hand is gone
    // for LOST_MS (a brief tracking dropout keeps the orb alive at its last anchor).
    if (state.is(Mode.JUTSU_RASENGAN)) {
      const rl = results.rightHandLandmarks;
      if (rl && rl.length >= 21) {
        fx.setRasenganAnchor((rl[0].x + rl[9].x) / 2, (rl[0].y + rl[9].y) / 2);  // mid(0,9)
      } else if (debug.isRightPalmSim()) {
        const at = standIn?.palm ?? { x: 0.5, y: 0.5 };   // by keyboard: the figure's palm, or the centre
        fx.setRasenganAnchor(at.x, at.y);
      }
      if (rasenganRelease.step(rightPresent, rightPalmOpen, _now)) {
        releaseActiveJutsu();   // → RELEASING + fx.rasenganRelease() shrink-fade
      }
    } else {
      rasenganRelease.reset();
    }

    // ── Chidori flow (Sasuke, S16) — READY after the seal sequence, then right palm ──
    if (state.is(Mode.CHIDORI_READY)) {
      if (state.readyElapsed() > CHIDORI.READY_TIMEOUT_MS) {
        state.expireReady(); chidoriOpen.reset(); log.info('app', 'chidori READY expired');
      } else if (rightPalmOpen) {
        if (chidoriOpen.step(true, _now)) {
          if (fx.chidoriActivate()) {
            state.activateChidori();
            chidoriRelease.reset(); rightHandSeenThisJutsu = false;
            log.info('app', 'CHIDORI active');
          } else {
            state.expireReady(); log.warn('app', 'chidori effect unavailable');
          }
        }
      } else {
        chidoriOpen.reset();
      }
    } else {
      chidoriOpen.reset();
    }

    if (state.is(Mode.JUTSU_CHIDORI)) {
      const rl = results.rightHandLandmarks;
      if (rl && rl.length >= 21) {
        fx.setChidoriAnchor((rl[0].x + rl[9].x) / 2, (rl[0].y + rl[9].y) / 2);
      } else if (debug.isRightPalmSim()) {
        const at = standIn?.palm ?? { x: 0.5, y: 0.5 };
        fx.setChidoriAnchor(at.x, at.y);
      }
      if (chidoriRelease.step(rightPresent, rightPalmOpen, _now)) releaseActiveJutsu();
    } else {
      chidoriRelease.reset();
    }

    // ── Fireball flow (Sasuke, S17) — READY after the seal sequence, then MOUTH OPEN ─
    // MAR from Holistic faceLandmarks; the 'm' key sim forces it wide open. Hysteresis
    // (OPEN_MAR vs CLOSE_MAR) stops ordinary talking from firing/dropping the flame.
    const mar = debug.isMouthOpenSim() ? 1 : mouthAspectRatio(results.faceLandmarks);
    const mouthOpen   = mar > MOUTH.OPEN_MAR;
    const mouthClosed = mar >= 0 ? mar < MOUTH.CLOSE_MAR : true;  // face lost → treat as closed

    if (state.is(Mode.FIREBALL_READY)) {
      if (state.readyElapsed() > MOUTH.READY_TIMEOUT_MS) {
        state.expireReady(); fireballOpen.reset(); log.info('app', 'fireball READY expired');
      } else if (mouthOpen) {
        if (fireballOpen.step(true, _now)) {
          if (fx.fireballActivate()) {
            state.activateFireball();
            fireballClose.reset(); fireballStartedAt = _now;
            log.info('app', 'FIREBALL active');
          } else {
            state.expireReady(); log.warn('app', 'fireball effect unavailable');
          }
        }
      } else {
        fireballOpen.reset();
      }
    } else {
      fireballOpen.reset();
    }

    if (state.is(Mode.JUTSU_FIREBALL)) {
      const face = results.faceLandmarks;
      if (face && face.length > 14) {
        fx.setFireballAnchor((face[13].x + face[14].x) / 2, (face[13].y + face[14].y) / 2);  // mouth center
      } else if (debug.isMouthOpenSim()) {
        const at = standIn?.mouth ?? { x: 0.5, y: 0.4 };
        fx.setFireballAnchor(at.x, at.y);
      }
      const capped = _now - fireballStartedAt > MOUTH.MAX_MS;
      if (fireballClose.step(mouthClosed, _now) || capped) releaseActiveJutsu();  // → RELEASING + fade
    } else {
      fireballClose.reset();
    }

    // ── Jutsu-active state sync ───────────────────────────────────────────────────
    // Shadow Clone is engine-driven → returns to IDLE when the engine resets.
    // Rasengan/Chidori/Fireball are NOT engine-driven (managed above / by their
    // effect); RELEASING clears to IDLE only once every jutsu fade has stopped.
    if (state.is(Mode.JUTSU_SHADOW_CLONE)) {
      if (!engine.isActive()) state.toIdle();
    } else if ((state.is(Mode.JUTSU_RASENGAN) && !fx.isRasenganActive()) ||
               (state.is(Mode.JUTSU_CHIDORI)  && !fx.isChidoriActive())  ||
               (state.is(Mode.JUTSU_FIREBALL) && !fx.isFireballActive())) {
      // The effect stopped on its own (e.g. its clip failed mid-play): never leave the
      // app wedged in a jutsu mode that nothing can release.
      log.warn('app', `${state.mode}: effect stopped unexpectedly → IDLE`);
      state.toIdle();
    } else if (state.is(Mode.RELEASING) && !engine.isActive() &&
               !fx.isRasenganActive() && !fx.isChidoriActive() && !fx.isFireballActive()) {
      state.toIdle();
    }

    // ── Rendering ─────────────────────────────────────────────────────────────────
    if (!state.isJutsuActive() && jutsuWasOn) debug.relax();   // the next jutsu waits for a new palm or mouth
    jutsuWasOn = state.isJutsuActive();
    // Sharingan eyes — Sasuke only, follows face landmarks (S18).
    fx.setFace(results.faceLandmarks);
    fx.setSharingan(selectedCharacter === 'sasuke');
    fx.render(video, latestMask, { canvas, jutsuActive: engine.isActive() });
    showGuide(classId, confidence, _now);
    if (log.debugEnabled) showDebug();
    sendErrors = 0;   // only a frame that got all the way through counts as healthy
  }

  const debugStrip = document.getElementById('debug-strip');
  function showDebug() {
    debugStrip.hidden = !log.debugEnabled;
    if (log.debugEnabled) debugStrip.textContent = [`${state.mode}  ${_fps} fps`, ...log.getRecentErrors().map(e => `${e.tag}: ${e.msg}`)].join('\n');
  }

  // ── Hand tracking: libraries, seal model and MediaPipe, loaded while the start screen is up ──
  let holistic = null;
  let trackerStarts = 0;
  let graphics = null;   // watches the WebGL the trackers run on
  let visionReadyAt = 0;
  let modelMissing = false;
  let visionError = null;      // why tracking can't run, or null
  const graphicsError = kind => Object.assign(new Error(`graphics ${kind}`), { graphics: kind });
  const graphicsOff = () => { const probe = watchGraphics(() => {}); probe?.close(); return !probe; };
  noTrackerPopups();
  async function loadVision() {
    if (graphicsOff()) throw graphicsError('off');   // known before anyone is asked for a camera
    await scriptsDone;
    const missing = ['tf', 'Holistic', 'SelfieSegmentation'].filter(g => typeof window[g] === 'undefined');
    if (missing.length) throw Object.assign(new Error(`CDN libraries missing: ${missing.join(', ')}`), { offline: true });
    // Without the seal model seals can't fire, but the menu, Rasengan and keyboard still work.
    const model = detector.load('../models/gesture-model.json')
      .then(() => { document.documentElement.dataset.model = 'ready'; })
      .catch(e => { modelMissing = true; log.warn('app', `model not loaded: ${e?.message ?? e}`); });
    await startTracker();
    await model;
  }

  /** Build the trackers, again if the graphics die on the way. After a crash "off" may only mean "not back yet". */
  async function startTracker({ afterCrash = false } = {}) {
    for (let tries = 1; ; tries++) {
      try { await buildTracker(); return; } catch (e) {
        const again = e.graphics === 'lost' || (afterCrash && e.graphics === 'off');
        if (!again || tries >= CAMERA.GRAPHICS_RETRIES) throw e;
        afterCrash = true;
        log.warn('app', `${e.message}, starting hand tracking again (${tries})`);
        await new Promise(r => setTimeout(r, CAMERA.GRAPHICS_RETRY_MS));
      }
    }
  }

  async function buildTracker() {
    let died;
    const crash = new Promise((_, no) => { died = no; });
    crash.catch(() => {});
    const watch = watchGraphics(() => { died(graphicsError('lost')); if (holistic && holistic === h) restartTracker(); });
    if (!watch) throw graphicsError('off');
    segPending = false; latestMask = null;
    segmentation = new SelfieSegmentation({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/${f}` });
    segmentation.setOptions({ modelSelection: 1 });
    segmentation.onResults(r => { latestMask = r.segmentationMask; segPending = false; segFailures = 0; });
    const h = new Holistic({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@0.5.1675471629/${f}` });
    h.setOptions({ modelComplexity: 1, smoothLandmarks: true, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    // MediaPipe may swallow or rethrow errors from its callback, so catch our own here.
    h.onResults(r => { if (!standIn && h === holistic) try { onResults(r); } catch (err) { frameFailed('frame', err); } });
    let timer;
    try {
      await Promise.race([h.initialize?.(), crash, new Promise((_, no) => { timer = setTimeout(no, CAMERA.FIRST_FRAME_MS, new Error('hand tracking did not start in time')); })])
        .finally(() => clearTimeout(timer));
    } catch (e) {
      watch.close();
      closeTracker(h, segmentation);
      throw !e.graphics && graphicsOff() ? graphicsError('off') : e;
    }
    holistic = h; graphics = watch;
    trackerStarts++;
    visionReadyAt = performance.now();
  }

  /** The dead trackers hold memory; closing them can fail because their graphics are gone. */
  function closeTracker(...dead) {
    for (const t of dead) try { Promise.resolve(t?.close?.()).catch(() => {}); } catch { /* already gone */ }
  }

  /** The graphics crashed while playing: the camera and the game stay, only the tracker is built again. */
  async function restartTracker() {
    log.warn('app', 'the graphics crashed, restarting hand tracking');
    const dead = [holistic, segmentation];
    holistic = segmentation = null;
    closeTracker(...dead);
    if (standIn) return;   // the drawn figure needs no tracker
    if (tracking && !['camera', 'camera-lost'].includes(overlay.current)) overlay.show({ id: 'graphics', tone: 'warn', busy: true, title: 'Restarting hand tracking',
      detail: 'The graphics driver stopped for a moment. It should be back in a few seconds.', ...KEYBOARD });
    try { await startTracker({ afterCrash: true }); } catch (e) { visionFailed(e); return; }
    // The first picture hides the message. If none comes, the camera went away meanwhile, and its watchdog takes over from here.
    if (watchdog.sinceLastFrame(performance.now()) > 0) watchdog.frame(performance.now());
  }

  function visionFailed(e) {
    visionError = e;
    log.error('app', `tracking unavailable: ${e?.message ?? e}`);
    if (document.body.dataset.screen === 'play' && !standIn) showVisionError();
  }
  const visionLoaded = loadVision().catch(visionFailed);

  function showVisionError() {
    camera.stop();
    if (visionError.graphics) {
      overlay.show({ id: 'libs', tone: 'error', place: 'full', ...GRAPHICS_OFF, action: 'Try again', onAction: () => location.reload(), ...KEYBOARD });
      return;
    }
    if (!visionError.offline) { showTrackingError(); return; }
    overlay.show({ id: 'libs', tone: 'error', place: 'full', title: 'Hand tracking could not load',
      detail: 'It comes from cdn.jsdelivr.net. Check your connection, then try again.',
      action: 'Try again', onAction: () => location.reload(), ...KEYBOARD });
  }

  function firstFrame() {
    tracking = true;
    debug.clear();   // keys pressed while loading must not go off now
    state.boot();    // BOOT → IDLE
    if (fpsFallback) fpsFallback = new FpsFallback(CAMERA.FALLBACK, performance.now());   // models warm up from here
    recBtn.disabled = false;
    if (modelMissing && !standIn) {
      overlay.show({ id: 'model', tone: 'warn', title: 'Seals can not be read',
        detail: 'The seal model did not load. Two fingers, the ninja menu and the keyboard still work.',
        action: 'Continue', onAction: () => overlay.hide('model') });
    }
  }

  // Test/debug hook — only under ?debug=1. Lets headless tests read live state.
  if (log.debugEnabled) {
    window.__naruto = { state, engine, cs, fx, gc, hud, debug, clip, recorder, Mode, tracking: () => tracking, trackerStarts: () => trackerStarts,
      standIn: () => standIn,
      char: () => selectedCharacter, seq: () => engine.getSequenceState(),
      perf: () => ({ fps: _fps, dims, fallbackArmed: !!fpsFallback, fallbackPending }) };
  }

  // ── Record: the picture, the guide and the sounds → video file (S19) ──────────
  const recBtn  = document.getElementById('btn-record');
  const recText = document.getElementById('rec-text');
  const setIcon = (btn, name) => btn.querySelector('use').setAttribute('href', `#i-${name}`);
  let recTimer = 0;
  function setRecordingUI(on) {
    recBtn.classList.toggle('recording', on);
    setIcon(recBtn, on ? 'stop' : 'record');
    clearInterval(recTimer);
    const tick = () => {
      const s = Math.floor(recorder.elapsedMs() / 1000);
      recText.textContent = on ? `Stop ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Record';
    };
    tick();
    if (on) recTimer = setInterval(tick, 500);
  }
  recBtn.disabled = true;   // until there is a picture
  recBtn.addEventListener('click', () => {
    fx.resumeAudio();
    if (recorder.isRecording) { recorder.stop(); setRecordingUI(false); return; }
    try {
      if (recorder.start({ layers: [canvas, (c, w, h) => clip.paint(c, w, h)], audio: fx.audioOutput() })) { setRecordingUI(true); showGuide(); }
    } catch (e) {
      log.error('app', `recording failed: ${e?.message ?? e}`);
      overlay.show({ id: 'record', tone: 'warn', title: 'Recording does not work here',
        detail: `${e?.message ?? e}. Try Chrome or Edge.`, action: 'OK', onAction: () => overlay.hide('record') });
    }
  });
  recorder.onEnded = reason => {
    if (!recorder.isRecording) setRecordingUI(false);   // a newer recording may already be running
    if (reason === 'error') {
      log.error('app', 'recording stopped by an encoder error');
      overlay.show({ id: 'record', tone: 'warn', title: 'The recording stopped early',
        detail: 'What was recorded until then has been downloaded.', action: 'OK', onAction: () => overlay.hide('record') });
    }
  };
  // The recording lives in memory until Stop: leaving the page would lose it, so ask first.
  window.addEventListener('beforeunload', e => {
    if (recorder.isRecording) { e.preventDefault(); e.returnValue = ''; }
  });

  // ── Buttons ─────────────────────────────────────────────────────────────────
  /** Demo mode hides the buttons for filming. */
  function toggleDemoMode() {
    log.info('app', `demo mode ${document.body.classList.toggle('demo-mode') ? 'ON' : 'OFF'}`);
    armCursorHide();
  }
  // …and the mouse pointer once it has been still for DEMO.CURSOR_HIDE_MS.
  let cursorTimer = 0;
  function armCursorHide() {
    document.body.classList.remove('cursor-hidden');
    clearTimeout(cursorTimer);
    if (document.body.classList.contains('demo-mode')) {
      cursorTimer = setTimeout(() => document.body.classList.add('cursor-hidden'), DEMO.CURSOR_HIDE_MS);
    }
  }
  document.addEventListener('mousemove', armCursorHide);

  const btnFS = document.getElementById('btn-fullscreen');
  btnFS.hidden = !document.fullscreenEnabled;
  function toggleFullscreen() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    document.documentElement.requestFullscreen?.().catch(err => log.warn('app', `full screen refused: ${err.message}`));
  }
  btnFS.addEventListener('click', toggleFullscreen);

  const btnSound = document.getElementById('btn-sound');
  let soundOn = store.get('sound') !== 'off';
  function setSound(on) {
    soundOn = on;
    fx.setMuted(!on);
    btnSound.setAttribute('aria-pressed', String(on));
    setIcon(btnSound, on ? 'sound' : 'mute');
    store.set('sound', on ? 'on' : 'off');
  }
  setSound(soundOn);
  btnSound.addEventListener('click', () => setSound(!soundOn));

  const help = document.getElementById('help');
  fillHelp(document.getElementById('help-jutsu'));
  const openHelp = () => { if (!help.open) help.showModal(); };
  document.getElementById('btn-help').addEventListener('click', openHelp);
  help.addEventListener('click', e => { if (e.target === help) help.close(); });   // a click beside it

  document.getElementById('btn-ninja').addEventListener('click', () => {
    if (cs.isActive()) cs.handleKey('Escape');
    else if (state.canOpenCarousel()) cs.handleKey('c');
    else if (state.isJutsuActive()) pressKey('r');   // end the jutsu first; a second click opens the menu
    else if (state.is(Mode.SEQUENCE) || state.isReady()) {   // a click is on purpose, so give up the seals made so far
      engine.reset();
      if (state.is(Mode.SEQUENCE)) state.exitSequence(); else if (state.is(Mode.RASENGAN_ARMED)) state.disarm(); else state.expireReady();
      cs.handleKey('c');
    }
  });
  document.getElementById('menu').addEventListener('click', e => {
    const side = e.target.closest('[data-ninja]');
    if (side) cs.choose(side.dataset.ninja); else cs.handleKey('Escape');
  });

  // A button clicked with the mouse keeps focus, so a later Enter or Space would click it again.
  document.querySelector('main').addEventListener('click', e => {
    if (e.detail > 0) e.target.closest?.('button')?.blur();
  });

  // ── Keyboard ────────────────────────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    // Browser shortcuts (Ctrl+R reload, Ctrl+F find, Ctrl+D bookmark) are not ours.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (help.open) { if (key === 'h' && !e.repeat) help.close(); return; }
    if (document.body.dataset.screen !== 'play' || document.getElementById('status-overlay').dataset.place === 'full' && overlay.current) return;
    // Enter and Space on a focused button press that button.
    if ((key === 'Enter' || key === ' ') && e.target instanceof Element && e.target.closest('button, a')) return;
    const isArrow = key === 'ArrowLeft' || key === 'ArrowRight';
    // Held keys auto-repeat, which would flicker every toggle (p, m, d, f, s).
    if (e.repeat && !isArrow) return;
    if (key === 'f') toggleFullscreen();
    if (key === 'd') toggleDemoMode();
    if (key === 's') setSound(!soundOn);
    if (key === 'h') openHelp();
    if (key === 'b') { letterbox = !letterbox; showGuide(); }
    if (key === 'l') { log.toggleDebug(); showDebug(); }
    // While the menu is open the keys choose a ninja; otherwise they play.
    if (cs.isActive()) { cs.handleKey(key); return; }
    if (key === 'c') { if (state.canOpenCarousel()) cs.handleKey('c'); return; }
    if (isArrow) { if (state.is(Mode.IDLE)) { coach.step(key === 'ArrowRight' ? 1 : -1); showGuide(); } return; }
    if (tracking) pressKey(key);
  });

  /** The way out of every camera problem. */
  const KEYBOARD = { second: 'Play with the keyboard', onSecond: () => beginStandIn() };

  // ── Camera session (after all handlers registered so UI works even on failure) ─
  // start / retry on error / auto-reconnect when frames stop / one-time 720p fallback.
  let dims = cameraDims();
  let starting = false;
  let attempt = 0;
  let cameraStartedAt = 0;
  const camera = new CameraLoop(video, {
    getUserMedia: async want => {
      if (standIn) return standIn.stream();
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera API'), { name: 'NotSupportedError' });
      return navigator.mediaDevices.getUserMedia(want);
    },
    onFrame: async () => {
      if (standIn) { try { onResults({}); } catch (err) { frameFailed('frame', err); } return; }
      if (!holistic || !graphics.alive()) return;   // loading, or just crashed: the page shows the plain camera picture meanwhile
      try {
        await holistic.send({ image: video });
      } catch (err) {
        frameFailed('tracking', err);
      }
    },
  });

  /** One bad frame must not kill the loop; many in a row get an overlay and a log entry. */
  function frameFailed(what, err) {
    log.throttled(`fail-${what}`, 2000, `${what} failed: ${err?.message ?? err}`);
    if (++sendErrors === CAMERA.SEND_ERRORS_MAX) {
      log.error('app', `${what} failed ${sendErrors} times in a row: ${err?.stack ?? err}`);
      showTrackingError();
    }
  }

  function showTrackingError() {
    overlay.show({ id: 'tracking', tone: 'error', place: 'full', title: 'Hand tracking stopped working',
      detail: 'Reload the page. If it keeps happening, close the browser and open it again.',
      action: 'Reload', onAction: () => location.reload(), ...KEYBOARD });
  }

  /**
   * (Re)start the camera at `dims`. From the watchdog (auto-reconnect), a failure that
   * may fix itself (camera still unplugged/busy) keeps the "reconnecting" overlay so
   * retries continue; only a blocked permission needs the user and stops retrying.
   */
  async function startCamera({ auto = false } = {}) {
    if (starting) return false;
    starting = true;
    const mine = ++attempt;      // switching to the drawn figure abandons an attempt still waiting for permission
    camera.setResolution(dims.width, dims.height);
    try {
      await camera.start();
      if (mine !== attempt) return false;
      cameraOn = true;
      cameraStartedAt = performance.now();
      // Restarts get a fresh grace period (models are already warm, so frames come fast).
      if (watchdog.sinceLastFrame(cameraStartedAt) > 0) watchdog.frame(cameraStartedAt);
      // Log ACTUAL negotiated resolution vs requested — cameras often ignore the hint,
      // and HUD/effects scaling (S12) depends on the real backing-store size.
      log.info('app', `camera requested ${dims.width}×${dims.height}, ` +
        `actual ${video.videoWidth || '?'}×${video.videoHeight || '?'}`);
      updateAspect(video.videoWidth, video.videoHeight);
      fpsFallback = (CAMERA.AUTO_FALLBACK && dims.height > CAMERA.HEIGHT)
        ? new FpsFallback(CAMERA.FALLBACK, cameraStartedAt) : null;
      return true;
    } catch (err) {
      if (mine !== attempt) return false;
      const d = describeCameraError(err);
      log.error('app', `camera failed to start: ${err?.name ?? ''} ${err?.message ?? err}`);
      if (auto && d.kind !== 'denied') return false;   // keep "reconnecting", retry next tick
      overlay.show({ id: 'camera', tone: 'error', place: 'full', title: d.title, detail: d.detail,
        ...(d.kind === 'unsupported' ? {} : { action: 'Try again', onAction: () => begin() }), ...KEYBOARD });
      return false;
    } finally {
      if (mine === attempt) starting = false;
      lastRetry = performance.now();   // space retries from when the attempt ENDED
    }
  }

  async function fallbackTo720() {
    if (starting) { fallbackPending = true; return; }   // try again on a later IDLE frame
    dims = { width: CAMERA.WIDTH, height: CAMERA.HEIGHT };
    log.warn('app', `fps below ${CAMERA.FALLBACK.MIN_FPS} at 1080p → switching camera to 720p`);
    await startCamera();
  }

  // While the tab is hidden the browser pauses frames on purpose; coming back must not
  // look like a lost camera. Restart the watchdog clock when the tab becomes visible.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && watchdog.sinceLastFrame(performance.now()) > 0) watchdog.frame(performance.now());
  });

  // Watchdog: frames stopped while the tab is visible (camera unplugged, driver hiccup,
  // another app grabbed it) → show "reconnecting" and retry until frames return.
  let lastRetry = 0;
  setInterval(() => {
    const now = performance.now();
    // Errors that a camera restart can't fix keep their own message.
    if (starting || ['camera', 'tracking', 'fatal', 'libs'].includes(overlay.current)) return;
    if (overlay.current === 'graphics' && !holistic) return;   // still being rebuilt
    // First frame never arrived (tracking can't start on this machine/browser).
    if (cameraStartedAt && (holistic || standIn) && watchdog.sinceLastFrame(now) === 0 && !document.hidden &&
        now - Math.max(cameraStartedAt, visionReadyAt) > CAMERA.FIRST_FRAME_MS) { showTrackingError(); return; }
    if (!watchdog.isLost(now, document.hidden)) return;
    // A live, unmuted track means the camera itself is fine: frames are only slow (heavy
    // load), so wait much longer before treating the pipeline as stalled.
    const track = video.srcObject?.getVideoTracks?.()[0];
    const cameraAlive = !!track && track.readyState === 'live' && !track.muted;
    if (cameraAlive && overlay.current !== 'camera-lost' &&
        watchdog.sinceLastFrame(now) < CAMERA.STALL_MS) return;
    if (overlay.current !== 'camera-lost') {
      log.warn('app', cameraAlive ? 'tracking stalled → restarting camera'
                                  : 'camera frames stopped → reconnecting');
      overlay.show({ id: 'camera-lost', tone: 'warn', busy: true,
        title: cameraAlive ? 'Restarting the camera' : 'The camera is gone',
        detail: cameraAlive ? 'Hand tracking stopped answering. It should be back in a moment.'
                            : 'Trying to reconnect. Check the cable, or close other apps that use it.',
        ...(cameraAlive ? {} : KEYBOARD) });
    }
    if (now - lastRetry >= CAMERA.RETRY_MS) startCamera({ auto: true });
  }, 500);

  // ── Start: pick a ninja, then the browser asks for the camera ──────────────────
  const cameraAllowed = async () => {
    try { return (await navigator.permissions.query({ name: 'camera' })).state === 'granted'; } catch { return false; }
  };

  /** Leave the start screen and play with the camera. */
  async function begin() {
    document.body.dataset.screen = 'play';
    showGuide();
    if (visionError) { showVisionError(); return; }
    const allowed = await cameraAllowed();
    overlay.show({ id: 'loading', busy: true, ...(allowed ? { title: 'Starting the camera' }
      : { title: 'Allow the camera', detail: 'Your browser is asking now. The video stays on this computer.', ...KEYBOARD }) });
    if (!await startCamera() || standIn) return;
    if (visionError) showVisionError();
    else if (!tracking) {
      showGuide();
      overlay.show({ id: 'loading', busy: true, title: 'Loading hand tracking', detail: 'About ten seconds the first time. Try the seal meanwhile.' });
    }
  }

  /** Play with the keyboard; a drawn figure takes the camera's place. */
  function beginStandIn() {
    standIn = new StandIn();
    attempt++; camera.stop(); starting = false;
    if (!selectedCharacter) cs.choose('naruto');
    applyCharacter(cs.getSelectedCharacter());
    overlay.hide();
    fpsFallback = null;
    document.body.dataset.screen = 'play';
    showGuide();
    startCamera();
  }

  document.getElementById('start').addEventListener('click', e => {
    if (document.body.dataset.screen !== 'start') return;   // a second click while it slides away
    const side = e.target.closest('[data-start]');
    if (side) {
      cs.choose(side.dataset.start);
      applyCharacter(side.dataset.start);
      begin();
    } else if (e.target.closest('#btn-stand-in')) beginStandIn();
  });

  hud.preload();
  const sounds = fx.preload().catch(e => log.error('app', `sounds failed: ${e?.message ?? e}`));   // silent, but playable
  // Someone who has been here and allowed the camera goes straight in.
  if (selectedCharacter && await cameraAllowed() && document.body.dataset.screen === 'start') await begin();
  await Promise.all([sounds, visionLoaded]);
}

/** The help panel: every jutsu as a row of pictures. */
function fillHelp(box) {
  const make = (tag, text) => { const el = document.createElement(tag); if (text) el.textContent = text; return el; };
  const item = (pic, text, key) => {
    const li = make('li'), img = new Image(), name = make('span', `${text} `);
    img.src = `../assets/${pic}`; img.alt = ''; img.loading = 'lazy';
    name.append(make('kbd', key.toUpperCase()));
    li.append(img, name);
    return li;
  };
  box.replaceChildren(...Object.values(JUTSU).map(j => {
    const part = make('section'), list = make('ul');
    part.className = `h-jutsu ${j.who}`;
    list.append(...j.seals.map(id => item(SEALS[id].pic, SEALS[id].name, SEALS[id].key)));
    if (j.cast) { const li = item(j.cast.pic, j.cast.say, j.cast.key); li.className = 'cast'; list.append(li); }
    part.append(make('h3', `${j.name}, ${j.who === 'naruto' ? 'Naruto' : 'Sasuke'}`), list, make('p', `${j.end.say}.`));
    return part;
  }));
}

init().catch(err => {
  log.error('app', `startup failed: ${err?.message ?? err}`);
  overlay.show({ id: 'fatal', tone: 'error', place: 'full', title: 'Something went wrong while starting',
    detail: String(err?.message ?? err), action: 'Reload', onAction: () => location.reload() });
});
