export const VELOX_EVIDENCE = Object.freeze({
  family: "VELOX SL-680102-BK",
  packageVersion: "1.2.5",
  platform: "Windows",
  implementationLevel: "offline-config-and-source-frame-parser",
  configSha256: "eea25a9c7370acc185b0cd277e12ab50af3b36a509949cbd7227daabfd07fbf1",
  applicationSha256: "0196e57abb0faa12dadd8387334de1a363d7b15d8e7ecbed90a272d94408e67e",
  writeBaselineEligible: false,
  productionRegistered: false,
  hardwareVerified: false,
  nativeEnumerationBinding: "partial",
  connectionToReportBinding: "unproven",
  reportIdDetermination: "pre-read-buffer-dependent",
  independentGet: "unproven",
  ack: "caller-marker-only",
  devicePersistence: "unproven",
  freshness: "unproven",
  cacheExclusion: "unproven",
} as const);

export type VeloxParseErrorCode = "input-type" | "input-size" | "encoding" | "syntax"
  | "duplicate-attribute" | "structure" | "identity-declaration"
  | "checksum" | "native-result";

export class VeloxParseError extends Error {
  constructor(public readonly code: VeloxParseErrorCode, message: string) {
    super(message);
    this.name = "VeloxParseError";
  }
}

function snapshot(input: Uint8Array, maximum: number, exact = false): Uint8Array {
  if (!(input instanceof Uint8Array)) throw new VeloxParseError("input-type", "Expected bytes");
  if (input.length === 0 || (exact ? input.length !== maximum : input.length > maximum)) {
    throw new VeloxParseError("input-size", "Unsupported byte length");
  }
  return Uint8Array.from(input);
}

interface ConfigNode {
  name: string;
  attributes: Map<string, string>;
  children: ConfigNode[];
}

export interface VeloxDeclaredConnection {
  readonly mode: 0 | 1;
  readonly description: "USB" | "2.4G TYPE-A";
  readonly vendorId: number;
  readonly productId: number;
  readonly interfaceNumber: 2;
  readonly interfaceToken: string;
  readonly evidenceLevel: "configuration-declaration";
  readonly attributes: Readonly<Record<string, string>>;
}

export interface VeloxOfflineConfiguration {
  readonly kind: "offline-config-declarations";
  readonly name: "speedlink VELOX";
  readonly deviceType: 101;
  readonly version: "1.2.5";
  readonly connections: readonly VeloxDeclaredConnection[];
  readonly nodeCount: number;
  copySourceBytes(): Uint8Array;
}

// This bounded dialect permits the source's literal ampersands, without expansion.
export function readVeloxOfflineConfiguration(input: Uint8Array): VeloxOfflineConfiguration {
  const source = snapshot(input, 8192);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(source);
  } catch {
    throw new VeloxParseError("encoding", "Expected UTF-8 config bytes");
  }
  if (text.includes("\0")) throw new VeloxParseError("encoding", "NUL is unsupported");
  text = text.replace(/^\uFEFF?\s*<\?xml\s+version="1\.0"\s+encoding="UTF-8"\s*\?>/, "");
  if (/<[!?]/.test(text)) throw new VeloxParseError("syntax", "Declarations and processing instructions are unsupported");
  const stack: ConfigNode[] = [];
  let root: ConfigNode | undefined;
  let count = 0;
  let previousEnd = 0;
  const tags = /<([^<>]*)>/g;
  for (let match = tags.exec(text); match; match = tags.exec(text)) {
    if (text.slice(previousEnd, match.index).trim()) throw new VeloxParseError("syntax", "Unexpected text");
    previousEnd = tags.lastIndex;
    const token = match[1].trim();
    if (token.startsWith("/")) {
      const name = token.slice(1);
      if (!/^[A-Za-z_][\w.-]*$/.test(name) || stack.pop()?.name !== name) {
        throw new VeloxParseError("structure", "Mismatched closing tag");
      }
      continue;
    }
    const selfClosing = token.endsWith("/");
    const body = selfClosing ? token.slice(0, -1).trimEnd() : token;
    const name = /^[A-Za-z_][\w.-]*/.exec(body)?.[0];
    if (!name) throw new VeloxParseError("syntax", "Invalid tag name");
    const attributes = new Map<string, string>();
    const attribute = /\s+([A-Za-z_][\w.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
    let position = name.length;
    while (position < body.length && body.slice(position).trim()) {
      attribute.lastIndex = position;
      const part = attribute.exec(body);
      if (!part) throw new VeloxParseError("syntax", "Invalid quoted attribute");
      if (attributes.has(part[1])) throw new VeloxParseError("duplicate-attribute", "Duplicate attribute");
      attributes.set(part[1], part[2] ?? part[3]);
      position = attribute.lastIndex;
    }
    const node: ConfigNode = { name, attributes, children: [] };
    if (++count > 128 || stack.length >= 8) throw new VeloxParseError("structure", "Reader nesting limit exceeded");
    if (stack.length) stack[stack.length - 1].children.push(node);
    else if (root) throw new VeloxParseError("structure", "Multiple root elements");
    else root = node;
    if (!selfClosing) stack.push(node);
  }
  if (text.slice(previousEnd).trim() || stack.length || root?.name !== "config") {
    throw new VeloxParseError("structure", "Incomplete config structure");
  }
  const child = (node: ConfigNode, name: string): ConfigNode => {
    const matches = node.children.filter((item) => item.name === name);
    if (matches.length !== 1) throw new VeloxParseError("structure", `Expected one ${name}`);
    return matches[0];
  };
  const mouse = child(child(root, "device"), "mouse");
  const software = child(root, "software");
  if (mouse.attributes.get("name") !== "speedlink VELOX" || mouse.attributes.get("device_type") !== "101"
    || mouse.attributes.get("device_attr") !== "mouse" || software.attributes.get("version") !== "1.2.5") {
    throw new VeloxParseError("identity-declaration", "Unrecognized family declaration");
  }
  const modes = mouse.children.filter((node) => node.name === "mode");
  if (modes.length !== 2) throw new VeloxParseError("structure", "Expected two distinct connection declarations");
  const definitions = [
    { mode: 0 as const, description: "USB" as const, vid: "A8A4" },
    { mode: 1 as const, description: "2.4G TYPE-A" as const, vid: "A8A5" },
  ];
  const connections = definitions.map((definition): VeloxDeclaredConnection => {
    const matches = modes.filter((node) => node.attributes.get("value") === String(definition.mode));
    if (matches.length !== 1) throw new VeloxParseError("identity-declaration", "Missing or duplicate mode");
    const attributes = matches[0].attributes;
    const interfaceToken = `VID_${definition.vid}&PID_2255&MI_02`;
    if (attributes.get("desc") !== definition.description || attributes.get("vid") !== definition.vid
      || attributes.get("pid") !== "2255" || attributes.get("hid_interface") !== interfaceToken) {
      throw new VeloxParseError("identity-declaration", "Conflicting connection declaration");
    }
    return Object.freeze({ mode: definition.mode, description: definition.description,
      vendorId: Number.parseInt(definition.vid, 16), productId: 0x2255,
      interfaceNumber: 2, interfaceToken, evidenceLevel: "configuration-declaration",
      attributes: Object.freeze(Object.fromEntries(attributes)),
    });
  });
  return Object.freeze({ kind: "offline-config-declarations", name: "speedlink VELOX",
    deviceType: 101, version: "1.2.5", connections: Object.freeze(connections), nodeCount: count,
    copySourceBytes: () => source.slice(),
  });
}

export interface VeloxOfflineOutputFrame {
  readonly kind: "source-level-unpadded-output-frame";
  readonly reportId: "unproven";
  readonly prefixByteRaw: number;
  readonly sourceFrameLength: 65;
  readonly connectionBinding: "unproven";
  readonly operation: "report-rate-request" | "unknown";
  readonly selectorBitsRaw: number;
  readonly commandRaw: number;
  readonly subcommandRaw: number;
  readonly rateParameterRaw: number | null;
  readonly rateParameterObservedInUi: boolean;
  readonly rateUnits: "unknown";
  copyFrameBytes(): Uint8Array;
  copyBodyBytes(): Uint8Array;
}

// Parse the pre-padding buffer built at 0x43ae60, without creating a write.
export function parseVeloxOrdinaryOutputFrame(input: Uint8Array): VeloxOfflineOutputFrame {
  const frame = snapshot(input, 65, true);
  let sum = 0;
  for (let index = 1; index < 65; index++) sum = (sum + frame[index]) & 255;
  if (sum !== 0xa1) throw new VeloxParseError("checksum", "Outgoing source checksum mismatch");
  const rate = (frame[1] & 0x3f) === 4 && frame[2] === 0 && frame[3] === 0x82 && frame[4] === 4;
  return Object.freeze({ kind: "source-level-unpadded-output-frame", reportId: "unproven", prefixByteRaw: frame[0], sourceFrameLength: 65,
    connectionBinding: "unproven", operation: rate ? "report-rate-request" : "unknown",
    selectorBitsRaw: frame[1] >>> 6, commandRaw: frame[3], subcommandRaw: frame[4],
    rateParameterRaw: rate ? frame[5] : null,
    rateParameterObservedInUi: rate && frame[5] >= 1 && frame[5] <= 4,
    rateUnits: "unknown", copyFrameBytes: () => frame.slice(), copyBodyBytes: () => frame.slice(1),
  });
}

export function inspectVeloxRateReplyMarker(input: Uint8Array) {
  const reply = snapshot(input, 64, true);
  return Object.freeze({ kind: "offline-normalized-reply" as const,
    vendorCallerMarkerMatched: reply[2] === 0x81, markerRaw: reply[2],
    ackValidated: false, requestCorrelation: "unproven" as const,
    writeState: "unknown" as const, persistence: "unproven" as const,
    copyReplyBytes: () => reply.slice(),
  });
}

export function classifyVeloxFeatureWrapperReturn(value: number) {
  if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) {
    throw new VeloxParseError("native-result", "Expected a signed 32-bit native result");
  }
  return Object.freeze({ raw: value,
    status: value === 21 ? "setfeature-api-success" as const
      : value === -1 ? "setfeature-api-failure" as const : "unrecognized-native-result" as const,
    ackValidated: false, writeState: "unknown" as const,
  });
}
