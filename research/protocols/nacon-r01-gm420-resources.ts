export type NaconR01ResourceKind = "advance" | "main" | "keyset";

export const NACON_R01_GM420_RESOURCE_SCOPE = Object.freeze({
  implementationLevel: "offline-ui-resource-inspection",
  inputProvenance: "caller-supplied-unverified-by-parser",
  writeBaselineEligible: false,
  productionRegistered: false,
  hardwareValidated: false,
  deviceIdentity: "unknown",
  connectionEnumeration: "unknown",
  reportId: "unknown",
  reportLength: "unknown",
  commandEncoding: "unknown",
  independentGet: "unproven",
  acknowledgement: "unknown",
  persistence: "unproven",
  freshness: "unproven",
  cacheExclusion: "unproven",
} as const);

export const NACON_R01_GM420_RESOURCE_SOURCES = Object.freeze({
  advance: Object.freeze({
    file: "skins/17_INI_NL/skin_advance.ini",
    bytes: 3602,
    sha256: "caff09d823da7c8fec571887d14bab26d577e267b7db1c93242f86c1a8a59bcc",
  }),
  main: Object.freeze({
    file: "skins/17_INI_NL/skin_main.ini",
    bytes: 5096,
    sha256: "3639dd0406088e54277cdd240f53fa1c605d8d84d09adce766803347c7a756a3",
  }),
  keyset: Object.freeze({
    file: "skins/17_INI_NL/skin_keyset.ini",
    bytes: 350,
    sha256: "4a9c67faa950a05ef72fd4911610dc69bc7da6f45538231fd3ea350f4c45e7fa",
  }),
});

export class NaconR01ResourceError extends Error {
  readonly code: "kind" | "size" | "encoding" | "row";

  constructor(code: NaconR01ResourceError["code"], message: string) {
    super(message);
    this.name = "NaconR01ResourceError";
    this.code = code;
  }
}

export interface NaconR01ResourceLine {
  readonly number: number;
  readonly raw: string;
  readonly section: string | null;
  readonly kind: "blank" | "comment" | "section" | "entry" | "unknown";
  readonly key: string | null;
  readonly value: string | null;
}

export interface NaconR01UiControl {
  readonly line: number;
  readonly id: number;
  readonly name: string;
  readonly rawName: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly label: string;
  readonly flagToken: string;
  readonly flagLexeme: string;
  readonly flagObservedInSources: boolean;
  readonly extraFields: readonly string[];
}

export interface NaconR01UiLabel {
  readonly line: number;
  readonly id: number;
  readonly text: string;
}

export interface NaconR01SkinResource {
  readonly kind: NaconR01ResourceKind;
  readonly encoding: "utf-16le-bom";
  readonly rawBytes: readonly number[];
  readonly lines: readonly NaconR01ResourceLine[];
  readonly controls: readonly NaconR01UiControl[];
  readonly functionLabels: readonly NaconR01UiLabel[];
  readonly scope: typeof NACON_R01_GM420_RESOURCE_SCOPE;
}

function integer(text: string, line: number): number {
  const value = text.trim();
  if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new NaconR01ResourceError("row", `Invalid integer at line ${line}`);
  }
  return Number(value);
}

// Resource parsing only. No device transport.
export function parseNaconR01Gm420Skin(
  input: Uint8Array,
  kind: NaconR01ResourceKind,
): NaconR01SkinResource {
  if (kind !== "advance" && kind !== "main" && kind !== "keyset") {
    throw new NaconR01ResourceError("kind", "Unknown GM-420 resource kind");
  }
  if (!(input instanceof Uint8Array) || input.byteLength < 2 || input.byteLength > 65536) {
    throw new NaconR01ResourceError("size", "Expected 2 to 65536 resource bytes");
  }
  const bytes = Uint8Array.from(input);
  if (bytes.length % 2 !== 0 || bytes[0] !== 0xff || bytes[1] !== 0xfe) {
    throw new NaconR01ResourceError("encoding", "Expected complete UTF-16LE with BOM");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-16le", { fatal: true }).decode(bytes);
  } catch {
    throw new NaconR01ResourceError("encoding", "Malformed UTF-16LE resource");
  }
  const lines: NaconR01ResourceLine[] = [];
  const controls: NaconR01UiControl[] = [];
  const labels: NaconR01UiLabel[] = [];
  let section: string | null = null;
  for (const [index, raw] of text.split(/\r\n|\n|\r/).entries()) {
    const number = index + 1;
    const trimmed = raw.trim();
    let lineKind: NaconR01ResourceLine["kind"] = "unknown";
    let key: string | null = null;
    let value: string | null = null;
    const header = /^\[([^\]]+)\]/.exec(trimmed);
    if (!trimmed) {
      lineKind = "blank";
    } else if (trimmed.startsWith(";") || trimmed.startsWith("//")) {
      lineKind = "comment";
    } else if (header) {
      section = header[1];
      lineKind = "section";
    } else if (raw.includes("=")) {
      const split = raw.indexOf("=");
      key = raw.slice(0, split).trim();
      value = raw.slice(split + 1);
      lineKind = "entry";
    }
    lines.push(Object.freeze({ number, raw, section, kind: lineKind, key, value }));
    if (lineKind !== "entry" || key === null || value === null || !/^\d+$/.test(key)) {
      continue;
    }
    if (section === "BUTTONPOS") {
      const fields = value.split(",");
      if (fields.length < 7) {
        throw new NaconR01ResourceError("row", `Truncated control at line ${number}`);
      }
      const id = integer(key, number);
      const x = integer(fields[1], number);
      const y = integer(fields[2], number);
      const width = integer(fields[3], number);
      const height = integer(fields[4], number);
      if (width < 0 || height < 0 || !fields[0].trim()) {
        throw new NaconR01ResourceError("row", `Invalid control at line ${number}`);
      }
      const flagToken = fields[6].split("//", 1)[0].trim();
      controls.push(Object.freeze({
        line: number, id, name: fields[0].trim(), rawName: fields[0],
        x, y, width, height, label: fields[5], flagToken,
        flagLexeme: fields[6], flagObservedInSources: flagToken === "FALSE",
        extraFields: Object.freeze(fields.slice(7)),
      }));
    } else if (section === "FUN_STRING") {
      labels.push(Object.freeze({ line: number, id: integer(key, number), text: value }));
    }
  }
  return Object.freeze({
    kind, encoding: "utf-16le-bom", rawBytes: Object.freeze(Array.from(bytes)),
    lines: Object.freeze(lines), controls: Object.freeze(controls),
    functionLabels: Object.freeze(labels), scope: NACON_R01_GM420_RESOURCE_SCOPE,
  });
}

export function inspectNaconR01Gm420Ui(resource: NaconR01SkinResource) {
  const matching = (pattern: RegExp) => Object.freeze(
    resource.controls.filter((control) => pattern.test(control.name)),
  );
  const dpi = resource.kind === "advance" ? Object.freeze({
    enableControls: matching(/^DPI_EN\d+$/),
    selectionControls: matching(/^DPI_SEL\d+$/),
    valueDisplays: matching(/^DPI_DATA\d+$/),
    sliders: matching(/^DPI_SLIDER$/),
    colorControls: matching(/^DPI_COLOR\d+$/),
    deviceRange: "unknown",
    deviceStep: "unknown",
    stageEncoding: "unknown",
  } as const) : null;
  const buttons = resource.kind === "main" ? Object.freeze({
    selectors: Object.freeze(resource.controls.filter((c) =>
      c.id >= 20 && c.id <= 29 && /^BUTTON\d\d$/.test(c.name))),
    markers: Object.freeze(resource.controls.filter((c) =>
      c.id >= 35 && c.id <= 44 && /^BUTTON\d\d$/.test(c.name))),
    ordinaryLabels: Object.freeze(resource.functionLabels.filter((label) =>
      [1, 2, 3, 4, 5, 6, 15, 16, 17].includes(label.id))),
    physicalButtonCount: "unproven",
    wireFunctionCodes: "unknown",
  } as const) : null;
  return Object.freeze({ dpi, buttons, scope: NACON_R01_GM420_RESOURCE_SCOPE });
}
