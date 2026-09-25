export type AqirysTgaFamily = "tga-wired" | "tga-original-wireless" | "tga-alpha";

export class AqirysTgaConfigError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "AqirysTgaConfigError";
  }
}

const families = {
  "tga-wired": {
    title: "AQIRYS TGA Wired", section: "SENSOR_1", vid: 0x2ea8,
    pids: [0x2203], sensor: 0x3389, cid: undefined, mid: undefined,
    executableSha256: "a0a00773086907ffb8698824d8750618fa18358b5f7e05ffe475fdc97366b84e",
  },
  "tga-original-wireless": {
    title: "AQIRYS TGA", section: "DEV_1", vid: 0x25a7,
    pids: [0xfa7b, 0xfa7c], sensor: 0x3370, cid: 0x0f, mid: 0x01,
    executableSha256: "9f8b97c260be47ef759e15e60548b7dd5489aac4c9ff81214d5867b207891ed4",
  },
  "tga-alpha": {
    title: "AQIRYS TGA Alpha", section: "DEV_1", vid: 0x25a7,
    pids: [0xfa7b, 0xfa7c], sensor: 0x3370, cid: 0x0f, mid: 0x02,
    executableSha256: "4992e7f4444abb632bff798801ed8a7e9a64d6022f1e92d0679e9e1af4342ed6",
  },
} as const;

interface Entry { section: string; key: string; value: string; start: number; end: number }

function fail(code: string, message: string): never {
  throw new AqirysTgaConfigError(code, message);
}

function definition(family: AqirysTgaFamily) {
  if (!Object.hasOwn(families, family)) fail("family", "Unknown T.G.A. source family");
  return families[family];
}

function scan(bytes: Uint8Array): { text: string; entries: Entry[] } {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > 65536)
    fail("length", "Expected a nonempty INI image of at most 65536 bytes");
  if (bytes.includes(0)) fail("encoding", "NUL or UTF-16 input is unsupported");
  const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  const entries: Entry[] = [];
  let section = "";
  for (const match of text.matchAll(/[^\r\n]+|\r\n|\r|\n/g)) {
    const line = match[0];
    if (/^\s*(?:;|#|$)/.test(line)) continue;
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header) { section = header[1].trim().toUpperCase(); continue; }
    const pair = /^(\s*[^=\s][^=]*?\s*=\s*)(.*?)(\s*)$/.exec(line);
    if (!pair) continue;
    const key = pair[1].slice(0, pair[1].indexOf("=")).trim().toUpperCase();
    const start = match.index! + pair[1].length;
    entries.push({ section, key, value: pair[2], start, end: start + pair[2].length });
  }
  return { text, entries };
}

function get(entries: Entry[], section: string, key: string): Entry {
  const found = entries.filter((entry) => entry.section === section && entry.key === key);
  if (found.length !== 1) fail("field", `Expected one ${section}.${key}, got ${found.length}`);
  return found[0];
}

function integer(text: string, max = 0xffff): number {
  if (!/^(?:0[xX][0-9a-fA-F]+|[0-9]+)$/.test(text)) fail("number", `Invalid integer: ${text}`);
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value > max) fail("number", "Integer outside allowed range");
  return value;
}

function csv(text: string, max = 0xffff): number[] {
  return text.split(",").map((value) => integer(value.trim(), max));
}

export interface AqirysTgaDefaults {
  family: AqirysTgaFamily;
  qualification: "offline-vendor-template";
  sourceExecutableSha256: string;
  title: string;
  vendorId: number;
  productIds: number[];
  sensorToken: number;
  cid?: number;
  mid?: number;
  stageCount: number;
  dpiDefaults: number[];
  defaultLevelRaw: number;
  dpiRanges: Array<{ min: number; max: number; step: number }>;
  dpiColors: number[][];
  keyDefaults: Array<{ key: string; tuple: number[] }>;
  reportRateToken: string;
  reportRateRaw: number;
  rawImage: Uint8Array;
}

// Cfg.ini is an application template, not a device readback.
export function parseAqirysTgaDefaults(family: AqirysTgaFamily, bytes: Uint8Array): AqirysTgaDefaults {
  const def = definition(family);
  const { entries } = scan(bytes);
  const value = (section: string, key: string) => get(entries, section, key).value;
  const number = (section: string, key: string) => integer(value(section, key));
  const title = value("OPT", "TITLE");
  const vendorId = number("OPT", "VID");
  const productIds = [number("OPT", "PID")];
  if (def.pids.length === 2) productIds.push(number("OPT", "PID2"));
  const sensorToken = number(def.section, "SENSOR");
  const cid = def.cid === undefined ? undefined : number(def.section, "CID");
  const mid = def.mid === undefined ? undefined : number(def.section, "MID");
  if (title !== def.title || vendorId !== def.vid || sensorToken !== def.sensor ||
      productIds.some((pid, index) => pid !== def.pids[index]) || cid !== def.cid || mid !== def.mid)
    fail("family-mismatch", "INI identity does not match the selected source family");
  const stageCount = number(def.section, "DM");
  if (stageCount < 1 || stageCount > 8) fail("stages", "Unsupported template stage count");
  const dpiDefaults = csv(value(def.section, "DPI"));
  if (dpiDefaults.length !== stageCount || dpiDefaults.some((dpi) => dpi === 0))
    fail("stages", "DPI defaults must match DM and be positive");
  const colors = csv(value(def.section, "DC"), 255);
  if (colors.length !== stageCount * 3) fail("colors", "DC must have three bytes per stage");
  const rangeEntries = entries.filter((entry) => entry.section === def.section && entry.key === "DPIRANGE");
  const dpiRanges: AqirysTgaDefaults["dpiRanges"] = [];
  if (rangeEntries.length) {
    const range = csv(value(def.section, "DPIRANGE"));
    if (range.length === 0 || range.length % 3 !== 0) fail("range", "DPIRANGE must contain triples");
    for (let index = 0; index < range.length; index += 3) {
      const [min, max, step] = range.slice(index, index + 3);
      if (min === 0 || min > max || step === 0) fail("range", "Invalid DPI range");
      dpiRanges.push({ min, max, step });
    }
  }
  const keyEntries = entries.filter((entry) => entry.section === def.section && /^K\d+(?:_1)?$/.test(entry.key));
  const keyDefaults = keyEntries.map((entry) => {
    const tuple = csv(get(entries, def.section, entry.key).value, 255);
    if (tuple.length !== 4) fail("key", "Key defaults must contain four bytes");
    return { key: entry.key, tuple };
  });
  const reportRateToken = value(def.section, "DR");
  return {
    family, qualification: "offline-vendor-template", sourceExecutableSha256: def.executableSha256,
    title, vendorId, productIds, sensorToken, cid, mid, stageCount, dpiDefaults,
    defaultLevelRaw: number(def.section, "DEFLEVEL"), dpiRanges,
    dpiColors: Array.from({ length: stageCount }, (_, index) => colors.slice(index * 3, index * 3 + 3)),
    keyDefaults, reportRateToken, reportRateRaw: integer(reportRateToken), rawImage: Uint8Array.from(bytes),
  };
}

// Only the ASCII value is replaced; unknown bytes and line endings survive.
export function patchAqirysTgaDpiDefaults(
  family: AqirysTgaFamily, bytes: Uint8Array, dpiDefaults: readonly number[],
): Uint8Array {
  const parsed = parseAqirysTgaDefaults(family, bytes);
  if (dpiDefaults.length !== parsed.stageCount) fail("stages", "Changing template DM is unsupported");
  for (const dpi of dpiDefaults) {
    if (!Number.isSafeInteger(dpi) || dpi <= 0 || dpi > 65535) fail("dpi", "Invalid DPI value");
    const allowed = parsed.dpiRanges.length
      ? parsed.dpiRanges.some(({ min, max, step }) => dpi >= min && dpi <= max && (dpi - min) % step === 0)
      : parsed.dpiDefaults.includes(dpi);
    if (!allowed) fail("dpi", "DPI is not supported by this source template");
  }
  const { text, entries } = scan(bytes);
  const field = get(entries, definition(family).section, "DPI");
  const result = text.slice(0, field.start) + dpiDefaults.join(",") + text.slice(field.end);
  return Uint8Array.from(result, (char) => char.charCodeAt(0));
}
