// clones.js — where the shadow clones stand, how they arrive and how they leave.
// Pure drawing from elapsed time: no state is kept between frames.
import { CLONES } from './config.js';
import { glow, hash, drawPuff } from './fx-draw.js';

const FADE_IN = 260, FADE_OUT = 200, PUFF = 700;   // ms
const EYE = 0.3;      // height (fraction of the picture) that stays level as clones stand farther back
const DROP = 0.1;     // …and how much lower the farthest ones sit
const FRONT = 0.75;   // from this size up, a clone reaches the bottom edge like the player does

/** 0 = next to the player, 1 = as far back as it goes. */
const depthOf = (scale) => Math.min(1, (1 - scale) / 0.55);

/** Delay of the newest clone that is out `here` ms after the seal; 0 if none is. */
export const lastOut = (here) => CLONES.reduce((m, c) => (c.delay <= here ? Math.max(m, c.delay) : m), 0);
/** How long the clones that are out need to leave, newest first, smoke included. */
export const leaveMs = (here) => {
  const last = lastOut(here);
  return last ? last - Math.min(...CLONES.map((c) => c.delay)) + PUFF : 0;
};

/**
 * Where a clone's middle and bottom edge go. Each side shares the room the player leaves on it, so
 * the group stays in view and evenly spread when the player doesn't sit in the middle. A side never
 * gets less than a fifth of the picture, or a player at the edge would squeeze its clones together.
 * @param {{x:number, scale:number}} c
 * @param {{left:number, right:number, center:number, height:number}} view
 */
export function placeClone(c, view) {
  const fifth = (view.right - view.left) / 5;
  const middle = Math.min(view.right - fifth, Math.max(view.left + fifth, view.center));
  const room = c.x < 0 ? middle - view.left : view.right - middle;
  const bottom = c.scale >= FRONT ? 1 : EYE + (1 - EYE) * c.scale + DROP * depthOf(c.scale);
  return { x: middle + c.x * room, y: bottom * view.height };
}

let layer = null;
/** The player with the shade of one row: farther rows are darker and fade into the mist below. */
function shaded(person, scale) {
  layer ??= document.createElement('canvas');
  const w = person.width, h = person.height, g = layer.getContext('2d');
  if (layer.width !== w || layer.height !== h) { layer.width = w; layer.height = h; }
  g.globalCompositeOperation = 'copy';
  g.drawImage(person, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = `rgba(22,24,38,${0.42 * depthOf(scale)})`;
  g.fillRect(0, 0, w, h);
  if (scale < FRONT) {
    const fade = g.createLinearGradient(0, h * 0.7, 0, h);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = fade;
    g.fillRect(0, h * 0.7, w, h * 0.3);
  }
  g.globalCompositeOperation = 'source-over';
  return layer;
}

/**
 * Draw every clone that is out, farthest first. Draw the player on top afterwards.
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLCanvasElement} person  the player on a transparent background, as large as the picture
 * @param {{left:number, right:number, center:number, height:number}} view  the visible part of that
 *        picture and the player's middle, in its pixels
 * @param {number} here  ms since the seal
 * @param {number} gone  ms since the clones were sent away, or -1
 * @param {boolean} [calm]  no smoke bursts (reduced motion)
 */
export function drawClones(ctx, person, view, here, gone, calm = false) {
  const last = lastOut(gone < 0 ? here : here - gone), h = view.height;
  let row = null;
  for (let i = CLONES.length - 1; i >= 0; i--) {
    const c = CLONES[i];
    if (c.delay > last) continue;
    const age = here - c.delay, left = gone < 0 ? -1 : gone - (last - c.delay);   // newest leaves first
    const alpha = Math.min(1, age / FADE_IN) * (left > 0 ? Math.max(0, 1 - left / FADE_OUT) : 1);
    const { x, y } = placeClone(c, view), s = c.scale;
    if (alpha > 0) {
      if (row !== s) { shaded(person, s); row = s; }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.scale(c.flip ? -s : s, s);
      ctx.drawImage(layer, -view.center, -h);
      ctx.restore();
      if (s < FRONT) {                                 // mist where the far ones stand
        ctx.save();
        for (let k = 0; k < 5; k++) {
          const drift = calm ? 0 : Math.sin(here / 1700 + k * 2 + i) * 0.02;
          glow(ctx, x + (hash(i, k) - 0.5 + drift) * h * 0.62 * s, y + (hash(i, k + 9) - 0.6) * h * 0.08,
            h * (0.09 + 0.09 * hash(i, k + 5)), '206,210,222', 0.26 * alpha);
        }
        ctx.restore();
      }
    }
    const u = (left >= 0 ? left : age) / PUFF;
    if (calm || u >= 1) continue;
    for (let k = 0; k < 3; k++) drawPuff(ctx, x + (k - 1) * h * 0.13 * s, y - h * s * (0.42 + 0.16 * (k % 2)), h * 0.42 * s, u, i * 3 + k);
  }
}
