import type { ViaSession } from './via-session';

const retained = new Set<ViaSession>();

/** Retired sessions survive a workbench remount until their close is confirmed. */
export function retainedKeyboardSessions(): Set<ViaSession> {
  return retained;
}

export async function closeRetainedKeyboardSessions(sessions: Set<ViaSession>): Promise<void> {
  for (const session of sessions) {
    await session.disconnect();
    sessions.delete(session);
  }
}
