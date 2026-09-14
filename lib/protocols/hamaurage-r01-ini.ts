export type HamaIniErrorCode =
  | "input" | "encoding" | "syntax" | "missing" | "duplicate"
  | "number" | "length" | "identity";

export class HamaIniError extends Error {
  constructor(public readonly code: HamaIniErrorCode, message: string) {
    super(message);
    this.name = "HamaIniError";
  }
}

export interface HamaIniEntry {
  readonly section: string;
  readonly key: string;
  readonly value: string;
  readonly line: number;
}

export interface HamaIniDocument {
  readonly sourceText: string;
  readonly byteLength: number;
  readonly entries: readonly HamaIniEntry[];
}

export const HAMA_OFFLINE_LIMITS = Object.freeze({ maxBytes: 65536, maxLines: 4096 });

export const HAMA_OFFLINE_STATUS = Object.freeze({
  implementation: "offline-source-parser",
  inputKind: "application-defaults-file",
  productionRegistered: false,
  writeBaselineEligible: false,
  hardware: "unverified",
  connection: "unknown",
  deviceIdentity: "unproven",
  independentGet: "unknown",
  set: "unknown",
  ack: "unknown",
  persistence: "unknown",
  freshness: "unproven",
  cacheExclusion: "unproven",
} as const);

export function parseHamaIni(input: Uint8Array): HamaIniDocument {
  if (!(input instanceof Uint8Array) || input.byteLength === 0 ||
      input.byteLength > HAMA_OFFLINE_LIMITS.maxBytes) {
    throw new HamaIniError("input", "Expected 1..65536 UTF-8 bytes");
  }
  let sourceText: string;
  try {
    sourceText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
      .decode(new Uint8Array(input));
  } catch {
    throw new HamaIniError("encoding", "Invalid UTF-8");
  }
  if (sourceText.includes("\0")) throw new HamaIniError("syntax", "NUL in INI");
  const lines = sourceText.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  if (lines.length > HAMA_OFFLINE_LIMITS.maxLines) {
    throw new HamaIniError("length", "Too many INI lines");
  }
  const entries: HamaIniEntry[] = [];
  let section = "";
  lines.forEach((raw, index) => {
    const text = raw.trim();
    if (!text || text.startsWith(";") || text.startsWith("#")) return;
    if (text.startsWith("[")) {
      const match = /^\[([^\[\]]+)\]$/.exec(text);
      if (!match || !match[1].trim()) {
        throw new HamaIniError("syntax", `Invalid section at line ${index + 1}`);
      }
      section = match[1].trim();
      return;
    }
    const equals = text.indexOf("=");
    if (!section || equals < 1 || !text.slice(0, equals).trim()) {
      throw new HamaIniError("syntax", `Invalid entry at line ${index + 1}`);
    }
    entries.push(Object.freeze({
      section, key: text.slice(0, equals).trim(),
      value: text.slice(equals + 1).trim(), line: index + 1,
    }));
  });
  return Object.freeze({ sourceText, byteLength: input.byteLength, entries: Object.freeze(entries) });
}

export function requiredHamaField(doc: HamaIniDocument, section: string, key: string): string {
  const matches = doc.entries.filter(entry =>
    entry.section.toLowerCase() === section.toLowerCase() &&
    entry.key.toLowerCase() === key.toLowerCase());
  if (!matches.length) throw new HamaIniError("missing", `Missing [${section}] ${key}`);
  if (matches.length !== 1) throw new HamaIniError("duplicate", `Ambiguous [${section}] ${key}`);
  return matches[0].value;
}

export function hamaUnsigned(
  token: string,
  notation: "decimal" | "bare-hex" | "prefixed-hex" | "c-literal",
  maximum: number,
): number {
  const decimal = /^[0-9]+$/;
  const bareHex = /^[0-9a-fA-F]+$/;
  const prefixedHex = /^0[xX][0-9a-fA-F]+$/;
  const valid = notation === "decimal" ? decimal.test(token)
    : notation === "bare-hex" ? bareHex.test(token)
    : notation === "prefixed-hex" ? prefixedHex.test(token)
    : decimal.test(token) || prefixedHex.test(token);
  const radix = notation === "bare-hex" || notation === "prefixed-hex" ||
    (notation === "c-literal" && prefixedHex.test(token)) ? 16 : 10;
  const value = Number.parseInt(token, radix);
  if (!valid || !Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw new HamaIniError("number", `Invalid ${notation} token: ${token}`);
  }
  return value;
}

export function hamaTokens(value: string, count: number): readonly string[] {
  const tokens = value.split(",").map(token => token.trim());
  if (tokens.length !== count || tokens.some(token => !token)) {
    throw new HamaIniError("length", `Expected ${count} nonempty values`);
  }
  return Object.freeze(tokens);
}

export function restoreHamaIniBytes(doc: HamaIniDocument): Uint8Array {
  return new TextEncoder().encode(doc.sourceText);
}
