export type PulsarVRead = 'mouse-pid' | 'wireless' | 'profile' | 'firmware' | 'dpi-selection' | 'dpi-value' | 'polling-rate' | 'battery' | 'charging' | 'sensor-settings' | 'lod' | 'debounce' | 'angle-snap' | 'angle-tune' | 'dpi-color' | 'mouse-led' | 'dongle-led';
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
  'mouse-led': [31, 2], 'dongle-led': [30, 1],
  debounce: [5, 1],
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
export function decodePulsarVBoolean(payload: Uint8Array): boolean {
  if (payload.length !== 1 || payload[0] > 1) {
    throw new Error('Invalid Pulsar boolean response.');
  }
  return payload[0] === 1;
}
export function decodePulsarVPid(payload: Uint8Array): number {
  if (payload.length !== 2) {
    throw new Error('Invalid Pulsar mouse PID.');
  }
  return payload[0] | (payload[1] << 8);
}
export function decodePulsarVProfile(payload: Uint8Array): number {
  if (payload.length !== 1 || payload[0] < 1 || payload[0] > 4) {
    throw new Error('Invalid Pulsar profile.');
  }
  return payload[0];
}
export function decodePulsarVSelection(payload: Uint8Array): {
  count: number;
  active: number;
} {
  if (payload.length !== 2 || payload[0] < 1 || payload[0] > 6 || payload[1] < 1 || payload[1] > payload[0]) {
    throw new Error('Invalid Pulsar DPI selection.');
  }
  return { count: payload[0], active: payload[1] };
}
export function decodePulsarVDpi(payload: Uint8Array, stage: number): PulsarVDpiStage {
  if (payload.length !== 6 || payload[0] !== stage || payload[1] > 1) {
    throw new Error('Pulsar DPI stage echo or binding mismatch.');
  }
  const x = payload[2] | (payload[3] << 8);
  const y = payload[4] | (payload[5] << 8);
  // The official getter returns the binding flag and both values independently.
  // A bound stage can need its Y value aligned by an explicit DPI edit.
  if (x < 50 || x > 42000 || y < 50 || y > 42000) {
    throw new Error('Invalid Pulsar DPI values.');
  }
  return { x, y, bound: payload[1] === 1 };
}
export function decodePulsarVPolling(payload: Uint8Array): number {
  const rates = [125, 500, 1000, 2000, 4000, 8000];
  if (payload.length !== 1 || payload[0] >= rates.length) {
    throw new Error('Unknown Pulsar polling rate.');
  }
  return rates[payload[0]];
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
// Only these UI values agree across the official initial reader, setter and
// post-write reader. Codes 3/4 have conflicting interpretations in that source.
export const PULSAR_V_DEBOUNCE = [[0,0],[2,1],[4,2]] as const;
export function decodePulsarVDebounce(payload:Uint8Array):number|undefined {
  return payload.length===1?PULSAR_V_DEBOUNCE.find(([,code])=>code===payload[0])?.[0]:undefined;
}
export function encodePulsarVDebounceWrite(milliseconds:number):Uint8Array<ArrayBuffer> {
  const row=PULSAR_V_DEBOUNCE.find(([value])=>value===milliseconds);
  if(!row)throw new Error('Unsupported Pulsar debounce value.');
  const frame=new Uint8Array(63);frame.set([0xa5,5,2,1,row[1]]);return frame;
}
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

/** Native brightness units are integral 1–10, including when the LED is off. */
export function encodePulsarVMouseLedWrite(enabled:boolean,brightness:number):Uint8Array<ArrayBuffer> {
  if(typeof enabled!=='boolean'||!Number.isInteger(brightness)||brightness<1||brightness>10)throw new Error('Invalid Pulsar mouse lighting value.');
  const frame=new Uint8Array(63);frame.set([0xa5,31,2,2,Number(enabled),brightness]);return frame;
}
export function encodePulsarVDongleLedWrite(enabled:boolean):Uint8Array<ArrayBuffer> {
  if(typeof enabled!=='boolean')throw new Error('Pulsar receiver lighting requires a boolean.');
  const frame=new Uint8Array(63);frame.set([0xa5,30,2,1,Number(enabled)]);return frame;
}
