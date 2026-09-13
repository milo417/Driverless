// Cfg.ini defaults only. No HID packets or device state are inferred.
export const MOJO2_R01_STATUS = "offline-config-only" as const;

export class Mojo2R01Error extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "Mojo2R01Error";
    this.code = code;
  }
}

interface Entry {
  section: string;
  key: string;
  value: string;
  start: number;
  end: number;
}

function reject(code: string, message: string): never {
  throw new Mojo2R01Error(code, message);
}

function scan(input: string | Uint8Array) {
  let raw: string;
  if (typeof input === "string") raw = input;
  else {
    if (!(input instanceof Uint8Array) || input.length > 262144) reject("length", "Invalid INI input size");
    try { raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input); }
    catch { return reject("encoding", "Expected ASCII or UTF-8 INI data"); }
  }
  if (raw.length > 262144 || new TextEncoder().encode(raw).length > 262144) reject("length", "INI exceeds 256 KiB");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(raw)) reject("format", "Invalid INI control character");
  const sections = new Set<string>();
  const entries = new Map<string, Entry>();
  let section = "";
  let lineCount = 0;
  for (const match of raw.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)) {
    if (match[0].length === 0) continue;
    if (++lineCount > 10000) reject("length", "Too many INI lines");
    let body = match[0].replace(/[\r\n]+$/, "");
    let offset = match.index!;
    if (offset === 0 && body.startsWith("\ufeff")) { body = body.slice(1); offset++; }
    const trimmed = body.trim();
    if (trimmed === "" || trimmed.startsWith(";") || trimmed.startsWith("#")) continue;
    const heading = /^\[([^\]\r\n]+)\][ \t]*(?:;.*)?$/.exec(trimmed);
    if (heading) {
      section = heading[1].trim().toUpperCase();
      if (!section || sections.has(section)) reject("duplicate", "Ambiguous INI section");
      sections.add(section);
      continue;
    }
    const equal = body.indexOf("=");
    if (equal < 1 || !section) reject("format", "Expected an INI assignment inside a section");
    const key = body.slice(0, equal).trim().toUpperCase();
    if (!key || /[\[\]]/.test(key)) reject("format", "Invalid INI key");
    const suffix = body.slice(equal + 1);
    const leading = suffix.length - suffix.trimStart().length;
    const value = suffix.trim();
    const start = offset + equal + 1 + leading;
    const id = `${section}\u0000${key}`;
    if (entries.has(id)) reject("duplicate", `Duplicate ${section}/${key}`);
    entries.set(id, { section, key, value, start, end: start + value.length });
  }
  return { raw, entries };
}

function entry(entries: Map<string, Entry>, section: string, key: string): Entry {
  const value = entries.get(`${section}\u0000${key}`);
  if (!value) return reject("missing", `Missing ${section}/${key}`);
  return value;
}

function number(text: string, maximum = 0xffffffff): number {
  if (!/^(?:0[xX][0-9a-fA-F]+|[0-9]+)$/.test(text)) reject("value", "Expected unsigned decimal or hexadecimal integer");
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value > maximum) reject("value", "INI integer overflow");
  return value;
}

function list(text: string, count: number, maximum = 0xffffffff): number[] {
  const parts = text.split(",");
  if (parts.length !== count) reject("length", `Expected ${count} list entries`);
  return parts.map(part => number(part.trim(), maximum));
}

function inspect(input: string | Uint8Array) {
  const parsed = scan(input);
  const read = (section: string, key: string) => entry(parsed.entries, section, key).value;
  const title = read("OPT", "TITLE");
  const version = read("OPT", "VER");
  const vendorId = number(read("MS", "VID"), 65535);
  const productId = number(read("MS", "PID"), 65535);
  const secondaryProductId = number(read("MS", "PID2"), 65535);
  const sensorId = number(read("MS", "SENSOR"), 65535);
  const sectionSensorId = number(read("SENSOR_1", "SENSOR"), 65535);
  if (title !== "MAD CATZ M.O.J.O. M2" || version !== "1.0.6" || vendorId !== 0x0738 || productId !== 0x0c17 || secondaryProductId !== 0xbc10 || sensorId !== 0x3335 || sectionSensorId !== sensorId) {
    reject("identity", "Configuration is outside the frozen MOJO M2 1.0.6 family");
  }
  const dmRaw = number(read("SENSOR_1", "DM"), 255);
  if (dmRaw !== 6) reject("length", "This frozen configuration has six DPI defaults");
  const dpiDefaults = list(read("SENSOR_1", "DPI"), dmRaw);
  if (dpiDefaults.some(value => value === 0)) reject("value", "DPI defaults must be positive");
  const colorsRaw = list(read("SENSOR_1", "DC"), dmRaw * 3, 255);
  const declaredKeySlotsRaw = number(read("SENSOR_1", "KM"), 255);
  const buttonDefaults = [...parsed.entries.values()]
    .filter(item => item.section === "SENSOR_1" && /^K[1-9][0-9]*_1$/.test(item.key))
    .map(item => ({ key: item.key, slotRaw: number(item.key.slice(1, -2), 255), bytes: Uint8Array.from(list(item.value, 4, 255)) }))
    .sort((a, b) => a.slotRaw - b.slotRaw);
  const actualKeys = new Set(buttonDefaults.map(item => item.key));
  const missingButtonDefaults = Array.from({ length: declaredKeySlotsRaw }, (_, index) => `K${index + 1}_1`).filter(key => !actualKeys.has(key));
  const nativeRateDefaults = [0x125, 0x250, 0x500, 0x1000];
  const rateCodes = nativeRateDefaults.map((fallback, index) => {
    const configured = parsed.entries.get(`SENSOR_1\u0000RATE${index + 1}`);
    return configured ? number(configured.value) : fallback;
  });
  return {
    ...parsed,
    status: MOJO2_R01_STATUS,
    title, version,
    identityCandidates: { vendorId, productId, secondaryProductId },
    sensorId, dmRaw, dpiDefaults, colorsRaw, declaredKeySlotsRaw, buttonDefaults, missingButtonDefaults,
    defaultLevelRaw: number(read("SENSOR_1", "DEFLEVEL"), 255),
    mdnumRaw: number(read("SENSOR_1", "MDNUM"), 255),
    dpiHeightRaw: number(read("SENSOR_1", "DPIH"), 255),
    rateCodeRaw: number(read("SENSOR_1", "DR")),
    rateCodes,
  };
}

export function parseMojo2Config(input: string | Uint8Array) {
  const parsed = inspect(input);
  return { ...parsed, entries: [...parsed.entries.values()].map(({ section, key, value }) => ({ section, key, value })) };
}

function replace(raw: string, item: Entry, value: string): string {
  return raw.slice(0, item.start) + value + raw.slice(item.end);
}

export function patchMojo2DpiDefaults(input: string | Uint8Array, values: readonly number[]): string {
  const parsed = inspect(input);
  if (!Array.isArray(values) || values.length !== 6) reject("length", "Expected six DPI defaults");
  for (let index = 0; index < 6; index++) {
    const value = values[index];
    if (!Number.isInteger(value) || value < 1 || value > 0xffffffff) reject("value", "DPI default must fit an unsigned configuration integer");
  }
  return replace(parsed.raw, entry(parsed.entries, "SENSOR_1", "DPI"), values.join(","));
}

export function patchMojo2RateCode(input: string | Uint8Array, code: number): string {
  const parsed = inspect(input);
  if (!Number.isInteger(code) || !parsed.rateCodes.includes(code)) reject("enum", "Choose a source-defined driver rate code, not a guessed HID rate byte");
  const target = entry(parsed.entries, "SENSOR_1", "DR");
  const value = /^0[xX]/.test(target.value) ? `0x${code.toString(16).toUpperCase()}` : String(code);
  return replace(parsed.raw, target, value);
}
