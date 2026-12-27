// fx-draw.js — the jutsu effects, drawn in code (no video files).
//
// Every painter is a pure function of time: same t + seed → same picture. That keeps them free
// of per-effect state, frame-rate independent, and easy to reuse or test. Coordinates are in
// canvas px; `size` is the effect's width. Call them with any transform already applied.

const TAU = Math.PI * 2;

/** Cheap deterministic random in [0, 1) from two integers. */
export function hash(a, b = 0) {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Soft round sprites are drawn thousands of times: render each colour once.
const sprites = new Map();
function glowSprite(rgb) {
  let c = sprites.get(rgb);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(0.35, `rgba(${rgb},.55)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  sprites.set(rgb, c);
  return c;
}

/** A soft light of radius r. */
export function glow(ctx, x, y, r, rgb, alpha = 1) {
  if (!(r > 0) || !(alpha > 0)) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(glowSprite(rgb), x - r, y - r, r * 2, r * 2);
}

/** Jagged bolt from a to b by midpoint displacement. @returns {number[][]} points */
export function bolt(ax, ay, bx, by, rough, seed, depth = 5) {
  let pts = [[ax, ay], [bx, by]];
  let amp = Math.hypot(bx - ax, by - ay) * rough;
  for (let d = 0; d < depth; d++) {
    const next = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const o = (hash(seed + i * 31, d) - 0.5) * amp;
      next.push([(x0 + x1) / 2 - (y1 - y0) / len * o, (y0 + y1) / 2 + (x1 - x0) / len * o], pts[i]);
    }
    pts = next;
    amp *= 0.52;
  }
  return pts;
}

function stroke(ctx, pts, width, rgb, alpha) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = `rgb(${rgb})`;
  ctx.lineWidth = width;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

/** The layers of each effect, in drawing order; pass a subset to draw only those. */
export const LAYERS = Object.freeze({
  chidori:  Object.freeze(['halo', 'arcs', 'branches', 'core']),
  rasengan: Object.freeze(['halo', 'shell', 'swirl', 'core']),
  fire:     Object.freeze(['halo', 'smoke', 'flame', 'embers']),
});

/** A crackling ball of lightning. t in seconds. */
export function drawChidori(ctx, x, y, size, t, { rgb = '150,190,255', layers = LAYERS.chidori, seed = 1 } = {}) {
  const r = size / 2;
  const tick = Math.floor(t * 22);                 // lightning jumps, it doesn't glide
  const flick = 0.8 + 0.2 * hash(tick, seed);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = ctx.lineJoin = 'round';
  if (layers.includes('halo')) {
    glow(ctx, x, y, r * 1.5, rgb, 0.34 * flick);
    glow(ctx, x, y, r * 0.8, rgb, 0.45 * flick);
  }
  const main = layers.includes('arcs'), side = layers.includes('branches');
  for (let i = 0; (main || side) && i < 13; i++) {
    const s = seed * 977 + tick * 53 + i * 17;
    if (hash(s, 9) < 0.25) continue;               // not every arc fires every tick
    const a = (i / 13 + hash(s, 1) * 0.09) * TAU;
    const len = r * (0.55 + 0.75 * hash(s, 2) ** 2);
    const pts = bolt(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, 0.34, s);
    if (main) {
      stroke(ctx, pts, size * 0.018, rgb, 0.3);
      stroke(ctx, pts, size * 0.0055, '235,244,255', 0.95);
    }
    if (side) {
      for (let k = 0; k < 2; k++) {
        const [px, py] = pts[Math.floor(pts.length * (0.35 + 0.4 * hash(s, 20 + k)))];
        const b = a + (hash(s, 30 + k) - 0.5) * 2.2, bl = len * 0.42 * hash(s, 40 + k);
        const tw = bolt(px, py, px + Math.cos(b) * bl, py + Math.sin(b) * bl, 0.4, s + 7 + k, 4);
        stroke(ctx, tw, size * 0.008, rgb, 0.3);
        stroke(ctx, tw, size * 0.003, '225,238,255', 0.8);
      }
    }
  }
  if (layers.includes('core')) {
    glow(ctx, x, y, r * 0.42, '235,244,255', 0.95 * flick);
    glow(ctx, x, y, r * 0.2, '255,255,255', 1);
  }
  ctx.restore();
}

/** A spinning sphere of wind and light. */
export function drawRasengan(ctx, x, y, size, t, { rgb = '90,170,255', layers = LAYERS.rasengan } = {}) {
  const r = size / 2 * 0.72;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  if (layers.includes('halo')) glow(ctx, x, y, r * 1.7, rgb, 0.45 + 0.06 * Math.sin(t * 9));
  if (layers.includes('shell')) {
    const g = ctx.createRadialGradient(x, y, r * 0.35, x, y, r);
    g.addColorStop(0, `rgba(${rgb},.06)`); g.addColorStop(0.8, `rgba(${rgb},.34)`);
    g.addColorStop(0.95, `rgba(${rgb},.75)`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.globalAlpha = 1; ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  if (layers.includes('swirl')) {
    // Streaks run round tilted circles inside the ball; each circle has its own axis and speed.
    const lean = -0.5 + 0.35 * Math.sin(t * 1.3);  // the whole flow leans one way and slowly rolls
    for (let i = 0; i < 44; i++) {
      const tilt = lean + (hash(i, 1) - 0.5) * 0.7, squash = 0.1 + 0.85 * hash(i, 2) ** 1.4;
      const rad = r * (0.3 + 0.66 * hash(i, 3) ** 0.7), spin = t * (8 + 7 * hash(i, 4)) + hash(i, 5) * TAU;
      const span = 0.5 + 1.3 * hash(i, 6), dim = 0.35 + 0.65 * hash(i, 7);
      for (const [w, c, a] of [[0.022, rgb, 0.22 * dim], [0.0045, '225,242,255', 0.7 * dim]]) {
        ctx.globalAlpha = a; ctx.lineWidth = size * w; ctx.strokeStyle = `rgb(${c})`;
        ctx.beginPath(); ctx.ellipse(x, y, rad, rad * squash, tilt, spin, spin + span); ctx.stroke();
      }
    }
  }
  if (layers.includes('core')) {
    glow(ctx, x, y, r * 0.55, '215,236,255', 0.8);
    glow(ctx, x, y, r * 0.24, '255,255,255', 1);
  }
  ctx.restore();
}

/**
 * A jet of fire leaving (x, y). `size` is its length; `angle` its direction (0 = +x).
 * `age` is seconds since ignition, so the jet grows out of the mouth instead of popping in.
 */
export function drawFire(ctx, x, y, size, t, { angle = 0, age = 10, layers = LAYERS.fire, seed = 3 } = {}) {
  const LIFE = 0.95;                               // seconds for a puff to travel the jet
  const N = 300;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  // Position and age of puff i: birth times are staggered so the stream is continuous.
  const puff = (i, life, spread) => {
    const clock = t / life + i / N;
    const cycle = Math.floor(clock), u = clock - cycle, s = i * 13 + cycle * 7 + seed;
    if (u * life > age) return null;               // not emitted yet
    const along = size * (0.04 + 0.92 * u ** 0.8) * (0.55 + 0.5 * hash(s, 1));
    const wide = size * spread * (0.03 + u ** 0.95);
    const across = (hash(s, 2) - 0.5) * wide * 2 + Math.sin(t * 6 + u * 9 + i) * wide * 0.16;
    const up = -size * 0.1 * u * u;                // hot air rises
    return { u, s, px: x + ca * along - sa * across, py: y + sa * along + ca * across + up };
  };
  ctx.save();
  if (layers.includes('smoke')) {
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < N; i += 5) {
      const p = puff(i, LIFE * 1.35, 0.26);
      if (p && p.u > 0.45) glow(ctx, p.px, p.py - size * 0.05, size * (0.05 + 0.13 * p.u), '38,22,18', 0.3 * (1 - p.u));
    }
  }
  ctx.globalCompositeOperation = 'lighter';
  if (layers.includes('halo')) {
    const k = Math.min(1, age * 3), f = 0.9 + 0.1 * hash(Math.floor(t * 18), seed);
    glow(ctx, x + ca * size * 0.42, y + sa * size * 0.42, size * 0.62 * k, '255,96,20', 0.3 * f);
  }
  if (layers.includes('flame')) {
    for (let i = 0; i < N; i++) {
      const p = puff(i, LIFE, 0.2);
      if (!p) continue;
      const { u, s } = p, rad = size * (0.016 + 0.085 * u ** 0.8) * (0.45 + 0.95 * hash(s, 3) ** 1.6);
      // Puffs are stretched along the jet, so they read as tongues and not as beads.
      const fade = Math.min(1, u * 9) * (1 - u) ** 1.1 * (0.45 + 0.55 * hash(s, 4));
      ctx.save();
      ctx.translate(p.px, p.py);
      ctx.rotate(angle + (hash(s, 2) - 0.5) * 0.9 + Math.sin(t * 5 + i) * 0.25);
      ctx.scale(1.9, 0.8);
      glow(ctx, 0, 0, rad * 1.3, '205,38,6', 0.34 * fade);
      if (u < 0.85) glow(ctx, 0, 0, rad * 0.75, '255,112,16', 0.3 * fade);
      if (u < 0.5) glow(ctx, 0, 0, rad * 0.45, '255,214,120', 0.36 * (1 - u / 0.5));
      ctx.restore();
    }
  }
  if (layers.includes('embers')) {
    for (let i = 0; i < 46; i++) {
      const p = puff(i * 3, LIFE * 1.5, 0.34);
      if (p) glow(ctx, p.px, p.py, size * 0.0075 * (1.4 - p.u), '255,190,90', (1 - p.u) * (0.5 + 0.5 * hash(p.s, 8)));
    }
  }
  ctx.restore();
}

/** One smoke puff, u = 0…1 over its life. */
export function drawPuff(ctx, x, y, size, u, seed = 0) {
  if (u < 0 || u >= 1) return;
  ctx.save();
  for (let i = 0; i < 9; i++) {
    const a = hash(seed, i) * TAU, d = size * 0.42 * hash(seed, i + 20) * (0.35 + u ** 0.5);
    const shade = 205 + Math.round(45 * hash(seed, i + 40));
    glow(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d - size * 0.18 * u,
      size * (0.2 + 0.2 * hash(seed, i + 60)) * (0.6 + 0.7 * u), `${shade},${shade},${shade}`, 0.8 * (1 - u) ** 1.3);
  }
  ctx.restore();
}
