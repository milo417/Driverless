import {
  BEQUIET_R01_REPORT_ID, BeQuietR01ProtocolError, encodePacket, integer, parseResponse,
} from './bequiet-r01-packet.ts';
import {
  DEEP_SLEEP_SECONDS, SOFT_SLEEP_SECONDS, assertExperimentalDpi, encodePollingRate,
  parseDpiConfig, parseMouseSettings, parsePollingRate, patchDpiConfig, patchMouseSettings,
} from './bequiet-r01-mouse-codec.ts';
import type { DpiConfig, DpiPatch, MouseSettings, MouseSettingsPatch } from './bequiet-r01-mouse-codec.ts';

// No device discovery, HID binding, handshake, persistence or registry integration.
export interface BeQuietR01Exchange {
  exchange(reportId: number, request: Uint8Array, signal: AbortSignal): Promise<Uint8Array>;
}

export interface ExperimentResult<T> {
  before: T;
  after: T;
  changed: boolean;
  verification: 'separate-get' | 'read-only-noop';
  persistenceVerified: false;
}

export class BeQuietR01ExperimentError extends Error {
  readonly code: string;
  readonly mayHaveChanged: boolean;
  constructor(code: string, message: string, mayHaveChanged: boolean, cause?: unknown) {
    super(message, { cause });
    this.name = 'BeQuietR01ExperimentError';
    this.code = code;
    this.mayHaveChanged = mayHaveChanged;
  }
}

interface Operation { mayHaveChanged: boolean }
type ExperimentalSettingsPatch = Omit<MouseSettingsPatch, 'sensitivity' | 'clickSpeed'>;

function equal(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function snapshotPatch<T extends object>(patch: T): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(patch))) {
    throw new BeQuietR01ProtocolError('patch', 'Expected a plain patch object');
  }
  return structuredClone(patch);
}

export class BeQuietR01ExperimentalSession {
  private readonly transport: BeQuietR01Exchange;
  private readonly protocolSessionId: number;
  private readonly timeoutMs: number;
  private requestId = 1;
  private queue: Promise<void> = Promise.resolve();
  private controller?: AbortController;
  private stateValue: 'active' | 'faulted' | 'closed' = 'active';

  constructor(transport: BeQuietR01Exchange, options: { protocolSessionId: number; timeoutMs?: number }) {
    if (!transport || typeof transport.exchange !== 'function') throw new TypeError('An injected exchange is required');
    this.transport = transport;
    this.protocolSessionId = integer(options.protocolSessionId, 1, 255, 'established protocolSessionId');
    this.timeoutMs = integer(options.timeoutMs ?? 1000, 1, 60000, 'timeoutMs');
  }

  get state(): 'active' | 'faulted' | 'closed' { return this.stateValue; }

  disconnect(): void {
    this.stateValue = 'closed';
    this.controller?.abort(new BeQuietR01ProtocolError('disconnected', 'Experiment disconnected'));
  }

  private assertActive(): void {
    if (this.stateValue !== 'active') throw new BeQuietR01ProtocolError('inactive', `Experiment is ${this.stateValue}`);
  }

  private fault(error: unknown, op: Operation): BeQuietR01ExperimentError {
    if (this.stateValue === 'active') this.stateValue = 'faulted';
    if (error instanceof BeQuietR01ExperimentError) return error;
    const code = error instanceof BeQuietR01ProtocolError ? error.code : 'transport';
    return new BeQuietR01ExperimentError(code, error instanceof Error ? error.message : String(error), op.mayHaveChanged, error);
  }

  private enqueue<T>(operation: (op: Operation) => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      this.assertActive();
      const op: Operation = { mayHaveChanged: false };
      try { return await operation(op); }
      catch (error) {
        if (op.mayHaveChanged) throw this.fault(error, op);
        throw error;
      }
    });
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async transact(op: Operation, feature: 6 | 8, command: number, payload: Uint8Array = new Uint8Array(), write = false): Promise<Uint8Array> {
    this.assertActive();
    if (!((feature === 6 && [1, 2].includes(command)) || (feature === 8 && [1, 2, 3, 4].includes(command)))) {
      throw new BeQuietR01ProtocolError('scope', 'Command is outside ordinary mouse configuration');
    }
    this.requestId = this.requestId === 255 ? 1 : this.requestId + 1;
    const address = { sessionId: this.protocolSessionId, requestId: this.requestId, feature, command };
    const request = encodePacket(address, payload);
    const controller = new AbortController();
    this.controller = controller;
    const timer = setTimeout(() => controller.abort(new BeQuietR01ProtocolError('timeout', 'Exchange timed out')), this.timeoutMs);
    let abortHandler: () => void = () => {};
    const aborted = new Promise<never>((_, reject) => {
      abortHandler = () => reject(controller.signal.reason ?? new Error('Exchange aborted'));
      controller.signal.addEventListener('abort', abortHandler, { once: true });
    });
    try {
      if (write) op.mayHaveChanged = true;
      const reply = await Promise.race([
        this.transport.exchange(BEQUIET_R01_REPORT_ID, request.slice(), controller.signal), aborted,
      ]);
      this.assertActive();
      return parseResponse(reply, address).payload;
    } catch (error) {
      throw this.fault(error, op);
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', abortHandler);
      if (this.controller === controller) this.controller = undefined;
    }
  }

  private verify(expected: Uint8Array, observed: Uint8Array, op: Operation): void {
    if (!equal(expected, observed)) throw this.fault(new BeQuietR01ProtocolError('readback', 'Separate GET does not match the intended bytes'), op);
  }

  readOrdinaryState(): Promise<{ settings: MouseSettings; dpi: DpiConfig; polling: ReturnType<typeof parsePollingRate> }> {
    return this.enqueue(async op => {
      const settings = parseMouseSettings(await this.transact(op, 8, 1));
      const dpi = parseDpiConfig(await this.transact(op, 8, 3));
      const polling = parsePollingRate(await this.transact(op, 6, 1));
      return { settings, dpi, polling };
    });
  }

  setDpi(patch: DpiPatch): Promise<ExperimentResult<DpiConfig>> {
    patch = snapshotPatch(patch);
    return this.enqueue(async op => {
      const raw = await this.transact(op, 8, 3);
      assertExperimentalDpi(raw);
      const desired = patchDpiConfig(raw, patch);
      assertExperimentalDpi(desired);
      const before = parseDpiConfig(raw);
      if (equal(raw, desired)) return { before, after: parseDpiConfig(raw), changed: false, verification: 'read-only-noop', persistenceVerified: false };
      await this.transact(op, 8, 4, desired, true);
      const observed = await this.transact(op, 8, 3);
      this.verify(desired, observed, op);
      return { before, after: parseDpiConfig(observed), changed: true, verification: 'separate-get', persistenceVerified: false };
    });
  }

  setPollingRate(hz: number): Promise<ExperimentResult<ReturnType<typeof parsePollingRate>>> {
    const desired = encodePollingRate(hz);
    return this.enqueue(async op => {
      const raw = await this.transact(op, 6, 1);
      const before = parsePollingRate(raw);
      if (!before.known || before.tail.length) throw new BeQuietR01ProtocolError('unsupported-layout', 'Unknown polling response');
      if (equal(raw, desired)) return { before, after: parsePollingRate(raw), changed: false, verification: 'read-only-noop', persistenceVerified: false };
      const settings = parseMouseSettings(await this.transact(op, 8, 1));
      if (settings.powerManagement && hz > 1000) throw new BeQuietR01ProtocolError('state', 'Power management limits polling to 1000 Hz');
      await this.transact(op, 6, 2, desired, true);
      const observed = await this.transact(op, 6, 1);
      this.verify(desired, observed, op);
      return { before, after: parsePollingRate(observed), changed: true, verification: 'separate-get', persistenceVerified: false };
    });
  }

  setSettings(patch: ExperimentalSettingsPatch): Promise<ExperimentResult<MouseSettings>> {
    patch = snapshotPatch(patch);
    return this.enqueue(async op => {
      if (Object.keys(patch).some(key => key === 'sensitivity' || key === 'clickSpeed')) {
        throw new BeQuietR01ProtocolError('scope', 'Sensitivity and click speed are offline-only fields');
      }
      const raw = await this.transact(op, 8, 1);
      const before = parseMouseSettings(raw);
      if (before.tail.length || before.liftOffDistance > 2 || before.responseTime > 12 ||
          !(SOFT_SLEEP_SECONDS as readonly number[]).includes(before.softSleepSeconds) ||
          !(DEEP_SLEEP_SECONDS as readonly number[]).includes(before.deepSleepSeconds) ||
          before.softSleepSeconds >= before.deepSleepSeconds) {
        throw new BeQuietR01ProtocolError('unsupported-layout', 'Unknown mouse settings layout or enum');
      }
      const desired = patchMouseSettings(raw, patch);
      if (equal(raw, desired)) return { before, after: parseMouseSettings(raw), changed: false, verification: 'read-only-noop', persistenceVerified: false };
      if (parseMouseSettings(desired).powerManagement) {
        const polling = parsePollingRate(await this.transact(op, 6, 1));
        if (!polling.known || polling.tail.length || polling.hz > 1000) {
          throw new BeQuietR01ProtocolError('state', 'Power management requires a known polling rate at or below 1000 Hz');
        }
      }
      await this.transact(op, 8, 2, desired, true);
      const observed = await this.transact(op, 8, 1);
      this.verify(desired, observed, op);
      return { before, after: parseMouseSettings(observed), changed: true, verification: 'separate-get', persistenceVerified: false };
    });
  }
}
