import {
  decodeMm710Snapshot,
  mm710Acknowledgement,
  mm710Prelude,
  mm710Read,
  mm710Reply,
  planMm710Edit,
  sameMm710Bytes,
  sameMm710Frames,
} from './coolermaster-mm710-codec.ts';
import type {
  Mm710Block,
  Mm710Bytes,
  Mm710Edit,
  Mm710Frames,
  Mm710Snapshot,
} from './coolermaster-mm710-codec.ts';

// No production HID transport or device registration is provided.
export interface Mm710PayloadTransport {
  exchange(request: Uint8Array, signal: AbortSignal): Promise<Mm710Bytes>;
  close(): void;
}

export class Mm710ConflictError extends Error {}

export class Mm710WriteUncertainError extends Error {
  readonly attemptedWrites: number;

  constructor(attemptedWrites: number, cause: unknown) {
    super('MM710 write result is uncertain; fresh readback was not confirmed', { cause });
    this.attemptedWrites = attemptedWrites;
  }
}

export class ExperimentalMm710Session {
  #transport: Mm710PayloadTransport;
  #timeoutMs: number;
  #frames: Mm710Frames | null = null;
  #busy = false;
  #closed = false;
  #pending: AbortController | null = null;
  #closeFailure: unknown = null;

  constructor(transport: Mm710PayloadTransport, timeoutMs = 2000) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) {
      throw new RangeError('Timeout must be an integer in 1..60000 ms');
    }
    this.#transport = transport;
    this.#timeoutMs = timeoutMs;
  }

  get snapshot(): Mm710Snapshot | null {
    return this.#frames ? decodeMm710Snapshot(this.#frames) : null;
  }

  get closed(): boolean {
    return this.#closed;
  }

  get closeFailure(): unknown {
    return this.#closeFailure;
  }

  close(): void {
    this.#frames = null;
    if (this.#closed) return;
    this.#closed = true;
    this.#pending?.abort(new Error('MM710 session closed'));
    try {
      this.#transport.close();
    } catch (error) {
      this.#closeFailure = error;
    }
  }

  async #exclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#closed) throw new Error('MM710 session is closed');
    if (this.#busy) throw new Error('MM710 operation already in progress');
    this.#busy = true;
    try {
      return await operation();
    } finally {
      this.#busy = false;
    }
  }

  async #exchange(request: Uint8Array, block?: Mm710Block): Promise<Uint8Array> {
    if (this.#closed) throw new Error('MM710 session is closed');
    const controller = new AbortController();
    this.#pending = controller;
    let rejectAbort: (reason: unknown) => void = () => {};
    const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
    const onAbort = () => rejectAbort(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(new Error('MM710 request timeout')), this.#timeoutMs);
    try {
      const response = await Promise.race([
        Promise.resolve().then(() => {
          if (controller.signal.aborted) throw controller.signal.reason;
          return this.#transport.exchange(request.slice(), controller.signal);
        }),
        aborted,
      ]);
      if (this.#closed) throw new Error('MM710 session is closed');
      if (block !== undefined) return mm710Reply(response, block);
      mm710Acknowledgement(response, request);
      return new Uint8Array(0);
    } catch (error) {
      this.close();
      throw error;
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', onAbort);
      this.#pending = null;
    }
  }

  async #get(block: Mm710Block): Promise<Uint8Array> {
    return this.#exchange(mm710Read(block), block);
  }

  async #round(): Promise<Mm710Frames> {
    const profile = await this.#get('profile');
    const performance = await this.#get('performance');
    const order = await this.#get('order');
    const polling = await this.#get('polling');
    const buttons = await this.#get('buttons');
    if (!sameMm710Bytes(profile, await this.#get('profile'))) {
      throw new Mm710ConflictError('Profile changed during the complete read');
    }
    return decodeMm710Snapshot({ profile, performance, order, polling, buttons }).frames;
  }

  async #stable(): Promise<Mm710Frames> {
    await this.#exchange(mm710Prelude());
    const first = await this.#round();
    const second = await this.#round();
    if (!sameMm710Frames(first, second)) {
      throw new Mm710ConflictError('Configuration changed between complete reads');
    }
    return second;
  }

  async read(): Promise<Mm710Snapshot> {
    return this.#exclusive(async () => {
      this.#frames = null;
      try {
        const observed = await this.#stable();
        if (this.#closed) throw new Error('MM710 session is closed');
        this.#frames = observed;
        return decodeMm710Snapshot(this.#frames);
      } catch (error) {
        this.#frames = null;
        throw error;
      }
    });
  }

  async edit(edit: Mm710Edit, options: { confirm: true }): Promise<Mm710Snapshot> {
    return this.#exclusive(async () => {
      if (options?.confirm !== true) throw new Error('Explicit confirmation required');
      if (!this.#frames) throw new Error('A complete read is required before editing');
      const baseline = decodeMm710Snapshot(this.#frames).frames;
      const plan = planMm710Edit(baseline, edit);
      let attemptedWrites = 0;
      try {
        let observed = await this.#stable();
        if (!sameMm710Frames(baseline, observed)) {
          throw new Mm710ConflictError('Precommit snapshot is stale; no SET was sent');
        }
        let expected = decodeMm710Snapshot(observed).frames;
        for (const step of plan.writes) {
          await this.#exchange(mm710Prelude());
          if (!sameMm710Bytes(expected.profile, await this.#get('profile'))) {
            throw new Mm710ConflictError('Profile changed before SET');
          }
          attemptedWrites++;
          await this.#exchange(step.request);
          const predicted = step.request.slice();
          predicted[0] = 0x52;
          expected[step.block] = predicted;
          observed = await this.#stable();
          const matches = plan.kind === 'profile'
            ? sameMm710Bytes(expected.profile, observed.profile) && decodeMm710Snapshot(observed).dpi !== null
            : sameMm710Frames(expected, observed);
          if (!matches) throw new Error('Independent readback differs from the expected complete state');
          expected = decodeMm710Snapshot(observed).frames;
        }
        if (this.#closed) throw new Error('MM710 session is closed');
        this.#frames = observed;
        return decodeMm710Snapshot(observed);
      } catch (error) {
        this.#frames = null;
        if (attemptedWrites > 0) {
          this.close();
          throw new Mm710WriteUncertainError(attemptedWrites, error);
        }
        throw error;
      }
    });
  }
}
