/** Presentation only: these phases neither issue I/O nor confirm a write. */
export type DeviceWritePhase = 'checking' | 'sending' | 'verifying';

export function emitWritePhase(session: EventTarget, phase: DeviceWritePhase): void {
  session.dispatchEvent(new CustomEvent<DeviceWritePhase>('writephasechange', { detail: phase }));
}

/** Observe only the current session; callers dispose at the operation boundary. */
export function observeWriteProgress(
  session: EventTarget,
  onPhase: (phase: DeviceWritePhase) => void
): () => void {
  const receive = (event: Event) => {
    const phase: unknown = (event as CustomEvent<unknown>).detail;
    if (phase === 'checking' || phase === 'sending' || phase === 'verifying') onPhase(phase);
  };
  session.addEventListener('writephasechange', receive);
  return () => session.removeEventListener('writephasechange', receive);
}
