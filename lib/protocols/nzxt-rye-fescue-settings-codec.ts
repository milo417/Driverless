import {
  compareNzxtSnapshots, nzxtCpiValues, nzxtInteger, readNzxtSnapshot,
} from "./nzxt-cam-snapshot.ts";
import type { NzxtJsonObject } from "./nzxt-cam-snapshot.ts";

const POLLING_HZ = Object.freeze({
  Hz125: 125, Hz250: 250, Hz500: 500, Hz1000: 1000,
  Hz2000: 2000, Hz4000: 4000, Hz8000: 8000,
} as const);
type PollingHz = (typeof POLLING_HZ)[keyof typeof POLLING_HZ];

export const NZXT_RYE_FESCUE_BOUNDARY = Object.freeze({
  family: "RyeFescueSettings", source: "CAM 4.76.5 / cam-core 71.9.2",
  level: "offline-field-and-cam-snapshot", registered: false,
  hardwareRead: false, hardwareWrite: false, sharedHidProtocolProven: false,
  shapeAssignmentProven: false,
} as const);

export interface NzxtRyeFescueSnapshot {
  readonly family: "RyeFescueSettings";
  readonly cpiIndices: readonly number[];
  readonly activeCpiCount: number;
  readonly initialCpiIndex: number;
  readonly pollingRateHz: PollingHz;
  readonly liftOffDistanceMm: 1 | 2;
  readonly raw: NzxtJsonObject;
}

// Native conversion at VA 0x180965640. This is not a HID report.
export function decodeNzxtRyeFescueCpiField(field: Uint8Array): readonly number[] {
  if (!(field instanceof Uint8Array)) throw new TypeError("Expected CPI field bytes");
  if (field.length !== 10) throw new RangeError("Expected ten CPI field bytes");
  const view = new DataView(field.buffer, field.byteOffset, field.byteLength);
  return Object.freeze(Array.from({ length: 5 }, (_, index) => {
    const packed = view.getUint16(index * 2, false);
    // Reject overflow aliases outside the canonical field range.
    return (nzxtInteger(packed, "packed CPI", 0, 519) + 1) * 50;
  }));
}

export function parseNzxtRyeFescueCamSnapshot(text: string): NzxtRyeFescueSnapshot {
  const raw = readNzxtSnapshot(text);
  if (raw.kind !== 1) throw new TypeError("Expected Rye/Fescue settings kind 1");
  const cpiIndices = nzxtCpiValues(raw.cpiIndices, 5, 26_000, 50);
  const activeCpiCount = nzxtInteger(raw.activeCpiIndices, "active CPI count", 1, 5);
  const initialCpiIndex = nzxtInteger(raw.initialCpiIndex, "initial CPI index", 0, activeCpiCount - 1);
  if (typeof raw.pollingRate !== "string" || !Object.hasOwn(POLLING_HZ, raw.pollingRate)) {
    throw new TypeError("Unknown Rye/Fescue polling rate");
  }
  if (raw.liftOffDistance !== "Mm1" && raw.liftOffDistance !== "Mm2") {
    throw new TypeError("Unknown Rye/Fescue lift-off distance");
  }
  return Object.freeze({
    family: "RyeFescueSettings", raw, cpiIndices, activeCpiCount, initialCpiIndex,
    pollingRateHz: POLLING_HZ[raw.pollingRate as keyof typeof POLLING_HZ],
    liftOffDistanceMm: raw.liftOffDistance === "Mm1" ? 1 : 2,
  });
}

export function compareNzxtRyeFescueCamSnapshots(a: NzxtRyeFescueSnapshot, b: NzxtRyeFescueSnapshot) {
  return compareNzxtSnapshots(a.raw, b.raw);
}
