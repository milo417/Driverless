// Experimental, unregistered. Evidence: expansion-gearhub-pan1080-r01.md.
export type GearhubModelEvidence =
  | { kind: "r2-desktop"; model: "Attack Shark R2"; deviceId: number }
  | { kind: "r2-ch585-desktop"; model: "Attack Shark R2"; deviceId: 3016 }
  | { kind: "conflicting"; deviceId: 2285; candidates: readonly string[] }
  | { kind: "unknown"; deviceId: number };

export function gearhubModelEvidence(deviceId: number): GearhubModelEvidence {
  integer(deviceId, 0, 0xffffffff, "device ID");
  if (deviceId === 1893 || deviceId === 3009)
    return { kind: "r2-desktop", model: "Attack Shark R2", deviceId };
  if (deviceId === 3016)
    return { kind: "r2-ch585-desktop", model: "Attack Shark R2", deviceId };
  if (deviceId === 2285)
    return { kind: "conflicting", deviceId, candidates: ["M5 Pro (upstream)", "M5PRO Max (iotdriver)"] };
  return { kind: "unknown", deviceId };
}

export function integer(value: number, min: number, max: number, name: string): void {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new RangeError(`Invalid ${name}`);
}

export function payload64(value: Uint8Array, command?: number): Uint8Array {
  if (!(value instanceof Uint8Array) || value.length !== 64)
    throw new Error("Expected exactly 64 payload bytes, excluding report ID");
  if (command !== undefined && value[0] !== command)
    throw new Error("Unexpected response command");
  return Uint8Array.from(value);
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function frame(command: number, args: readonly number[] = [], base?: Uint8Array): Uint8Array {
  const result = base ? payload64(base) : new Uint8Array(64);
  result[0] = command;
  args.forEach((value, index) => {
    integer(value, 0, 255, "argument");
    result[index + 1] = value;
  });
  result[7] = 255 - (result.slice(0, 7).reduce((a, b) => a + b, 0) & 255);
  return result;
}

export type PanReadKind = "identity" | "version" | "options" | "dpi" | "keys";
export function panReadRequest(kind: PanReadKind, profile?: number): Uint8Array {
  const commands = { identity: 0x8f, version: 0x80, options: 0xd3, dpi: 0xd4, keys: 0xd0 };
  if (!Object.hasOwn(commands, kind)) throw new Error("Unsupported read");
  if (kind === "dpi" || kind === "keys") {
    integer(profile!, 0, 7, "profile");
    return frame(commands[kind], [profile!]);
  }
  if (profile !== undefined) throw new Error("Unexpected profile argument");
  return frame(commands[kind]);
}

const rateCodes: Readonly<Record<number, number>> = { 129: 8000, 130: 4000, 132: 2000, 1: 1000, 2: 500, 4: 250, 8: 125 };
export function decodeGearhubRate(code: number): number | undefined {
  return Number.isInteger(code) && code >= 0 && code <= 255 ? rateCodes[code] : undefined;
}

export function decodeGearhubIdentity(value: Uint8Array) {
  const raw = payload64(value, 0x8f);
  const deviceId = new DataView(raw.buffer).getUint32(1, true);
  return { deviceId, evidence: gearhubModelEvidence(deviceId), raw };
}

export function decodePanVersion(value: Uint8Array) {
  const raw = payload64(value, 0x80);
  return { version: raw[1] | raw[2] << 8, raw };
}

export function decodePanOptions(value: Uint8Array) {
  const raw = payload64(value, 0xd3);
  integer(raw[8], 0, 7, "active profile");
  const u16 = (offset: number) => raw[offset] | raw[offset + 1] << 8;
  return {
    profile: raw[8], rateCode: raw[9], rateHz: decodeGearhubRate(raw[9]), debounce: raw[10],
    flags: u16(12), buttonChange: raw[14], wheelToButton: raw[15], buttonToWheel: raw[16],
    light: raw.slice(24, 32), logoLight: raw.slice(32, 40),
    sleep: { bt: u16(40), deepBt: u16(42), wireless: u16(44), deepWireless: u16(46) },
    xSensitivity: raw[50], ySensitivity: raw[51], liftOffCode: raw[52],
    angleSnapCode: raw[53], overlappingFpsBatteryByte: raw[54], chargingCode: raw[60], raw,
  };
}

export function decodePanDpi(value: Uint8Array, profile: number) {
  integer(profile, 0, 7, "profile");
  const raw = payload64(value, 0xd4);
  // Conservative admission condition; hardware echo semantics remain unverified.
  if (raw[1] !== profile) throw new Error("DPI profile echo mismatch");
  integer(raw[3], 1, 8, "DPI count");
  integer(raw[2], 0, raw[3] - 1, "active DPI index");
  const slots = Array.from({ length: 8 }, (_, i) => ({
    x: raw[8 + i * 2] | raw[9 + i * 2] << 8,
    y: raw[24 + i * 2] | raw[25 + i * 2] << 8,
    rgb: raw[40 + i * 3] << 16 | raw[41 + i * 3] << 8 | raw[42 + i * 3],
  }));
  return { profile, current: raw[2], count: raw[3], slots, raw };
}

export function panRateWrite(profile: number, hz: number): Uint8Array {
  integer(profile, 0, 7, "profile");
  integer(hz, 125, 1000, "report rate");
  const codes: Readonly<Record<number, number>> = { 1000: 1, 500: 2, 250: 4, 125: 8 };
  if (!Object.hasOwn(codes, hz)) throw new RangeError("Desktop direct rate must be 125, 250, 500 or 1000 Hz");
  return frame(0x04, [profile, codes[hz]]);
}

export type PanDpiPatch = { x?: number; y?: number; rgb?: number };
export function panDpiWrite(value: Uint8Array, profile: number, slot: number, patch: PanDpiPatch) {
  const parsed = decodePanDpi(value, profile);
  integer(slot, 0, parsed.count - 1, "DPI slot");
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("Invalid DPI patch");
  const keys = Object.keys(patch);
  if (!keys.length || keys.some(k => !["x", "y", "rgb"].includes(k))) throw new Error("Unsupported DPI field");
  const expected = parsed.raw.slice();
  for (const axis of ["x", "y"] as const) {
    if (!Object.hasOwn(patch, axis)) continue;
    const dpi = patch[axis]!;
    integer(dpi, 50, 42000, `${axis} DPI`);
    if (dpi % 50) throw new RangeError("DPI must use 50-unit steps");
    const offset = (axis === "x" ? 8 : 24) + slot * 2;
    expected[offset] = dpi & 255;
    expected[offset + 1] = dpi >> 8;
  }
  if (Object.hasOwn(patch, "rgb")) {
    integer(patch.rgb!, 0, 0xffffff, "DPI color");
    expected.set([patch.rgb! >> 16, patch.rgb! >> 8 & 255, patch.rgb! & 255], 40 + slot * 3);
  }
  return { command: frame(0x54, [], expected), expected };
}

export type PanMouseButton = "left" | "right" | "middle" | "forward" | "back";
export function panButtonWrite(value: Uint8Array, profile: number, index: number, button: PanMouseButton) {
  integer(profile, 0, 7, "profile");
  integer(index, 0, 4, "mouse button index");
  const codes = { left: 240, right: 241, middle: 242, forward: 244, back: 243 };
  if (!Object.hasOwn(codes, button)) throw new Error("Unsupported mouse button");
  const expected = payload64(value);
  const mapping = [1, 0, codes[button], 0];
  expected.set(mapping, index * 4);
  const hasLeft = Array.from({ length: 5 }, (_, i) => i * 4)
    .some(i => expected[i] === 1 && expected[i + 1] === 0 && expected[i + 2] === 240 && expected[i + 3] === 0);
  if (!hasLeft) throw new Error("Cannot remove the last ordinary left-button mapping");
  const command = frame(0x50, [profile, index]);
  command.set(mapping, 8);
  return { command, expected };
}
