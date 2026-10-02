interface HidCloseOptions {
  device: { readonly opened: boolean; close(): Promise<void> };
  ownsDevice: () => boolean;
  opening: () => Promise<void> | undefined;
  release: () => void;
  timeoutMs: number;
  label: string;
}

/** Keep an unfinished close owned and retryable across explicit disconnects. */
export function createHidCloser(options: HidCloseOptions): () => Promise<void> {
  let attempt: Promise<void> | undefined;
  let waiting: Promise<void> | undefined;

  const begin = (): Promise<void> => {
    if (!attempt) {
      const current = (async () => {
        if (!options.ownsDevice()) return;
        // An OS open may settle after cancellation. Do not release its reservation
        // or close another session's handle while that operation is unfinished.
        await options.opening()?.catch(() => undefined);
        if (!options.ownsDevice()) return;
        if (options.device.opened) {
          try {
            await options.device.close();
          } catch (error) {
            if (options.device.opened) throw error;
          }
        }
        if (options.device.opened) throw new Error(`${options.label} device remained open after close.`);
        if (options.ownsDevice()) options.release();
      })();
      attempt = current;
      const settled = () => {
        if (attempt === current) attempt = undefined;
      };
      void current.then(settled, settled);
    }
    return attempt;
  };

  return () => {
    if (!waiting) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const current = Promise.race([
        begin(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(new Error(`${options.label} close timed out. Retry disconnect before reconnecting.`)),
            options.timeoutMs
          );
        })
      ]).finally(() => clearTimeout(timer));
      waiting = current;
      const settled = () => {
        if (waiting === current) waiting = undefined;
      };
      void current.then(settled, settled);
    }
    return waiting;
  };
}
