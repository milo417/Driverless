import type { HidApi, HidCollection, HidDevice, HidReport } from '../hid';
import {
  decodeViaKeycode,
  decodeViaLayerCount,
  decodeViaReply,
  decodeViaVersion,
  encodeViaKeycode,
  encodeViaQuery,
  parseViaDefinition,
  VIA_REPORT_BYTES,
  VIA_REPORT_ID,
  VIA_USAGE,
  VIA_USAGE_PAGE,
  type ViaDefinition
} from './via-codec';
import {
  decodeVialDefinitionSize,
  decodeVialIdentity,
  decodeVialReply,
  decodeVialSecurity,
  encodeVialQuery,
  parseVialDefinition,
  vialBootKeycode,
  VIAL_PREFIX,
  type VialIdentity,
  type VialSecurity
} from './vial-codec';
import { decompressVialDefinition } from './vial-definition';
import { createHidCloser } from './hid-close';

export type { ViaDefinition } from './via-codec';
export { parseViaDefinition } from './via-codec';

export interface ViaState {
  adapterId: 'via-keyboard' | 'vial-keyboard';
  model: string;
  protocolVersion: number;
  layerCount: number;
  matrix: { rows: number; cols: number };
  keymap: number[][][];
  hardwareVerified: false;
  writeMode: 'experimental-persistent';
  definition?: Record<string, unknown>;
  vial?: VialIdentity & VialSecurity;
}

export interface ViaSessionOptions {
  hidApi?: HidApi;
  timeoutMs?: number;
}

export interface ViaWriteConfirmation {
  confirm: true;
  expectedKeycode: number;
}

export interface ViaSession extends EventTarget {
  connect(): Promise<ViaState>;
  read(): Promise<ViaState>;
  setKeycode(
    layer: number,
    row: number,
    col: number,
    keycode: number,
    confirmation: ViaWriteConfirmation
  ): Promise<ViaState>;
  cancel(): void;
  disconnect(): Promise<void>;
}

interface RawHidDevice extends HidDevice, EventTarget {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
}

interface PendingReply {
  request: Uint8Array;
  resolve: (value: Uint8Array) => void;
  reject: (error: Error) => void;
}

const owners = new WeakMap<object, symbol>();

function rawReport(report: HidReport): boolean {
  return (
    report.reportId === VIA_REPORT_ID &&
    report.items.length > 0 &&
    report.items.every(
      item =>
        Number.isInteger(item.reportSize) &&
        Number.isInteger(item.reportCount) &&
        item.reportSize > 0 &&
        item.reportCount > 0
    ) &&
    report.items.reduce((bits, item) => bits + item.reportSize * item.reportCount, 0) === VIA_REPORT_BYTES * 8
  );
}

export function matchVialDevice(device: HidDevice): boolean {
  const collections: HidCollection[] = [...device.collections];
  let matches = 0;
  let visited = 0;
  while (collections.length) {
    const collection = collections.shift()!;
    if (++visited > 64) {
      return false;
    }
    if (collection.usagePage === VIA_USAGE_PAGE && collection.usage === VIA_USAGE) {
      if (
        collection.inputReports.length === 1 &&
        collection.outputReports.length === 1 &&
        rawReport(collection.inputReports[0]) &&
        rawReport(collection.outputReports[0])
      ) {
        matches++;
      }
    }
    collections.push(...collection.children);
  }
  return matches === 1;
}

export function matchViaDevice(device: HidDevice, definition: ViaDefinition): boolean {
  return (
    device.vendorId === definition.vendorId &&
    device.productId === definition.productId &&
    matchVialDevice(device)
  );
}

class KeyboardSession extends EventTarget implements ViaSession {
  private state?: ViaState;
  private failure?: Error;
  private pending?: PendingReply;
  private tail: Promise<unknown> = Promise.resolve();
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private readonly token = Symbol('via-session');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private vialIdentity?: VialIdentity;
  private definitionSource?: Record<string, unknown>;

  constructor(
    private readonly device: RawHidDevice,
    private definition: ViaDefinition | undefined,
    options: ViaSessionOptions,
    private readonly vial = false
  ) {
    super();
    this.timeout = options.timeoutMs ?? 1500;
    this.hidApi =
      options.hidApi ??
      (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HidApi }).hid);
  }

  private input = (event: Event): void => {
    const report = event as Event & { reportId: number; data: DataView };
    if (!this.pending || report.reportId !== VIA_REPORT_ID) {
      return;
    }
    if (
      this.pending.request[0] !== VIAL_PREFIX &&
      report.data.byteLength === VIA_REPORT_BYTES &&
      report.data.getUint8(0) !== this.pending.request[0] &&
      report.data.getUint8(0) !== 0xff
    ) {
      return;
    }
    try {
      this.pending.resolve(
        this.pending.request[0] === VIAL_PREFIX
          ? decodeVialReply(report.data)
          : decodeViaReply(report.data, this.pending.request)
      );
    } catch (error) {
      this.pending.reject(error as Error);
    }
  };

  private unplugged = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) {
      this.end(new Error('VIA keyboard disconnected.'));
    }
  };

  private check(): void {
    if (this.failure) {
      throw this.failure;
    }
    if (
      this.vial
        ? !matchVialDevice(this.device)
        : !this.definition || !matchViaDevice(this.device, this.definition)
    ) {
      throw new Error('The HID device no longer matches this VIA definition.');
    }
  }

  private end(error: Error): void {
    if (this.failure) {
      return;
    }
    this.failure = error;
    this.state = undefined;
    this.aborter.abort();
    this.pending?.reject(error);
    this.device.removeEventListener('inputreport', this.input);
    this.hidApi?.removeEventListener('disconnect', this.unplugged);
    this.dispatchEvent(new CustomEvent('disconnect', { detail: error }));
    void this.closeOwnedDevice().catch(() => undefined);
  }

  private closeOwnedDevice(): Promise<void> {
    this.closer ??= createHidCloser({
      device: this.device,
      ownsDevice: () => owners.get(this.device) === this.token,
      opening: () => this.opening,
      release: () => {
        if (owners.get(this.device) === this.token) owners.delete(this.device);
      },
      timeoutMs: this.timeout,
      label: this.vial ? 'Vial' : 'VIA'
    });
    return this.closer();
  }

  private async bounded<T>(operation: () => Promise<T>): Promise<T> {
    this.check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort = () => {};
    try {
      const stopped = new Promise<never>((_, reject) => {
        onAbort = () => reject(this.failure ?? new Error('VIA session cancelled.'));
        this.aborter.signal.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => {
          const error = new Error('VIA communication timed out. Reconnect before retrying.');
          this.end(error);
          reject(error);
        }, this.timeout);
      });
      return await Promise.race([operation(), stopped]);
    } finally {
      clearTimeout(timer);
      this.aborter.signal.removeEventListener('abort', onAbort);
    }
  }

  private async query(request: Uint8Array): Promise<Uint8Array> {
    try {
      return await this.bounded(
        () =>
          new Promise<Uint8Array>((resolve, reject) => {
            let sent = false;
            let response: Uint8Array | undefined;
            const finish = () => {
              if (sent && response) {
                resolve(response);
              }
            };
            this.pending = {
              request,
              resolve: value => {
                response = value;
                finish();
              },
              reject
            };
            this.device.sendReport(VIA_REPORT_ID, new Uint8Array(request)).then(() => {
              sent = true;
              finish();
            }, reject);
          })
      );
    } finally {
      this.pending = undefined;
    }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      try {
        this.check();
        return await operation();
      } catch (error) {
        this.end(error instanceof Error ? error : new Error(String(error)));
        throw error;
      }
    });
    this.tail = result.catch(() => undefined);
    return result;
  }

  private publish(state: ViaState): ViaState {
    this.check();
    this.state = structuredClone(state);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));
    return structuredClone(state);
  }

  private async readVialIdentity(): Promise<VialIdentity> {
    const identity = decodeVialIdentity(await this.query(encodeVialQuery('keyboardId')));
    if (
      this.vialIdentity &&
      (identity.keyboardId !== this.vialIdentity.keyboardId ||
        identity.protocolVersion !== this.vialIdentity.protocolVersion)
    ) {
      throw new Error('The Vial keyboard identity changed. Reconnect before editing.');
    }
    this.vialIdentity = identity;
    return identity;
  }

  private async loadVialDefinition(): Promise<void> {
    const size = decodeVialDefinitionSize(await this.query(encodeVialQuery('definitionSize')));
    const bytes = new Uint8Array(size);
    const deadline = Date.now() + 30_000;
    for (let offset = 0; offset < size; offset += VIA_REPORT_BYTES) {
      if (Date.now() > deadline) {
        throw new Error('The Vial definition download timed out. Reconnect before retrying.');
      }
      const reply = await this.query(encodeVialQuery('definitionPage', offset / VIA_REPORT_BYTES));
      bytes.set(reply.subarray(0, Math.min(VIA_REPORT_BYTES, size - offset)), offset);
    }
    const input = await this.bounded(() => decompressVialDefinition(bytes, this.aborter.signal));
    const { definition, source } = parseVialDefinition(input, this.device);
    this.definition = definition;
    this.definitionSource = source;
  }

  private async readVialSecurity(): Promise<VialSecurity> {
    const security = decodeVialSecurity(
      await this.query(encodeVialQuery('unlockStatus')),
      this.definition!.matrix
    );
    if (security.unlockInProgress) {
      throw new Error(
        'Vial physical unlock is in progress. Complete it in Vial or replug the keyboard before editing.'
      );
    }
    return security;
  }

  private async readState(): Promise<ViaState> {
    if (!this.device.opened || owners.get(this.device) !== this.token) {
      throw new Error('Connect the VIA keyboard first.');
    }
    let vial: ViaState['vial'];
    if (this.vial) {
      const identity = await this.readVialIdentity();
      if (!this.definition) {
        await this.loadVialDefinition();
      }
      vial = { ...identity, ...(await this.readVialSecurity()) };
    }
    const protocolVersion = decodeViaVersion(await this.query(encodeViaQuery('protocolVersion')));
    if (this.vial && protocolVersion !== 9) {
      throw new Error(`Vial with VIA protocol ${protocolVersion} has not been reviewed.`);
    }
    const layerCount = decodeViaLayerCount(await this.query(encodeViaQuery('layerCount')));
    const definition = this.definition!;
    const { rows, cols } = definition.matrix;
    const keymap: number[][][] = [];
    for (let layer = 0; layer < layerCount; layer++) {
      const layerKeys: number[][] = [];
      for (let row = 0; row < rows; row++) {
        const rowKeys: number[] = [];
        for (let col = 0; col < cols; col++) {
          rowKeys.push(decodeViaKeycode(await this.query(encodeViaKeycode(layer, row, col))));
        }
        layerKeys.push(rowKeys);
      }
      keymap.push(layerKeys);
    }
    return this.publish({
      adapterId: this.vial ? 'vial-keyboard' : 'via-keyboard',
      model: definition.name,
      protocolVersion,
      layerCount,
      matrix: { rows, cols },
      keymap,
      hardwareVerified: false,
      writeMode: 'experimental-persistent',
      ...(vial ? { vial, definition: this.definitionSource } : {})
    });
  }

  connect(): Promise<ViaState> {
    return this.enqueue(async () => {
      if (this.state) {
        return this.readState();
      }
      if (this.device.opened || owners.has(this.device)) {
        throw new Error('The VIA keyboard is already open in another session.');
      }
      owners.set(this.device, this.token);
      this.device.addEventListener('inputreport', this.input);
      this.hidApi?.addEventListener('disconnect', this.unplugged);
      await this.bounded(() => {
        this.opening = this.device.open();
        return this.opening;
      });
      return this.readState();
    });
  }

  read(): Promise<ViaState> {
    return this.enqueue(() => this.readState());
  }

  async setKeycode(
    layer: number,
    row: number,
    col: number,
    keycode: number,
    confirmation: ViaWriteConfirmation
  ): Promise<ViaState> {
    if (
      confirmation?.confirm !== true ||
      !Number.isInteger(confirmation.expectedKeycode) ||
      confirmation.expectedKeycode < 0 ||
      confirmation.expectedKeycode > 0xffff
    ) {
      throw new Error('Confirm this persistent key change with the previously displayed keycode.');
    }
    const request = encodeViaKeycode(layer, row, col, keycode);
    const expectedKeycode = confirmation.expectedKeycode;
    if (
      !this.state ||
      layer >= this.state.layerCount ||
      row >= this.state.matrix.rows ||
      col >= this.state.matrix.cols
    ) {
      throw new Error('Read the keyboard and choose a valid matrix position first.');
    }
    return this.enqueue(async () => {
      const state = this.state!;
      if (!state || layer >= state.layerCount || row >= state.matrix.rows || col >= state.matrix.cols) {
        throw new Error('Read the keyboard and choose a valid matrix position first.');
      }
      if (this.vial) {
        const identity = await this.readVialIdentity();
        const security = await this.readVialSecurity();
        if (keycode === vialBootKeycode(identity.protocolVersion) && !security.unlocked) {
          throw new Error('Unlock the keyboard physically in Vial before assigning its bootloader key.');
        }
        state.vial = { ...identity, ...security };
      }
      const readRequest = encodeViaKeycode(layer, row, col);
      const current = decodeViaKeycode(await this.query(readRequest));
      if (current !== expectedKeycode) {
        throw new Error('This key changed since confirmation. Reconnect and review its current mapping.');
      }
      if (current !== keycode) {
        await this.query(request);
        const actual = decodeViaKeycode(await this.query(readRequest));
        if (actual !== keycode) {
          throw new Error('The VIA write could not be verified. Reconnect and read the current mapping.');
        }
      }
      state.keymap[layer][row][col] = keycode;
      return this.publish(state);
    });
  }

  cancel(): void {
    this.end(new Error('VIA session cancelled. A submitted key change may already be saved.'));
  }

  async disconnect(): Promise<void> {
    this.cancel();
    await this.closeOwnedDevice();
  }
}

export function createViaSession(
  device: HidDevice,
  input: unknown,
  options: ViaSessionOptions = {}
): ViaSession {
  const definition = parseViaDefinition(input);
  const raw = device as RawHidDevice;
  if (
    !matchViaDevice(device, definition) ||
    typeof raw.open !== 'function' ||
    typeof raw.close !== 'function' ||
    typeof raw.sendReport !== 'function' ||
    typeof raw.addEventListener !== 'function'
  ) {
    throw new Error(
      'This device does not expose the reviewed VIA Raw HID interface for the selected definition.'
    );
  }
  return new KeyboardSession(raw, definition, options);
}

export function createVialSession(device: HidDevice, options: ViaSessionOptions = {}): ViaSession {
  const raw = device as RawHidDevice;
  if (
    !matchVialDevice(device) ||
    typeof raw.open !== 'function' ||
    typeof raw.close !== 'function' ||
    typeof raw.sendReport !== 'function' ||
    typeof raw.addEventListener !== 'function'
  ) {
    throw new Error('This device does not expose the reviewed Vial Raw HID interface.');
  }
  return new KeyboardSession(raw, undefined, options, true);
}
