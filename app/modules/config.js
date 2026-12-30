// config.js — Single source of truth for all tunable constants.
// Every module imports from here; no local magic numbers (bug B9).
// Frozen at export so nothing mutates config at runtime.

// ─── Chakra colors (hard product rule) ───────────────────────────────────────
// Naruto = orange. Sasuke = LIGHT purple #B388FF (NEVER dark #9C27B0 for effects).
// Purple only for chakra glows/particles/borders — never purple TEXT on dark bg.
export const CHAKRA = Object.freeze({
  naruto: '#ff6b00',
  sasuke: '#B388FF',
});

// Fallback chakra when no character confirmed (picker default).
export const CHAKRA_DEFAULT = '#00BFFF';

// ─── Jutsu engine ─────────────────────────────────────────────────────────────
export const ENGINE = Object.freeze({
  HOLD_MS:            600,    // hold a seal this long for it to count (same at any frame rate)
  WRONG_HOLD_MS:      1500,   // mid-sequence, a wrong seal must be held this long to break it
  HOLD_DRAIN:         0.5,    // a non-matching frame drains the hold at this share of the fill speed
  HOLD_MIN_FRAMES:    4,      // and at least this many matching frames, however slow the camera
  REARM_MS:           200,    // hands must leave a counted seal this long before it can count again
  MAX_FRAME_GAP_MS:   500,    // a longer gap between frames is a stall, not holding time
  CONF_MIN:           0.90,   // minimum per-frame confidence to accept a prediction
  CONF_EXPECTED:      0.60,   // enough for the seal a sequence is waiting for (or could start with)
  SEQ_TIMEOUT_MS:     8000,   // ms before an incomplete sequence resets
  SEQ_COOLDOWN_MS:    1200,   // anti-cross-seed: no NEW sequence may start within this of a reset
  AUTO_RESET_MS:      8000,   // non-shadowClone jutsu auto-reset safety net
  SHADOW_CLONE_CLASS: 12,
  NONE_CLASS:         13,
  RELEASE_CLASS:      14,     // pseudo-class, forced in app.js — never a model output
});

// Seal sequences (classId lists). Sasuke jutsus.
export const SEQUENCES = Object.freeze({
  fireball: Object.freeze([5, 7, 8, 11, 6, 2]),  // Serpent→Ram→Monkey→Boar→Horse→Tiger
  chidori:  Object.freeze([1, 3, 8]),            // Ox→Hare→Monkey
});

// ─── Sign refinement (geometric disambiguation, {2,4,5,7}) ────────────────────
export const REFINE = Object.freeze({
  CONF_PASSTHROUGH:    0.97,  // Serpent/Dragon rules: skip above this confidence (trust the network)
  // Tiger/Ram: the network cannot see how high one hand is relative to the other, which is the
  // only difference between them, so geometry always decides. How much higher the left index
  // fingertip is, in hand lengths: Tiger -0.04..0.04, Ram 0.44..0.59 (10 recordings, 2026-04-18).
  RAM_LIFT:            0.25,  // left fingertip higher than the right by more than this → Ram, else Tiger
  // Tiger and Ram point both index fingers up (≥ 0.75 hand lengths above the knuckle in the
  // first recordings); Serpent and Dragon never do (≤ 0.42).
  INDEX_RAISED:        0.6,
  DRAGON_PINKY_DEEP:   0.10,  // L[20].y > L[17].y + this → Dragon
  SERPENT_PINKY_MAX:   0.05,  // L[20].y < L[17].y + this → Serpent pinky guard
});

// Landmark x/z are fractions of the image WIDTH and y of its HEIGHT, so the same hand has a
// different shape in a 16:9 picture than in a 4:3 one. All training data was recorded at 4:3.
export const MODEL = Object.freeze({
  TRAIN_ASPECT: 4 / 3,
});

// ─── Character carousel ────────────────────────────────────────────────────────
export const CAROUSEL = Object.freeze({
  SLIDE_IN_MS:        400,
  SLIDE_OUT_MS:       350,
  CONFIRM_MS:         600,   // palm-hold-still to lock character
  GESTURE_DELAY_MS:   500,   // after open before scroll/confirm fire
  REOPEN_COOLDOWN:    1200,
  LERP_FACTOR:        0.28,  // visual settle toward target page
  SCROLL_SENSITIVITY: 5.0,   // (legacy twofinger continuous mapping)
  CARD_W:             300,   // authored at 720p (S = h/720); big, premium cards
  CARD_H:             534,   // 9:16 of 300
  INACTIVE_SCALE:     0.68,
  CARD_GAP:           70,
  // ── S14 open-debounce + paging ─────────────────────────────────────────────
  OPEN_FRAMES:        4,      // consecutive dual-fist frames required to open (kills flicker re-trigger)
  RETRIGGER_LOCK_MS:  800,    // ignore re-open/restart for this long after opening
  SCROLL_MODE:        'index', // 'index' (index-finger point + move to browse, open-palm select — distinct gestures) | 'palm' (open-palm does both) | 'twofinger' (legacy delta)
  EMA_ALPHA:          0.35,   // smoothing on hand x
  PAGE_DX:            0.08,   // smoothed-x displacement from anchor to page ±1
  PAGE_COOLDOWN_MS:   300,    // min gap between pages
  STILL_EPS:          0.006,  // per-frame movement below this = "holding still" (confirm accrues)
});

// ─── Gesture classifier (raw-landmark geometry margins) ───────────────────────
export const GESTURE = Object.freeze({
  CURL_MARGIN:     0.03,  // tip below MCP by this → curled
  EXTEND_MARGIN:   0.03,  // tip above MCP by this → extended
  THUMB_UP_MARGIN: 0.06,  // thumb tip above thumb MCP by this → thumb up
});

// ─── Mouth-open detection (Fireball breath trigger, S17) ──────────────────────
// MAR = dist(faceLandmark 13,14) / dist(faceLandmark 78,308) (inner-lip gap / mouth width).
// Hysteresis prevents talking/flicker from firing: open must exceed OPEN_MAR, close
// must drop below CLOSE_MAR. Frame holds debounce further.
export const MOUTH = Object.freeze({
  OPEN_MAR:          0.40,  // MAR above this = mouth open
  CLOSE_MAR:         0.25,  // MAR below this = mouth closed (gap = hysteresis band)
  OPEN_MS:           170,   // mouth open this long in FIREBALL_READY → activate
  CLOSE_MS:          500,   // mouth closed this long while active → release
  MAX_MS:            6000,  // hard cap on a single breath (safety auto-release)
  READY_TIMEOUT_MS:  10000, // FIREBALL_READY expires to IDLE if the mouth never opens
});

// ─── Release sign detector ─────────────────────────────────────────────────────
export const RELEASE = Object.freeze({
  EXTEND_MARGIN:  0.05,  // index+middle above MCP
  CURL_MARGIN:    0.02,  // ring+pinky below MCP
  HOLD_MS:        330,   // hold the sign this long to release the shadow clones
  // B5: Release is a one-handed pose. If the RIGHT hand is present AND its wrist is
  // within this normalized distance of the LEFT wrist, the hands are "joined" — that's
  // a forming two-handed seal (Tiger/Ram), NOT Release. 20-sample data: Tiger inter-wrist
  // mean ≈ 0.155, so 0.12 stays below the joined cluster while release (one-handed) is
  // unaffected (right hand usually absent). Re-tune against landmarks_v2.json (S13 data).
  MAX_WRIST_JOIN: 0.12,
});

// ─── Rasengan (Naruto) ────────────────────────────────────────────────────────
// Size and motion of the effect (AnchoredFX in effects.js); the look itself is in fx-draw.js.
export const RASENGAN = Object.freeze({
  ARM_HOLD_MS:      500,   // left release sign held this long to ARM (IDLE + naruto)
  ARMED_TIMEOUT_MS: 4000,  // ARMED expires to IDLE without a right open palm
  PALM_OPEN_MS:     170,   // right palm open this long to activate
  PALM_CLOSE_MS:    270,   // right palm closed this long to release
  LOST_MS:          1500,  // right hand tracking lost this long while active → auto-release
  BASE_FRAC:        0.38,  // orb size = BASE_FRAC * canvas.height * scale; the ball itself is 0.72 of that
  SCALE_START:      0.5,
  SCALE_MAX:        1.0,   // full size: a ball a bit over a quarter of the picture high, about one hand
  SCALE_RAMP:       0.015, // per-frame growth
  ANCHOR_EMA:       0.4,   // smoothing on the hand anchor (removes jitter)
  RELEASE_MS:       500,   // shrink+fade duration on release
});

// ─── Shadow Clones (Naruto) ───────────────────────────────────────────────────
// x: fraction of half the width from the centre (1 = body centred on the screen edge, more =
// partly outside, for the "army goes on" look). y: px at 720p. delay: ms after the seal.
export const CLONES = Object.freeze([
  [-0.125, 10, 0.88,  800], [0.125, 10, 0.88, 1000],
  [-0.250, 20, 0.86, 1200], [0.250, 20, 0.86, 1400],
  [-0.375,  5, 0.84, 1600], [0.375,  5, 0.84, 1800],
  [-0.500, -10, 0.82, 2000], [0.500, -10, 0.82, 2200],
  [-0.625, 15, 0.80, 2400], [0.625, 15, 0.80, 2600],
  [-0.750, -5, 0.79, 2800], [0.750, -5, 0.79, 2800],
  [-0.875,  0, 0.78, 2950], [0.875,  0, 0.78, 2950],
  [-0.938, 10, 0.77, 3100], [0.938, 10, 0.77, 3100],
  [-1.031, -5, 0.76, 3250], [1.031, -5, 0.76, 3250],
].map(([xFrac, y, scale, delay]) => Object.freeze({ xFrac, y, scale, delay })));

// ─── Chidori (Sasuke) ─────────────────────────────────────────────────────────
// Sequence-gated (Ox→Hare→Monkey → READY → right palm). Same AnchoredFX class.
export const CHIDORI = Object.freeze({
  READY_TIMEOUT_MS: 10000, // READY expires to IDLE if no right palm
  PALM_OPEN_MS:     170,
  PALM_CLOSE_MS:    270,
  LOST_MS:          1500,  // right hand tracking lost this long while active → auto-release
  BASE_FRAC:        0.60,
  SCALE_START:      0.8,
  SCALE_MAX:        2.5,
  SCALE_RAMP:       0.015,
  ANCHOR_EMA:       0.4,
  RELEASE_MS:       400,
});

// ─── Fireball effect (Sasuke, S17) ───────────────────────────────────────────
// Directional flame breathed from the mouth. Unlike the round orbs, the jet is
// anchored by its origin edge at the mouth and extends horizontally outward.
export const FIREBALL = Object.freeze({
  BASE_FRAC:    1.15,  // flame WIDTH = BASE_FRAC * canvas.height * scale (wide jet)
  SCALE_START:  0.45,
  SCALE_MAX:    1.6,
  SCALE_RAMP:   0.045, // fast scale-in (~300ms to full)
  ANCHOR_EMA:   0.4,   // smoothing on the mouth anchor
  RELEASE_MS:   400,   // fade-out on mouth close / cap
  BURST_MS:     420,   // ignition front-burst full-frame flash duration
  BURST_ALPHA:  0.35,  // peak alpha of the ignition flash
  SHAKE:        true,  // ignition screen shake (owner decision 2026-11-08)
  SHAKE_PX:     6,     // peak offset at 720p (scaled by S)
  SHAKE_MS:     250,
});

// ─── Sharingan procedural eyes (Sasuke, S18) ─────────────────────────────────
// Drawn on eye-contour landmarks (Holistic has no iris refinement by default), so
// the iris center/size is approximated from the eye corners + lids. Flag-gated:
// flip ENABLED false if it ever looks uncanny (user-mandated quality gate).
export const SHARINGAN = Object.freeze({
  ENABLED:     true,
  IRIS_FRAC:   0.58,   // iris radius = IRIS_FRAC * half eye-width
  ALPHA:       0.92,
  SPIN:        0.035,  // tomoe rotation rad/frame
  BLINK_RATIO: 0.14,   // eye-open (height/width) below this = blinking → skip that eye
  EMA:         0.5,    // center smoothing
  IRIS_COLOR:  '#C1121C', // sharingan red
  RING_COLOR:  '#6d0d0d', // dark outer ring
  SCALE_IN_MS: 300,    // grow-in when Sasuke is confirmed
});

// ─── Camera ─────────────────────────────────────────────────────────────────────
// PREF picks the requested capture resolution. Drop to '720' if 1080p can't hold
// FPS ≥ 20 on the target machine (HUD FPS counter is the gauge). Backing-store
// scaling is resolution-independent (S = canvas.height/720), so either is safe.
export const CAMERA = Object.freeze({
  PREF:   '1080',   // '1080' | '720'
  WIDTH:  1280,     // 720p fallback
  HEIGHT: 720,
  HD_WIDTH:  1920,  // 1080p preferred
  HD_HEIGHT: 1080,
  // ── Robustness (S18) ──
  LOST_MS:         3000,  // no processed frame this long (tab visible) → "camera lost" overlay + reconnect
  RETRY_MS:        2500,  // reconnect attempt interval while lost
  STALL_MS:        10000, // camera track live but no processed frame this long → restart pipeline
  FIRST_FRAME_MS:  45000, // no first tracked frame this long after camera start → error overlay
  SEND_ERRORS_MAX: 30,    // consecutive tracking (Holistic) failures before showing an error overlay
  // ── 1080p → 720p auto-fallback (owner decision 2026-11-08) ──
  AUTO_FALLBACK:   true,
  FALLBACK: Object.freeze({
    MIN_FPS:    20,    // below this…
    SUSTAIN_MS: 5000,  // …continuously for this long…
    GRACE_MS:   6000,  // …ignoring the first seconds after camera start (models warming up)
  }),
});

/** Requested capture dimensions per CAMERA.PREF. */
export function cameraDims() {
  return CAMERA.PREF === '720'
    ? { width: CAMERA.WIDTH,    height: CAMERA.HEIGHT }
    : { width: CAMERA.HD_WIDTH, height: CAMERA.HD_HEIGHT };
}

// ─── Audio (S18) ──────────────────────────────────────────────────────────────
// Clips come from different sources (mean loudness −11 dB … −21 dB measured with ffmpeg
// volumedetect), so each is scaled at decode time to TARGET_RMS (audio-norm.js); call-site
// volumes then express the intended mix on equal-loudness clips.
export const AUDIO = Object.freeze({
  TARGET_RMS:        0.13,  // ≈ median clip loudness → overall level unchanged
  MIN_NORM:          0.25,  // never attenuate a clip more than this…
  MAX_NORM:          4,     // …or boost it more than this
  SILENCE:           0.001, // samples below this don't count towards loudness
  MASTER_GAIN:       0.9,
  COMP_THRESHOLD_DB: -12,   // master compressor: stacked clone pops can't clip
  COMP_RATIO:        4,
  SHARINGAN_VOL:     0.7,
  JUTSU_VOL:         0.8,   // Rasengan, Chidori and Fireball while they run
});

// ─── Recording (S19) ──────────────────────────────────────────────────────────
export const RECORD = Object.freeze({
  FPS:       30,
  VIDEO_BPS: 8_000_000,     // ~8 Mbps: crisp 1080p effects without huge files
});

// ─── Idle hints + character chip (S18) ───────────────────────────────────────
// Shown in IDLE once a character is chosen: cycle through how to cast that character's
// jutsu. Short, white text on a dark pill (D-03). Keyboard fallbacks are in the README.
export const HINTS = Object.freeze({
  DELAY_MS: 1500,   // idle this long before hints appear (no flashing between jutsu)
  CYCLE_MS: 4500,   // each hint stays this long
  FADE_MS:  400,
  ALPHA:    0.9,
  naruto: Object.freeze([
    'Shadow Clone: hold the cross seal (Kage Bunshin)',
    'Rasengan: left hand two fingers up, then open your right palm',
    'Release: left hand two fingers up while the clones are out',
    'Change character: make two fists',
  ]),
  sasuke: Object.freeze([
    'Chidori: Ox → Hare → Monkey, then open your right palm',
    'Fireball: Serpent → Ram → Monkey → Boar → Horse → Tiger, then open your mouth',
    'Change character: make two fists',
  ]),
});
export const CHIP = Object.freeze({
  RADIUS:   26,     // px at 720p (× S)
  RING:     3,
  PULSE_MS: 1600,
});

// ─── Demo mode v2 (S19) ───────────────────────────────────────────────────────
export const DEMO = Object.freeze({
  CURSOR_HIDE_MS:  2000,  // demo mode: hide the mouse cursor after this long without movement
  LETTERBOX_ASPECT: 2.39, // 'B' toggles cinematic bars (drawn on the HUD → recorded)
});

// ─── Performance ──────────────────────────────────────────────────────────────
export const PERF = Object.freeze({
  FPS_EMA: 0.1,   // smoothing for the fps estimate (HUD counter + 720p auto-fallback gauge)
});

// ─── HUD reference metrics (px, at 720p; scale by S = canvas.height/720 in S12) ─
export const HUD = Object.freeze({
  REF_HEIGHT: 720,          // reference height the raw px metrics were authored against
  SIGN_HYSTERESIS_FRAMES: 3, // displayed sign changes only after N consecutive new-class frames
});

// Frozen aggregate for convenient default import.
const config = Object.freeze({
  CHAKRA, CHAKRA_DEFAULT, ENGINE, SEQUENCES, REFINE, MODEL, CAROUSEL, GESTURE, RELEASE, CAMERA, HUD, PERF, AUDIO, RECORD, HINTS, CHIP, DEMO,
});
export default config;
