export class HudR01ProfileError extends Error {
  readonly code = "profile-format";
  constructor(message: string) {
    super(message);
    this.name = "HudR01ProfileError";
  }
}

interface JsonNode {
  kind: "object" | "array" | "string" | "number" | "literal";
  start: number;
  end: number;
  text?: string;
  members?: Map<string, JsonNode>;
}

function invalid(message: string): never {
  throw new HudR01ProfileError(message);
}

function document(input: string | Uint8Array): { raw: string; root: JsonNode } {
  let raw: string;
  if (typeof input === "string") raw = input;
  else {
    if (!(input instanceof Uint8Array) || input.length > 1048576) invalid("Invalid profile input length");
    try { raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input); }
    catch { return invalid("Invalid profile UTF-8"); }
  }
  if (raw.length > 1048576 || new TextEncoder().encode(raw).length > 1048576) invalid("Profile exceeds 1 MiB");
  let cursor = 0;
  let nodes = 0;
  const space = () => { while (cursor < raw.length && /[\x20\t\r\n]/.test(raw[cursor])) cursor++; };
  const string = (): JsonNode => {
    const start = cursor++;
    while (cursor < raw.length) {
      const character = raw[cursor++];
      if (character === "\\") { cursor++; continue; }
      if (character === '"') {
        try { return { kind: "string", start, end: cursor, text: JSON.parse(raw.slice(start, cursor)) as string }; }
        catch { return invalid("Invalid JSON string"); }
      }
    }
    return invalid("Unterminated JSON string");
  };
  const value = (depth: number): JsonNode => {
    if (depth > 32 || ++nodes > 100000) invalid("Profile complexity limit");
    space();
    const start = cursor;
    const character = raw[cursor];
    if (character === '"') return string();
    if (character === "{" || character === "[") {
      const object = character === "{";
      const close = object ? "}" : "]";
      const members = new Map<string, JsonNode>();
      cursor++;
      space();
      if (raw[cursor] !== close) {
        while (true) {
          space();
          if (object) {
            if (raw[cursor] !== '"') invalid("Expected JSON property");
            const key = string().text!;
            if (members.has(key)) invalid("Duplicate JSON property");
            space();
            if (raw[cursor++] !== ":") invalid("Expected JSON colon");
            members.set(key, value(depth + 1));
          } else value(depth + 1);
          space();
          if (raw[cursor] === close) break;
          if (raw[cursor++] !== ",") invalid("Expected JSON separator");
        }
      }
      cursor++;
      return { kind: object ? "object" : "array", start, end: cursor, members: object ? members : undefined };
    }
    const token = /^(?:-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null)/.exec(raw.slice(cursor));
    if (!token) return invalid("Invalid JSON value");
    cursor += token[0].length;
    return { kind: /^[tfn]/.test(token[0]) ? "literal" : "number", start, end: cursor, text: token[0] };
  };
  const root = value(0);
  space();
  if (cursor !== raw.length || root.kind !== "object") invalid("Expected one JSON profile object");
  return { raw, root };
}

function member(object: JsonNode, name: string, kind: JsonNode["kind"]): JsonNode {
  const node = object.members?.get(name);
  if (!node || node.kind !== kind) return invalid(`Invalid ${name}`);
  return node;
}

function unsigned(node: JsonNode, maximum: bigint): bigint {
  if (!node.text || node.text.length > 20 || !/^(?:0|[1-9][0-9]*)$/.test(node.text)) return invalid("Expected unsigned decimal integer");
  const value = BigInt(node.text);
  if (value > maximum) invalid("Unsigned integer overflow");
  return value;
}

function inspect(input: string | Uint8Array) {
  const parsed = document(input);
  const name = member(parsed.root, "ProfileName", "string");
  const profileId = Number(unsigned(member(parsed.root, "ProfileId", "number"), BigInt(255)));
  const sensor = member(parsed.root, "Sensor", "object");
  const dpiX = unsigned(member(sensor, "DpiX", "number"), BigInt("18446744073709551615"));
  const dpiY = unsigned(member(sensor, "DpiY", "number"), BigInt("18446744073709551615"));
  return { ...parsed, name, profileId, dpiX, dpiY };
}

export function readHudProfile(input: string | Uint8Array) {
  const profile = inspect(input);
  const unpack = (word: bigint) => Array.from({ length: 8 }, (_, slot) => Number((word >> BigInt(slot * 8)) & BigInt(255)) * 200);
  return {
    raw: profile.raw,
    profileId: profile.profileId,
    profileName: profile.name.text!,
    dpiWordX: profile.dpiX,
    dpiWordY: profile.dpiY,
    dpiX: unpack(profile.dpiX),
    dpiY: unpack(profile.dpiY),
  };
}

export function patchHudProfileName(input: string | Uint8Array, name: string): string {
  const profile = inspect(input);
  if (typeof name !== "string" || name.length < 1 || name.length > 256 || /[\u0000-\u001f]/.test(name)) invalid("Invalid profile name");
  return profile.raw.slice(0, profile.name.start) + JSON.stringify(name) + profile.raw.slice(profile.name.end);
}
