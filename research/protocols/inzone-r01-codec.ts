// Source: Web 1.2.1.0 main.b792e1a8.js. Unregistered experimental protocol.
export const INZONE_R01_SOURCE = "08a7f4f6e49b3cc3179ad3d096ae51b4c01c134d5aaa14836ca3197ef8116e86";
export const INZONE_R01_VENDOR_ID = 0x054c;
export const INZONE_R01_PRODUCT_IDS = [0x0fae, 0x0faf] as const;
export const INZONE_R01_RATES = [500, 1000, 2000, 4000, 8000] as const;
export type ProfileId = 1 | 2 | 3 | 4;
export type PollingHz = (typeof INZONE_R01_RATES)[number];
export type Bytes = Uint8Array | DataView;
export const GET = {
  deviceInfo: 0, profileEnable: 1, profileName: 2, wireless: 3, battery: 4,
  settings: 5, buttonBindings: 6, buttonTypes: 7, buttonDefaults: 8, charge: 9,
} as const;
export type GetKind = keyof typeof GET;
const PROFILED = new Set<GetKind>(["profileName", "settings", "buttonBindings", "buttonTypes", "buttonDefaults"]);

export class InzoneR01Error extends Error {
  constructor(public readonly code: string, message: string, public readonly raw?: Uint8Array) {
    super(message);
    this.name = "InzoneR01Error";
  }
}

export class InzoneR01DeviceError extends InzoneR01Error {
  constructor(public readonly deviceCode: number, raw: Uint8Array) {
    const labels = ["command", "key", "index", "length", "data"];
    super("DEVICE_ERROR", `Device rejected ${labels[deviceCode] ?? `unknown code ${deviceCode}`}`, raw.slice());
    this.name = "InzoneR01DeviceError";
  }
}

export function fail(code: string, message: string): never {
  throw new InzoneR01Error(code, message);
}

export function integer(value: number, min: number, max: number, name: string): number {
  if (!Number.isInteger(value) || value < min || value > max) fail("VALUE", `Invalid ${name}`);
  return value;
}

export function profileId(value: number): ProfileId {
  return integer(value, 1, 4, "profile") as ProfileId;
}

export function copyBytes(input: Bytes): Uint8Array {
  if (!(input instanceof Uint8Array) && !(input instanceof DataView)) fail("TYPE", "Expected a byte view");
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice();
}

export function sized(input: Bytes, length: number): Uint8Array {
  const bytes = copyBytes(input);
  if (bytes.length !== length) fail("LENGTH", `Expected ${length} bytes, received ${bytes.length}`);
  return bytes;
}

export interface Report {
  raw: Uint8Array;
  command: number;
  index: number;
  packet: number;
  profile: number;
  part: number;
  declaredLength: number;
  dataArea: Uint8Array;
}

// Keep all 60 data-area bytes, including unknown padding.
export function inspectReport(input: Bytes): Report {
  const raw = sized(input, 64);
  if (raw[3] > 60) fail("LENGTH", "Report declares more than 60 data units");
  return { raw, command: raw[0], index: raw[1], packet: raw[2], profile: raw[2] >>> 4,
    part: raw[2] & 15, declaredLength: raw[3], dataArea: raw.slice(4) };
}

export function encodeReport(command: 0xa0 | 0x20, index: number, profile: number, part: number,
  payload: Uint8Array, declaredLength = payload.length): Uint8Array {
  integer(profile, 0, 4, "profile");
  integer(part, 0, 5, "packet part");
  integer(declaredLength, 0, 60, "declared length");
  if (payload.length > 60) fail("LENGTH", "Payload exceeds 60 bytes");
  const gets = Object.values(GET) as number[];
  const sets = [0, 1, 2, 3, 5, 6, 7, 8, 9, 16, 80];
  if (command !== 0xa0 && command !== 0x20) fail("COMMAND", "Unsupported output command");
  if (!(command === 0xa0 ? gets : sets).includes(index)) fail("INDEX", "Unsupported ordinary command index");
  const out = new Uint8Array(64);
  out.set([command, index, profile * 16 + part, declaredLength]);
  out.set(payload, 4);
  return out;
}

export function getRequest(kind: GetKind, profile?: number): Uint8Array {
  if (!Object.hasOwn(GET, kind)) fail("INDEX", "Unknown GET kind");
  if (PROFILED.has(kind)) {
    if (profile === undefined) fail("PROFILE", "This GET requires a profile");
    return encodeReport(0xa0, GET[kind], profileId(profile), 0, new Uint8Array());
  }
  if (profile !== undefined) fail("PROFILE", "This GET has no profile selector");
  return encodeReport(0xa0, GET[kind], 0, 0, new Uint8Array());
}

export function throwDeviceError(report: Report): void {
  if (report.declaredLength === 3 && report.dataArea[0] === 0xec && report.dataArea[1] === 0xfa) {
    throw new InzoneR01DeviceError(report.dataArea[2], report.raw);
  }
}

export function expectReply(request: Bytes, input: Bytes, length: number, part?: number): Report {
  const sent = inspectReport(request);
  const reply = inspectReport(input);
  if (reply.command !== sent.command || reply.index !== sent.index || reply.profile !== sent.profile ||
      reply.part !== (part ?? sent.part)) fail("CORRELATION", "Reply does not match request");
  throwDeviceError(reply);
  if (reply.declaredLength !== length) fail("LENGTH", `Reply must declare ${length} data units`);
  return reply;
}

export function expectAck(request: Bytes, input: Bytes): Report {
  if (inspectReport(request).command !== 0x20) fail("COMMAND", "ACK requires a SET request");
  const reply = expectReply(request, input, 2);
  if (reply.dataArea[0] !== 0xec || reply.dataArea[1] !== 0xac) fail("ACK", "Expected EC AC acknowledgement");
  return reply;
}

export interface DeviceInfo {
  raw: Uint8Array;
  productId: number;
  vendorId: number;
  firmware: Uint8Array;
  usbDongleFirmware: Uint8Array;
  rfDongleFirmware: Uint8Array;
  currentProfile: ProfileId;
  colorSku: 0 | 1;
  sourceFamily: "GM1.0" | "GM1.1";
  edition: "standard" | "FNATIC";
}

export function decodeDeviceInfo(payload: Bytes): DeviceInfo {
  const raw = sized(payload, 18);
  const currentProfile = profileId(raw[16]);
  const colorSku = integer(raw[17], 0, 1, "mouse color SKU") as 0 | 1;
  return { raw, productId: raw[0] | raw[1] << 8, vendorId: raw[2] | raw[3] << 8,
    firmware: raw.slice(4, 8), usbDongleFirmware: raw.slice(8, 12), rfDongleFirmware: raw.slice(12, 16),
    currentProfile, colorSku, sourceFamily: colorSku === 1 ? "GM1.1" : "GM1.0",
    edition: colorSku === 1 ? "FNATIC" : "standard" };
}

export function classifyIdentity(vendorId: number, productId: number): "usb" | "dongle" {
  if (vendorId !== INZONE_R01_VENDOR_ID || !(INZONE_R01_PRODUCT_IDS as readonly number[]).includes(productId)) {
    return fail("IDENTITY", "Identity is outside the observed Mouse-A product IDs");
  }
  return productId === 0x0fae ? "usb" : "dongle";
}

export interface LedColor { alpha: number; red: number; green: number; blue: number }
export interface Settings {
  pollingHz: PollingHz;
  sensorSnap: boolean;
  lod: 0 | 1 | 2;
  dpi: number;
  motionSync: boolean;
  led: LedColor;
}
export interface SettingsImage { raw: Uint8Array; value: Settings }
export type SettingsPatch = Partial<Settings>;

function booleanValue(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") fail("VALUE", `Invalid ${name}`);
  return value as boolean;
}

function dpiCode(value: number): number {
  integer(value, 100, 30000, "DPI");
  if (value % 50 !== 0) fail("VALUE", "DPI must be a multiple of 50");
  return value / 50 - 1;
}

function rateCode(value: number): number {
  const code = (INZONE_R01_RATES as readonly number[]).indexOf(value);
  if (code < 0) fail("VALUE", "Unsupported polling rate");
  return code;
}

function ledBytes(value: LedColor): Uint8Array {
  if (!value || typeof value !== "object") fail("VALUE", "Invalid LED color");
  return Uint8Array.of(integer(value.alpha, 0, 100, "alpha"), integer(value.red, 0, 255, "red"),
    integer(value.green, 0, 255, "green"), integer(value.blue, 0, 255, "blue"));
}

export function decodeSettings(payload: Bytes): SettingsImage {
  const raw = sized(payload, 10);
  integer(raw[0], 0, 4, "polling code");
  integer(raw[1], 0, 1, "sensor snap");
  integer(raw[2], 0, 2, "LOD");
  integer(raw[5], 0, 1, "motion sync");
  const dpi = ((raw[3] | raw[4] << 8) + 1) * 50;
  dpiCode(dpi);
  const led = { alpha: raw[6], red: raw[7], green: raw[8], blue: raw[9] };
  ledBytes(led);
  return { raw, value: { pollingHz: INZONE_R01_RATES[raw[0]], sensorSnap: raw[1] === 1,
    lod: raw[2] as 0 | 1 | 2, dpi, motionSync: raw[5] === 1, led } };
}

function patchEntries(patch: SettingsPatch): [keyof Settings, Uint8Array, number, number][] {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) fail("VALUE", "Invalid settings patch");
  const out: [keyof Settings, Uint8Array, number, number][] = [];
  for (const key of Object.keys(patch)) {
    switch (key) {
      case "pollingHz": out.push([key, Uint8Array.of(rateCode(patch.pollingHz!)), 0x10, 0]); break;
      case "sensorSnap": out.push([key, Uint8Array.of(Number(booleanValue(patch.sensorSnap, key))), 6, 1]); break;
      case "lod": out.push([key, Uint8Array.of(integer(patch.lod!, 0, 2, "LOD")), 3, 2]); break;
      case "dpi": {
        const code = dpiCode(patch.dpi!);
        out.push([key, Uint8Array.of(code & 255, code >>> 8), 7, 3]);
        break;
      }
      case "motionSync": out.push([key, Uint8Array.of(Number(booleanValue(patch.motionSync, key))), 8, 5]); break;
      case "led": out.push([key, ledBytes(patch.led!), 5, 6]); break;
      default: fail("FIELD", `Unknown settings field ${key}`);
    }
  }
  return out;
}

export function patchSettings(original: Bytes, patch: SettingsPatch): SettingsImage {
  const raw = decodeSettings(original).raw;
  for (const [, bytes, , offset] of patchEntries(patch)) raw.set(bytes, offset);
  return decodeSettings(raw);
}

export function previewRequests(profile: number, patch: SettingsPatch): Uint8Array[] {
  const id = profileId(profile);
  return patchEntries(patch).map(([, bytes, index]) => encodeReport(0x20, index, id, 0, bytes));
}

export function profileSelectRequest(profile: number): Uint8Array {
  return encodeReport(0x20, 0, 0, 0, Uint8Array.of(profileId(profile)));
}

export function decodeProfileEnable(payload: Bytes): [boolean, boolean, boolean, boolean] {
  const raw = sized(payload, 1);
  integer(raw[0], 0, 15, "profile enable mask");
  return [0, 1, 2, 3].map(bit => Boolean(raw[0] & (1 << bit))) as [boolean, boolean, boolean, boolean];
}

export function profileEnableRequest(enabled: readonly boolean[]): Uint8Array {
  if (!Array.isArray(enabled) || enabled.length !== 4 || enabled.some(v => typeof v !== "boolean")) {
    fail("VALUE", "Expected four profile enable flags");
  }
  const mask = enabled.reduce((mask, value, bit) => mask | Number(value) << bit, 0);
  return encodeReport(0x20, 1, 0, 0, Uint8Array.of(mask));
}

export type Notification =
  | { kind: "profile"; value: ProfileId; report: Report }
  | { kind: "wireless"; connected: boolean; rawValue: number; report: Report }
  | { kind: "charge"; charging: boolean; report: Report }
  | { kind: "battery"; level: number; report: Report };

export function decodeNotification(input: Bytes): Notification {
  const report = inspectReport(input);
  if (report.command !== 0x99 || report.part !== 0 || report.profile > 4) fail("COMMAND", "Invalid notification header");
  if (report.declaredLength !== 1) fail("LENGTH", "Notification requires one data byte");
  const value = report.dataArea[0];
  switch (report.index) {
    case 0: return { kind: "profile", value: profileId(value), report };
    case 1: return { kind: "wireless", connected: value !== 0, rawValue: value, report };
    case 2: return { kind: "charge", charging: integer(value, 0, 1, "charge") === 1, report };
    case 3: return { kind: "battery", level: integer(value, 0, 3, "battery level"), report };
    default: return fail("INDEX", "Unknown mouse notification");
  }
}
