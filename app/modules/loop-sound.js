// loop-sound.js — the running sound of a jutsu: an opening, then a loop until it is released.
// The files share one layout (see LOOP), with the seam already blended into the audio.

export const LOOP = Object.freeze({ START_S: 1.5, END_S: 5.0, FADE_S: 0.35 });

/**
 * Start `buffer` on `out`. @returns {() => void} stop: fades out; calling it twice is harmless.
 */
export function startLoop(ctx, out, buffer, volume = 1) {
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  src.buffer = buffer;
  src.loop = true;
  src.loopStart = LOOP.START_S;
  src.loopEnd = LOOP.END_S;
  gain.gain.value = volume;
  src.connect(gain);
  gain.connect(out);
  src.start();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.linearRampToValueAtTime(0, t + LOOP.FADE_S);
    src.stop(t + LOOP.FADE_S);
  };
}
