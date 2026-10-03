import { createHash } from 'node:crypto';
import type { HidCollection, HidDevice, DeviceSnapshot } from '../lib/hid';
import { snapshotDevice } from '../lib/hid-descriptor';
import { DeviceError, deviceErrorData, type DeviceErrorData } from '../lib/protocols/core/device-error';
import type { HidTransport } from '../lib/protocols/core/transport';
import { getRazerCandidate } from '../lib/protocols/razer-candidates';
import {
  createRazerSession,
  matchRazerAdapter,
  type RazerAdapterMatch,
  type RazerSession
} from '../lib/protocols/razer-session';
import { admitNativeRazerDescriptor } from './razer-descriptor';

export interface NativeCandidate {
  id: string;
  vendorId: number;
  productId: number;
  usagePage: number;
  usage: number;
  interfaceNumber: number;
  releaseNumber: number;
  busType: number;
}
export interface NativeDescriptor {
  candidate: NativeCandidate;
  descriptorHex: string;
  byteLength: number;
  possiblyTruncated: boolean;
}
export type NativeCommand = 'open' | 'send' | 'receive' | 'close';
export type NativeCommandResult = NativeDescriptor | { reportHex: string } | Record<string, unknown>;
export interface NativeWorkerPort {
  command(command: NativeCommand, argument?: string): Promise<NativeCommandResult>;
  fault(): void;
}

function metadataMatches(left: NativeCandidate, right: NativeCandidate): boolean {
  return Object.keys(left).every(
    key => left[key as keyof NativeCandidate] === right[key as keyof NativeCandidate]
  );
}

/** One actual descriptor-backed metadata owner, shared by inspection and retained transport. */
function nativeMetadata(observed: NativeDescriptor): HidDevice {
  const { vendorId, productId } = observed.candidate;
  const candidate = getRazerCandidate(vendorId, productId);
  const access = candidate?.nativeAccess;
  if (
    !access ||
    observed.candidate.busType !== access.busType ||
    observed.candidate.interfaceNumber !== access.interfaceNumber
  ) {
    throw new DeviceError(
      'unsupported',
      'The selected native interface is outside the reviewed Razer bridge scope.'
    );
  }
  if (observed.possiblyTruncated || observed.byteLength >= 4096) {
    throw new DeviceError(
      'unsupported',
      'The native descriptor may be truncated and cannot admit a settings session.'
    );
  }
  return {
    vendorId,
    productId,
    productName: candidate.model,
    collections: admitNativeRazerDescriptor(vendorId, productId, Buffer.from(observed.descriptorHex, 'hex'))
  };
}

/** The real process boundary: descriptor-backed metadata and private Feature-only IPC. */
export class NativeHidTransport implements HidTransport {
  readonly vendorId: number;
  readonly productId: number;
  readonly productName: string;
  readonly collections: HidCollection[];
  opened = false;
  private available = true;
  private pending: { reject(error: Error): void } | null = null;

  constructor(
    private readonly observed: NativeDescriptor,
    private readonly port: NativeWorkerPort,
    readonly host: EventTarget
  ) {
    const metadata = nativeMetadata(observed);
    this.vendorId = metadata.vendorId;
    this.productId = metadata.productId;
    this.productName = metadata.productName;
    this.collections = metadata.collections;
  }

  /** Reject an unfinished open/I/O now; cancellation never queues close behind blocked C work. */
  revoke(): void {
    if (!this.available) return;
    this.available = false;
    this.opened = false;
    this.pending?.reject(new DeviceError('transport', 'The native companion connection was retired.'));
    this.pending = null;
  }

  private async call(command: NativeCommand, argument?: string): Promise<NativeCommandResult> {
    if (!this.available)
      throw new DeviceError('transport', 'The native companion connection is unavailable.');
    if (this.pending)
      throw new DeviceError('busy-elsewhere', 'The native companion already has a pending device call.');
    let pending!: { reject(error: Error): void };
    const revoked = new Promise<never>((_resolve, reject) => {
      pending = { reject };
    });
    this.pending = pending;
    try {
      return await Promise.race([this.port.command(command, argument), revoked]);
    } catch (error) {
      this.revoke();
      this.port.fault();
      throw error;
    } finally {
      if (this.pending === pending) this.pending = null;
    }
  }

  async open(): Promise<void> {
    if (this.opened) throw new DeviceError('busy-elsewhere', 'The native interface is already open.');
    const actual = (await this.call('open', this.observed.candidate.id)) as NativeDescriptor;
    const expectedHash = createHash('sha256')
      .update(Buffer.from(this.observed.descriptorHex, 'hex'))
      .digest('hex');
    const actualHash = createHash('sha256').update(Buffer.from(actual.descriptorHex, 'hex')).digest('hex');
    if (
      !metadataMatches(actual.candidate, this.observed.candidate) ||
      actualHash !== expectedHash ||
      actual.possiblyTruncated
    ) {
      this.revoke();
      this.port.fault();
      throw new DeviceError(
        'identity-changed',
        'The native interface or descriptor changed after inspection. Inspect and connect again.'
      );
    }
    // Admission is rechecked against the descriptor of the handle retained for Feature I/O.
    admitNativeRazerDescriptor(this.vendorId, this.productId, Buffer.from(actual.descriptorHex, 'hex'));
    if (!this.available) throw new DeviceError('cancelled', 'The native companion connection was cancelled.');
    this.opened = true;
  }

  async close(): Promise<void> {
    if (!this.available) return;
    if (this.pending) {
      this.revoke();
      this.port.fault();
      return;
    }
    if (!this.opened) return;
    await this.call('close');
    this.opened = false;
  }

  async sendFeatureReport(reportId: number, data: BufferSource): Promise<void> {
    if (!this.opened || reportId !== 0)
      throw new DeviceError('transport', 'Native Feature I/O requires the admitted open report0 interface.');
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    if (bytes.byteLength !== 90)
      throw new DeviceError('protocol', 'Native Razer Feature bodies must contain exactly 90 bytes.');
    await this.call('send', Buffer.from(bytes).toString('hex'));
  }

  async receiveFeatureReport(reportId: number): Promise<DataView> {
    if (!this.opened || reportId !== 0)
      throw new DeviceError('transport', 'Native Feature I/O requires the admitted open report0 interface.');
    const reply = (await this.call('receive')) as { reportHex: string };
    const bytes = Uint8Array.from(Buffer.from(reply.reportHex, 'hex'));
    return new DataView(bytes.buffer);
  }
}

export function inspectNativeSelection(
  observed: NativeDescriptor
): { snapshot: DeviceSnapshot; adapter: RazerAdapterMatch } | null {
  if (!getRazerCandidate(observed.candidate.vendorId, observed.candidate.productId)?.nativeAccess)
    return null;
  const metadata = nativeMetadata(observed);
  const adapter = matchRazerAdapter(metadata);
  if (!adapter)
    throw new DeviceError(
      'unsupported',
      'The actual native descriptor does not match the reviewed Razer adapter.'
    );
  return { snapshot: snapshotDevice(metadata), adapter };
}

export function createNativeRazerSession(
  observed: NativeDescriptor,
  port: NativeWorkerPort
): { session: RazerSession; transport: NativeHidTransport } {
  const host = new EventTarget();
  const transport = new NativeHidTransport(observed, port, host);
  const session = createRazerSession(transport, { hidApi: host, timeoutMs: 1800 });
  return { session, transport };
}

const NATIVE_LINK_MESSAGES: Partial<Record<DeviceErrorData['code'], string>> = {
  'access-denied':
    'The native companion could not open this interface. Check companion access and close other configuration applications.',
  disconnected: 'The native companion connection ended. Reconnect to obtain a fresh observation.',
  cancelled: 'The native companion operation was cancelled.',
  transport: 'The native companion device call failed. Reconnect to obtain a fresh observation.',
  timeout: 'The native companion device call timed out and its worker was retired.',
  'close-failed': 'The native companion could not confirm that its device handle closed.'
};
export function serializeNativeError(error: unknown, sent = false): DeviceErrorData {
  const data =
    deviceErrorData(error) ??
    deviceErrorData(new DeviceError('internal', 'The native companion operation failed.'))!;
  if (NATIVE_LINK_MESSAGES[data.code]) data.message = NATIVE_LINK_MESSAGES[data.code]!;
  if (sent) data.mayHaveChanged = true;
  return data;
}
