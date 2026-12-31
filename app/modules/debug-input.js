// debug-input.js — Keyboard-driven simulated detector inputs (02-design §G).
//
// Every gesture feature gets a keyboard fallback that goes through the SAME code
// path as the real detector (hard product rule). This module holds the simulated
// state; app.js reads it at the single point where detector outputs are consumed,
// so all downstream state transitions are exercised identically.
//
// Keys (wired in app.js):
//   1..9,0,-,=  hold seal classId 0..11 for INJECT_MS at conf 0.99 (presses queue up)
//   k           inject KageBunshin (12)
//   g           simulate left release sign (release clones / arm rasengan in S15)
//   p           toggle simulated right open palm (chidori/rasengan activate, S15/16)
//   m           toggle simulated mouth-open (fireball, S17)

import { ENGINE, RASENGAN } from './config.js';

const INJECT_MS   = ENGINE.HOLD_MS + 300;          // long enough to count at any frame rate
const RELEASE_MS  = RASENGAN.ARM_HOLD_MS + 150;    // long enough to arm Rasengan or release clones
const QUEUE_MAX   = 6;                             // longest sequence: type it as fast as you like

// Keyboard key → seal classId (0..11). '0' = 9 (Bird), '-' = 10 (Dog), '=' = 11 (Boar).
export const SEAL_KEYMAP = Object.freeze({
  '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5,
  '7': 6, '8': 7, '9': 8, '0': 9, '-': 10, '=': 11,
});

export default class DebugInput {
  constructor() {
    this._queue        = [];   // seals waiting to be held, in order
    this._sealUntil    = 0;    // end of the current seal's hold (0 = not started)
    this._releaseUntil = 0;    // end of the simulated release sign
    this._rightPalm    = false;// toggled right-open-palm sim
    this._rightPalmUsed = false;// 'p' pressed at least once (keyboard-only session)
    this._mouthOpen    = false;// toggled mouth-open sim (S17)
  }

  // ─── Setters (called from keydown) ───────────────────────────────────────────

  /** Queue a seal to be held for INJECT_MS at high confidence. */
  injectSign(classId) { if (this._queue.length < QUEUE_MAX) this._queue.push(classId); }

  /** Simulate the left release sign for RELEASE_MS (one 'g' press). */
  pulseReleaseSign() { this._releaseUntil = performance.now() + RELEASE_MS; }

  toggleRightPalm() { this._rightPalmUsed = true; this._rightPalm = !this._rightPalm; return this._rightPalm; }
  toggleMouthOpen() { this._mouthOpen = !this._mouthOpen; return this._mouthOpen; }

  // ─── Per-frame consumption (called from app.js onResults) ────────────────────

  /**
   * The seal being injected this frame, if any.
   * @returns {{classId:number, confidence:number}|null} override, or null if none active
   */
  consumeSignOverride() {
    if (!this._queue.length) return null;
    const now = performance.now();
    if (!this._sealUntil) this._sealUntil = now + INJECT_MS;
    const classId = this._queue[0];
    if (now >= this._sealUntil) { this._queue.shift(); this._sealUntil = 0; }
    return { classId, confidence: 0.99 };
  }

  /** True while a simulated release sign is active. */
  consumeReleaseSign() {
    return performance.now() < this._releaseUntil;
  }

  isRightPalmSim() { return this._rightPalm; }
  /** True once 'p' has been pressed this session (keyboard-only user has no tracked hand). */
  isRightPalmSimUsed() { return !!this._rightPalmUsed; }
  isMouthOpenSim() { return this._mouthOpen; }

  /** A jutsu is over: the next one must wait for a new palm or mouth. */
  relax() { this._rightPalm = false; this._mouthOpen = false; }

  /** Clear all simulated inputs (e.g. on jutsu reset). */
  clear() {
    this._queue = []; this._sealUntil = 0; this._releaseUntil = 0;
    this._rightPalm = false; this._mouthOpen = false;
  }
}
