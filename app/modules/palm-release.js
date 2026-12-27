// palm-release.js — decides when a hand-anchored jutsu (Rasengan, Chidori) should release.
//
// Two different signals end the jutsu:
//   - the user CLOSES the palm: a present hand that is not open for PALM_CLOSE_MS;
//   - the hand is GONE: tracking lost for LOST_MS (arm dropped, walked away).
// MediaPipe drops hands for a few frames during fast motion. Those dropout frames must not
// count as "closed", otherwise a jutsu dies ~270ms into a dropout. Pure logic, no DOM.

import HoldTimer from './hold-timer.js';

export default class PalmReleaseTracker {
  /** @param {{PALM_CLOSE_MS:number, LOST_MS:number}} cfg */
  constructor(cfg) {
    this._closed = new HoldTimer(cfg.PALM_CLOSE_MS);
    this._lost   = new HoldTimer(cfg.LOST_MS);
  }

  reset() { this._closed.reset(); this._lost.reset(); }

  /**
   * Advance one frame.
   * @param {boolean} present  right hand tracked this frame (or keyboard sim in use)
   * @param {boolean} open     right palm open this frame
   * @returns {boolean} true on the frame the jutsu should release (tracker then resets)
   */
  step(present, open, now = performance.now()) {
    const closed = this._closed.step(present && !open, now);
    const lost   = this._lost.step(!present && !open, now);
    if (closed || lost) this.reset();
    return closed || lost;
  }
}
