// character-select.js — choosing a ninja: Naruto or Sasuke. Logic only; hud.js draws view().
//
// Open:     both hands make fists (same frame), or `c`
// Browse:   config CAROUSEL.SCROLL_MODE — 'index' (default: left index finger points and moves),
//           'palm' or 'twofinger' (legacy)
// Choose:   left open palm held for CONFIRM_MS, or Enter, or a click (choose())
// Close:    by itself shortly after a choice; left thumb up closes sooner
//
//   IDLE → [two fists] → OPEN → [chosen] → CLOSING → IDLE

import { frameK, lerpK } from './anim.js';
import { CAROUSEL } from './config.js';

const SLIDE_OUT_MS     = CAROUSEL.SLIDE_OUT_MS;
const LOCK_CLOSE_MS    = CAROUSEL.LOCK_CLOSE_MS;
const CONFIRM_MS       = CAROUSEL.CONFIRM_MS;
const GESTURE_DELAY_MS = CAROUSEL.GESTURE_DELAY_MS;
const REOPEN_COOLDOWN  = CAROUSEL.REOPEN_COOLDOWN;
const LERP_FACTOR        = CAROUSEL.LERP_FACTOR;
const SCROLL_SENSITIVITY = CAROUSEL.SCROLL_SENSITIVITY;
const OPEN_FRAMES      = CAROUSEL.OPEN_FRAMES;
const RETRIGGER_LOCK_MS = CAROUSEL.RETRIGGER_LOCK_MS;
const SCROLL_MODE      = CAROUSEL.SCROLL_MODE;
const EMA_ALPHA        = CAROUSEL.EMA_ALPHA;
const PAGE_DX          = CAROUSEL.PAGE_DX;
const PAGE_COOLDOWN_MS = CAROUSEL.PAGE_COOLDOWN_MS;
const STILL_EPS        = CAROUSEL.STILL_EPS;

const STATE = Object.freeze({ IDLE: 'idle', OPEN: 'open', CLOSING: 'closing' });

const PERSIST_KEY = 'selectedCharacter';   // localStorage key for the confirmed character (B8)

/** Left to right, as they stand on the screen. */
const CHARACTERS = [{ id: 'naruto' }, { id: 'sasuke' }];

export default class CharacterSelect {
  constructor() {
    this._state         = STATE.IDLE;
    // Highlighted card during carousel navigation (NOT the confirmed pick).
    this._selected      = 'naruto';
    // B8: the CONFIRMED character. null until the user explicitly locks one in.
    // A persisted value counts as confirmed (restored below).
    this._confirmedChar = null;
    this._loadPersisted();

    // Scroll
    this._scrollX       = 0;
    this._targetScrollX = 0;

    // Confirmation sub-state (within OPEN)
    this._confirming    = false;
    this._confirmStart  = 0;
    this._locked        = false;

    this._closedAt      = 0;          // when the closing slide ends

    // Scroll delta anchoring
    this._scrollAnchorX   = 0.5;
    this._scrollBaseX     = 0;

    // Track previous frame gestures (rising-edge detection)
    this._lastDualFist    = false;
    this._lastScrollGest  = false;    // NOT updated during gesture delay — see update()
    this._dualFistFrames  = 0;        // consecutive dual-fist frames (open debounce, S14)

    // Palm-swipe paging state (S14)
    this._emaX            = null;     // EMA-smoothed left-hand x
    this._lastEmaX        = null;
    this._pageAnchorX     = 0;        // x where the current page began
    this._pageCooldownUntil = 0;      // earliest time to page again
    this._stillStart      = 0;        // when the palm started holding still (confirm accrual)
    this._lockedAt        = 0;        // when the choice was made

    // Timestamp when OPEN was entered (or re-animated) — gates scroll/confirm
    this._openedAt      = 0;

    // Cooldown: earliest time a new open is allowed after close
    this._reopenAfter   = 0;
  }

  /**
   * @returns {'naruto'|'sasuke'|null} The CONFIRMED character, or null until the user
   * explicitly locks one in (B8). Engine with null activates no jutsu.
   */
  getSelectedCharacter() { return this._confirmedChar; }

  /** @returns {boolean} True once a character has been confirmed (this session or persisted). */
  hasConfirmed() { return this._confirmedChar !== null; }

  /** Restore a previously-confirmed character from localStorage. Restoring = confirmed. */
  _loadPersisted() {
    try {
      const saved = localStorage.getItem(PERSIST_KEY);
      if (saved && CHARACTERS.some(c => c.id === saved)) {
        this._confirmedChar = saved;
        this._selected      = saved;   // highlight the restored pick when carousel opens
      }
    } catch { /* localStorage unavailable — start unconfirmed */ }
  }

  /** Persist + mark a character as confirmed. */
  _confirm(id) {
    this._selected      = id;
    this._confirmedChar = id;
    this._locked        = true;
    this._confirming    = false;
    this._lockedAt      = performance.now();
    try { localStorage.setItem(PERSIST_KEY, id); } catch { /* ignore */ }
    console.log(`[character-select] confirmed: ${id}`);
  }

  /** Choose without the menu or by clicking in it. Unknown ids are ignored. */
  choose(id) {
    if (!CHARACTERS.some(c => c.id === id)) return;
    this._confirm(id);
    if (this._state === STATE.OPEN) this._closeMenu(performance.now());
  }

  /** What the menu shows: which ninja is highlighted, how far the palm hold is (0..1), and whether it is done. */
  view(now = performance.now()) {
    return {
      open: this._state === STATE.OPEN,
      id: this._locked ? this._confirmedChar : CHARACTERS[Math.max(0, Math.min(CHARACTERS.length - 1, Math.round(this._targetScrollX)))].id,
      ratio: this._locked ? 1 : this._confirming ? Math.min(1, (now - this._confirmStart) / CONFIRM_MS) : 0,
      locked: this._locked,
    };
  }

  /** @returns {boolean} True while carousel overlay is visible — MLP detection should be skipped. */
  isActive() { return this._state !== STATE.IDLE; }

  /**
   * Update state machine. Call every frame.
   * @param {{ isDualFist, isLeftTwoFingers, isLeftOpenPalm, isLeftThumbUp, leftHandX }} g
   */
  update(g) {
    const now = performance.now();

    // Open debounce (S14): require OPEN_FRAMES consecutive dual-fist frames so a
    // single flickering fist can't repeatedly re-trigger / restart the slide-in.
    this._dualFistFrames = g.isDualFist ? this._dualFistFrames + 1 : 0;
    const dualFistHeld = this._dualFistFrames === OPEN_FRAMES;  // fire once, on the crossing frame

    // ── State machine ─────────────────────────────────────────────────────────────
    switch (this._state) {
      case STATE.IDLE:
        if (dualFistHeld && now >= this._reopenAfter) {
          this._openMenu(now);
        }
        break;

      case STATE.OPEN: {
        // A choice closes the menu; a thumb up closes it at once.
        if (this._locked && (g.isLeftThumbUp || now - this._lockedAt >= LOCK_CLOSE_MS)) {
          this._closeMenu(now);
          break;
        }

        // Again: dual-fist held again while open → start over, but only
        // after RETRIGGER_LOCK_MS so flicker can't keep resetting it.
        if (dualFistHeld && now - this._openedAt >= RETRIGGER_LOCK_MS) {
          this._openMenu(now);
          break;
        }

        // Gesture delay: ignore scroll/confirm while the menu is still opening
        const menuAge = now - this._openedAt;
        if (menuAge >= GESTURE_DELAY_MS && !this._locked) {
          if      (SCROLL_MODE === 'index') this._updateIndexSwipe(g, now);
          else if (SCROLL_MODE === 'palm')  this._updatePalmSwipe(g, now);
          else                              this._updateTwoFingerScroll(g, now);
        } else if (this._locked) {
          this._confirming = false;
        }

        // Exponential settle, frame-rate independent (LERP_FACTOR is per 30fps frame).
        const kk = frameK(this._lastLerp ? now - this._lastLerp : NaN);
        this._lastLerp = now;
        this._scrollX += (this._targetScrollX - this._scrollX) * lerpK(LERP_FACTOR, kk);
        break;
      }

      case STATE.CLOSING:
        if (now >= this._closedAt) { this._state = STATE.IDLE; this._reopenAfter = now + REOPEN_COOLDOWN; }
        break;
    }

    this._lastDualFist = g.isDualFist;
  }

  /**
   * Palm-swipe paging + hold-to-confirm (S14 default). A moving open palm pages
   * ±1 (discrete, premium with 2 cards); a palm held still accrues the confirm.
   */
  _updatePalmSwipe(g, now) {
    if (!g.isLeftOpenPalm) {
      // Palm gone → reset smoothing + cancel confirm (B18: never strand)
      this._emaX = this._lastEmaX = null;
      this._confirming = false;
      this._stillStart = 0;
      return;
    }
    // Rising edge of palm → seed EMA + anchors
    if (this._emaX === null) {
      this._emaX = this._lastEmaX = g.leftHandX;
      this._pageAnchorX = g.leftHandX;
      this._stillStart  = now;
      this._confirming  = false;
      return;
    }
    this._lastEmaX = this._emaX;
    this._emaX     = this._emaX + EMA_ALPHA * (g.leftHandX - this._emaX);

    const dxFromAnchor = this._emaX - this._pageAnchorX;
    const frameMove    = Math.abs(this._emaX - this._lastEmaX);

    if (now >= this._pageCooldownUntil && Math.abs(dxFromAnchor) >= PAGE_DX) {
      // Page ±1 in the direction of travel (same mapping as before: +x → +index)
      const dir = dxFromAnchor > 0 ? 1 : -1;
      this._targetScrollX = Math.max(0, Math.min(CHARACTERS.length - 1, Math.round(this._targetScrollX) + dir));
      this._pageAnchorX      = this._emaX;
      this._pageCooldownUntil = now + PAGE_COOLDOWN_MS;
      this._confirming = false;      // movement cancels confirm
      this._stillStart = 0;
      return;
    }

    // Not paging: if the palm is holding still, accrue the confirm hold.
    if (frameMove < STILL_EPS) {
      if (!this._confirming) {
        this._confirming   = true;
        this._confirmStart = now;
        this._targetScrollX = Math.round(this._scrollX);  // snap to nearest card to confirm
      } else if (now - this._confirmStart >= CONFIRM_MS) {
        const idx = Math.max(0, Math.min(CHARACTERS.length - 1, Math.round(this._scrollX)));
        this._confirm(CHARACTERS[idx].id);
      }
    } else {
      // Drifting but not enough to page → restart the still timer, don't confirm yet
      this._confirming = false;
      this._pageAnchorX = this._emaX;  // re-anchor so slow drift accumulates toward a page
    }
  }

  /**
   * Index-point swipe paging + open-palm confirm (default). Distinct gestures so
   * swiping never triggers a select: a moving LEFT INDEX FINGER (point) pages ±1;
   * an OPEN PALM held still confirms. Fixes the palm-mode conflict where opening
   * the palm to swipe would immediately select the current card.
   */
  _updateIndexSwipe(g, now) {
    // Confirm branch — open palm held selects the current card (no movement needed).
    if (g.isLeftOpenPalm) {
      this._emaX = this._lastEmaX = null;    // drop swipe smoothing while confirming
      if (!this._confirming) {
        this._confirming    = true;
        this._confirmStart  = now;
        this._targetScrollX = Math.round(this._scrollX);  // snap to the card being confirmed
      } else if (now - this._confirmStart >= CONFIRM_MS) {
        const idx = Math.max(0, Math.min(CHARACTERS.length - 1, Math.round(this._scrollX)));
        this._confirm(CHARACTERS[idx].id);
      }
      return;
    }
    this._confirming = false;  // not an open palm → never accrue a confirm

    // Swipe branch — a moving pointed index finger pages between characters.
    if (!g.isLeftIndexPoint) {
      this._emaX = this._lastEmaX = null;    // hand relaxed → reset smoothing/anchor
      return;
    }
    if (this._emaX === null) {               // rising edge of point → seed EMA + anchor
      this._emaX = this._lastEmaX = g.leftHandX;
      this._pageAnchorX = g.leftHandX;
      return;
    }
    this._lastEmaX = this._emaX;
    this._emaX     = this._emaX + EMA_ALPHA * (g.leftHandX - this._emaX);

    const dxFromAnchor = this._emaX - this._pageAnchorX;
    if (now >= this._pageCooldownUntil && Math.abs(dxFromAnchor) >= PAGE_DX) {
      const dir = dxFromAnchor > 0 ? 1 : -1;
      this._targetScrollX = Math.max(0, Math.min(CHARACTERS.length - 1, Math.round(this._targetScrollX) + dir));
      this._pageAnchorX       = this._emaX;
      this._pageCooldownUntil = now + PAGE_COOLDOWN_MS;
    }
  }

  /** Legacy two-finger delta scroll (config SCROLL_MODE:'twofinger'). */
  _updateTwoFingerScroll(g, now) {
    if (g.isLeftTwoFingers) {
      if (!this._lastScrollGest) {
        this._scrollAnchorX = g.leftHandX;
        this._scrollBaseX   = this._scrollX;
      }
      const delta = (g.leftHandX - this._scrollAnchorX) * SCROLL_SENSITIVITY * (CHARACTERS.length - 1);
      this._targetScrollX = Math.max(0, Math.min(CHARACTERS.length - 1, this._scrollBaseX + delta));
    }
    if (g.isLeftOpenPalm) {
      this._targetScrollX = Math.round(this._scrollX);
      this._scrollX       = this._targetScrollX;
      if (!this._confirming) { this._confirming = true; this._confirmStart = now; }
      else if (now - this._confirmStart >= CONFIRM_MS) {
        const idx = Math.max(0, Math.min(CHARACTERS.length - 1, Math.round(this._scrollX)));
        this._confirm(CHARACTERS[idx].id);
      }
    } else {
      this._confirming = false;
    }
    this._lastScrollGest = g.isLeftTwoFingers;
  }

  /**
   * Handle keyboard input for testing without camera.
   * 'c' open, ArrowLeft/Right scroll, Enter confirm, 'e' or Escape exit.
   */
  handleKey(key) {
    const now = performance.now();
    switch (key) {
      case 'c':
      case 'C':
        if (this._state === STATE.IDLE && now >= this._reopenAfter) this._openMenu(now);
        break;
      case 'ArrowLeft':
        // Page left; let the render-loop LERP spring the visual settle (parity with palm paging).
        if (this._state === STATE.OPEN && !this._locked) {
          this._targetScrollX = Math.max(0, Math.round(this._targetScrollX) - 1);
        }
        break;
      case 'ArrowRight':
        if (this._state === STATE.OPEN && !this._locked) {
          this._targetScrollX = Math.min(CHARACTERS.length - 1, Math.round(this._targetScrollX) + 1);
        }
        break;
      case 'Enter':
        // §G: keyboard confirm is INSTANT (no 600ms hold) and closes the menu,
        // so 'c' then Enter fully selects and returns to IDLE.
        if (this._state === STATE.OPEN && !this._locked) {
          const idx = Math.max(0, Math.min(CHARACTERS.length - 1, Math.round(this._scrollX)));
          this._confirm(CHARACTERS[idx].id);
          this._closeMenu(now);
        }
        break;
      case 'e':
      case 'E':
      case 'Escape':
        if (this._state === STATE.OPEN) this._closeMenu(now);
        break;
    }
  }

  // ─── Private — state transitions ─────────────────────────────────────────────

  _openMenu(now) {
    this._state          = STATE.OPEN;
    this._openedAt       = now;
    this._resetInteraction();
    const initIdx       = Math.max(0, CHARACTERS.findIndex(c => c.id === this._selected));
    this._scrollX       = this._targetScrollX = initIdx;
  }

  /** Clear all transient interaction state (scroll/confirm/palm smoothing). */
  _resetInteraction() {
    this._confirming     = false;
    this._locked         = false;
    this._lastScrollGest = false;
    this._emaX = this._lastEmaX = null;
    this._pageAnchorX = 0;
    this._pageCooldownUntil = 0;
    this._stillStart = 0;
  }

  _closeMenu(now) {
    this._state = STATE.CLOSING;
    this._closedAt = now + SLIDE_OUT_MS;
  }
}
