import {
  buildLegacyWirelessQuery,
  buildLegacyWirelessSaveDpi,
  buildLegacyWirelessStageColor,
  copyLegacyWirelessReply,
  decodeLegacyWirelessFirmware,
  decodeLegacyWirelessProfile,
  hyperxEqualBytes,
  patchLegacyWirelessStageColor,
} from './hyperx-legacy-wireless-codec.ts';
import type { HyperxLegacyProfile, HyperxLegacyQuery, HyperxRgb } from './hyperx-legacy-wireless-codec.ts';

// Lab contract only. No WebHID adapter, matcher or descriptor inference.
export interface HyperxLegacyLabPort {
  // Exclusive, bounded exchange returning one fresh complete input buffer.
  query(request: Uint8Array): Promise<Uint8Array>;
  send(request: Uint8Array): Promise<void>;
  settle(milliseconds: number): Promise<void>;
}

export interface HyperxLegacySnapshot {
  readonly profile: HyperxLegacyProfile;
  readonly firmwareDecimalCode: number;
  readonly productColorRaw: number;
  readonly firmwareReply: Uint8Array;
  readonly productColorReply: Uint8Array;
}

interface CapturedPages {
  profile: Uint8Array;
  firmware: Uint8Array;
  color: Uint8Array;
}

export interface HyperxStageColorResult {
  readonly status: 'unchanged' | 'verified-readback';
  readonly snapshot: HyperxLegacySnapshot;
  readonly configurationWrites: 0 | 2;
}

export class HyperxUnverifiedWriteError extends Error {
  readonly writesMayHaveOccurred = true;

  constructor(cause: unknown) {
    super('HyperX write remains unverified; do not retry on this port', { cause });
    this.name = 'HyperxUnverifiedWriteError';
  }
}

export class HyperxLegacyWirelessExperiment {
  readonly #port: HyperxLegacyLabPort;
  readonly #captured = new WeakMap<HyperxLegacySnapshot, CapturedPages>();
  #busy = false;
  #faulted = false;

  constructor(port: HyperxLegacyLabPort) {
    this.#port = port;
  }

  async read(): Promise<HyperxLegacySnapshot> {
    return this.#exclusive(() => this.#capture());
  }

  async setStageColor(
    baseline: HyperxLegacySnapshot,
    stage: number,
    color: HyperxRgb,
  ): Promise<HyperxStageColorResult> {
    const original = this.#captured.get(baseline);
    if (!original) throw new Error('Baseline must come from this experiment');
    const command = buildLegacyWirelessStageColor(stage, color);
    const intended = patchLegacyWirelessStageColor(original.profile, stage, color);

    return this.#exclusive(async () => {
      const fresh = await this.#capture();
      const before = this.#captured.get(fresh)!;
      if (!this.#same(before, original)) throw new Error('Configuration changed before write');
      if (hyperxEqualBytes(before.profile, intended)) {
        return Object.freeze({ status: 'unchanged', snapshot: fresh, configurationWrites: 0 });
      }

      try {
        await this.#port.send(command);
        await this.#port.send(buildLegacyWirelessSaveDpi());
        await this.#port.settle(1000);
        const verified = await this.#capture();
        const after = this.#captured.get(verified)!;
        if (!this.#same(after, { ...before, profile: intended })) {
          throw new Error('Independent full-page readback differs from the intended image');
        }
        return Object.freeze({ status: 'verified-readback', snapshot: verified, configurationWrites: 2 });
      } catch (cause) {
        this.#faulted = true;
        throw new HyperxUnverifiedWriteError(cause);
      }
    });
  }

  async #exclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#faulted) throw new Error('Experiment port is faulted; a fresh exclusive port is required');
    if (this.#busy) throw new Error('Another HyperX operation is in progress');
    this.#busy = true;
    try {
      return await operation();
    } finally {
      this.#busy = false;
    }
  }

  async #query(kind: HyperxLegacyQuery): Promise<Uint8Array> {
    const request = buildLegacyWirelessQuery(kind);
    const comparison = request.slice();
    const input = await this.#port.query(request);
    const reply = copyLegacyWirelessReply(input, comparison[1]!);
    if (hyperxEqualBytes(reply, comparison)) throw new Error('A request echo cannot confirm a read');
    return reply;
  }

  async #capture(): Promise<HyperxLegacySnapshot> {
    try {
      const profile = await this.#query('profile');
      const firmware = await this.#query('firmware');
      const color = await this.#query('product-color');
      const snapshot = Object.freeze({
        profile: decodeLegacyWirelessProfile(profile),
        firmwareDecimalCode: decodeLegacyWirelessFirmware(firmware),
        productColorRaw: color[5]!,
        firmwareReply: firmware.slice(),
        productColorReply: color.slice(),
      });
      this.#captured.set(snapshot, { profile, firmware, color });
      return snapshot;
    } catch (error) {
      this.#faulted = true;
      throw error;
    }
  }

  #same(a: CapturedPages, b: CapturedPages): boolean {
    return hyperxEqualBytes(a.profile, b.profile)
      && hyperxEqualBytes(a.firmware, b.firmware)
      && hyperxEqualBytes(a.color, b.color);
  }
}
