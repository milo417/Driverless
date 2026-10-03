import {
  CLIENT_OPERATION_TIMEOUT_MS,
  MAX_STREAM_LINE_BYTES,
  MAX_STREAM_BYTES,
  MAX_STREAM_FRAMES,
  isPairReply,
  isCandidatesReply,
  isInspectionReply,
  isStateReply,
  isNativeState,
  isSessionFailure,
  isWriteFrame,
  type Source,
  type Candidate,
  type NativeSelection,
  type InspectionReply,
  type WriteFrame
} from '@/shared/native-bridge-protocol.mjs';
import { DeviceError, type DeviceErrorData } from '@/lib/protocols/core/device-error';
import type { MouseSession, DeviceRuntimeState } from '@/lib/protocols/runtime';
import type { WriteResult } from '@/lib/protocols/write-result';
export type { Source, Candidate, Inspection, NativeSelection } from '@/shared/native-bridge-protocol.mjs';

export class BridgeError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const retiredErrors = new Set([
  'invalid_session',
  'worker_unavailable',
  'worker_failed',
  'worker_protocol_error',
  'operation_timeout',
  'controller_unavailable',
  'invalid_response',
  'network_error'
]);
function restoredError(data: DeviceErrorData): DeviceError {
  const error = new DeviceError(data.code, data.message, {
    setting: data.setting,
    params: data.params,
    expected: data.expected,
    observed: data.observed,
    keepSession: !data.terminal
  });
  error.mayHaveChanged = data.mayHaveChanged;
  error.terminal = data.terminal;
  return error;
}
function connectionError(message: string, write: boolean): DeviceError {
  const error = new DeviceError('transport', message);
  error.mayHaveChanged = write;
  error.terminal = true;
  return error;
}
const operationId = () => crypto.randomUUID().replaceAll('-', '');
const MAX_JSON_BYTES = 262_144;
async function boundedJson(response: Response, check: () => void): Promise<unknown> {
  if (!response.body) throw new BridgeError('invalid_response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '',
    bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      check();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_JSON_BYTES) throw new BridgeError('invalid_response');
      text += decoder.decode(part.value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } catch (cause) {
    check();
    throw cause instanceof BridgeError ? cause : new BridgeError('invalid_response');
  } finally {
    reader.releaseLock();
  }
}
type Pending = {
  epoch: number;
  abort: AbortController;
  timer: ReturnType<typeof setTimeout>;
  retirement?: { reason: string | null; cause?: DeviceError };
};

/** One authenticated companion owner. Credentials, fetches and the held session live here. */
export class MouseBridgeConnection extends EventTarget {
  source: Source | null = null;
  lastError: string | null = null;
  private token: string | null = null;
  private active = false;
  private epoch = 0;
  private pending: Pending | null = null;
  private leaseTimer: ReturnType<typeof setTimeout> | null = null;
  private expiresAt = 0;
  private release: Promise<void> | null = null;
  private client: NativeMouseSession | null = null;
  private selected: NativeSelection | null = null;
  constructor(
    private readonly endpoint: string,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args)
  ) {
    super();
    if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(endpoint) || Number(new URL(endpoint).port) > 65535)
      throw new BridgeError('invalid_port');
  }
  get paired() {
    return this.active && this.token !== null;
  }
  get needsRelease() {
    return this.token !== null && !this.active;
  }
  private lease(expiresAt: string) {
    this.expiresAt = Date.parse(expiresAt);
    if (this.expiresAt <= Date.now()) throw new BridgeError('invalid_session');
    this.scheduleLease();
  }
  private scheduleLease() {
    if (this.leaseTimer) clearTimeout(this.leaseTimer);
    this.leaseTimer = null;
    if (!this.paired || this.pending) return;
    const remaining = this.expiresAt - Date.now();
    if (remaining <= 0) {
      this.retire(
        'invalid_session',
        connectionError('The local companion lease expired. Pair again to read current values.', false)
      );
      return;
    }
    this.leaseTimer = setTimeout(() => this.scheduleLease(), remaining);
  }
  private current(request: Pending) {
    if (this.pending !== request || request.epoch !== this.epoch || request.abort.signal.aborted)
      throw new BridgeError(request.retirement?.reason ?? 'invalid_session');
  }
  private begin(authenticated = true): Pending {
    if (this.pending) throw new BridgeError('operation_busy');
    if (authenticated && !this.paired) throw new BridgeError('invalid_session');
    if (authenticated && this.expiresAt <= Date.now()) {
      this.retire(
        'invalid_session',
        connectionError('The local companion lease expired. Pair again.', false)
      );
      throw new BridgeError('invalid_session');
    }
    if (this.leaseTimer) clearTimeout(this.leaseTimer);
    this.leaseTimer = null;
    const abort = new AbortController();
    const request: Pending = {
      epoch: this.epoch,
      abort,
      timer: setTimeout(() => {
        this.retire(
          'operation_timeout',
          connectionError(
            'The local companion operation timed out. Current values are unconfirmed.',
            this.client?.writing === true
          )
        );
      }, CLIENT_OPERATION_TIMEOUT_MS)
    };
    this.pending = request;
    return request;
  }
  private finish(request: Pending) {
    clearTimeout(request.timer);
    if (this.pending === request) {
      this.pending = null;
      this.scheduleLease();
    }
  }
  private async response(route: string, body: object, request: Pending) {
    let response: Response;
    try {
      response = await this.fetcher(`${this.endpoint}/v1/${route}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {})
        },
        body: JSON.stringify(body),
        signal: request.abort.signal
      });
    } catch {
      this.current(request);
      throw new BridgeError('network_error');
    }
    this.current(request);
    return response;
  }
  private async json(response: Response, request: Pending): Promise<unknown> {
    return boundedJson(response, () => this.current(request));
  }

  private httpError(value: unknown): never {
    throw new BridgeError(
      value && typeof value === 'object' && 'error' in value && typeof value.error === 'string'
        ? value.error
        : 'invalid_response'
    );
  }
  private failed(request: Pending, cause: unknown, write = false): never {
    if (request.retirement) {
      if (write)
        throw (
          request.retirement.cause ??
          connectionError(
            'The local companion connection stopped. The mouse may have changed. Read current values again.',
            true
          )
        );
      throw new BridgeError(request.retirement.reason ?? 'invalid_session');
    }
    if (cause instanceof DeviceError) {
      if (cause.terminal) this.retire('session_failed', cause);
      throw cause;
    }
    const code = cause instanceof BridgeError ? cause.code : 'network_error';
    if (write || retiredErrors.has(code)) {
      const error = connectionError(
        `The local companion ${code === 'invalid_response' ? 'returned an invalid response' : 'connection stopped'}. ${write ? 'The mouse may have changed. Read current values again.' : 'Pair again to read current values.'}`,
        write
      );
      this.retire(code, error);
      if (write) throw error;
    }
    throw cause;
  }
  async pair(code: string): Promise<Source> {
    if (this.token || this.release) throw new BridgeError('owner_active');
    if (!/^[a-f0-9]{64}$/.test(code)) throw new BridgeError('invalid_pairing_code');
    const request = this.begin(false);
    try {
      const response = await this.response('pair', { code }, request);
      const value = await this.json(response, request);
      this.current(request);
      if (!response.ok) this.httpError(value);
      if (!isPairReply(value)) throw new BridgeError('invalid_response');
      this.token = value.sessionId;
      this.active = true;
      this.source = value.source;
      this.lastError = null;
      this.lease(value.expiresAt);
      return value.source;
    } catch (cause) {
      return this.failed(request, cause);
    } finally {
      this.finish(request);
    }
  }
  async list(): Promise<Candidate[]> {
    if (this.client) throw new BridgeError('operation_busy');
    this.selected = null;
    const request = this.begin();
    try {
      const response = await this.response('candidates', {}, request);
      const value = await this.json(response, request);
      this.current(request);
      if (!response.ok) this.httpError(value);
      if (!isCandidatesReply(value, this.source!)) throw new BridgeError('invalid_response');
      this.lease(value.expiresAt);
      return value.candidates;
    } catch (cause) {
      return this.failed(request, cause);
    } finally {
      this.finish(request);
    }
  }
  async inspect(
    candidate: Candidate
  ): Promise<Pick<InspectionReply, 'inspection' | 'selection' | 'admissionError'>> {
    if (this.client) throw new BridgeError('operation_busy');
    this.selected = null;
    const request = this.begin();
    try {
      const response = await this.response('inspect', { candidateId: candidate.id }, request);
      const value = await this.json(response, request);
      this.current(request);
      if (!response.ok) this.httpError(value);
      if (!isInspectionReply(value, candidate, this.source!)) throw new BridgeError('invalid_response');
      this.lease(value.expiresAt);
      this.selected = value.selection;
      return {
        inspection: value.inspection,
        selection: value.selection,
        ...(value.admissionError ? { admissionError: value.admissionError } : {})
      };
    } catch (cause) {
      return this.failed(request, cause);
    } finally {
      this.finish(request);
    }
  }
  createSession(selection: NativeSelection): MouseSession {
    if (!this.paired || this.selected !== selection || this.client) throw new BridgeError('invalid_session');
    return (this.client = new NativeMouseSession(this, selection.selectionId));
  }
  async observe(client: NativeMouseSession, selectionId?: string): Promise<DeviceRuntimeState> {
    if (this.client !== client) throw new BridgeError('invalid_session');
    const request = this.begin();
    const id = operationId();
    try {
      const response = await this.response(
        selectionId ? 'connect' : 'read',
        selectionId ? { selectionId, operationId: id } : { generation: client.generation, operationId: id },
        request
      );
      const value = await this.json(response, request);
      this.current(request);
      if (!response.ok) {
        if (isSessionFailure(value, this.source!, id, selectionId ? undefined : client.generation!))
          throw restoredError(value.deviceError);
        this.httpError(value);
      }
      if (!isStateReply(value, this.source!, id, selectionId ? undefined : client.generation!))
        throw new BridgeError('invalid_response');
      if (!this.selected || !isNativeState(value.state, this.selected))
        throw new BridgeError('invalid_response');
      this.lease(value.expiresAt);
      client.accept(value.generation, value.observedRevision);
      return value.state;
    } catch (cause) {
      return this.failed(request, cause);
    } finally {
      this.finish(request);
    }
  }
  async write(
    client: NativeMouseSession,
    method: string,
    args: object,
    consent: { confirm: true }
  ): Promise<WriteResult> {
    if (consent?.confirm !== true)
      throw new DeviceError('consent-required', 'Confirm this settings write explicitly.', {
        keepSession: true
      });
    if (this.client !== client || !client.generation || !client.revision)
      throw new DeviceError('not-connected', 'Read current mouse settings first.', { keepSession: true });
    const request = this.begin();
    const id = operationId();
    const generation = client.generation;
    client.writing = true;
    try {
      const response = await this.response(
        'write',
        { generation, operationId: id, observedRevision: client.revision, confirm: true, method, args },
        request
      );
      if (!response.ok) {
        const value = await this.json(response, request);
        this.current(request);
        if (
          value &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          Object.keys(value).length === 2 &&
          Object.hasOwn(value, 'error') &&
          Object.hasOwn(value, 'message') &&
          'error' in value &&
          'message' in value &&
          typeof value.message === 'string' &&
          value.message.length <= 2048 &&
          response.headers.get('content-type')?.split(';')[0] === 'application/json'
        ) {
          const codes = {
            stale_revision: 'stale',
            stale_generation: 'stale',
            duplicate_operation: 'rule-violation',
            invalid_body: 'invalid-value',
            operation_limit: 'unavailable'
          } as const;
          if (
            typeof value.error === 'string' &&
            Object.hasOwn(codes, value.error) &&
            response.status === (value.error === 'invalid_body' ? 400 : 409)
          ) {
            const error = new DeviceError(
              codes[value.error as keyof typeof codes],
              'The companion refused this request before settings I/O. Read current values before retrying.',
              { keepSession: value.error !== 'operation_limit' }
            );
            error.terminal = value.error === 'operation_limit';
            if (value.error === 'stale_revision') client.revision = null;
            throw error;
          }
        }
        throw new BridgeError('invalid_response');
      }
      if (response.headers.get('content-type')?.split(';')[0] !== 'application/x-ndjson' || !response.body)
        throw new BridgeError('invalid_response');
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let buffer = '',
        bytes = 0,
        frames = 0;
      let terminal: WriteFrame | null = null;
      let sent = false;
      const frame = (line: string) => {
        if (
          terminal ||
          ++frames > MAX_STREAM_FRAMES ||
          new TextEncoder().encode(line).length > MAX_STREAM_LINE_BYTES
        )
          throw new BridgeError('invalid_response');
        let value: unknown;
        try {
          value = JSON.parse(line);
        } catch {
          throw new BridgeError('invalid_response');
        }
        if (!isWriteFrame(value, this.source!, generation, id)) throw new BridgeError('invalid_response');
        if (value.type === 'phase') {
          if (value.phase === 'sending') sent = true;
          client.dispatchEvent(new CustomEvent('writephasechange', { detail: value.phase }));
        } else terminal = value;
      };
      try {
        while (true) {
          const part = await reader.read();
          this.current(request);
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > MAX_STREAM_BYTES) throw new BridgeError('invalid_response');
          buffer += decoder.decode(part.value, { stream: true });
          let newline: number;
          while ((newline = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, newline);
            buffer = buffer.slice(newline + 1);
            frame(line);
          }
          if (new TextEncoder().encode(buffer).length > MAX_STREAM_LINE_BYTES)
            throw new BridgeError('invalid_response');
        }
        buffer += decoder.decode();
        if (buffer || !terminal) throw new BridgeError('invalid_response');
      } finally {
        reader.releaseLock();
      }
      // TypeScript does not follow assignments made inside the frame callback.
      const accepted = terminal as WriteFrame;
      if (accepted.type === 'phase') throw new BridgeError('invalid_response');
      if (accepted.type === 'error') {
        if (accepted.expiresAt) this.lease(accepted.expiresAt);
        client.revision = accepted.observedRevision;
        const error = restoredError(accepted.error);
        error.mayHaveChanged ||= sent;
        throw error;
      }
      if (
        !this.selected ||
        !isNativeState(accepted.result.state, this.selected) ||
        (accepted.result.transition && !isNativeState(accepted.result.transition.before, this.selected))
      )
        throw new BridgeError('invalid_response');
      this.lease(accepted.expiresAt);
      client.accept(generation, accepted.observedRevision);
      return accepted.result;
    } catch (cause) {
      return this.failed(request, cause, true);
    } finally {
      client.writing = false;
      this.finish(request);
    }
  }
  private invalidate(reason: string | null, cause?: DeviceError) {
    const existed = this.active || this.client !== null || this.pending !== null;
    this.active = false;
    this.epoch++;
    this.lastError = reason;
    if (this.pending) {
      this.pending.retirement = { reason, cause };
      this.pending.abort.abort();
      clearTimeout(this.pending.timer);
    }
    this.pending = null;
    if (this.leaseTimer) clearTimeout(this.leaseTimer);
    this.leaseTimer = null;
    this.selected = null;
    const client = this.client;
    this.client = null;
    client?.invalidate(cause);
    if (existed) this.dispatchEvent(new Event('ownerloss'));
  }
  private startRelease(token: string): Promise<void> {
    if (this.release) return this.release;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 10_000);
    this.release = (async () => {
      try {
        const response = await this.fetcher(`${this.endpoint}/v1/disconnect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: '{}',
          keepalive: true,
          signal: abort.signal
        });
        const value = await boundedJson(response, () => {
          if (abort.signal.aborted) throw new BridgeError('controller_unavailable');
        });
        if (
          !response.ok ||
          !value ||
          typeof value !== 'object' ||
          Object.keys(value).length !== 1 ||
          !('closed' in value) ||
          value.closed !== true
        )
          throw new BridgeError('controller_unavailable');
        if (this.token === token) this.token = null;
        this.dispatchEvent(new Event('released'));
      } catch (cause) {
        this.release = null;
        throw cause instanceof BridgeError ? cause : new BridgeError('network_error');
      } finally {
        clearTimeout(timer);
      }
    })();
    return this.release;
  }
  private retire(reason: string, cause: DeviceError) {
    const token = this.token;
    this.invalidate(reason, cause);
    if (token) void this.startRelease(token).catch(() => {});
  }
  cancel() {
    const token = this.token;
    this.invalidate(null);
    if (token) void this.startRelease(token).catch(() => {});
  }
  async disconnect() {
    const token = this.token;
    this.invalidate(null);
    if (token) await this.startRelease(token);
    else if (this.release) await this.release;
  }
}

/** Semantic RPC only; the companion's existing family session owns protocol and readback. */
class NativeMouseSession extends EventTarget implements MouseSession {
  generation: string | null = null;
  revision: string | null = null;
  writing = false;
  private ended = false;
  constructor(
    private readonly owner: MouseBridgeConnection,
    private readonly selectionId: string
  ) {
    super();
  }
  accept(generation: string, revision: string) {
    this.generation = generation;
    this.revision = revision;
  }
  invalidate(cause?: DeviceError) {
    if (this.ended) return;
    this.ended = true;
    this.generation = null;
    this.revision = null;
    if (cause) this.dispatchEvent(new CustomEvent('disconnect', { detail: cause }));
  }
  connect() {
    return this.owner.observe(this, this.selectionId);
  }
  read() {
    return this.owner.observe(this);
  }
  setDpi(value: number, consent: { confirm: true }) {
    return this.owner.write(this, 'setDpi', { value }, consent);
  }
  setPollingRate(value: number, consent: { confirm: true }) {
    return this.owner.write(this, 'setPollingRate', { value }, consent);
  }
  setDpiStage(stage: number, value: number, consent: { confirm: true }) {
    return this.owner.write(this, 'setDpiStage', { stage, value }, consent);
  }
  setDpiTable(stages: { x: number; y: number }[], consent: { confirm: true }) {
    return this.owner.write(this, 'setDpiTable', { stages }, consent);
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }) {
    return this.owner.write(this, 'setActiveDpiStage', { stage }, consent);
  }
  setSettingGroup(id: string, values: Record<string, number>, consent: { confirm: true }) {
    if (!['overallBrightness', 'scrollSmartReel', 'hidpp-2202-dpi'].includes(id))
      return Promise.reject(
        new DeviceError('unsupported', 'This setting group is outside the admitted native Bridge scope.', {
          keepSession: true
        })
      );
    if (
      id === 'scrollSmartReel' &&
      (!values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).length !== 1 ||
        !Object.hasOwn(values, 'enabled') ||
        ![0, 1].includes(values.enabled))
    )
      return Promise.reject(
        new DeviceError('invalid-value', 'Invalid Smart Reel preference.', { keepSession: true })
      );
    return this.owner.write(this, 'setSettingGroup', { id, values }, consent);
  }
  setLiftOffDistance(value: number, consent: { confirm: true }) {
    return this.owner.write(this, 'setLiftOffDistance', { value }, consent);
  }
  cancel() {
    this.owner.cancel();
  }
  disconnect() {
    return this.owner.disconnect();
  }
}
