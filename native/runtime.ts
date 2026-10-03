import { createHash } from 'node:crypto';
import type { HidCollection, HidDevice, DeviceSnapshot } from '../lib/hid';
import { snapshotDevice } from '../lib/hid-descriptor';
import { DeviceError, deviceErrorData, type DeviceErrorData } from '../lib/protocols/core/device-error';
import type { HidTransport } from '../lib/protocols/core/transport';
import { getRazerCandidate } from '../lib/protocols/razer-candidates';
import { createRazerSession, matchRazerAdapter } from '../lib/protocols/razer-session';
import { admitNativeRazerDescriptor } from './razer-descriptor';
import { admitNativeHidppDescriptor, NATIVE_HIDPP_CANDIDATE } from './hidpp-descriptor';
import { createHidppSession, matchHidppAdapter } from '../lib/protocols/hidpp-session';
import type { MouseSession, RuntimeAdapterMatch } from '../lib/protocols/runtime';
export { DeviceError };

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
export type NativeCommand = 'open' | 'send' | 'receive' | 'close' | 'arm' | 'output';
export type NativeCommandResult = NativeDescriptor | { reportHex: string } | Record<string, unknown>;
export interface NativeWorkerPort {
  command(command: NativeCommand, argument?: string): Promise<NativeCommandResult>;
  fault(): void;
  subscribeInput?(listener: (reportId: number, reportHex: string) => void): () => void;
}

function metadataMatches(left: NativeCandidate, right: NativeCandidate): boolean {
  return Object.keys(left).every(
    key => left[key as keyof NativeCandidate] === right[key as keyof NativeCandidate]
  );
}

/** One actual descriptor-backed metadata owner, shared by inspection and retained transport. */
function nativeMetadata(
  observed: NativeDescriptor
): HidDevice & { hidppAccess?: { inputMask: number; outputMask: number } } {
  const { vendorId, productId } = observed.candidate;
  const candidate = getRazerCandidate(vendorId, productId);
  const hidpp =
    vendorId === NATIVE_HIDPP_CANDIDATE.vendorId && productId === NATIVE_HIDPP_CANDIDATE.productId;
  const access = hidpp ? NATIVE_HIDPP_CANDIDATE : candidate?.nativeAccess;
  if (
    !access ||
    observed.candidate.busType !== access.busType ||
    observed.candidate.interfaceNumber !== access.interfaceNumber ||
    (hidpp && (observed.candidate.usagePage !== 0xff00 || observed.candidate.usage !== 2))
  )
    throw new DeviceError(
      'unsupported',
      'The selected native interface is outside the reviewed bridge scope.'
    );
  if (observed.possiblyTruncated || observed.byteLength >= 4096) {
    throw new DeviceError(
      'unsupported',
      'The native descriptor may be truncated and cannot admit a settings session.'
    );
  }
  const hidppDescriptor = hidpp
    ? admitNativeHidppDescriptor(Buffer.from(observed.descriptorHex, 'hex'))
    : undefined;
  return {
    hidppAccess: hidppDescriptor && {
      inputMask: hidppDescriptor.inputMask,
      outputMask: hidppDescriptor.outputMask
    },
    vendorId,
    productId,
    productName: hidpp ? NATIVE_HIDPP_CANDIDATE.model : candidate!.model,
    collections: hidppDescriptor
      ? hidppDescriptor.collections
      : admitNativeRazerDescriptor(vendorId, productId, Buffer.from(observed.descriptorHex, 'hex'))
  };
}

/** The real process boundary: descriptor-backed metadata and private Feature/Output/Input IPC. */
export class NativeHidTransport extends EventTarget implements HidTransport {
  readonly vendorId: number;
  readonly productId: number;
  readonly productName: string;
  readonly collections: HidCollection[];
  opened = false;
  private available = true;
  private removeInput: (() => void) | undefined;
  private hidppAccess: { inputMask: number; outputMask: number } | undefined;
  private pending: { reject(error: Error): void } | null = null;

  constructor(
    private readonly observed: NativeDescriptor,
    private readonly port: NativeWorkerPort,
    readonly host: EventTarget
  ) {
    super();
    const metadata = nativeMetadata(observed);
    this.vendorId = metadata.vendorId;
    this.productId = metadata.productId;
    this.productName = metadata.productName;
    this.collections = metadata.collections;
    if (this.vendorId === 0x046d) {
      this.hidppAccess = metadata.hidppAccess;
      if (!port.subscribeInput) throw new DeviceError('unsupported', 'Native HID++ Input is unavailable.');
      this.removeInput = port.subscribeInput((reportId, reportHex) => {
        if (!this.available || !this.opened) return;
        const mask = reportId === 0x10 ? 1 : reportId === 0x11 ? 2 : 0;
        if (!(this.hidppAccess!.inputMask & mask)) {
          this.revoke();
          port.fault();
          return;
        }
        const bytes = Uint8Array.from(Buffer.from(reportHex, 'hex'));
        if (bytes.length !== (reportId === 0x10 ? 6 : 19)) {
          this.revoke();
          port.fault();
          return;
        }
        const event = new Event('inputreport');
        Object.assign(event, { device: this, reportId, data: new DataView(bytes.buffer) });
        this.dispatchEvent(event);
      });
    }
  }

  /** Reject an unfinished open/I/O now; cancellation never queues close behind blocked C work. */
  revoke(): void {
    if (!this.available) return;
    this.available = false;
    this.removeInput?.();
    this.removeInput = undefined;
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
    // Admission is rechecked against the descriptor of the handle retained for native I/O.
    nativeMetadata(actual);
    if (!this.available) throw new DeviceError('cancelled', 'The native companion connection was cancelled.');
    if (this.hidppAccess)
      await this.call('arm', `${this.hidppAccess.inputMask} ${this.hidppAccess.outputMask}`);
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

  async sendReport(reportId: number, data: BufferSource): Promise<void> {
    const mask = reportId === 0x10 ? 1 : reportId === 0x11 ? 2 : 0;
    if (!this.opened || !this.hidppAccess || !(this.hidppAccess.outputMask & mask))
      throw new DeviceError('transport', 'Native Output requires the admitted open HID++ channel.');
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    if (bytes.length !== (reportId === 0x10 ? 6 : 19))
      throw new DeviceError('protocol', 'Native HID++ Output body length is invalid.');
    await this.call('output', `${reportId.toString(16)} ${Buffer.from(bytes).toString('hex')}`);
  }

  async sendFeatureReport(reportId: number, data: BufferSource): Promise<void> {
    if (!this.opened || this.hidppAccess || reportId !== 0)
      throw new DeviceError('transport', 'Native Feature I/O requires the admitted open report0 interface.');
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    if (bytes.byteLength !== 90)
      throw new DeviceError('protocol', 'Native Razer Feature bodies must contain exactly 90 bytes.');
    await this.call('send', Buffer.from(bytes).toString('hex'));
  }

  async receiveFeatureReport(reportId: number): Promise<DataView> {
    if (!this.opened || this.hidppAccess || reportId !== 0)
      throw new DeviceError('transport', 'Native Feature I/O requires the admitted open report0 interface.');
    const reply = (await this.call('receive')) as { reportHex: string };
    const bytes = Uint8Array.from(Buffer.from(reply.reportHex, 'hex'));
    return new DataView(bytes.buffer);
  }
}

export function inspectNativeSelection(
  observed: NativeDescriptor
): { snapshot: DeviceSnapshot; adapter: RuntimeAdapterMatch } | null {
  if (
    !getRazerCandidate(observed.candidate.vendorId, observed.candidate.productId)?.nativeAccess &&
    !(observed.candidate.vendorId === 0x046d && observed.candidate.productId === 0xc092)
  )
    return null;
  const metadata = nativeMetadata(observed);
  const adapter = metadata.vendorId === 0x046d ? matchHidppAdapter(metadata) : matchRazerAdapter(metadata);
  if (!adapter)
    throw new DeviceError(
      'unsupported',
      'The actual native descriptor does not match the reviewed mouse adapter.'
    );
  return { snapshot: snapshotDevice(metadata), adapter };
}

export function createNativeMouseSession(
  observed: NativeDescriptor,
  port: NativeWorkerPort
): { session: MouseSession; transport: NativeHidTransport } {
  const host = new EventTarget();
  const transport = new NativeHidTransport(observed, port, host);
  const session =
    transport.vendorId === 0x046d
      ? createHidppSession(transport, { hidApi: host, timeoutMs: 1800 })
      : createRazerSession(transport, { hidApi: host, timeoutMs: 1800 });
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
