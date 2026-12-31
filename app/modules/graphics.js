// graphics.js — is WebGL there, and is it still alive? The hand tracker cannot run without it.
//
// A browser can refuse WebGL on a good computer: after its graphics process has crashed a few times it
// switches graphics off until it is closed, so reloading the page does not help. And a crash while playing
// kills the tracker without any error: it keeps answering, but sees no hands. So ask before starting the
// tracker, and keep one tiny context open that dies together with the tracker's and says so.
//
// The browser reports a crash a moment after it happened. A picture given to the tracker in between can crash
// the whole tab, so ask alive() right before every send().

export const GRAPHICS_OFF = Object.freeze({
  title:  'Graphics are off in this browser',
  detail: 'Hand tracking needs them. Browsers switch them off after a graphics crash, and a reload does not bring them back. '
        + 'Close every window of this browser and open it again. Still off? Turn on graphics acceleration in its settings.',
});

/**
 * @param {() => void} onLost  called once if the graphics die later
 * @returns {{alive: () => boolean, close: () => void}|null}  null when the browser gives no WebGL
 */
export function watchGraphics(onLost, canvas = document.createElement('canvas')) {
  canvas.width = canvas.height = 1;
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  if (!gl || gl.isContextLost()) return null;
  let open = true;
  canvas.addEventListener('webglcontextlost', () => { if (open) { open = false; onLost(); } });
  return {
    alive: () => open && !gl.isContextLost(),
    close() {
      if (!open) return;
      open = false;
      gl.getExtension('WEBGL_lose_context')?.loseContext();   // browsers allow only a few at a time
    },
  };
}

/** The tracker reports missing graphics with a blocking popup and carries on. Make that an ordinary error. */
export function noTrackerPopups(win = window) {
  const alert = win.alert;
  win.alert = message => {
    if (/WebGL canvas context/.test(message)) throw new Error(message);
    alert.call(win, message);
  };
}
