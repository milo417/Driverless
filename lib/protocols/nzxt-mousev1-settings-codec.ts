import {
  compareNzxtSnapshots, nzxtCpiValues, nzxtInteger, readNzxtSnapshot,
} from "./nzxt-cam-snapshot.ts";
import type { NzxtJsonObject } from "./nzxt-cam-snapshot.ts";

export const NZXT_MOUSEV1_BOUNDARY = Object.freeze({
  family: "MouseV1", source: "CAM 4.76.5 / cam-core 71.9.2",
  level: "offline-field-and-cam-snapshot", registered: false,
  hardwareRead: false, hardwareWrite: false,
} as const);

export interface NzxtMouseV1Snapshot {
  readonly family: "MouseV1";
  readonly cpiIndices: readonly number[];
  readonly activeCpiCount: number;
  readonly initialCpiIndex: number;
  readonly pollingRateHz: 500 | 1000;
  readonly liftOffDistanceMm: 2 | 3;
  readonly raw: NzxtJsonObject;
}

// Native field conversion at VA 0x180963b60. No report framing is implied.
export function decodeNzxtMouseV1CpiField(field: Uint8Array): readonly number[] {
  if (!(field instanceof Uint8Array)) throw new TypeError("Expected CPI field bytes");
  if (field.length !== 4) throw new RangeError("Expected four CPI field bytes");
  return Object.freeze(Array.from(field, (value) =>
    nzxtInteger(value, "packed CPI", 1, 160) * 100));
}

export function parseNzxtMouseV1CamSnapshot(text: string): NzxtMouseV1Snapshot {
  const raw = readNzxtSnapshot(text);
  if (raw.kind !== 0) throw new TypeError("Expected MouseV1 settings kind 0");
  const cpiIndices = nzxtCpiValues(raw.cpiIndices, 4, 16_000, 100);
  const activeCpiCount = nzxtInteger(raw.activeCpiIndices, "active CPI count", 1, 4);
  const initialCpiIndex = nzxtInteger(raw.initialCpiIndex, "initial CPI index", 0, activeCpiCount - 1);
  if (raw.pollingRate !== "Hz500" && raw.pollingRate !== "Hz1000") {
    throw new TypeError("Unknown MouseV1 polling rate");
  }
  if (raw.liftOffDistance !== "Mm2" && raw.liftOffDistance !== "Mm3") {
    throw new TypeError("Unknown MouseV1 lift-off distance");
  }
  if (typeof raw.brightness !== "number" || raw.brightness < 0 || raw.brightness > 100) {
    throw new RangeError("Invalid brightness percentage");
  }
  nzxtInteger(raw.afkTimeout, "opaque AFK timeout value", 0, Number.MAX_SAFE_INTEGER);
  return Object.freeze({
    family: "MouseV1", raw, cpiIndices, activeCpiCount, initialCpiIndex,
    pollingRateHz: raw.pollingRate === "Hz1000" ? 1000 : 500,
    liftOffDistanceMm: raw.liftOffDistance === "Mm2" ? 2 : 3,
  });
}

export function compareNzxtMouseV1CamSnapshots(a: NzxtMouseV1Snapshot, b: NzxtMouseV1Snapshot) {
  return compareNzxtSnapshots(a.raw, b.raw);
}
