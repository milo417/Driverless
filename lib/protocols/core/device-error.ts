import type { HardwareWriteKind } from '../control-actions';

/** One vocabulary for the write gate, the errors and the UI: the scalar controls plus the structured commands. */
export type SettingKey =
  | HardwareWriteKind
  | 'dpiTable'
  | 'dpiColor'
  | 'buttonAction'
  | 'keyboardBinding'
  | 'buttonParameters'
  | 'macro'
  | 'macroBinding'
  | 'settingGroup';

export const SETTING_KEYS: readonly SettingKey[] = [
  'dpi',
  'pollingRate',
  'liftOffDistance',
  'debounce',
  'activeDpiStage',
  'dpiStage',
  'motionSync',
  'angleSnapping',
  'angleTuning',
  'sleepTimeout',
  'buttonMapping',
  'dpiTable',
  'dpiColor',
  'buttonAction',
  'keyboardBinding',
  'buttonParameters',
  'macro',
  'macroBinding',
  'settingGroup'
];

export type DeviceErrorCategory = 'request' | 'link' | 'device' | 'write' | 'internal';

/** The category of every code. Adding a code without a category is a type error. */
export const ERROR_CATEGORY = {
  // request: nothing was sent
  'consent-required': 'request',
  'not-connected': 'request',
  'invalid-value': 'request',
  unavailable: 'request',
  'read-only': 'request',
  stale: 'request',
  'rule-violation': 'request',
  // link
  'busy-elsewhere': 'link',
  'access-denied': 'link',
  'identity-changed': 'link',
  disconnected: 'link',
  cancelled: 'link',
  timeout: 'link',
  transport: 'link',
  'close-failed': 'link',
  // device
  'device-not-ready': 'device',
  'device-rejected': 'device',
  protocol: 'device',
  unsupported: 'device',
  'changed-during-read': 'device',
  // write: a frame left the session
  'write-unconfirmed': 'write',
  'readback-mismatch': 'write',
  // internal
  internal: 'internal',
  unclassified: 'internal'
} as const satisfies Record<string, DeviceErrorCategory>;

export type DeviceErrorCode = keyof typeof ERROR_CATEGORY;

export type ErrorParams = Record<string, string | number | boolean | null>;

/** The part of an error the UI reads. Structured-clone safe. */
export interface DeviceErrorData {
  code: DeviceErrorCode;
  category: DeviceErrorCategory;
  message: string;
  setting?: SettingKey;
  params?: ErrorParams;
  expected?: number | string;
  observed?: number | string;
  mayHaveChanged: boolean;
  terminal: boolean;
}

export interface DeviceErrorInit {
  setting?: SettingKey;
  params?: ErrorParams;
  expected?: number | string;
  observed?: number | string;
  /**
   * Keeps an error from ending the queue. Default false. The write core
   * already marks nonterminal errors thrown by synchronous prepare() as kept.
   */
  keepSession?: boolean;
  /** The next write must be preceded by a read. */
  refresh?: boolean;
  cause?: unknown;
}

/**
 * An error a session can explain. The message is the English diagnostic, shown
 * only under the technical details; the user sees the catalog text for the
 * code (error-text.ts).
 */
export class DeviceError extends Error {
  readonly code: DeviceErrorCode;
  readonly category: DeviceErrorCategory;
  readonly setting?: SettingKey;
  readonly params?: ErrorParams;
  readonly expected?: number | string;
  readonly observed?: number | string;
  /**
   * The session stays open. Set at the throw site, and by the session core for
   * an error thrown by a write's prepare(), which runs outside the queue.
   */
  keepSession: boolean;
  readonly refresh: boolean;
  /** Set by the session core: a write frame had left the session before this error. */
  mayHaveChanged = false;
  /** Set by the session core: this error ended the session. */
  terminal = false;

  constructor(code: DeviceErrorCode, message: string, init: DeviceErrorInit = {}) {
    super(message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = 'DeviceError';
    this.code = code;
    this.category = ERROR_CATEGORY[code];
    this.setting = init.setting;
    this.params = init.params;
    this.expected = init.expected;
    this.observed = init.observed;
    this.keepSession = init.keepSession === true;
    this.refresh = init.refresh === true;
  }
}

/** An unavailable optional read. The family catches it, records the gap and keeps reading. */
export class OptionalReadFailure extends DeviceError {
  constructor(message: string) {
    super('unavailable', message);
  }
}

function normalizeCode(code: unknown): DeviceErrorCode | undefined {
  return typeof code === 'string' && Object.hasOwn(ERROR_CATEGORY, code)
    ? (code as DeviceErrorCode)
    : undefined;
}

function normalizeSetting(setting: unknown): SettingKey | undefined {
  return typeof setting === 'string' && (SETTING_KEYS as readonly string[]).includes(setting)
    ? (setting as SettingKey)
    : undefined;
}

const isScalar = (value: unknown): value is number | string =>
  typeof value === 'number' || typeof value === 'string';

function cloneParams(params: unknown): ErrorParams | undefined {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return undefined;
  const copy: ErrorParams = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === null || isScalar(value) || typeof value === 'boolean') copy[key] = value;
  }
  return copy;
}

/**
 * Reads an error by its fields rather than its class. Only a string code from
 * the catalog counts; a DOMException's numeric code never matches.
 */
export function deviceErrorData(value: unknown): DeviceErrorData | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const source = value as Record<string, unknown>;
  const code = normalizeCode(source.code);
  if (!code) return undefined;
  const category = ERROR_CATEGORY[code];
  const data: DeviceErrorData = {
    code,
    category,
    message: typeof source.message === 'string' ? source.message : '',
    // A write-category code means a frame left the session.
    mayHaveChanged: source.mayHaveChanged === true || category === 'write',
    terminal: source.terminal === true
  };
  const setting = normalizeSetting(source.setting);
  if (setting) data.setting = setting;
  const params = cloneParams(source.params);
  if (params) data.params = params;
  if (isScalar(source.expected)) data.expected = source.expected;
  if (isScalar(source.observed)) data.observed = source.observed;
  return data;
}

// Rejections that came from the device itself: io() and request() tag them,
// so the queue can tell a transport failure from a bug in family code.
const TRANSPORT_REJECTIONS = new WeakSet<object>();

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

export function tagTransportRejection(error: unknown): void {
  // A WeakSet only holds objects; a fake device may reject with a string.
  if (isObject(error)) TRANSPORT_REJECTIONS.add(error);
}

export function isTransportRejection(error: unknown): boolean {
  return isObject(error) && TRANSPORT_REJECTIONS.has(error);
}

/** Every error leaves the queue as a DeviceError; the message and the original error (as cause) are kept. */
export function toDeviceError(thrown: unknown): DeviceError {
  if (thrown instanceof DeviceError) return thrown;
  const message = thrown instanceof Error ? thrown.message : String(thrown);
  const code = isTransportRejection(thrown) ? 'transport' : 'unclassified';
  return new DeviceError(code, message, { cause: thrown });
}
