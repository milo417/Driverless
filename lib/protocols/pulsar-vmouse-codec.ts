export type PulsarVRead = 'mouse-pid' | 'wireless' | 'profile' | 'firmware' | 'dpi-selection' | 'dpi-value' | 'polling-rate' | 'battery' | 'charging' | 'sensor-settings' | 'lod' | 'angle-snap' | 'angle-tune' | 'dpi-color' | 'mouse-led' | 'dongle-led';
export interface PulsarVQuery {
  operation: PulsarVRead;
  stage?: number;
}
export interface PulsarVReply {
  status: 'data' | 'pending';
  payload: Uint8Array;
  responseCode: number;
}
export interface PulsarVDpiStage {
  x: number;
  y: number;
  bound: boolean;
}
const READS: Record<PulsarVRead, readonly [
  number,
  number
]> = {
  'mouse-pid': [10, 2], wireless: [15, 1], profile: [20, 1], firmware: [1, 2],
  'dpi-selection': [2, 2], 'dpi-value': [4, 6], 'polling-rate': [7, 1], battery: [11, 1], charging: [16, 1], 'sensor-settings':[8,2], lod:[9,1], 'angle-snap':[28,1], 'angle-tune':[24,2], 'dpi-color':[3,4],
  'mouse-led':[31,2], 'dongle-led':[30,1],
};
function specification(query: PulsarVQuery): readonly [
  number,
  number
] {
  if (!query || !Object.hasOwn(READS, query.operation)) {
    throw new Error('Unknown Pulsar read operation.');
  }
  if (query.operation === 'dpi-value'||query.operation==='dpi-color') {
    if (!Number.isInteger(query.stage) || query.stage! < 1 || query.stage! > 6) {
      throw new Error('Invalid Pulsar DPI stage.');
    }
  }
  else if (query.stage !== undefined) {
    throw new Error('Unexpected Pulsar DPI stage.');
  }
  return READS[query.operation];
}
export function encodePulsarVRead(query: PulsarVQuery): Uint8Array<ArrayBuffer> {
  const [command, length] = specification(query);
  const frame = new Uint8Array(63);
  frame.set([0xa5, command, 1, length]);
  if (query.stage !== undefined) {
    frame[4] = query.stage;
  }
  return frame;
}
export function decodePulsarVReply(view: DataView, query: PulsarVQuery): PulsarVReply {
  const [command, expectedLength] = specification(query);
  if (!(view instanceof DataView) || (view.byteLength !== 63 && view.byteLength !== 64)) {
    throw new Error('Pulsar reply must contain 63 payload bytes.');
  }
  let frame = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (frame.length === 64) {
    if (frame[0] !== 14) {
      throw new Error('Pulsar feature report ID mismatch.');
    }
    frame = frame.subarray(1);
  }
  if (frame[0] !== 0xa5 || frame[3] > 59) {
    throw new Error('Invalid Pulsar reply header or length.');
  }
  if (frame[1] === 0xff) {
    return { status: 'pending', payload: new Uint8Array(), responseCode: frame[2] };
  }
  if (frame[1] !== command) {
    throw new Error('Pulsar reply command mismatch.');
  }
  if (frame[2] === 3) {
    return { status: 'pending', payload: new Uint8Array(), responseCode: 3 };
  }
  if (frame[2] > 2) {
    throw new Error('Unknown Pulsar reply status.');
  }
  if (frame[3] !== expectedLength) {
    throw new Error('Pulsar reply payload length mismatch.');
  }
  return { status: 'data', payload: frame.slice(4, 4 + expectedLength), responseCode: frame[2] };
}
/**
 * A value in an already-framed Pulsar vMouse reply that this build cannot interpret.
 *
 * Every reader below keeps its length check and its command echo fatal, and degrades only
 * the value. The vendor bundle (pulsar-vmouse.js, SHA256 a27c8ce5976e7a4e…) validates
 * exactly the same two things and nothing else: each of its read* helpers tests
 * `!e || e.length < N || 165 !== e[0] || <cmd> !== e[1]` and then returns the payload
 * bytes raw. Its bounds live on the write side, in the same class:
 * `writeDpiSelection` clamps with `Math.max(1, Math.min(6, …))`, `writeDpiValue` tests
 * `t >= 50 && t <= …`. Evidence: audits/pulsar-vmouse/AUDIT.json.
 */
export interface PulsarVReadIssue {
  field: 'boolean' | 'profile' | 'dpi-selection' | 'dpi-binding' | 'dpi-stage' | 'polling-rate' | 'battery';
  /** One-based stage number when the issue belongs to a single stage. */
  stage?: number;
  /** The payload as received. Never replaced by a default or by a vendor clamp. */
  raw: number[];
  reason: string;
}
/**
 * The vendor's readDpiXyBinding is the template: `const t = e[4]; return {isBound: 1 === t,
 * xyIndependent: 0 === t}`. It names three states, not two - anything that is neither 1 nor
 * 0 is neither bound nor independent - and it never rejects. So an out-of-range byte is
 * reported as unread here rather than silently read as false.
 */
export function readPulsarVBoolean(payload: Uint8Array, what = 'flag'): {value: boolean | null; issue?: PulsarVReadIssue} {
  if (payload.length !== 1) throw new Error('Invalid Pulsar boolean response length.');
  if (payload[0] > 1) return {value: null, issue: {field: 'boolean', raw: [...payload],
    reason: `${what} byte ${payload[0]} is neither of the two states this build has evidence for; the raw byte is preserved and the flag is not assumed false`}};
  return {value: payload[0] === 1};
}
export function decodePulsarVBoolean(payload: Uint8Array): boolean {
  const reading = readPulsarVBoolean(payload);
  if (reading.value === null) throw new Error('Invalid Pulsar boolean response.');
  return reading.value;
}
export function decodePulsarVPid(payload: Uint8Array): number {
  if (payload.length !== 2) {
    throw new Error('Invalid Pulsar mouse PID.');
  }
  return payload[0] | (payload[1] << 8);
}
/**
 * The vendor's readCurrentProfile returns `e[4]` raw with no bound, and its UI then does
 * `t >= 1 && t <= 4 && (e = t)` - it keeps its own previous value when the byte is outside
 * that range. That substitution is not copied: reporting a profile the device may not be on
 * is worse than reporting none.
 */
export function readPulsarVProfile(payload: Uint8Array): {value: number | null; issue?: PulsarVReadIssue} {
  if (payload.length !== 1) throw new Error('Invalid Pulsar profile response length.');
  if (payload[0] < 1 || payload[0] > 4) return {value: null, issue: {field: 'profile', raw: [...payload],
    reason: `profile ${payload[0]} is outside the four this build has evidence for; the raw byte is preserved and no profile is assumed`}};
  return {value: payload[0]};
}
export function decodePulsarVProfile(payload: Uint8Array): number {
  const reading = readPulsarVProfile(payload);
  if (reading.value === null) throw new Error('Invalid Pulsar profile.');
  return reading.value;
}
/**
 * The vendor's readDpiSelection returns `{totalDpiNumber: e[4], activeDpiIndex: e[5]}` with
 * no bound on either. The 1-6 range exists on its write side only, as the clamp
 * `Math.max(1, Math.min(6, Number(e) || 6))` in writeDpiSelection. So this is an editor
 * rule, and applying it to a reading is this build's own choice.
 */
export function readPulsarVSelection(payload: Uint8Array): {value: {count: number; active: number} | null; issue?: PulsarVReadIssue} {
  if (payload.length !== 2) throw new Error('Invalid Pulsar DPI selection response length.');
  if (payload[0] < 1 || payload[0] > 6 || payload[1] < 1 || payload[1] > payload[0]) return {value: null, issue: {field: 'dpi-selection', raw: [...payload],
    reason: `stage count ${payload[0]} with active stage ${payload[1]} is outside the 1-6 the vendor's editor offers; the raw bytes are preserved and no stage table is published`}};
  return {value: {count: payload[0], active: payload[1]}};
}
export function decodePulsarVSelection(payload: Uint8Array): {
  count: number;
  active: number;
} {
  const reading = readPulsarVSelection(payload);
  if (reading.value === null) throw new Error('Invalid Pulsar DPI selection.');
  return reading.value;
}
/**
 * Length and the stage echo stay fatal: `payload[0] !== stage` says this is a different
 * stage's answer, which is identity. The binding flag and the two axes degrade.
 *
 * The vendor's readDpiValue is `const n = 1 === t[5], i = t[6] | t[7] << 8, s = t[8] | t[9] << 8;
 * return {dpiIndex: t[4], isBound: n, xDpi: i, yDpi: s}` - no bound on any of the three, and
 * the binding flag is a comparison against 1 rather than a rejection. The 50-42000 range is
 * in writeDpiValue only.
 */
export function readPulsarVDpi(payload: Uint8Array, stage: number): {value: PulsarVDpiStage | null; issue?: PulsarVReadIssue} {
  if (payload.length !== 6 || payload[0] !== stage) {
    throw new Error('Pulsar DPI stage echo or binding mismatch.');
  }
  const x = payload[2] | (payload[3] << 8);
  const y = payload[4] | (payload[5] << 8);
  if (payload[1] > 1) return {value: null, issue: {field: 'dpi-binding', stage, raw: [...payload],
    reason: `stage ${stage} reports binding flag ${payload[1]}, which is neither bound nor independent here; the raw record is preserved and no axis link is assumed`}};
  // The official getter returns the binding flag and both values independently.
  // A bound stage can need its Y value aligned by an explicit DPI edit.
  if (x < 50 || x > 42000 || y < 50 || y > 42000) {
    return {value: null, issue: {field: 'dpi-stage', stage, raw: [...payload],
      reason: `stage ${stage} reports ${x}/${y} DPI, outside the 50-42000 the vendor's editor writes; the raw record is preserved and the stage is not rewritten`}};
  }
  return {value: { x, y, bound: payload[1] === 1 }};
}
/** Strict contract for every write path, expressed on the tolerant reader. Messages unchanged. */
export function decodePulsarVDpi(payload: Uint8Array, stage: number): PulsarVDpiStage {
  const reading = readPulsarVDpi(payload, stage);
  if (reading.issue?.field === 'dpi-binding') throw new Error('Pulsar DPI stage echo or binding mismatch.'); // value: the binding flag is a value, split out of the stage echo in readPulsarVDpi
  if (reading.value === null) throw new Error('Invalid Pulsar DPI values.'); // value: the 50-42000 range is the vendor's writeDpiValue rule, not a read rule
  return reading.value;
}
/**
 * The vendor's readReportRate ends `const t = e[4], n = qo[t]; return void 0 === n ? null :
 * {rateVal: t, hz: n}` - an unlisted code is null, not an error. Degrading here matches what
 * the vendor already does with it.
 */
export function readPulsarVPolling(payload: Uint8Array): {value: number | null; issue?: PulsarVReadIssue} {
  const rates = [125, 500, 1000, 2000, 4000, 8000];
  if (payload.length !== 1) throw new Error('Invalid Pulsar polling-rate response length.');
  if (payload[0] >= rates.length) return {value: null, issue: {field: 'polling-rate', raw: [...payload],
    reason: `polling code ${payload[0]} is not in the reviewed table; the raw code is preserved and no rate is assumed`}};
  return {value: rates[payload[0]]};
}
export function decodePulsarVPolling(payload: Uint8Array): number {
  const reading = readPulsarVPolling(payload);
  if (reading.value === null) throw new Error('Unknown Pulsar polling rate.');
  return reading.value;
}
/**
 * 255 is the vendor's own "not ready" sentinel (`255 === t ? {isReady: !1, levelPercent: 0}`)
 * and keeps meaning that. Any other out-of-range code degrades instead of costing the read.
 * The vendor clamps it - `Math.min(100, Math.max(0, 5 * t))` - and that is not copied: a
 * stored 40 would clamp to 100%, which is a number the device never reported.
 */
export function readPulsarVBattery(payload: Uint8Array): {value: number | null; issue?: PulsarVReadIssue} {
  if (payload.length !== 1) throw new Error('Invalid Pulsar battery response length.');
  if (payload[0] > 20 && payload[0] !== 255) return {value: null, issue: {field: 'battery', raw: [...payload],
    reason: `battery code ${payload[0]} is above the 20 steps this build has evidence for; the raw code is preserved and no percentage is assumed`}};
  return {value: payload[0] === 255 ? null : payload[0] * 5};
}
export function decodePulsarVBattery(payload: Uint8Array): number | null {
  if (payload.length !== 1 || (payload[0] > 20 && payload[0] !== 255)) {
    throw new Error('Invalid Pulsar battery level.');
  }
  return payload[0] === 255 ? null : payload[0] * 5;
}
export function decodePulsarVFirmware(payload: Uint8Array): string {
  if (payload.length !== 2 || payload.every(byte => byte === 0) || payload.every(byte => byte === 255)) {
    throw new Error('Invalid Pulsar firmware version.');
  }
  return `${payload[1].toString(16).padStart(2, '0')}${payload[0].toString(16).padStart(2, '0')}`.toUpperCase();
}

export const PULSAR_V_POLLING_RATES = [125,500,1000,2000,4000,8000] as const;
export function encodePulsarVDpiWrite(stage:number, x:number, y:number, bound:boolean):Uint8Array<ArrayBuffer> {
  if(!Number.isInteger(stage)||stage<1||stage>6||typeof bound!=='boolean'
    ||[x,y].some(value=>!Number.isInteger(value)||value<50||value>42000)||(bound&&x!==y))throw new Error('Invalid Pulsar DPI write.');
  const frame=new Uint8Array(63);frame.set([0xa5,4,2,6,stage,bound?1:0,x&255,x>>8,y&255,y>>8]);return frame;
}
export function encodePulsarVSelectionWrite(count:number, active:number):Uint8Array<ArrayBuffer> {
  if(!Number.isInteger(count)||count<1||count>6||!Number.isInteger(active)||active<1||active>count)throw new Error('Invalid Pulsar DPI selection write.');
  const frame=new Uint8Array(63);frame.set([0xa5,2,2,2,count,active]);return frame;
}
export function encodePulsarVPollingWrite(rate:number):Uint8Array<ArrayBuffer> {
  const index=(PULSAR_V_POLLING_RATES as readonly number[]).indexOf(rate);
  if(index<0)throw new Error('Invalid Pulsar polling write.');
  const frame=new Uint8Array(63);frame.set([0xa5,7,2,1,index]);return frame;
}

// Exact modern LOD table shared by the official getter/setter. The source's
// fallback guesses for unknown/legacy codes are deliberately not reproduced.
export const PULSAR_V_LOD = [[0.7,1],[0.8,2],[1,4],[1.2,7],[1.4,11]] as const;
export function encodePulsarVLodWrite(mm:number):Uint8Array<ArrayBuffer> {
  const row=PULSAR_V_LOD.find(([value])=>value===mm);
  if(!row)throw new Error('Unsupported Pulsar LOD value.');
  const frame=new Uint8Array(63);frame.set([0xa5,9,2,1,row[1]]);return frame;
}
export function encodePulsarVMotionSyncWrite(mode:number, enabled:boolean):Uint8Array<ArrayBuffer> {
  if(![0,1].includes(mode)||typeof enabled!=='boolean')throw new Error('Unsupported Pulsar sensor mode or MotionSync value.');
  const frame=new Uint8Array(63);frame.set([0xa5,8,2,2,mode,Number(enabled)]);return frame;
}

/** Source UI accepts integral degrees; zero explicitly disables angle tuning. */
export function encodePulsarVAngleTuneWrite(degrees:number):Uint8Array<ArrayBuffer> {
  if(!Number.isInteger(degrees)||degrees < -30||degrees > 30)throw new Error('Unsupported Pulsar angle tuning value.');
  const frame=new Uint8Array(63);frame.set([0xa5,24,2,2,Number(degrees!==0),degrees&255]);return frame;
}
export function decodePulsarVAngleTune(payload:Uint8Array):number|undefined {
  if(payload.length!==2||![0,1].includes(payload[0]))return undefined;
  const degrees=payload[1]>127?payload[1]-256:payload[1];
  // The scalar UI cannot preserve noncanonical enable/angle combinations.
  if(degrees < -30||degrees > 30||payload[0]!==Number(degrees!==0))return undefined;
  return degrees;
}
export function encodePulsarVAngleSnapWrite(enabled:boolean):Uint8Array<ArrayBuffer> {
  if(typeof enabled!=='boolean')throw new Error('Pulsar angle snapping requires a boolean.');
  const frame=new Uint8Array(63);frame.set([0xa5,28,2,1,Number(enabled)]);return frame;
}


export function encodePulsarVDpiColorWrite(stage:number,r:number,g:number,b:number):Uint8Array<ArrayBuffer> {
  if(!Number.isInteger(stage)||stage<1||stage>6||[r,g,b].some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error('Invalid Pulsar DPI color.');
  const frame=new Uint8Array(63);frame.set([0xa5,3,2,4,stage,r,g,b]);return frame;
}

// Frozen source: research/artifacts/pulsar-lighting-source-20260921.json.
export function decodePulsarVMouseLed(payload:Uint8Array):{enabled:boolean;brightness:number}|undefined {
  if(payload.length!==2||payload[0]>1||payload[1]<1||payload[1]>10)return undefined;
  return {enabled:payload[0]===1,brightness:payload[1]};
}
export function decodePulsarVDongleLed(payload:Uint8Array):boolean|undefined {
  return payload.length===1&&payload[0]<=1?payload[0]===1:undefined;
}
export function encodePulsarVMouseLedWrite(enabled:boolean,brightness:number):Uint8Array<ArrayBuffer> {
  if(typeof enabled!=='boolean'||!Number.isInteger(brightness)||brightness<1||brightness>10)throw new Error('Invalid Pulsar mouse LED setting.');
  const frame=new Uint8Array(63);frame.set([0xa5,31,2,2,Number(enabled),brightness]);return frame;
}
export function encodePulsarVDongleLedWrite(enabled:boolean):Uint8Array<ArrayBuffer> {
  if(typeof enabled!=='boolean')throw new Error('Invalid Pulsar dongle LED setting.');
  const frame=new Uint8Array(63);frame.set([0xa5,30,2,1,Number(enabled)]);return frame;
}
