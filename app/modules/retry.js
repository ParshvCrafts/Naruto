// retry.js — retry a flaky download with exponential backoff.
// A 404 is permanent, so it fails at once; anything else (dropped connection, 5xx) is retried.

export function isPermanent(err) { return /\b404\b|not found/i.test(String(err?.message ?? err)); }

/**
 * @param {() => Promise<T>} task
 * @param {{attempts?:number, backoffMs?:number, sleep?:(ms:number)=>Promise<void>}} [opts]
 * @returns {Promise<T>} the first success, or rejects with the last error
 * @template T
 */
export async function withRetry(task, { attempts = 3, backoffMs = 600, sleep = wait } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await task();
    } catch (err) {
      if (i >= attempts || isPermanent(err)) throw err;
      await sleep(backoffMs * 2 ** (i - 1));
    }
  }
}

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
