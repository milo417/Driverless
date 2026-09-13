import {
  type Bytes, type Report, decodeSettings, encodeReport, expectReply, fail,
  getRequest, integer, profileId, sized,
} from "./inzone-r01-codec.js";

export type ButtonId = 1 | 2 | 3 | 4 | 5;
export type ButtonType = 0 | 64 | 255;
export type Binding =
  | { kind: "empty"; rawValue: number }
  | { kind: "mouse"; button: ButtonId; reserved: number }
  | { kind: "keyboard"; key: number; modifiers: number }
  | { kind: "media"; usage: number };
export interface BindingsImage { raw: Uint8Array; values: Binding[] }
export interface ButtonTypesImage { raw: Uint8Array; values: ButtonType[] }
const MEDIA_USAGES = [205, 183, 182, 181, 226, 234, 233];

function buttonId(value: number): ButtonId {
  return integer(value, 1, 5, "button") as ButtonId;
}

function keyboardUsage(value: number): number {
  if (!Number.isInteger(value) || !(value === 0 || value >= 4 && value <= 49 ||
    value >= 51 && value <= 99 || value >= 101 && value <= 115)) fail("VALUE", "Unsupported keyboard usage");
  return value;
}

function mediaUsage(value: number): number {
  if (!MEDIA_USAGES.includes(value)) fail("VALUE", "Unsupported media usage");
  return value;
}

export function decodeBindings(payload: Bytes, defaultsOnly = false): BindingsImage {
  const raw = sized(payload, 15);
  const values: Binding[] = [];
  for (let offset = 0; offset < 15; offset += 3) {
    const [kind, a, b] = raw.slice(offset, offset + 3);
    if (defaultsOnly && kind !== 0) fail("BINDING", "Default bindings must be mouse packages");
    switch (kind) {
      case 255: values.push({ kind: "empty", rawValue: a | b << 8 }); break;
      case 0: values.push({ kind: "mouse", button: buttonId(a), reserved: b }); break;
      case 1: values.push({ kind: "keyboard", key: keyboardUsage(b), modifiers: a }); break;
      case 2: values.push({ kind: "media", usage: mediaUsage(a | b << 8) }); break;
      default: fail("BINDING", "Unknown binding package; retain the raw report without editing");
    }
  }
  return { raw, values };
}

export function bindingBytes(binding: Binding): Uint8Array {
  if (!binding || typeof binding !== "object") fail("BINDING", "Expected a binding");
  switch (binding.kind) {
    case "empty": {
      const value = integer(binding.rawValue, 0, 65535, "empty package value");
      return Uint8Array.of(255, value & 255, value >>> 8);
    }
    case "mouse": return Uint8Array.of(0, buttonId(binding.button), integer(binding.reserved, 0, 255, "reserved byte"));
    case "keyboard": return Uint8Array.of(1, integer(binding.modifiers, 0, 255, "modifiers"), keyboardUsage(binding.key));
    case "media": {
      const value = mediaUsage(binding.usage);
      return Uint8Array.of(2, value & 255, value >>> 8);
    }
    default: return fail("BINDING", "Unknown binding kind");
  }
}

export function patchBinding(original: Bytes, button: number, binding: Binding): BindingsImage {
  const raw = decodeBindings(original).raw;
  raw.set(bindingBytes(binding), (buttonId(button) - 1) * 3);
  return decodeBindings(raw);
}

export function decodeButtonTypes(payload: Bytes): ButtonTypesImage {
  const raw = sized(payload, 5);
  if (raw.some(value => ![0, 64, 255].includes(value))) fail("BINDING", "Unknown button type");
  return { raw, values: Array.from(raw) as ButtonType[] };
}

export function buttonRequest(profile: number, button: number, type: ButtonType, binding?: Binding): Uint8Array {
  if (![0, 64, 255].includes(type)) fail("BINDING", "Unknown button type");
  const data = Uint8Array.of(buttonId(button), type, 0, 0, 255, 255, 255);
  if (type === 64) {
    if (!binding || binding.kind === "empty") fail("BINDING", "Redefined buttons need a nonempty binding");
    data.set(bindingBytes(binding), 4);
    if (binding.kind === "mouse") data[6] = 0;
  } else if (binding !== undefined) fail("BINDING", "Default/off buttons cannot include a binding");
  return encodeReport(0x20, 9, profileId(profile), 0, data);
}

export function hasPrimaryClick(types: Bytes, redefined: Bytes, defaults: Bytes): boolean {
  const modes = decodeButtonTypes(types).values;
  const edits = decodeBindings(redefined).values;
  const original = decodeBindings(defaults, true).values;
  return modes.some((mode, index) => {
    const binding = mode === 255 ? original[index] : mode === 64 ? edits[index] : undefined;
    return binding?.kind === "mouse" && binding.button === 1;
  });
}

export interface SaveBlocks { settings?: Bytes; buttonTypes?: Bytes; bindings?: Bytes }

// Offline images only. No persistence or power-cycle guarantee.
export function saveProfileRequests(profile: number, blocks: SaveBlocks): Uint8Array[] {
  const id = profileId(profile);
  if (!blocks || typeof blocks !== "object" || Array.isArray(blocks)) fail("VALUE", "Expected save blocks");
  if (Object.keys(blocks).some(key => !["settings", "buttonTypes", "bindings"].includes(key))) {
    fail("FIELD", "Unknown save block");
  }
  const reports: Uint8Array[] = [];
  if (blocks.settings !== undefined) reports.push(encodeReport(0x20, 0x50, id, 0, decodeSettings(blocks.settings).raw));
  if (blocks.buttonTypes !== undefined) reports.push(encodeReport(0x20, 0x50, id, 1, decodeButtonTypes(blocks.buttonTypes).raw));
  if (blocks.bindings !== undefined) reports.push(encodeReport(0x20, 0x50, id, 2, decodeBindings(blocks.bindings).raw));
  if (!reports.length) fail("VALUE", "At least one save block is required");
  return reports;
}

export function profileNameRequests(profile: number, name: string): Uint8Array[] {
  const id = profileId(profile);
  if (typeof name !== "string" || name.length > 64) fail("NAME", "Name exceeds 64 UTF-16 units");
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    if (code === 0 || code === 0xfeff || code >= 0xd800 && code <= 0xdfff) {
      fail("NAME", "NUL, BOM and surrogate names are not losslessly supported");
    }
  }
  const reports = [encodeReport(0x20, 2, id, 0, Uint8Array.of(name.length))];
  for (let offset = 0; offset < name.length; offset += 15) {
    const chunk = name.slice(offset, offset + 15);
    const payload = new Uint8Array(60);
    for (let slot = 0; slot < chunk.length; slot++) payload.set(new TextEncoder().encode(chunk[slot]), slot * 4);
    reports.push(encodeReport(0x20, 2, id, offset / 15 + 1, payload, chunk.length));
  }
  return reports;
}

export interface NameImage { name: string; characterCount: number; reports: Report[] }

export function decodeProfileName(profile: number, inputs: readonly Bytes[]): NameImage {
  const request = getRequest("profileName", profile);
  if (!inputs.length) fail("NAME", "Missing name header");
  const header = expectReply(request, inputs[0], 1, 0);
  const characterCount = integer(header.dataArea[0], 0, 64, "name length");
  const count = Math.ceil(characterCount / 15);
  if (inputs.length !== count + 1) fail("NAME", "Incomplete or extra name packets");
  const reports = [header];
  let name = "";
  for (let part = 1; part <= count; part++) {
    const slots = Math.min(15, characterCount - (part - 1) * 15);
    const report = expectReply(request, inputs[part], slots, part);
    reports.push(report);
    for (let slot = 0; slot < slots; slot++) {
      const bytes = report.dataArea.slice(slot * 4, slot * 4 + 4);
      const zero = bytes.indexOf(0);
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(zero < 0 ? bytes : bytes.slice(0, zero)); }
      catch { return fail("NAME", "Malformed UTF-8 name slot"); }
      if (text.length !== 1 || text.charCodeAt(0) === 0 ||
          text.charCodeAt(0) >= 0xd800 && text.charCodeAt(0) <= 0xdfff) fail("NAME", "Unsupported name slot");
      name += text;
    }
  }
  return { name, characterCount, reports };
}
