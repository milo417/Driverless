export const DM7_SWITCH_DATA_INI_SCOPE = Object.freeze({
  family: "DM7 Switch MouseDriver / hiddll",
  mode: "offline-config-inspection",
  sourceSha256: "a6d7ec91b3d4dad3d3e0563cf8e29f4cc4a77b01043a04a9a42d9b2499dcd04c",
  deviceAdmission: false,
  hardwareRead: false,
  hardwareWrite: false,
  wireFormatKnown: false,
} as const);

export class Dm7ConfigError extends Error {
  readonly code: string;
  readonly line: number | undefined;

  constructor(code: string, message: string, line?: number) {
    super(message);
    this.name = "Dm7ConfigError";
    this.code = code;
    this.line = line;
  }
}

export interface Dm7IniEntry {
  readonly section: string;
  readonly key: string;
  readonly value: string;
  readonly line: number;
}

export interface Dm7ConfigIssue {
  readonly code: string;
  readonly detail: string;
  readonly line?: number;
}

export interface Dm7AttributeRow {
  readonly index: number;
  readonly bytes: Uint8Array;
  readonly line: number;
}

export interface Dm7AttributeBlock {
  readonly index: 0 | 1;
  readonly rows: readonly Dm7AttributeRow[];
  readonly image: Uint8Array | null;
}

export interface Dm7ButtonRecord {
  readonly index: number;
  readonly payload: Uint8Array;
  readonly trailingToken: string;
  readonly observedTrailingValue: 0 | 1 | null;
  readonly line: number;
}

export interface Dm7SwitchConfigInspection {
  readonly scope: typeof DM7_SWITCH_DATA_INI_SCOPE;
  readonly rawIni: Uint8Array;
  readonly entries: readonly Dm7IniEntry[];
  readonly configurationIdentity: {
    readonly vendorId: number;
    readonly productId: number;
    readonly basis: "config-literal-only";
  };
  readonly declaredDpiValue: number | null;
  readonly sensorValue: number | null;
  readonly attributes: readonly Dm7AttributeBlock[];
  readonly buttons: readonly Dm7ButtonRecord[];
  readonly coverage: "complete-config-shape" | "partial-config-shape";
  readonly issues: readonly Dm7ConfigIssue[];
}

function fail(code: string, message: string, line?: number): never {
  throw new Dm7ConfigError(code, message, line);
}

function hexBytes(tokens: readonly string[], count: number, line: number): Uint8Array {
  if (tokens.length !== count) fail("invalid-row-length", `Expected ${count} fields`, line);
  return Uint8Array.from(tokens, (token) => {
    const value = token.trim();
    if (!/^[0-9a-f]{2}$/i.test(value)) fail("invalid-hex-byte", "Expected two hex digits", line);
    return Number.parseInt(value, 16);
  });
}

function tableIndex(entry: Dm7IniEntry, min: number, max: number): number | null {
  if (!/^\d+$/.test(entry.key)) return null;
  const index = Number(entry.key);
  if (!Number.isSafeInteger(index) || String(index) !== entry.key || index < min || index > max) {
    fail("invalid-index", `Expected index ${min} through ${max}`, entry.line);
  }
  return index;
}

/** Inspects an INI document. It never constructs or sends HID reports. */
export function inspectDm7SwitchDataIni(input: Uint8Array): Dm7SwitchConfigInspection {
  if (!(input instanceof Uint8Array)) fail("invalid-input", "Expected Uint8Array");
  if (input.byteLength === 0 || input.byteLength > 65_536) {
    fail("invalid-length", "INI input must contain 1 through 65536 bytes");
  }
  const rawIni = Uint8Array.from(input);
  const bom = rawIni[0] === 0xef && rawIni[1] === 0xbb && rawIni[2] === 0xbf ? 3 : 0;
  for (const byte of rawIni.subarray(bom)) {
    if ((byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) || byte > 126) {
      fail("unsupported-encoding", "Expected ASCII text with an optional UTF-8 BOM");
    }
  }
  const text = new TextDecoder().decode(rawIni.subarray(bom));
  if (text.replace(/\r\n/g, "\n").includes("\r")) fail("invalid-newline", "Lone CR is unsupported");
  const lines = text.split(/\r?\n/);
  if (lines.length > 1024) fail("too-many-lines", "INI line limit exceeded");
  const sections = new Map<string, Dm7IniEntry[]>();
  const entries: Dm7IniEntry[] = [];
  const issues: Dm7ConfigIssue[] = [];
  let section = "";
  let keys = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > 4096) fail("line-too-long", "INI line limit exceeded", i + 1);
    const line = lines[i].trim();
    if (!line || line.startsWith(";")) continue;
    const header = /^\[([^\[\]]+)\]$/.exec(line);
    if (header) {
      section = header[1].trim();
      if (!section) fail("invalid-section", "Empty section", i + 1);
      if (sections.has(section.toUpperCase())) fail("duplicate-section", "Repeated section", i + 1);
      sections.set(section.toUpperCase(), []);
      keys = new Set();
      continue;
    }
    const equals = line.indexOf("=");
    if (!section || equals < 1) fail("invalid-syntax", "Expected a section and key=value", i + 1);
    const key = line.slice(0, equals).trim();
    if (!key) fail("invalid-syntax", "Empty key", i + 1);
    if (keys.has(key.toUpperCase())) fail("duplicate-key", "Repeated key", i + 1);
    keys.add(key.toUpperCase());
    const entry = { section, key, value: line.slice(equals + 1).trim(), line: i + 1 };
    sections.get(section.toUpperCase())!.push(entry);
    entries.push(entry);
  }
  const defaults = sections.get("DEFAULT") ?? [];
  const field = (key: string) => defaults.find((entry) => entry.key.toUpperCase() === key);
  const vid = field("VID");
  const pid = field("PID");
  if (!vid || !pid) fail("missing-identity", "Default VID and PID are required");
  if (vid.value.toUpperCase() !== "04D9" || pid.value.toUpperCase() !== "A302") {
    fail("family-mismatch", "Unobserved configuration VID/PID");
  }
  const decimal = (key: string, observed: number): number | null => {
    const entry = field(key);
    if (!entry) {
      issues.push({ code: "missing-setting", detail: key });
      return null;
    }
    if (!/^\d+$/.test(entry.value) || !Number.isSafeInteger(Number(entry.value))) {
      fail("invalid-integer", `Invalid ${key}`, entry.line);
    }
    const value = Number(entry.value);
    if (value !== observed) issues.push({ code: "unobserved-value", detail: key, line: entry.line });
    return value;
  };
  const declaredDpiValue = decimal("DPI", 6);
  const sensorValue = decimal("SENSOR", 3370);
  const attributes: Dm7AttributeBlock[] = ([0, 1] as const).map((index) => {
    const rows: Dm7AttributeRow[] = [];
    for (const entry of sections.get(`ATTRIBUTE_${index}`) ?? []) {
      const rowIndex = tableIndex(entry, 0, 7);
      if (rowIndex === null) {
        issues.push({ code: "unmodeled-key", detail: entry.key, line: entry.line });
        continue;
      }
      rows.push({ index: rowIndex, bytes: hexBytes(entry.value.split(","), 16, entry.line), line: entry.line });
    }
    rows.sort((a, b) => a.index - b.index);
    const image = rows.length === 8 ? new Uint8Array(128) : null;
    if (image) rows.forEach((row) => image.set(row.bytes, row.index * 16));
    else issues.push({ code: "incomplete-attribute", detail: `ATTRIBUTE_${index}: ${rows.length}/8 rows` });
    return { index, rows, image };
  });
  const buttons: Dm7ButtonRecord[] = [];
  for (const entry of sections.get("BUTTON") ?? []) {
    const index = tableIndex(entry, 1, 80);
    if (index === null) {
      issues.push({ code: "unmodeled-key", detail: entry.key, line: entry.line });
      continue;
    }
    const tokens = entry.value.split(",").map((token) => token.trim());
    if (tokens.length !== 5) fail("invalid-row-length", "Expected five button fields", entry.line);
    const trailingToken = tokens[4];
    const observedTrailingValue = trailingToken === "0" ? 0 : trailingToken === "1" ? 1 : null;
    if (observedTrailingValue === null) {
      issues.push({ code: "unobserved-trailing-token", detail: trailingToken, line: entry.line });
    }
    buttons.push({ index, payload: hexBytes(tokens.slice(0, 4), 4, entry.line), trailingToken, observedTrailingValue, line: entry.line });
  }
  buttons.sort((a, b) => a.index - b.index);
  if (buttons.length !== 80) issues.push({ code: "incomplete-buttons", detail: `${buttons.length}/80 rows` });
  const complete = attributes.every((block) => block.image !== null)
    && buttons.length === 80 && declaredDpiValue !== null && sensorValue !== null;
  return {
    scope: DM7_SWITCH_DATA_INI_SCOPE,
    rawIni,
    entries,
    configurationIdentity: { vendorId: 0x04d9, productId: 0xa302, basis: "config-literal-only" },
    declaredDpiValue,
    sensorValue,
    attributes,
    buttons,
    coverage: complete ? "complete-config-shape" : "partial-config-shape",
    issues,
  };
}
