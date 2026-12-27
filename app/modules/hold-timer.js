// hold-timer.js — "has this been true for N ms?" for gestures (open palm, release sign, mouth).
// Counting frames instead made every gesture 3× slower on a 10 fps laptop than at 30 fps.

export default class HoldTimer {
  /** @param {number} ms  how long the condition must stay true
   *  @param {number} [minFrames]  and over at least this many frames, however slow the camera */
  constructor(ms, minFrames = 2) {
    this._ms = ms;
    this._minFrames = minFrames;
    this.reset();
  }

  reset() { this._since = null; this._frames = 0; }

  /** Advance one frame. @returns {boolean} true on the frame the hold completes (then resets). */
  step(on, now = performance.now()) {
    if (!on) { this.reset(); return false; }
    if (this._since === null) this._since = now;
    this._frames++;
    if (now - this._since < this._ms || this._frames < this._minFrames) return false;
    this.reset();
    return true;
  }
}
