import type { HidDevice } from '../../hid';
import { createHidCloser } from '../hid-close';
import { hidDeviceIncludes } from '../hid-feature-group';
import type { DeviceRuntimeState, MouseSessionOptions } from '../runtime';
import { emitWritePhase } from '../write-progress';
import {
  DeviceError, tagTransportRejection, toDeviceError, type DeviceErrorCode, type DeviceErrorInit,
} from './device-error';
import type { HidHost, HidTransport, InputReport } from './transport';
import { writeRefusal, type WriteRefusal, type WriteTarget } from './write-gate';

/**
 * The shared lifecycle of a family session: ownership, bounded I/O, the serial
 * queue, cancellable delays, request/reply correlation, state publication and
 * the write entry point. Every protocol byte, retry count, delay value and
 * readback comparison stays in the family file.
 *
 * The semantics are copied from the family sessions as they were before the
 * core existed (CompX, Razer, Incott, HID++, Pulsar cMouse); the comments name
 * the behavior each one depends on.
 */

/** Every infrastructure message a session shows. Families pass their own text so messages stay byte for byte. */
export interface SessionText {
  consentRead: string;
  consentWrite: string;
  identityChanged: string;
  ownershipChanged: string;
  /** The device is already open. */
  busy: string;
  /** Another session still owns the device (opening or closing it). */
  busyOpening: string;
  notConnected: string;
  timeout: string;
  openTimeout: string;
  replyTimeout: string;
  concurrent: string;
  cancelled: string;
  closed: string;
  disconnected: string;
  readOnly: string;
  unavailable: string;
  /** An input report arrived with no request waiting, and the config says that ends the session. */
  unexpectedInput: string;
}

export function sessionText(label: string, text: Partial<SessionText> = {}): SessionText {
  const timeout = text.timeout ?? `${label} communication timed out. Reconnect before trying again.`;
  const cancelled = text.cancelled ?? `${label} session cancelled.`;
  const busy = text.busy ?? `${label} device is already open or opening in another session.`;
  return {
    consentRead: `Explicit confirmation is required for ${label} reads.`,
    consentWrite: `Explicit confirmation is required for ${label} writes.`,
    identityChanged: `${label} device identity or descriptor changed.`,
    ownershipChanged: `${label} session ownership changed.`,
    busy,
    busyOpening: busy,
    notConnected: `Connect the ${label} device first.`,
    timeout,
    openTimeout: timeout,
    replyTimeout: timeout,
    concurrent: `Concurrent ${label} command blocked.`,
    cancelled,
    closed: cancelled,
    disconnected: `${label} device disconnected.`,
    readOnly: `${label} settings are read-only. Read settings again before applying.`,
    unavailable: `${label} does not offer this setting in the current settings.`,
    unexpectedInput: `Unexpected ${label} input report.`,
    ...text,
  };
}

export interface SessionConfig {
  /** Text prefix and the createHidCloser label. */
  label: string;
  /** Validated by the family before super(), with its own message and bounds. */
  timeoutMs: number;
  text?: Partial<SessionText>;
  /** Attach one inputreport listener: at construction, or when open() starts (SteelSeries, Aerox). */
  input?: 'construct' | 'open';
  /**
   * Pulsar cMouse and HID++: call device.open() first and arm the open
   * deadline after it, as their own race did. Everyone else opens inside the
   * deadline, in a microtask after a check.
   */
  openBeforeDeadline?: true;
  /** An input report with no request waiting: ignore it (default), or end the session (SteelSeries, Aerox). */
  unsolicitedInput?: 'ignore' | 'end';
  /** HID++ reads without a separate read confirmation. */
  readConsent?: false;
  /**
   * Scyrox: writeSetting() does not refuse a read-only state before the queue.
   * The family refuses it inside the queue, after its fresh read, as it did
   * before the core. sending() still refuses a read-only state.
   */
  readOnlyBeforeQueue?: false;
  /** Skip the identity check after each io() (Ninjutso and Pulsar V, if their trace needs it). */
  checkAfterIo?: false;
  /** HID++: a queue error never ends the session; the family's own try/catch calls end(). */
  queueErrors?: 'keep';
  /** HID++: an identity change ends the session wherever it is found, not only inside the queue. */
  endOnIdentityChange?: true;
  /** HID++ dispatches {reason, error}; everyone else dispatches the error itself. */
  disconnectDetail?(error: DeviceError): unknown;
}

/** One request/reply exchange over input reports. */
export interface RequestSpec<R> {
  /** Sends the request. Called once, in a microtask, after check(). */
  send(): Promise<void>;
  /** Reads one input report: a reply, an error reply, or undefined when it is not ours. A throw ends the session. */
  accept(input: InputReport): { value: R } | { error: DeviceError } | undefined;
  /** At the deadline. Default 'end' with text.replyTimeout. `sent` says whether send() had finished. */
  onTimeout?(sent: boolean): 'end' | { end: DeviceError } | { value: R } | { error: DeviceError };
  /** AULA: the first reply settles the request. Otherwise the first error reply wins over a value (HID++). */
  firstReplyWins?: true;
}

export interface IoOptions {
  /** Timeout text for this call, when it differs from text.timeout. */
  timeoutText?: string;
  /**
   * Evaluated at the deadline: true rejects with a kept 'timeout' error instead
   * of ending the session (AULA, Darmoshark).
   */
  optional?: () => boolean;
  /** The message of that kept error. */
  optionalText?: string;
}

/**
 * What the core reads from the session options. hidApi only needs the
 * disconnect events. MouseSessionOptions.hidApi stays HidApi until no family
 * keeps its own HidApi field (see lib/protocols/README.md).
 */
export type SessionOptions = Omit<MouseSessionOptions, 'hidApi'> & { hidApi?: HidHost };

type Verdict<R> = { value: R } | { error: DeviceError };

interface PendingRequest {
  accept: (input: InputReport) => Verdict<unknown> | undefined;
  settle: (verdict: Verdict<unknown>) => void;
  cancel: (error: DeviceError) => void;
}

interface Writing { target: WriteTarget; sent: boolean }

/** One owner per device object, across every family: a second session cannot open a device another one holds. */
const OWNERS = new WeakMap<object, symbol>();

export abstract class HidSession<S extends DeviceRuntimeState = DeviceRuntimeState, Shown = unknown>
  extends EventTarget {
  protected readonly device: HidTransport;
  protected readonly timeout: number;
  /** The last state shown to the UI; cleared when the session ends. */
  protected state?: S;
  /** The raw snapshot behind that state, when the family keeps one. */
  protected shown?: Shown;
  protected refreshRequired = false;

  private readonly options: SessionOptions;
  private readonly config: SessionConfig;
  private readonly text: SessionText;
  private readonly host?: HidHost;
  private readonly token: symbol;
  private readonly aborter = new AbortController();
  private tail: Promise<unknown> = Promise.resolve();
  private ended?: DeviceError;
  private ownsDevice = false;
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private pending?: PendingRequest;
  private writing?: Writing;

  constructor(device: HidTransport, options: SessionOptions, config: SessionConfig) {
    super();
    this.device = device;
    this.options = options;
    this.config = config;
    this.timeout = config.timeoutMs;
    this.text = sessionText(config.label, config.text);
    this.token = Symbol(config.label);
    this.host = options.hidApi;
    if (config.input === 'construct') this.device.addEventListener?.('inputreport', this.onInput);
    this.host?.addEventListener('disconnect', this.onUnplug);
  }

  /** One line per family: re-run the matcher, or compare the descriptor or channel it was opened with. */
  protected abstract identityHolds(): boolean;

  protected get failure(): DeviceError | undefined { return this.ended; }
  protected get owned(): boolean { return this.ownsDevice; }

  protected fail(code: DeviceErrorCode, message: string, init?: DeviceErrorInit): DeviceError {
    return new DeviceError(code, message, init);
  }

  // ----- checks -----

  /** Throws when the session ended, reads are unconfirmed, the identity changed or another session took the device. */
  protected check(): void {
    if (this.ended) throw this.ended;
    if (this.config.readConsent !== false && this.options.confirmRead !== true) {
      throw this.fail('consent-required', this.text.consentRead);
    }
    if (!this.identityHolds()) {
      const error = this.fail('identity-changed', this.text.identityChanged);
      if (this.config.endOnIdentityChange) this.end(error);
      throw error;
    }
    if (this.ownsDevice && OWNERS.get(this.device) !== this.token) {
      throw this.fail('busy-elsewhere', this.text.ownershipChanged);
    }
  }

  protected requireOpen(): void {
    if (!this.ownsDevice || !this.device.opened) throw this.fail('not-connected', this.text.notConnected);
  }

  // ----- lifecycle -----

  /** Claims the device and opens it within the timeout. Razer passes its own open, to map access errors. */
  protected async open(openDevice?: () => Promise<void>): Promise<void> {
    if (OWNERS.has(this.device)) throw this.fail('busy-elsewhere', this.text.busyOpening);
    if (this.device.opened) throw this.fail('busy-elsewhere', this.text.busy);
    OWNERS.set(this.device, this.token);
    this.ownsDevice = true;
    if (this.config.input === 'open') this.device.addEventListener?.('inputreport', this.onInput);
    const startOpen = () => {
      this.opening = openDevice ? openDevice() : this.device.open();
      return this.opening;
    };
    const bounds = { timeoutText: this.text.openTimeout };
    if (this.config.openBeforeDeadline) {
      const opening = startOpen();
      await this.io(() => opening, bounds);
    } else {
      await this.io(startOpen, bounds);
    }
  }

  /** Ends the session once: later calls do nothing. The device is closed in the background. */
  protected end(error: unknown): void {
    if (this.ended) return;
    const failure = toDeviceError(error);
    failure.terminal = true;
    this.ended = failure;
    this.state = undefined;
    this.shown = undefined;
    this.aborter.abort();
    this.pending?.cancel(failure);
    this.pending = undefined;
    this.device.removeEventListener?.('inputreport', this.onInput);
    this.host?.removeEventListener('disconnect', this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect', { detail: this.config.disconnectDetail?.(failure) ?? failure }));
    void this.close().catch(() => undefined);
  }

  private close(): Promise<void> {
    this.closer ??= createHidCloser({
      device: this.device,
      ownsDevice: () => this.ownsDevice && OWNERS.get(this.device) === this.token,
      opening: () => this.opening,
      release: () => {
        if (OWNERS.get(this.device) === this.token) OWNERS.delete(this.device);
        this.ownsDevice = false;
      },
      timeoutMs: this.timeout,
      label: this.config.label,
    });
    return this.closer();
  }

  cancel(): void {
    this.end(this.fail('cancelled', this.text.cancelled));
  }

  async disconnect(): Promise<void> {
    this.end(this.fail('cancelled', this.text.closed));
    try {
      await this.close();
    } catch (error) {
      throw this.fail('close-failed', error instanceof Error ? error.message : String(error), { cause: error });
    }
  }

  /** navigator.hid 'disconnect': ends the session when the unplugged device is this one, or one of its group. */
  private readonly onUnplug = (event: Event): void => {
    const unplugged = (event as Event & { device: HidDevice }).device;
    if (!hidDeviceIncludes(this.device, unplugged)) return;
    this.end(this.fail('disconnected', this.text.disconnected));
  };

  // ----- queue -----

  /**
   * Runs work after everything queued before it. An error ends the session
   * unless it is kept (keepSession) or the config keeps queue errors.
   */
  protected enqueue<T>(work: () => Promise<T>): Promise<T> {
    const task = this.tail.then(async () => {
      try {
        this.check();
        return await work();
      } catch (thrown) {
        const error = toDeviceError(thrown);
        if (error.keepSession) this.kept(error);
        else if (this.config.queueErrors !== 'keep') this.end(error);
        throw error;
      }
    });
    this.tail = task.catch(() => undefined);
    return task;
  }

  /** Called for an error that keeps the session. Aerox overrides it to forget the shown snapshot. */
  protected kept(error: DeviceError): void {
    if (error.refresh) this.refreshRequired = true;
  }

  // ----- I/O -----

  /**
   * One device call, raced against the timeout and against end(). The call
   * starts in a microtask after a fresh check(). A timeout ends the session
   * before it rejects, so a family that catches the error and calls check()
   * sees the failure. A device rejection is rethrown unchanged (Incott reads
   * its name), and tagged so the queue reports it as 'transport'.
   */
  protected async io<T>(op: () => Promise<T>, options: IoOptions = {}): Promise<T> {
    this.check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort = () => {};
    const call = Promise.resolve().then(() => {
      this.check();
      return tagDeviceRejection(op());
    });
    const deadline = new Promise<never>((_, reject) => {
      abort = () => reject(this.ended);
      this.aborter.signal.addEventListener('abort', abort, { once: true });
      timer = globalThis.setTimeout(() => {
        const error = this.ioTimeoutError(options);
        // End before rejecting: a family that catches the timeout and calls check() must see the failure.
        if (!error.keepSession) this.end(error);
        reject(error);
      }, this.timeout);
    });
    let result: T;
    try {
      result = await Promise.race([call, deadline]);
    } finally {
      clearTimeout(timer);
      this.aborter.signal.removeEventListener('abort', abort);
    }
    if (this.config.checkAfterIo !== false) this.check();
    return result;
  }

  /** The error at an io() deadline: kept when the call is optional right now, otherwise one that ends the session. */
  private ioTimeoutError(options: IoOptions): DeviceError {
    if (options.optional?.()) {
      return this.fail('timeout', options.optionalText ?? this.text.timeout, { keepSession: true });
    }
    return this.fail('timeout', options.timeoutText ?? this.text.timeout);
  }

  /**
   * A vendor delay: exactly one setTimeout(ms), even for 0 ms, read from
   * globalThis at call time. end() interrupts it.
   */
  protected async sleep(ms: number): Promise<void> {
    this.check();
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(this.ended);
      };
      const timer = globalThis.setTimeout(() => {
        this.aborter.signal.removeEventListener('abort', abort);
        resolve();
      }, ms);
      this.aborter.signal.addEventListener('abort', abort, { once: true });
    });
    this.check();
  }

  /**
   * Sends a request and waits for its reply on the input listener. The timer
   * starts and the request is registered before anything is sent, because a
   * fast device can reply before send() resolves. The request settles only
   * once send() has finished and a reply was accepted.
   */
  protected request<R>(spec: RequestSpec<R>): Promise<R> {
    this.check();
    if (this.pending) throw this.fail('internal', this.text.concurrent);
    return new Promise<R>((resolve, reject) => {
      let sent = false;
      let reply: Verdict<R> | undefined;
      const finish = () => {
        if (!sent || !reply || this.pending !== pending) return;
        this.pending = undefined;
        clearTimeout(timer);
        if ('error' in reply) reject(reply.error);
        else resolve(reply.value);
      };
      const pending: PendingRequest = {
        accept: spec.accept,
        settle: verdict => {
          reply = nextReply(reply, verdict as Verdict<R>, spec.firstReplyWins === true);
          finish();
        },
        cancel: error => {
          clearTimeout(timer);
          reject(error);
        },
      };
      const timer = globalThis.setTimeout(() => this.requestTimedOut(spec, sent, resolve, reject), this.timeout);
      this.pending = pending;
      Promise.resolve()
        .then(() => {
          this.check();
          return tagDeviceRejection(spec.send());
        })
        .then(() => {
          sent = true;
          finish();
        })
        .catch(error => this.end(error));
    });
  }

  private requestTimedOut<R>(
    spec: RequestSpec<R>, sent: boolean, resolve: (value: R) => void, reject: (error: DeviceError) => void,
  ): void {
    const outcome = spec.onTimeout?.(sent) ?? 'end';
    if (outcome === 'end') {
      this.end(this.fail('timeout', this.text.replyTimeout));
      return;
    }
    if ('end' in outcome) {
      this.end(outcome.end);
      return;
    }
    this.pending = undefined;
    if ('error' in outcome) reject(outcome.error);
    else resolve(outcome.value);
  }

  private readonly onInput = (event: Event): void => {
    const input = event as Event & { device?: unknown; reportId: number; data: DataView };
    if (input.device !== this.device) return;
    const pending = this.pending;
    if (!pending) {
      if (this.config.unsolicitedInput === 'end') this.end(this.fail('protocol', this.text.unexpectedInput));
      return;
    }
    let verdict: Verdict<unknown> | undefined;
    try {
      verdict = pending.accept({ reportId: input.reportId, data: input.data });
    } catch (error) {
      this.end(error);
      return;
    }
    if (verdict) pending.settle(verdict);
  };

  // ----- state -----

  /** Publishes a state: stores clones, clears refreshRequired, dispatches 'statechange' and returns a clone. */
  protected showState(state: S, shown?: Shown): S {
    this.state = structuredClone(state);
    this.shown = structuredClone(shown);
    this.refreshRequired = false;
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    return structuredClone(state);
  }

  // ----- writes -----

  /**
   * The one entry point for a write. In order: consent, then prepare() (the
   * family's synchronous validation, which returns the body), then read-only
   * (unless readOnlyBeforeQueue is false); a rejection there sends nothing and
   * emits no event. The body runs in the queue after a 'checking' event. If it
   * fails after sending() let a frame out, the error says the device may have
   * changed.
   */
  protected writeSetting<R>(target: WriteTarget, consent: { confirm: true } | undefined,
    prepare: () => () => Promise<R>, options: { consentText?: string } = {}): Promise<R> {
    const refused = { keepSession: true, setting: target.setting };
    if (consent?.confirm !== true) {
      return Promise.reject(this.fail('consent-required', options.consentText ?? this.text.consentWrite, refused));
    }
    let body: () => Promise<R>;
    try {
      body = prepare();
    } catch (thrown) {
      return Promise.reject(prepareFailure(thrown));
    }
    // No full check() here: HID++ setters queue behind a connect() that has not finished yet.
    if (!this.ended && this.config.readOnlyBeforeQueue !== false && this.state?.writeMode === 'read-only') {
      return Promise.reject(this.fail('read-only', this.text.readOnly, refused));
    }
    return this.enqueue(async () => {
      emitWritePhase(this, 'checking');
      const writing: Writing = { target, sent: false };
      this.writing = writing;
      try {
        return await body();
      } catch (thrown) {
        const error = toDeviceError(thrown);
        if (writing.sent) error.mayHaveChanged = true;
        throw error;
      } finally {
        this.writing = undefined;
      }
    });
  }

  /** Wraps the code that lets a write frame out. The gate is checked here, against the last shown state. */
  protected async sending<T>(send: () => Promise<T>): Promise<T> {
    const writing = this.writing;
    if (!writing) throw this.fail('internal', `${this.config.label} tried to send a write outside writeSetting().`);
    const refusal = writeRefusal(this.state, writing.target);
    if (refusal) {
      throw this.fail(refusal, this.refusalText(refusal), { keepSession: true, setting: writing.target.setting });
    }
    writing.sent = true;
    emitWritePhase(this, 'sending');
    return send();
  }

  private refusalText(refusal: WriteRefusal): string {
    if (refusal === 'not-connected') return this.text.notConnected;
    if (refusal === 'read-only') return this.text.readOnly;
    return this.text.unavailable;
  }

  protected verifying<T>(read: () => Promise<T>): Promise<T> {
    emitWritePhase(this, 'verifying');
    return read();
  }
}

/**
 * Tags the device call's rejection, if it rejects, so the queue reports it as
 * 'transport'. Returns the call itself, so the caller waits exactly as long as
 * it did before the core existed. Some test devices return a plain value
 * instead of a promise.
 */
function tagDeviceRejection<T>(call: Promise<T>): Promise<T> {
  if (typeof call?.then === 'function') call.then(undefined, tagTransportRejection);
  return call;
}

/**
 * An error thrown by a write's prepare(). prepare() runs before the queue, so
 * the session stays open and the error says so, with its code, message and
 * details unchanged. The exception is the failure of a session that already
 * ended (a check() inside prepare()): that one stays terminal.
 */
function prepareFailure(thrown: unknown): DeviceError {
  const error = toDeviceError(thrown);
  if (!error.terminal) error.keepSession = true;
  return error;
}

/** Keeps the first value and the first error reply; an error wins over a value unless the first reply wins. */
function nextReply<R>(current: Verdict<R> | undefined, next: Verdict<R>, firstReplyWins: boolean): Verdict<R> {
  if (!current) return next;
  if (firstReplyWins) return current;
  if ('error' in current) return current;
  return 'error' in next ? next : current;
}
