import type { MouseSession } from './runtime';

const retained = new WeakMap<object, Set<MouseSession>>();

/** Exact browser device objects share cleanup state across component remounts. */
export function retainedMouseSessionsFor(device: object): Set<MouseSession> {
  let sessions = retained.get(device);
  if (!sessions) {
    sessions = new Set<MouseSession>();
    retained.set(device, sessions);
  }
  return sessions;
}

/** Keep failed closes available for an explicit retry before opening a new session. */
export async function closeRetainedMouseSessions(sessions: Set<MouseSession>): Promise<void> {
  for (const session of sessions) {
    await session.disconnect();
    sessions.delete(session);
  }
}
