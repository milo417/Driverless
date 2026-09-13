// Static source map: docs/reverse-engineering/expansion-microsoft-intellimouse.md
export type MicrosoftModel = "classic-intellimouse" | "pro-intellimouse";
export interface MicrosoftEndpoint {
  model: MicrosoftModel;
  source: "mkc-14.41.137.0-x64";
  vendorId: number;
  productId: number;
  modelId: number;
  connection: "usb-wired";
  key: string;
  generation: number;
  firmwareTag: string;
  configurationKey: string;
}

const models = {
  "classic-intellimouse": { productId: 0x0823, modelId: 5043, outputBytes: 32, inputBytes: 32,
    minimumDpi: 400, maximumDpi: 3200, valueOffset: 5, selector: true },
  "pro-intellimouse": { productId: 0x082a, modelId: 5046, outputBytes: 73, inputBytes: 41,
    minimumDpi: 200, maximumDpi: 16000, valueOffset: 4, selector: false },
} as const;

export function microsoftInteger(value: number, low: number, high: number, label: string): number {
  if (!Number.isInteger(value) || value < low || value > high) throw new Error(`Invalid Microsoft ${label}`);
  return value;
}

export function describeMicrosoftEndpoint(endpoint: MicrosoftEndpoint) {
  if (!Object.hasOwn(models, endpoint.model)) throw new Error("Unknown Microsoft model");
  const model = models[endpoint.model];
  if (endpoint.source !== "mkc-14.41.137.0-x64" || endpoint.vendorId !== 0x045e ||
      endpoint.productId !== model.productId || endpoint.modelId !== model.modelId ||
      endpoint.connection !== "usb-wired" ||
      [endpoint.key, endpoint.firmwareTag, endpoint.configurationKey].some(value => typeof value !== "string" || !value)) {
    throw new Error("Unadmitted Microsoft identity or source build");
  }
  microsoftInteger(endpoint.generation, 0, Number.MAX_SAFE_INTEGER, "connection generation");
  return { ...model };
}

export function microsoftIdentityKey(endpoint: MicrosoftEndpoint): string {
  describeMicrosoftEndpoint(endpoint);
  return JSON.stringify([endpoint.model, endpoint.source, endpoint.vendorId, endpoint.productId,
    endpoint.modelId, endpoint.connection, endpoint.key, endpoint.generation,
    endpoint.firmwareTag, endpoint.configurationKey]);
}

export type MicrosoftField = "activeDpi" | "dpiStages" | "shiftDpi" | "tailLight" |
  "angleSnapping" | "reportRate" | "lod";
const reads: Record<MicrosoftField, number> = {
  activeDpi: 0x97, dpiStages: 0x87, shiftDpi: 0x99, tailLight: 0xb3,
  angleSnapping: 0xb1, reportRate: 0x84, lod: 0xb6,
};

export function microsoftFields(endpoint: MicrosoftEndpoint): MicrosoftField[] {
  describeMicrosoftEndpoint(endpoint);
  return endpoint.model === "classic-intellimouse" ? ["activeDpi", "dpiStages"] :
    ["activeDpi", "dpiStages", "shiftDpi", "tailLight", "angleSnapping", "reportRate", "lod"];
}

export interface MicrosoftRequest {
  featureReportId: 0x24;
  featureData: Uint8Array;
  inputReportId: 0x27;
  inputDataBytes: number;
  opcode: number;
  field: MicrosoftField;
  kind: "read" | "write";
}

function request(endpoint: MicrosoftEndpoint, field: MicrosoftField, opcode: number,
  payload: Uint8Array, kind: "read" | "write"): MicrosoftRequest {
  const model = describeMicrosoftEndpoint(endpoint);
  const data = new Uint8Array(model.outputBytes - 1);
  data[0] = opcode;
  data[1] = payload.length;
  data.set(payload, 2);
  return { featureReportId: 0x24, featureData: data, inputReportId: 0x27,
    inputDataBytes: model.inputBytes - 1, opcode, field, kind };
}

export function microsoftReadRequest(endpoint: MicrosoftEndpoint, field: MicrosoftField): MicrosoftRequest {
  if (!microsoftFields(endpoint).includes(field)) throw new Error("Microsoft field is outside this model scope");
  const payload = describeMicrosoftEndpoint(endpoint).selector ? Uint8Array.of(0) : new Uint8Array();
  return request(endpoint, field, reads[field], payload, "read");
}

export function microsoftDecodeReply(query: MicrosoftRequest, reportId: number, data: Uint8Array): Uint8Array {
  if (reportId !== query.inputReportId || data.length !== query.inputDataBytes) {
    throw new Error("Microsoft input report identity or length mismatch");
  }
  if (data[0] !== query.opcode) throw new Error("Microsoft response opcode mismatch");
  if (data[1] !== 0) throw new Error(`Microsoft device status ${data[1]}`);
  return Uint8Array.of(reportId, ...data);
}

export type MicrosoftRawState = Partial<Record<MicrosoftField, Uint8Array>>;

export function cloneMicrosoftRaw(state: MicrosoftRawState): MicrosoftRawState {
  return Object.fromEntries(Object.entries(state).map(([key, bytes]) => [key, bytes!.slice()]));
}

export function microsoftBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

export function microsoftRawEqual(endpoint: MicrosoftEndpoint, a: MicrosoftRawState, b: MicrosoftRawState): boolean {
  return microsoftFields(endpoint).every(field => a[field] && b[field] && microsoftBytesEqual(a[field]!, b[field]!));
}

function read16(bytes: Uint8Array, offset: number): number { return bytes[offset] | bytes[offset + 1] << 8; }
function write16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 255;
  bytes[offset + 1] = value >>> 8;
}

function block(endpoint: MicrosoftEndpoint, raw: MicrosoftRawState, field: MicrosoftField): Uint8Array {
  const bytes = raw[field];
  if (!bytes) throw new Error(`Missing Microsoft ${field} response`);
  return microsoftDecodeReply(microsoftReadRequest(endpoint, field), bytes[0], bytes.slice(1));
}

export function microsoftSettings(endpoint: MicrosoftEndpoint, raw: MicrosoftRawState) {
  const model = describeMicrosoftEndpoint(endpoint);
  for (const field of microsoftFields(endpoint)) block(endpoint, raw, field);
  const offset = model.valueOffset;
  const activeDpi = read16(raw.activeDpi!, offset);
  microsoftInteger(activeDpi, model.minimumDpi, model.maximumDpi, "reported active DPI");
  const pro = endpoint.model === "pro-intellimouse";
  const snapRaw = pro ? raw.angleSnapping![4] : null;
  return {
    activeDpi, stageTag: raw.dpiStages![offset],
    stages: Array.from({ length: 5 }, (_, index) => read16(raw.dpiStages!, offset + 1 + index * 2)),
    shiftDpi: pro ? read16(raw.shiftDpi!, 4) : null,
    tailLight: pro ? Array.from(raw.tailLight!.slice(4, 7)) : null,
    angleSnapping: snapRaw === 0 ? false : snapRaw === 1 ? true : null,
    angleSnappingRaw: snapRaw, angleThresholdRaw: pro ? raw.angleSnapping![5] : null,
    reportRateCode: pro ? raw.reportRate![4] : null,
    lodCode: pro ? raw.lod![4] : null,
  };
}

export interface MicrosoftChanges {
  activeDpi?: number;
  stages?: { index: number; dpi: number }[];
  shiftDpi?: number;
  tailLight?: { red?: number; green?: number; blue?: number };
  angleSnapping?: boolean;
}

export interface MicrosoftWriteStep {
  request: MicrosoftRequest;
  expected: MicrosoftRawState;
}

function keysOnly(value: object, keys: readonly string[]): void {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) {
    throw new Error("Unknown Microsoft change field");
  }
}

export function planMicrosoftChanges(endpoint: MicrosoftEndpoint, baseline: MicrosoftRawState,
  changes: MicrosoftChanges): MicrosoftWriteStep[] {
  const model = describeMicrosoftEndpoint(endpoint);
  keysOnly(changes, ["activeDpi", "stages", "shiftDpi", "tailLight", "angleSnapping"]);
  microsoftSettings(endpoint, baseline);
  const pro = endpoint.model === "pro-intellimouse";
  if (!pro && [changes.shiftDpi, changes.tailLight, changes.angleSnapping].some(value => value !== undefined)) {
    throw new Error("Pro configuration cannot be applied to Classic IntelliMouse");
  }
  const desired = cloneMicrosoftRaw(baseline);
  const offset = model.valueOffset;
  const dpi = (value: number) => microsoftInteger(value, model.minimumDpi, model.maximumDpi, "DPI");
  if (changes.activeDpi !== undefined) write16(desired.activeDpi!, offset, dpi(changes.activeDpi));
  if (changes.stages !== undefined) {
    if (!Array.isArray(changes.stages) || changes.stages.length > 5) throw new Error("Invalid Microsoft stage changes");
    const seen = new Set<number>();
    for (const change of changes.stages) {
      keysOnly(change, ["index", "dpi"]);
      microsoftInteger(change.index, 0, 4, "DPI stage index");
      if (seen.has(change.index)) throw new Error("Duplicate Microsoft DPI stage");
      seen.add(change.index);
      write16(desired.dpiStages!, offset + 1 + 2 * change.index, dpi(change.dpi));
    }
  }
  if (changes.shiftDpi !== undefined) write16(desired.shiftDpi!, 4, dpi(changes.shiftDpi));
  if (changes.tailLight !== undefined) {
    const channels = ["red", "green", "blue"] as const;
    keysOnly(changes.tailLight, channels);
    channels.forEach((channel, index) => {
      const value = changes.tailLight![channel];
      if (value !== undefined) desired.tailLight![4 + index] = microsoftInteger(value, 0, 255, "RGB channel");
    });
  }
  if (changes.angleSnapping !== undefined) {
    if (typeof changes.angleSnapping !== "boolean") throw new Error("Invalid Microsoft angle-snapping value");
    if (desired.angleSnapping![4] > 1) throw new Error("Unknown Microsoft angle-snapping encoding");
    desired.angleSnapping![4] = Number(changes.angleSnapping);
  }
  const current = cloneMicrosoftRaw(baseline);
  const steps: MicrosoftWriteStep[] = [];
  const add = (field: MicrosoftField, opcode: number, payload: Uint8Array) => {
    if (microsoftBytesEqual(current[field]!, desired[field]!)) return;
    current[field] = desired[field]!.slice();
    const selected = model.selector ? Uint8Array.of(0, ...payload) : payload;
    steps.push({ request: request(endpoint, field, opcode, selected, "write"), expected: cloneMicrosoftRaw(current) });
  };
  add("dpiStages", 0x86, desired.dpiStages!.slice(offset, offset + 11));
  add("activeDpi", 0x96, desired.activeDpi!.slice(offset, offset + 2));
  if (pro) {
    add("shiftDpi", 0x98, desired.shiftDpi!.slice(4, 6));
    add("tailLight", 0xb2, desired.tailLight!.slice(4, 7));
    add("angleSnapping", 0xb0, desired.angleSnapping!.slice(4, 6));
  }
  return steps;
}
