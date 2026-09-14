// Evidence: ozone-r01/SOURCE_EVIDENCE.json, VA ranges named in the adjacent report.
export const OZONE_R01_LIMITS = Object.freeze({
  implementation: "offline-only" as const,
  writeBaselineEligible: false as const,
  productionRegistered: false as const,
  hardware: "unverified" as const,
  freshness: "unproven" as const,
  cacheExclusion: "unproven" as const,
  applicationAck: "unknown" as const,
  persistence: "unknown" as const,
});

export type OzoneModeIndex = 0 | 1 | 2;
export type NeonNativePollingToken = 0x125 | 0x250 | 0x500 | 0x1000;

const NEON_RATE_TOKENS = Object.freeze([0x125, 0x250, 0x500, 0x1000] as const);

function modeIndex(value: number): OzoneModeIndex {
  if (!Number.isInteger(value) || value < 0 || value > 2) {
    throw new RangeError("Mode index must be 0, 1 or 2");
  }
  return value as OzoneModeIndex;
}

function copyReport(input: Uint8Array, length: number, id: number): Uint8Array {
  if (!(input instanceof Uint8Array)) throw new TypeError("Expected Uint8Array");
  if (input.byteLength !== length) throw new RangeError(`Expected ${length} report bytes`);
  const copy = new Uint8Array(input);
  if (copy[0] !== id) throw new RangeError(`Expected report ID ${id}`);
  return copy;
}

function decodedMode(raw: number): OzoneModeIndex | null {
  return raw >= 1 && raw <= 3 ? ((raw - 1) as OzoneModeIndex) : null;
}

export function createNeonModeGetSeed(): Uint8Array {
  return Uint8Array.of(8, 0, 0, 0, 0, 0, 0, 0, 0);
}

export function decodeNeonModeReport(input: Uint8Array) {
  const bytes = copyReport(input, 9, 8);
  const rateCodes = Object.freeze([bytes[2], bytes[3], bytes[4]]);
  return Object.freeze({
    family: "neon-x40-1.0.3" as const,
    rawMode: bytes[1],
    modeIndex: decodedMode(bytes[1]),
    nativePollingTokens: Object.freeze(rateCodes.map((code) => NEON_RATE_TOKENS[code - 1] ?? null)),
    rateCodes,
    opaqueTail: Object.freeze(Array.from(bytes.subarray(5))),
    evidence: "caller-supplied-offline-bytes" as const,
    ...OZONE_R01_LIMITS,
    copyReport: () => new Uint8Array(bytes),
  });
}

// Patches an offline specimen. It never qualifies the specimen as a device baseline.
export function patchNeonModeReport(
  specimen: Uint8Array,
  index: OzoneModeIndex,
  nativePollingTokens: readonly NeonNativePollingToken[],
): Uint8Array {
  const bytes = copyReport(specimen, 9, 8);
  const selected = modeIndex(index);
  if (!Array.isArray(nativePollingTokens) || nativePollingTokens.length !== 3) {
    throw new RangeError("Expected three native polling tokens");
  }
  const codes = Array.from(nativePollingTokens, (token) => {
    const code = NEON_RATE_TOKENS.indexOf(token) + 1;
    if (code === 0) throw new RangeError("Unknown native polling token");
    return code;
  });
  bytes[1] = selected + 1;
  bytes.set(codes, 2);
  return bytes;
}

export function createExonModeQuery(): Uint8Array {
  return Uint8Array.of(5, 2, 0, 0, 0, 0);
}

export function createExonModeGetSeed(): Uint8Array {
  return Uint8Array.of(5, 0, 0, 0, 0, 0);
}

export function encodeExonModeSet(index: OzoneModeIndex): Uint8Array {
  return Uint8Array.of(5, 2, modeIndex(index) + 1, 0, 0, 0);
}

export function decodeExonModeResponse(input: Uint8Array) {
  const bytes = copyReport(input, 6, 5);
  const index = decodedMode(bytes[2]);
  return Object.freeze({
    family: "exon-x90-1.0.4" as const,
    observedCommand: bytes[1],
    commandCorrelation: "unproven" as const,
    rawMode: bytes[2],
    modeIndex: index,
    nativeModeResult: index === null ? 0xff : bytes[2],
    opaqueTail: Object.freeze(Array.from(bytes.subarray(3))),
    evidence: "caller-supplied-offline-bytes" as const,
    ...OZONE_R01_LIMITS,
    copyReport: () => new Uint8Array(bytes),
  });
}

export interface OzoneConfigEntry {
  readonly section: string;
  readonly key: string;
  readonly value: string;
  readonly line: number;
}

function unsigned(value: string, maximum = 0xffffffff): number {
  if (!/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(value)) throw new SyntaxError(`Invalid unsigned integer: ${value}`);
  const number = /^0x/i.test(value) ? Number.parseInt(value.slice(2), 16) : Number(value);
  if (!Number.isSafeInteger(number) || number > maximum) throw new RangeError(`Integer out of range: ${value}`);
  return number;
}

// Source configuration metadata only; key tuples are not four-byte HID records.
export function parseOzoneSourceConfig(text: string) {
  if (typeof text !== "string") throw new TypeError("Expected configuration text");
  if (text.length > 65536 || text.includes("\0")) throw new RangeError("Invalid configuration size or NUL");
  const values = new Map<string, string>();
  const entries: OzoneConfigEntry[] = [];
  let section = "";
  for (const [index, sourceLine] of text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/).entries()) {
    const line = sourceLine.trim();
    if (!line || /^[;#]/.test(line)) continue;
    const header = /^\[([A-Za-z0-9_]+)\]$/.exec(line);
    if (header) {
      section = header[1].toUpperCase();
      continue;
    }
    const match = /^([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!section || !match) throw new SyntaxError(`Malformed configuration line ${index + 1}`);
    const key = match[1].toUpperCase();
    const id = `${section}/${key}`;
    if (values.has(id)) throw new SyntaxError(`Duplicate configuration key: ${id}`);
    const value = match[2].trim();
    values.set(id, value);
    entries.push(Object.freeze({ section, key, value, line: index + 1 }));
  }
  const get = (sectionName: string, key: string): string => {
    const id = `${sectionName}/${key}`;
    const value = values.get(id);
    if (value === undefined) throw new SyntaxError(`Missing configuration key: ${id}`);
    return value;
  };
  const array = (sectionName: string, key: string, maximum = 0xffffffff) =>
    Object.freeze(get(sectionName, key).split(",").map((value) => unsigned(value.trim(), maximum)));
  const bindings = entries.filter((entry) => entry.section === "SENSOR_1" && /^K[0-9]+_[0-9]+$/.test(entry.key)).map((entry) => {
    const fields = array("SENSOR_1", entry.key);
    if (fields.length !== 4) throw new RangeError(`Expected four source integers: ${entry.key}`);
    return Object.freeze({ key: entry.key, fields });
  });
  return Object.freeze({
    evidence: "configuration-text-only" as const,
    ...OZONE_R01_LIMITS,
    originalText: text,
    entries: Object.freeze(entries),
    title: get("OPT", "TITLE"),
    version: get("OPT", "VER"),
    applicationDirectory: get("OPT", "APPDIR"),
    softwareFamilySelector: unsigned(get("OPT", "MSFW")),
    configuredVendorId: unsigned(get("MS", "VID"), 0xffff),
    configuredProductId: unsigned(get("MS", "PID"), 0xffff),
    configuredSensor: unsigned(get("MS", "SENSOR"), 0xffff),
    psd: array("MS", "PSD", 0xff),
    dpiDefaults: array("SENSOR_1", "DPI"),
    dpiChoices: array("SENSOR_1", "DPISET"),
    defaultLevel: unsigned(get("SENSOR_1", "DEFLEVEL")),
    sourceDm: unsigned(get("SENSOR_1", "DM")),
    sourceMdnum: unsigned(get("SENSOR_1", "MDNUM")),
    nativeDefaultRateToken: unsigned(get("SENSOR_1", "DR")),
    keyBindings: Object.freeze(bindings),
  });
}
