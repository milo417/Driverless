import {
  AKITSU_POLLING_HZ, ArbiterStudioR01Error, akitsuModel, boundedInteger,
  checkedAkitsuContext, declaredAkitsuCandidate,
} from "./arbiterstudio-r01-models.ts";
import type { AkitsuContext } from "./arbiterstudio-r01-models.ts";

export const AKITSU_FEATURE_REPORT_ID = 0;
export const AKITSU_REQUEST_BYTES = 64;
export const AKITSU_R01_QUALIFICATION = "offline-source-derived-unregistered";

export type AkitsuFrame = Uint8Array | DataView;
export interface AkitsuReplyLayout {
  readonly hidIndex: 0 | 1;
  readonly byteLength: 64 | 65;
}

export type AkitsuScalar = "pollingHz" | "debounceMs" | "sleepMinutes" | "lodMm"
  | "angleSnap" | "motionSync" | "rippleControl" | "tracking20k";
export type AkitsuScalarValue = number | boolean | null;

const SCALARS = Object.freeze({
  pollingHz: { group: 1, opcode: 0, length: 2 },
  debounceMs: { group: 0, opcode: 8, length: 2 },
  sleepMinutes: { group: 0, opcode: 7, length: 3 },
  lodMm: { group: 1, opcode: 8, length: 2 },
  angleSnap: { group: 1, opcode: 4, length: 2 },
  motionSync: { group: 1, opcode: 9, length: 2 },
  rippleControl: { group: 1, opcode: 10, length: 2 },
  tracking20k: { group: 1, opcode: 19, length: 2 },
});

const RATE_CODES = new Map([[500, 2], [1000, 1], [2000, 32], [4000, 64], [8000, 128]]);

function copyFrame(input: AkitsuFrame): Uint8Array {
  if (!(input instanceof Uint8Array) && !(input instanceof DataView)) {
    throw new ArbiterStudioR01Error("FRAME", "Expected a byte view");
  }
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice();
}

export function checkedAkitsuReplyLayout(layout: AkitsuReplyLayout): Readonly<AkitsuReplyLayout> {
  if (!layout || (layout.hidIndex !== 0 && layout.hidIndex !== 1)
    || (layout.byteLength !== 64 && layout.byteLength !== 65)) {
    throw new ArbiterStudioR01Error("FRAME", "Explicit offline framing hypothesis required");
  }
  return Object.freeze({ hidIndex: layout.hidIndex, byteLength: layout.byteLength });
}

// Framing is caller-supplied; no live transport framing is inferred.
function replyFrame(input: AkitsuFrame, layout: AkitsuReplyLayout): Uint8Array {
  checkedAkitsuReplyLayout(layout);
  const raw = copyFrame(input);
  if (raw.length !== layout.byteLength) {
    throw new ArbiterStudioR01Error("LENGTH", "Reply does not match the declared frame length", raw);
  }
  const status = raw[1 - layout.hidIndex];
  if (status === 2) {
    throw new ArbiterStudioR01Error("AMBIGUOUS_STATUS", "Status 2 has no proven success meaning", raw);
  }
  if (status !== 0xa1) {
    throw new ArbiterStudioR01Error("STATUS", `Unaccepted status ${status}`, raw);
  }
  return raw;
}

function packet(device: number, length: number, group: number, opcode: number): Uint8Array {
  const bytes = new Uint8Array(AKITSU_REQUEST_BYTES);
  bytes[2] = device;
  bytes[3] = length;
  bytes[4] = group;
  bytes[5] = opcode;
  return bytes;
}

function be16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] * 256 + bytes[offset + 1];
}

function put16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value >>> 8;
  bytes[offset + 1] = value & 255;
}

function scalarSpec(context: AkitsuContext, field: AkitsuScalar) {
  checkedAkitsuContext(context);
  if (!Object.hasOwn(SCALARS, field)) throw new ArbiterStudioR01Error("ENUM", "Unknown scalar field");
  if (field === "tracking20k" && !akitsuModel(context.model).tracking20k) {
    throw new ArbiterStudioR01Error("UNSUPPORTED", "20K FPS is not declared for this model");
  }
  return SCALARS[field];
}

export function encodeAkitsuScalarRead(context: AkitsuContext, field: AkitsuScalar): Uint8Array {
  const spec = scalarSpec(context, field);
  const bytes = packet(2, spec.length, spec.group, spec.opcode | 128);
  bytes[6] = context.protocol === "new" ? context.profile : 0;
  return bytes;
}

function scalarWireValue(context: AkitsuContext, field: AkitsuScalar, value: AkitsuScalarValue): number {
  switch (field) {
    case "pollingHz": {
      if (typeof value !== "number" || !AKITSU_POLLING_HZ[context.connection].includes(value)) {
        throw new ArbiterStudioR01Error("ENUM", "Polling rate is outside the connection declaration");
      }
      return RATE_CODES.get(value)!;
    }
    case "debounceMs":
      if (typeof value !== "number") throw new ArbiterStudioR01Error("ENUM", "Debounce must be numeric");
      return boundedInteger(value, 0, 15, "debounce milliseconds");
    case "sleepMinutes":
      if (value === null) return 65535;
      if (typeof value !== "number") throw new ArbiterStudioR01Error("ENUM", "Sleep must be minutes or null");
      return boundedInteger(value, 1, 30, "sleep minutes") * 60;
    case "lodMm":
      if (typeof value !== "number" || !akitsuModel(context.model).lod.includes(value)) {
        throw new ArbiterStudioR01Error("ENUM", "LOD is outside the model declaration");
      }
      return value >= 1 ? value : Math.round(value * 10) | 128;
    default:
      if (typeof value !== "boolean") throw new ArbiterStudioR01Error("ENUM", "Switch value must be boolean");
      if (field === "motionSync" && value && context.model === "TD006") {
        if (context.observedPollingHz === undefined) {
          throw new ArbiterStudioR01Error("BASELINE", "TD006 Motion Sync requires an observed polling rate");
        }
        if (context.observedPollingHz === 8000) {
          throw new ArbiterStudioR01Error("UNSUPPORTED", "TD006 UI disables Motion Sync at 8000 Hz");
        }
      }
      return value ? 1 : 0;
  }
}

export function encodeAkitsuScalarWrite(context: AkitsuContext, field: AkitsuScalar, value: AkitsuScalarValue): Uint8Array {
  const spec = scalarSpec(context, field);
  const wire = scalarWireValue(context, field, value);
  const bytes = packet(2, spec.length, spec.group, spec.opcode);
  const offset = context.protocol === "new" ? 7 : 6;
  if (context.protocol === "new") bytes[6] = context.profile;
  if (field === "sleepMinutes") put16(bytes, offset, wire);
  else bytes[offset] = wire;
  // The legacy LOD branch writes both positions in the supplied source.
  if (context.protocol === "legacy" && field === "lodMm") bytes[7] = wire;
  return bytes;
}

export interface AkitsuScalarReply {
  readonly field: AkitsuScalar;
  readonly known: boolean;
  readonly value: AkitsuScalarValue | undefined;
  readonly wireValue: number;
  readonly raw: Uint8Array;
  readonly correlation: "not-proven";
}

export function decodeAkitsuScalarReply(context: AkitsuContext, field: AkitsuScalar,
  input: AkitsuFrame, layout: AkitsuReplyLayout): AkitsuScalarReply {
  scalarSpec(context, field);
  const raw = replyFrame(input, layout);
  const offset = (context.protocol === "new" ? 8 : 7) - layout.hidIndex;
  const wireValue = field === "sleepMinutes" ? be16(raw, offset) : raw[offset];
  let value: AkitsuScalarValue | undefined;
  switch (field) {
    case "pollingHz": {
      const code = wireValue === 16 ? 1 : wireValue;
      const rate = [...RATE_CODES].find(([, encoded]) => encoded === code)?.[0];
      if (rate !== undefined && AKITSU_POLLING_HZ[context.connection].includes(rate)) value = rate;
      break;
    }
    case "debounceMs": if (wireValue <= 15) value = wireValue; break;
    case "sleepMinutes":
      if ([0, 65280, 65535].includes(wireValue)) value = null;
      else if (wireValue >= 60 && wireValue <= 1800 && wireValue % 60 === 0) value = wireValue / 60;
      break;
    case "lodMm": {
      const lod = wireValue < 128 ? wireValue : (wireValue - 128) / 10;
      if (akitsuModel(context.model).lod.includes(lod)) value = lod;
      break;
    }
    default: if (wireValue === 0 || wireValue === 1) value = wireValue === 1;
  }
  return { field, known: value !== undefined, value, wireValue, raw, correlation: "not-proven" };
}

export function encodeAkitsuDpiRead(context: AkitsuContext): Uint8Array {
  checkedAkitsuContext(context);
  const bytes = packet(2, 10, 1, 0x81);
  bytes[6] = context.profile;
  bytes[7] = 6;
  return bytes;
}

export interface AkitsuDpiReply {
  readonly count: number;
  readonly stages: readonly { readonly x: number; readonly y: number }[];
  readonly sixSlotImage: Uint8Array;
  readonly raw: Uint8Array;
  readonly warnings: readonly string[];
}

export function decodeAkitsuDpiReply(context: AkitsuContext, input: AkitsuFrame,
  layout: AkitsuReplyLayout): AkitsuDpiReply {
  checkedAkitsuContext(context);
  const raw = replyFrame(input, layout);
  if (raw[6 - layout.hidIndex] !== 0x81) {
    throw new ArbiterStudioR01Error("OPCODE", "DPI reply opcode must be 0x81", raw);
  }
  const count = raw[8 - layout.hidIndex];
  if (count < 1 || count > 6) throw new ArbiterStudioR01Error("RANGE", "Invalid source DPI slot count", raw);
  const start = 9 - layout.hidIndex;
  const sixSlotImage = raw.slice(start, start + 24);
  const stages = Array.from({ length: count }, (_, i) => ({ x: be16(sixSlotImage, i * 4), y: be16(sixSlotImage, i * 4 + 2) }));
  const model = akitsuModel(context.model);
  const warnings: string[] = [];
  if (count > model.maxStages) warnings.push("Count exceeds the model's five-stage declaration; writes are unavailable");
  for (const [i, stage] of stages.entries()) {
    if (stage.x !== stage.y) warnings.push(`Stage ${i + 1} has distinct stored axes; independent XY is not enabled`);
    if ([stage.x, stage.y].some(dpi => dpi < 50 || dpi > model.dpiMax || dpi % 50 !== 0)) {
      warnings.push(`Stage ${i + 1} contains values outside the declared UI range or step`);
    }
  }
  return { count, stages, sixSlotImage, raw, warnings };
}

export function makeAkitsuDpiWriteTemplate(context: AkitsuContext, input: AkitsuFrame, layout: AkitsuReplyLayout) {
  const decoded = decodeAkitsuDpiReply(context, input, layout);
  boundedInteger(decoded.count, 1, akitsuModel(context.model).maxStages, "DPI count");
  const bytes = packet(2, 26, 1, 1);
  bytes[6] = context.profile;
  bytes[7] = decoded.count;
  bytes.set(decoded.sixSlotImage, 8);
  return { bytes, sourceReply: decoded.raw, unmappedReplyFields: "retained-in-sourceReply-only" as const };
}

export function patchAkitsuDpiWriteTemplate(context: AkitsuContext, template: AkitsuFrame,
  stage: number, dpi: number): Uint8Array {
  checkedAkitsuContext(context);
  const bytes = copyFrame(template);
  if (bytes.length !== 64) throw new ArbiterStudioR01Error("LENGTH", "DPI template must be 64 bytes", bytes);
  if (bytes[2] !== 2 || bytes[3] !== 26 || bytes[4] !== 1 || bytes[5] !== 1 || bytes[6] !== context.profile) {
    throw new ArbiterStudioR01Error("FRAME", "Not a matching DPI write template", bytes);
  }
  const model = akitsuModel(context.model);
  boundedInteger(bytes[7], 1, model.maxStages, "DPI count");
  boundedInteger(stage, 1, bytes[7], "DPI stage");
  boundedInteger(dpi, 50, model.dpiMax, "DPI");
  if (dpi % 50 !== 0) throw new ArbiterStudioR01Error("RANGE", "DPI must follow the 50-unit UI step");
  const offset = 8 + (stage - 1) * 4;
  put16(bytes, offset, dpi);
  put16(bytes, offset + 2, dpi);
  return bytes;
}

export function encodeAkitsuActiveStageRead(context: AkitsuContext): Uint8Array {
  checkedAkitsuContext(context);
  const bytes = packet(2, 2, 1, 0x82);
  bytes[6] = context.profile;
  return bytes;
}

export function encodeAkitsuActiveStageWrite(context: AkitsuContext, stage: number, observedCount: number): Uint8Array {
  const bytes = encodeAkitsuActiveStageRead(context);
  boundedInteger(observedCount, 1, akitsuModel(context.model).maxStages, "observed stage count");
  bytes[5] = 2;
  bytes[7] = boundedInteger(stage, 1, observedCount, "active stage");
  return bytes;
}

export function decodeAkitsuActiveStageReply(context: AkitsuContext, input: AkitsuFrame, layout: AkitsuReplyLayout) {
  checkedAkitsuContext(context);
  const raw = replyFrame(input, layout);
  const stage = raw[8 - layout.hidIndex];
  return { stage, known: stage >= 1 && stage <= akitsuModel(context.model).maxStages, raw };
}

export function encodeAkitsuDpiColorsRead(context: AkitsuContext): Uint8Array {
  checkedAkitsuContext(context);
  const bytes = packet(2, 19, 2, 0x81);
  bytes[6] = context.profile;
  return bytes;
}

export function decodeAkitsuDpiColorsReply(context: AkitsuContext, input: AkitsuFrame, layout: AkitsuReplyLayout) {
  checkedAkitsuContext(context);
  const raw = replyFrame(input, layout);
  const start = 8 - layout.hidIndex;
  const colors = Array.from({ length: 6 }, (_, i) => raw.slice(start + i * 3, start + i * 3 + 3));
  return { colors, raw, hardwareLightingSupport: "unproven" as const };
}

export function encodeAkitsuProfileRead(): Uint8Array { return packet(2, 1, 0, 0x85); }

export function decodeAkitsuProfileReply(input: AkitsuFrame, layout: AkitsuReplyLayout) {
  const raw = replyFrame(input, layout);
  const profile = raw[7 - layout.hidIndex];
  return { profile, known: profile >= 1 && profile <= 3, raw };
}

export function encodeAkitsuIdentityRead(): Uint8Array {
  const bytes = packet(1, 6, 0, 0x8b);
  bytes[6] = 2;
  return bytes;
}

export function decodeAkitsuIdentityReply(input: AkitsuFrame, layout: AkitsuReplyLayout) {
  const raw = replyFrame(input, layout);
  const vid = be16(raw, 9 - layout.hidIndex);
  const pid = be16(raw, 11 - layout.hidIndex);
  return { vid, pid, candidate: declaredAkitsuCandidate(vid, pid), raw, deviceAdmission: false as const };
}

function physicalButton(context: AkitsuContext, button: number): number {
  checkedAkitsuContext(context);
  if (!akitsuModel(context.model).physicalButtons.includes(button)) {
    throw new ArbiterStudioR01Error("ENUM", "Physical button is not declared by the selected model UI");
  }
  return button;
}

export type AkitsuButtonAction = { readonly kind: "disabled" }
  | { readonly kind: "mouse"; readonly code: number }
  | { readonly kind: "doubleClick" }
  | { readonly kind: "cycle"; readonly feature: "profile" | "polling" | "lod" };

function buttonAction(action: AkitsuButtonAction): { type: number; payload: number[] } {
  switch (action.kind) {
    case "disabled": return { type: 0, payload: [] };
    case "mouse":
      if (![1, 2, 3, 4, 5, 16, 17].includes(action.code)) {
        throw new ArbiterStudioR01Error("ENUM", "Unknown mouse action code");
      }
      return { type: 1, payload: [action.code] };
    case "doubleClick": return { type: 2, payload: [1, 1, 2, 0, 100] };
    case "cycle": {
      const type = action.feature === "profile" ? 8 : action.feature === "polling" ? 13 : action.feature === "lod" ? 14 : undefined;
      if (type === undefined) throw new ArbiterStudioR01Error("ENUM", "Unknown cycle feature");
      return { type, payload: [3] };
    }
    default: throw new ArbiterStudioR01Error("UNSUPPORTED", "Action is outside the ordinary button subset");
  }
}

export function encodeAkitsuButtonRead(context: AkitsuContext, button: number): Uint8Array {
  physicalButton(context, button);
  const bytes = packet(2, 15, 3, 0x80);
  bytes[6] = context.profile;
  bytes[7] = button;
  bytes[9] = 255;
  bytes[10] = 10;
  return bytes;
}

export function decodeAkitsuButtonReply(context: AkitsuContext, button: number, input: AkitsuFrame, layout: AkitsuReplyLayout) {
  physicalButton(context, button);
  const raw = replyFrame(input, layout);
  const type = raw[10 - layout.hidIndex];
  const declaredPayloadLength = raw[11 - layout.hidIndex];
  const start = 12 - layout.hidIndex;
  if (start + declaredPayloadLength > raw.length) {
    throw new ArbiterStudioR01Error("LENGTH", "Button payload exceeds the reply view", raw);
  }
  const payload = raw.slice(start, start + declaredPayloadLength);
  let action: AkitsuButtonAction | undefined;
  if (type === 0 && declaredPayloadLength === 0) action = { kind: "disabled" };
  if (type === 1 && declaredPayloadLength === 1 && [1, 2, 3, 4, 5, 16, 17].includes(payload[0])) action = { kind: "mouse", code: payload[0] };
  if (type === 2 && declaredPayloadLength === 5 && [1, 1, 2, 0, 100].every((n, i) => payload[i] === n)) action = { kind: "doubleClick" };
  if ([8, 13, 14].includes(type) && declaredPayloadLength === 1 && payload[0] === 3) {
    action = { kind: "cycle", feature: type === 8 ? "profile" : type === 13 ? "polling" : "lod" };
  }
  return { button, type, declaredPayloadLength, payload, action, raw,
    payloadLengthBasis: "request-layout-derived-not-hardware-verified" as const };
}

export interface AkitsuButtonBaseline {
  readonly button: number;
  readonly frame: AkitsuFrame;
  readonly layout: AkitsuReplyLayout;
}

// Baselines describe offline input only. They cannot qualify a device.
export function encodeAkitsuButtonWrite(context: AkitsuContext, button: number, action: AkitsuButtonAction,
  baseline: readonly AkitsuButtonBaseline[]): Uint8Array {
  physicalButton(context, button);
  const encoded = buttonAction(action);
  const required = akitsuModel(context.model).physicalButtons;
  if (!Array.isArray(baseline) || baseline.length !== required.length) {
    throw new ArbiterStudioR01Error("BASELINE", "All declared physical buttons must have an offline baseline");
  }
  const seen = new Set<number>();
  let leftCount = 0;
  for (const entry of baseline) {
    if (seen.has(entry.button)) throw new ArbiterStudioR01Error("BASELINE", "Duplicate button baseline");
    seen.add(entry.button);
    const decoded = decodeAkitsuButtonReply(context, entry.button, entry.frame, entry.layout);
    const next = entry.button === button ? action : decoded.action;
    if (next?.kind === "mouse" && next.code === 1) leftCount++;
  }
  if (required.some(id => !seen.has(id))) throw new ArbiterStudioR01Error("BASELINE", "Incomplete button baseline");
  if (leftCount === 0) throw new ArbiterStudioR01Error("LEFT_BUTTON", "At least one known single left-click assignment is required");
  const bytes = packet(2, 5 + encoded.payload.length, 3, 0);
  bytes[6] = context.profile;
  bytes[7] = button;
  bytes[9] = encoded.type;
  bytes[10] = encoded.payload.length;
  bytes.set(encoded.payload, 11);
  return bytes;
}
