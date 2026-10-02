// Vendor settle waits at 0 ms for sessions that wait with a private pause(ms)
// (CompX and KO-ONE): the delay after every command and between pending polls.
//
// fastPause(session) leaves pause(ms) and the core sleep() it calls unchanged,
// so each wait is still exactly one setTimeout with the production ms, ended
// early by cancel() or unplug. Only the ms handed to the real setTimeout is 0.
// A timer recorded by tests/helpers/io-trace.mjs keeps its production ms, as
// with Incott's remapped delays. Transport deadlines and every other timer
// keep their real ms.
import { after } from 'node:test';

const realSetTimeout = globalThis.setTimeout;
/** Called with the ms of each setTimeout scheduled inside a fast pause(). */
let waiting = null;

globalThis.setTimeout = (callback, ms, ...args) => {
  if (!waiting) return realSetTimeout(callback, ms, ...args);
  waiting(ms);
  return realSetTimeout(callback, 0, ...args);
};
after(() => {
  globalThis.setTimeout = realSetTimeout;
});

/**
 * Makes `session.pause(ms)` wait 0 ms. `scheduled(ms)` receives the ms each
 * pause() scheduled, so a test can check the production values.
 */
export function fastPause(session, scheduled = () => {}) {
  const pause = session.pause;
  session.pause = function (ms) {
    const outer = waiting;
    waiting = scheduled;
    // sleep() calls setTimeout before its first await, so the wait is scheduled
    // before pause() returns.
    try {
      return pause.call(this, ms);
    } finally {
      waiting = outer;
    }
  };
  return session;
}
