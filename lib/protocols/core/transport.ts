import type { HidApi, HidDevice } from '../../hid';

/**
 * A WebHID device as a session uses it. The report methods a family needs are
 * checked once, by requireTransport(). The listener methods are optional
 * because the feature-group wrappers (hid-feature-group.ts) are plain objects.
 */
export interface HidTransport extends HidDevice {
  readonly opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport?(reportId: number, data: BufferSource): Promise<void>;
  sendFeatureReport?(reportId: number, data: BufferSource): Promise<void>;
  receiveFeatureReport?(reportId: number): Promise<DataView>;
  addEventListener?(type: 'inputreport', listener: (event: Event) => void): void;
  removeEventListener?(type: 'inputreport', listener: (event: Event) => void): void;
}

/** A session only listens for 'disconnect' on navigator.hid. */
export type HidHost = Pick<HidApi, 'addEventListener' | 'removeEventListener'>;

export interface InputReport {
  reportId: number;
  data: DataView;
}

export type TransportNeed = 'feature' | 'output' | 'input';

const NEEDED_METHODS: Record<TransportNeed, readonly string[]> = {
  feature: ['sendFeatureReport', 'receiveFeatureReport'],
  output: ['sendReport'],
  input: ['addEventListener', 'removeEventListener']
};

/**
 * The device, when it has open(), close() and every method the family needs;
 * otherwise null, and the family rejects it with its own text.
 */
export function requireTransport(device: HidDevice, needs: readonly TransportNeed[]): HidTransport | null {
  const methods = ['open', 'close', ...needs.flatMap(need => NEEDED_METHODS[need])];
  const candidate = device as unknown as Record<string, unknown>;
  return methods.every(method => typeof candidate[method] === 'function') ? (device as HidTransport) : null;
}
