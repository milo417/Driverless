export const DECUS_NX_EVIDENCE = Object.freeze({
  family: "DECUS NX SL-680024-RRBK",
  packageVersion: "1.0",
  platform: "Windows",
  implementationLevel: "offline-config-reader",
  writeBaselineEligible: false,
  productionRegistered: false,
  hardwareVerified: false,
  deviceIdentity: "unknown",
  reportLayout: "unknown",
  independentGet: "unproven",
  ack: "unknown",
  devicePersistence: "unproven",
  freshness: "unproven",
  cacheExclusion: "unproven",
  configSha256: "78b5a02f1462f01a2602989e6a838f67b7a13bb101863a45d2d83e8c27e13e8b",
  resetSha256: "020abdc2491c3ee308fc3732e9ea63a79f69f96d47bbfcba41263db981df3f65",
} as const);

// Reader limits do not describe hardware limits.
export const DECUS_NX_MAX_INI_BYTES = 65536;

export type DecusNxParseErrorCode =
  | "invalid-input" | "input-size" | "nul-byte" | "duplicate-section"
  | "duplicate-key" | "missing-field" | "invalid-integer" | "invalid-section"
  | "non-ascii-field" | "model-marker" | "profile-count";

export class DecusNxParseError extends Error {
  constructor(public readonly code: DecusNxParseErrorCode, message: string) {
    super(message);
    this.name = "DecusNxParseError";
  }
}

export interface DecusNxEntryLocation {
  readonly section: string;
  readonly key: string;
  readonly line: number;
}

export interface DecusNxOfflineView {
  readonly kind: "offline-file";
  readonly modelMarker: string;
  readonly profiles: {
    readonly count: number;
    readonly currentIndexRaw: number;
    readonly names: readonly string[];
  };
  readonly sharedDpi: {
    readonly section: "ShareData";
    readonly selectedStageRaw: number;
    readonly stageIndicesRaw: readonly number[];
    readonly enabledRaw: readonly number[];
    readonly dpiUnits: "unknown";
  };
  readonly entries: readonly DecusNxEntryLocation[];
  readonly unparsedLines: readonly number[];
  copySourceBytes(): Uint8Array;
  copyRawValue(section: string, key: string): Uint8Array | undefined;
}

function byteString(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) result += String.fromCharCode(byte);
  return result;
}

function rawBytes(value: string): Uint8Array {
  return Uint8Array.from(value, (character) => character.charCodeAt(0));
}

export function readDecusNxOfflineConfig(input: Uint8Array): DecusNxOfflineView {
  if (!(input instanceof Uint8Array)) {
    throw new DecusNxParseError("invalid-input", "Expected INI bytes");
  }
  if (input.length === 0 || input.length > DECUS_NX_MAX_INI_BYTES) {
    throw new DecusNxParseError("input-size", "INI exceeds reader size limits");
  }
  const snapshot = Uint8Array.from(input);
  if (snapshot.includes(0)) throw new DecusNxParseError("nul-byte", "NUL is unsupported");
  const values = new Map<string, string>();
  const sections = new Set<string>();
  const entries: DecusNxEntryLocation[] = [];
  const unparsedLines: number[] = [];
  let section = "";
  const fieldId = (group: string, key: string) => group.toLowerCase() + "\0" + key.toLowerCase();
  const lines = byteString(snapshot).split(/\r\n|\n|\r/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/^[ \t]+/, "");
    if (/^[ \t]*$/.test(line) || /^(;|#|\/\/)/.test(line)) continue;
    if (line.startsWith("[")) {
      const heading = /^\[([^\[\]\x00-\x1f\x7f]+)\][ \t]*(?:(?:\/\/|;|#).*)?$/.exec(line);
      if (!heading || !heading[1].trim()) {
        throw new DecusNxParseError("invalid-section", `Invalid section at line ${index + 1}`);
      }
      section = heading[1];
      const normalized = section.toLowerCase();
      if (sections.has(normalized)) {
        throw new DecusNxParseError("duplicate-section", `Ambiguous section at line ${index + 1}`);
      }
      sections.add(normalized);
      continue;
    }
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (!assignment || !section) {
      unparsedLines.push(index + 1);
      continue;
    }
    const id = fieldId(section, assignment[1]);
    if (values.has(id)) {
      throw new DecusNxParseError("duplicate-key", `Ambiguous key at line ${index + 1}`);
    }
    values.set(id, assignment[2]);
    entries.push(Object.freeze({ section, key: assignment[1], line: index + 1 }));
  }
  const text = (group: string, key: string): string => {
    const value = values.get(fieldId(group, key));
    if (value === undefined) throw new DecusNxParseError("missing-field", `Missing ${group}.${key}`);
    if (/[^\x20-\x7e\t]/.test(value)) {
      throw new DecusNxParseError("non-ascii-field", `Non-ASCII ${group}.${key}`);
    }
    return value.trim();
  };
  const integer = (group: string, key: string): number => {
    const value = text(group, key);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw new DecusNxParseError("invalid-integer", `Invalid raw integer ${group}.${key}`);
    }
    return Number(value);
  };
  const modelMarker = text("PRODUCTNAME", "PRODUCTNAME_EN");
  if (modelMarker !== "Speedlink DECUS NX" && modelMarker !== "DECUS NX") {
    throw new DecusNxParseError("model-marker", "Unrecognized file marker");
  }
  const count = integer("Init", "ConfigNum");
  if (count !== 4) throw new DecusNxParseError("profile-count", "Only the observed four-name schema is supported");
  const names = Array.from({ length: count }, (_, index) => text("Init", `ConfigName${index + 1}_EN`));
  const stageIndicesRaw = Array.from({ length: 6 }, (_, index) => integer("ShareData", `DPI_SET${index}`));
  const enabledRaw = Array.from({ length: 6 }, (_, index) => integer("ShareData", `DPI_SET_EN${index}`));
  return Object.freeze({
    kind: "offline-file" as const,
    modelMarker,
    profiles: Object.freeze({ count, currentIndexRaw: integer("Init", "CurConfig"), names: Object.freeze(names) }),
    sharedDpi: Object.freeze({
      section: "ShareData" as const,
      selectedStageRaw: integer("ShareData", "DPI_LEVEL"),
      stageIndicesRaw: Object.freeze(stageIndicesRaw),
      enabledRaw: Object.freeze(enabledRaw),
      dpiUnits: "unknown" as const,
    }),
    entries: Object.freeze(entries),
    unparsedLines: Object.freeze(unparsedLines),
    copySourceBytes: () => snapshot.slice(),
    copyRawValue: (group: string, key: string) => {
      const value = values.get(fieldId(group, key));
      return value === undefined ? undefined : rawBytes(value);
    },
  });
}
