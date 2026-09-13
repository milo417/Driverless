// Source map: docs/reverse-engineering/expansion-orbital-dms.md
export type OrbitalSource = "win-0.5.0" | "linux-0.6.2" | "mac-0.3.0";
export type OrbitalFamily = "dms" | "dms-v2";

export interface OrbitalEndpoint {
  source: OrbitalSource;
  key: string;
  generation: number;
  firmwareTag: string;
  vendorId: number;
  productId: number;
  usagePage: number;
  usage: number;
  reportId: number;
  reportBytes: number;
}

export interface OrbitalDefinition {
  family: OrbitalFamily;
  model: string;
  receiver: boolean;
  pairedProductId: number | null;
  maxRateIndex: number;
}

const rates = [125, 500, 1000, 2000, 4000, 8000] as const;
const sources: readonly string[] = ["win-0.5.0", "linux-0.6.2", "mac-0.3.0"];
const definitions: Readonly<Record<number, OrbitalDefinition>> = {
  0x0747: { family: "dms", model: "Pathfinder V1", receiver: false, pairedProductId: null, maxRateIndex: 2 },
  0x0746: { family: "dms", model: "Pathfinder V1", receiver: true, pairedProductId: 0x0747, maxRateIndex: 5 },
  0x080c: { family: "dms-v2", model: "Pathfinder V2 (Ghost)", receiver: false, pairedProductId: null, maxRateIndex: 5 },
  0x080b: { family: "dms-v2", model: "Pathfinder V2 (Ghost)", receiver: true, pairedProductId: 0x080c, maxRateIndex: 5 },
};

export function orbitalInteger(value: number, low: number, high: number, name: string): number {
  if (!Number.isInteger(value) || value < low || value > high) throw new Error(`Invalid ${name}`);
  return value;
}

export function describeOrbitalEndpoint(endpoint: OrbitalEndpoint): OrbitalDefinition {
  const definition = definitions[endpoint.productId];
  if (!sources.includes(endpoint.source) || endpoint.vendorId !== 0x1915 || !definition ||
      endpoint.usagePage !== 0xff0a || endpoint.usage !== 1 || endpoint.reportId !== 0 ||
      endpoint.reportBytes !== 64 || typeof endpoint.key !== "string" || !endpoint.key ||
      typeof endpoint.firmwareTag !== "string" || !endpoint.firmwareTag) {
    throw new Error("Unadmitted Orbital endpoint or source build");
  }
  orbitalInteger(endpoint.generation, 0, Number.MAX_SAFE_INTEGER, "connection generation");
  return { ...definition };
}

export function orbitalEndpointKey(endpoint: OrbitalEndpoint): string {
  describeOrbitalEndpoint(endpoint);
  return JSON.stringify([endpoint.source, endpoint.key, endpoint.generation, endpoint.firmwareTag,
    endpoint.vendorId, endpoint.productId, endpoint.usagePage, endpoint.usage,
    endpoint.reportId, endpoint.reportBytes]);
}

export function orbitalBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function orbitalSeal(bytes: Uint8Array, routed = false): Uint8Array {
  if (bytes.length !== 64) throw new Error("Orbital output requires 64 bytes");
  const result = bytes.slice();
  result[0] = (result[0] & 0x3f) | (routed ? 0x40 : 0);
  result[63] = (161 - result.subarray(0, 63).reduce((sum, byte) => sum + byte, 0)) & 0xff;
  return result;
}

export interface OrbitalRequest {
  reportId: 0;
  data: Uint8Array;
  read: boolean;
  buttonIndex?: number;
  label: string;
}

function request(endpoint: OrbitalEndpoint, group: number, length: number, command: number,
  payload: Uint8Array, label: string, read: boolean, local = false, segment = 0): OrbitalRequest {
  const definition = describeOrbitalEndpoint(endpoint);
  const bytes = new Uint8Array(64);
  bytes[0] = group;
  bytes[1] = segment;
  bytes[2] = length;
  bytes[3] = command;
  bytes.set(payload, 4);
  return { reportId: 0, data: orbitalSeal(bytes, definition.receiver && !local), read, label };
}

export type OrbitalReadTarget = "identity" | "power" | "base" | "system" | "button" | "receiver-light" | "mouse-light";

export function orbitalReadRequest(endpoint: OrbitalEndpoint, target: OrbitalReadTarget, index = 0): OrbitalRequest {
  const definition = describeOrbitalEndpoint(endpoint);
  switch (target) {
    case "identity": return request(endpoint, 1, 129, 1, new Uint8Array(), target, true, true);
    case "power": return request(endpoint, 1, 129, 1, new Uint8Array(), target, true);
    case "base": return request(endpoint, 4, 129, 1, new Uint8Array(), target, true);
    case "system":
      if (definition.family !== "dms-v2") throw new Error("V1 has no V2 system block");
      return request(endpoint, 4, 131, 3, new Uint8Array(), target, true);
    case "button": {
      orbitalInteger(index, 0, 5, "button index");
      return { ...request(endpoint, 3, 130, 3, Uint8Array.of(index), target, true), buttonIndex: index };
    }
    case "receiver-light":
      if (!definition.receiver) throw new Error("Receiver-only read");
      return request(endpoint, 0, 129, 7, new Uint8Array(), target, true, true);
    case "mouse-light":
      if (definition.family !== "dms-v2" || endpoint.source === "mac-0.3.0") {
        throw new Error("Mouse-light reads are outside this source scope");
      }
      orbitalInteger(index, 0, 1, "lighting segment");
      return request(endpoint, 5, 131, 1, new Uint8Array(), target, true, false, index);
    default: throw new Error("Unknown Orbital read target");
  }
}

export function orbitalSaveRequest(endpoint: OrbitalEndpoint): OrbitalRequest {
  return request(endpoint, 10, 129, 1, new Uint8Array(), "save configuration", false);
}

export function orbitalReplyMatches(query: OrbitalRequest, reportId: number, bytes: Uint8Array): boolean {
  return reportId === query.reportId && bytes.length === 64 &&
    bytes[0] === query.data[0] && bytes[1] === query.data[1] && bytes[3] === query.data[3] &&
    (query.buttonIndex === undefined || bytes[4] === query.buttonIndex) &&
    (!query.read || !orbitalBytesEqual(bytes, query.data));
}

export interface OrbitalRawState {
  identity: Uint8Array;
  power: Uint8Array;
  base: Uint8Array;
  system: Uint8Array | null;
  buttons: Uint8Array[];
  receiverLight: Uint8Array | null;
  mouseLight: Uint8Array[];
}

export function cloneOrbitalRaw(state: OrbitalRawState): OrbitalRawState {
  return {
    identity: state.identity.slice(), power: state.power.slice(), base: state.base.slice(),
    system: state.system?.slice() ?? null, buttons: state.buttons.map(bytes => bytes.slice()),
    receiverLight: state.receiverLight?.slice() ?? null, mouseLight: state.mouseLight.map(bytes => bytes.slice()),
  };
}

function full(bytes: Uint8Array): void {
  if (bytes.length !== 64) throw new Error("Incomplete Orbital response");
}

function u16(bytes: Uint8Array, offset: number): number { return bytes[offset] | bytes[offset + 1] << 8; }
function set16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 255;
  bytes[offset + 1] = value >>> 8;
}
function signed(value: number): number { return value < 128 ? value : value - 256; }
function countBits(value: number): number {
  let count = 0;
  for (; value; value >>>= 1) count += value & 1;
  return count;
}

export function orbitalPower(endpoint: OrbitalEndpoint, bytes: Uint8Array) {
  full(bytes);
  const v2 = describeOrbitalEndpoint(endpoint).family === "dms-v2";
  const state = bytes[v2 ? 10 : 5];
  const battery = bytes[v2 ? 11 : 6];
  const profile = orbitalInteger(bytes[v2 ? 12 : 7], 0, 4, "reported profile");
  return { profile, batteryPercent: battery <= 100 ? battery : null, rawState: state,
    state: v2 && state === 3 ? 0 : state };
}

export function orbitalPairedIdentity(endpoint: OrbitalEndpoint, bytes: Uint8Array): string | null {
  full(bytes);
  const definition = describeOrbitalEndpoint(endpoint);
  if (!definition.receiver || definition.family !== "dms-v2") return null;
  if (u16(bytes, 6) !== 0x1915 || u16(bytes, 8) !== definition.pairedProductId) {
    throw new Error("Receiver target identity mismatch");
  }
  return `${u16(bytes, 6)}:${u16(bytes, 8)}`;
}

export function orbitalSettings(endpoint: OrbitalEndpoint, raw: OrbitalRawState) {
  const v2 = describeOrbitalEndpoint(endpoint).family === "dms-v2";
  full(raw.base);
  if (v2 && !raw.system) throw new Error("Missing V2 system state");
  if (raw.system) full(raw.system);
  const base = raw.base;
  const system = raw.system;
  const mask = base[v2 ? 14 : 6] & 31;
  const currentDpi = orbitalInteger(base[v2 ? 13 : 7], 0, 4, "active DPI stage");
  if (!mask || !(mask & (1 << currentDpi))) throw new Error("Unsupported DPI stage mask");
  const dpi = Array.from({ length: 5 }, (_, index) => {
    const offset = (v2 ? 15 : 8) + index * 4;
    return [u16(base, offset), u16(base, offset + 2)] as const;
  });
  for (let index = 0; index < 5; index++) {
    if (mask & (1 << index)) {
      orbitalInteger(dpi[index][0], 50, 30000, "reported X DPI");
      orbitalInteger(dpi[index][1], 50, 30000, "reported Y DPI");
    }
  }
  const rateCode = v2 ? system![8] : base[5];
  const rateIndex = rateCode > 1 ? rateCode - 1 : 0;
  const flag = (offset: number, bit: number) => v2 ? base[offset] : (base[4] >>> bit) & 1;
  return {
    dpi, currentDpi, enabledMask: mask, enabledStages: countBits(mask), rateCode,
    pollingHz: rates[rateIndex] ?? null,
    lod: base[v2 ? 11 : 43], angle: signed(base[v2 ? 12 : 44]),
    angleSnapping: flag(4, 0), highPerformance: flag(8, 1), rippleEnable: flag(5, 4),
    motionSync: flag(6, 5), overclockMode: flag(7, 6),
    wheelReverse: v2 ? system![14] : (base[4] >>> 7) & 1,
    sleep: v2 ? u16(system!, 4) : u16(base, 52),
    bleSleep: v2 ? u16(system!, 6) : null,
    debounce: v2 ? system![9] : base[54], quickResponse: v2 ? system![10] : null,
    dpiColors: v2 ? Array.from({ length: 5 }, (_, index) => Array.from(base.slice(43 + 3 * index, 46 + 3 * index))) : null,
  };
}

export function orbitalButtonValue(bytes: Uint8Array): number {
  full(bytes);
  return ((bytes[5] << 24) | (bytes[6] << 16) | (bytes[7] << 8) | bytes[8]) >>> 0;
}

const actions = {
  left: 0x0100f000, right: 0x0100f100, middle: 0x0100f200, back: 0x0100f300,
  forward: 0x0100f400, double: 0x0100f900, "dpi-cycle": 0x07000300,
  "dpi-up": 0x07000100, "dpi-down": 0x07000200, "volume-up": 0x0300e900,
  "volume-down": 0x0300ea00, mute: 0x0300e200, "play-pause": 0x0300cd00, disabled: 0,
} as const;
export type OrbitalButtonAction = keyof typeof actions;

export function orbitalActionValue(action: OrbitalButtonAction): number {
  if (!Object.hasOwn(actions, action)) throw new Error("Unsupported button action");
  return actions[action];
}

export interface OrbitalSettingsPatch {
  dpi?: { stage: number; x?: number; y?: number }[];
  currentDpi?: number;
  enabledStages?: number;
  pollingHz?: number;
  lod?: number;
  angle?: number;
  sleep?: number;
  debounce?: number;
  angleSnapping?: boolean;
  highPerformance?: boolean;
  rippleEnable?: boolean;
  motionSync?: boolean;
  overclockMode?: boolean;
  wheelReverse?: boolean;
  quickResponse?: boolean;
}

export interface OrbitalChanges {
  settings?: OrbitalSettingsPatch;
  buttons?: { index: number; action: OrbitalButtonAction }[];
  receiverBrightness?: number;
}

export interface OrbitalWriteStep {
  request: OrbitalRequest;
  save: boolean;
  expected: OrbitalRawState;
}

function keysOnly(value: object, keys: readonly string[]): void {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) throw new Error("Unknown change field");
}

function payloadEqual(a: Uint8Array, b: Uint8Array): boolean {
  return orbitalBytesEqual(a.subarray(4, 63), b.subarray(4, 63));
}

export function orbitalStateEqual(endpoint: OrbitalEndpoint, a: OrbitalRawState, b: OrbitalRawState): boolean {
  const group = (state: OrbitalRawState) => [state.base, ...(state.system ? [state.system] : []),
    ...state.buttons, ...(state.receiverLight ? [state.receiverLight] : []), ...state.mouseLight];
  const left = group(a), right = group(b);
  return orbitalPower(endpoint, a.power).profile === orbitalPower(endpoint, b.power).profile &&
    orbitalPairedIdentity(endpoint, a.identity) === orbitalPairedIdentity(endpoint, b.identity) &&
    left.length === right.length && left.every((bytes, index) => payloadEqual(bytes, right[index]));
}

export function planOrbitalChanges(endpoint: OrbitalEndpoint, baseline: OrbitalRawState,
  changes: OrbitalChanges): OrbitalWriteStep[] {
  const definition = describeOrbitalEndpoint(endpoint);
  if (definition.receiver && definition.family === "dms") {
    throw new Error("V1 receiver target identity is unproven; writes are disabled");
  }
  keysOnly(changes, ["settings", "buttons", "receiverBrightness"]);
  const patch = changes.settings ?? {};
  const flagFields = ["angleSnapping", "highPerformance", "rippleEnable", "motionSync",
    "overclockMode", "wheelReverse", "quickResponse"] as const;
  keysOnly(patch, ["dpi", "currentDpi", "enabledStages", "pollingHz", "lod", "angle", "sleep", "debounce", ...flagFields]);
  const v2 = definition.family === "dms-v2";
  orbitalSettings(endpoint, baseline);
  if (baseline.buttons.length !== 6) throw new Error("Complete button state is required");
  baseline.buttons.forEach(full);
  const desired = cloneOrbitalRaw(baseline);
  const base = desired.base;
  const system = desired.system;
  if (patch.enabledStages !== undefined) {
    if (endpoint.source === "mac-0.3.0") throw new Error("Mac 0.3.0 has no variable stage-count writer");
    const count = orbitalInteger(patch.enabledStages, 1, 5, "DPI stage count");
    const offset = v2 ? 14 : 6;
    base[offset] = (base[offset] & 0xe0) | ((1 << count) - 1);
  }
  if (patch.currentDpi !== undefined) base[v2 ? 13 : 7] = orbitalInteger(patch.currentDpi, 0, 4, "active DPI stage");
  if (patch.dpi !== undefined) {
    if (!Array.isArray(patch.dpi) || patch.dpi.length > 5) throw new Error("Invalid DPI changes");
    const seen = new Set<number>();
    for (const value of patch.dpi) {
      keysOnly(value, ["stage", "x", "y"]);
      const stage = orbitalInteger(value.stage, 0, 4, "DPI stage");
      if (seen.has(stage) || (value.x === undefined && value.y === undefined)) throw new Error("Duplicate or empty DPI change");
      seen.add(stage);
      const offset = (v2 ? 15 : 8) + stage * 4;
      if (value.x !== undefined) set16(base, offset, orbitalInteger(value.x, 50, 30000, "X DPI"));
      if (value.y !== undefined) set16(base, offset + 2, orbitalInteger(value.y, 50, 30000, "Y DPI"));
    }
  }
  if (patch.pollingHz !== undefined) {
    const index = rates.indexOf(patch.pollingHz as typeof rates[number]);
    if (index < 0 || index > definition.maxRateIndex) throw new Error("Unsupported polling rate for this endpoint");
    (v2 ? system! : base)[v2 ? 8 : 5] = index > 0 ? index + 1 : 0;
  }
  if (patch.lod !== undefined) base[v2 ? 11 : 43] = orbitalInteger(patch.lod, 0, 2, "LOD");
  if (patch.angle !== undefined) base[v2 ? 12 : 44] = orbitalInteger(patch.angle, -30, 30, "angle") & 255;
  const flagMap = { angleSnapping: [4, 0], highPerformance: [8, 1], rippleEnable: [5, 4],
    motionSync: [6, 5], overclockMode: [7, 6], wheelReverse: [14, 7], quickResponse: [10, -1] } as const;
  for (const key of flagFields) {
    const value = patch[key];
    if (value === undefined) continue;
    if (typeof value !== "boolean") throw new Error(`Invalid ${key}`);
    if (!v2 && key === "quickResponse") throw new Error("V1 has no quick-response field");
    const [offset, bit] = flagMap[key];
    if (v2) (key === "wheelReverse" || key === "quickResponse" ? system! : base)[offset] = Number(value);
    else base[4] = (base[4] & ~(1 << bit)) | (Number(value) << bit);
  }
  if (patch.sleep !== undefined) set16(v2 ? system! : base, v2 ? 4 : 52, orbitalInteger(patch.sleep, 0, 65535, "sleep"));
  if (patch.debounce !== undefined) (v2 ? system! : base)[v2 ? 9 : 54] = orbitalInteger(patch.debounce, 0, 30, "debounce");
  orbitalSettings(endpoint, desired);

  const steps: OrbitalWriteStep[] = [];
  const current = cloneOrbitalRaw(baseline);
  const add = (query: OrbitalRequest, save = true) => steps.push({ request: query, save, expected: cloneOrbitalRaw(current) });
  if (v2) {
    if (!payloadEqual(current.base, base)) {
      current.base = base.slice();
      add(request(endpoint, 4, 188, 2, base.slice(4, 63), "write V2 sensor", false));
    }
    if (!payloadEqual(current.system!, system!)) {
      current.system = system!.slice();
      add(request(endpoint, 4, 144, 4, system!.slice(4, 20), "write V2 system", false));
    }
  } else {
    const dpiChanged = !orbitalBytesEqual(current.base.slice(6, 28), base.slice(6, 28));
    if (dpiChanged) {
      current.base.set(base.slice(6, 28), 6);
      add(request(endpoint, 4, 181, 2, current.base.slice(4, 63), "write V1 DPI", false));
    }
    if (current.base[5] !== base[5]) {
      current.base[5] = base[5];
      add(request(endpoint, 4, 132, 4, Uint8Array.of(base[5]), "write V1 rate", false));
    }
    if ([4, 43, 44].some(offset => current.base[offset] !== base[offset])) {
      for (const offset of [4, 43, 44]) current.base[offset] = base[offset];
      add(request(endpoint, 4, 132, 10, Uint8Array.of(base[4], base[43], base[44]), "write V1 sensor flags", false));
    }
    if (!orbitalBytesEqual(current.base.slice(50, 55), base.slice(50, 55))) {
      current.base.set(base.slice(50, 55), 50);
      add(request(endpoint, 4, 134, 14, base.slice(50, 55), "write V1 sleep and debounce", false));
    }
  }

  if (changes.buttons !== undefined) {
    if (!Array.isArray(changes.buttons) || changes.buttons.length > 6) throw new Error("Invalid button changes");
    const seen = new Set<number>();
    const mappings = changes.buttons.map(mapping => {
      keysOnly(mapping, ["index", "action"]);
      orbitalInteger(mapping.index, 0, 5, "button index");
      if (seen.has(mapping.index)) throw new Error("Duplicate button change");
      seen.add(mapping.index);
      return { index: mapping.index, value: orbitalActionValue(mapping.action) };
    });
    const final = baseline.buttons.map(orbitalButtonValue);
    for (const mapping of mappings) final[mapping.index] = mapping.value;
    if (!final.includes(actions.left)) throw new Error("At least one primary click must remain");
    mappings.sort((a, b) => Number(b.value === actions.left) - Number(a.value === actions.left));
    for (const mapping of mappings) {
      const { index, value } = mapping;
      if (orbitalButtonValue(current.buttons[index]) === value) continue;
      const encoded = Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value);
      const payload = value === 0 ? Uint8Array.of(index) : Uint8Array.of(index, ...encoded);
      current.buttons[index].set(encoded, 5);
      add(request(endpoint, 3, value === 0 ? 129 : 133, 4, payload, `write button ${index}`, false));
    }
  }
  if (changes.receiverBrightness !== undefined) {
    if (!definition.receiver || !current.receiverLight) throw new Error("Receiver state is required");
    full(current.receiverLight);
    if (current.receiverLight[4] !== 0) throw new Error("Unknown receiver-light type must remain untouched");
    const brightness = orbitalInteger(changes.receiverBrightness, 0, 255, "receiver brightness");
    if (current.receiverLight[5] !== brightness) {
      current.receiverLight[5] = brightness;
      add(request(endpoint, 0, 131, 6, Uint8Array.of(0, brightness), "write receiver brightness", false, true), false);
    }
  }
  return steps;
}
