// sfx.js — the app's sound effects, synthesised in code (no audio files).
// Each maker returns mono samples in [-1, 1]; effects.js levels their loudness when loading.

const TAU = Math.PI * 2;

function make(seconds, rate, fn) {
  const out = new Float32Array(Math.floor(seconds * rate));
  for (let i = 0; i < out.length; i++) out[i] = fn(i / rate);
  // A short fade at both ends: a waveform cut mid-swing is heard as a click.
  const edge = Math.min(out.length >> 1, Math.floor(rate * 0.004));
  for (let i = 0; i < edge; i++) { out[i] *= i / edge; out[out.length - 1 - i] *= i / edge; }
  return out;
}

/** White noise through a one-pole low-pass whose cutoff (Hz) can move over time. */
function noise(rate) {
  let y = 0;
  return cutoff => { y += (1 - Math.exp(-TAU * cutoff / rate)) * (Math.random() * 2 - 1 - y); return y; };
}

export const SFX = Object.freeze({
  /** Jutsu release: a deep drum under a rushing sweep of air. */
  activation(rate) {
    const air = noise(rate); let ph = 0;
    return make(1.1, rate, t => {
      ph += TAU * (46 + 110 * Math.exp(-t * 16)) / rate;
      const drum = Math.sin(ph) * Math.exp(-t * 5.5);
      const sweep = air(300 + 5200 * Math.exp(-((t - 0.16) ** 2) / 0.018)) * 2.2 * Math.exp(-((t - 0.18) ** 2) / 0.05);
      return Math.tanh(1.3 * drum + sweep);
    });
  },
  /** A clone appearing: a soft puff with a falling "pop". */
  clone_pop(rate) {
    const air = noise(rate); let ph = 0;
    return make(0.32, rate, t => {
      ph += TAU * (170 + 620 * Math.exp(-t * 55)) / rate;
      return Math.tanh(Math.sin(ph) * Math.exp(-t * 32) + air(1900) * 2.4 * Math.exp(-t * 15));
    });
  },
  /** Eyes igniting: two detuned tones rising into a shimmer. */
  sharingan(rate) {
    let a = 0, b = 0;
    return make(1.5, rate, t => {
      const f = 150 + 250 * Math.min(1, t / 0.5) ** 2;
      a += TAU * f / rate; b += TAU * f * 1.506 / rate;
      const env = Math.min(1, t / 0.3) * Math.exp(-Math.max(0, t - 0.5) * 3.6);
      return env * (0.5 * Math.sin(a) + 0.32 * Math.sin(b + Math.sin(TAU * 6 * t)) + 0.12 * Math.sin(a * 4));
    });
  },
});
