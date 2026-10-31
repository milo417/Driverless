import { subscribeDeviceHosts, writesInFlight } from './session-host';

type UnloadTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/**
 * Ask the browser to confirm leaving the page while a device write is in flight.
 *
 * The guard is registered only while at least one host is writing, because an
 * interrupted write leaves the device state unknown. Idle sessions and unsaved
 * drafts do not block navigation: drafts survive in memory for this page only.
 */
export function installWriteUnloadGuard(target: UnloadTarget): () => void {
  let registered = false;
  // preventDefault() is the standard request; desktop Chrome and Edge honor it.
  const prompt = (event: Event) => event.preventDefault();
  const sync = () => {
    const needed = writesInFlight() > 0;
    if (needed && !registered) target.addEventListener('beforeunload', prompt);
    if (!needed && registered) target.removeEventListener('beforeunload', prompt);
    registered = needed;
  };
  sync();
  const stop = subscribeDeviceHosts(sync);
  return () => {
    stop();
    if (registered) target.removeEventListener('beforeunload', prompt);
    registered = false;
  };
}
