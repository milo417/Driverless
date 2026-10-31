import type {NapeConnection} from './nape-candidates';

export const NAPE_REPORT_BYTES = 32;
export const NAPE_DPI = {min:400, max:4000, step:50} as const;
export const NAPE_POLLING_RATES = [8000, 4000, 2000, 1000, 500, 250, 125] as const;
export const NAPE_COMMAND = {
  firmware:0xa1,
  currentLayer:0xa3,
  layerCount:0x11,
  receiver:0xb2,
  user:0xa7,
  pollingGet:0x0d,
  pollingSet:0x0e,
  orientationGet:0x20,
  orientationSet:0x34,
  dpiStageGet:0x21,
  dpiStageSet:0x22,
  dpiValueSet:0x23,
  dpiValueGet:0x24,
  layerSet:0x2d,
  layerOrientationGet:0x38,
  layerOrientationSet:0x39,
  dpiGearCountGet:0x3c,
  dpiGearCountSet:0x3d,
} as const;

export interface NapeReceiverSlot {slot:number; vendorId:number; productId:number; active:boolean}
export interface NapeReceiverIdentity {
  activeSlot:number;
  vendorId:0x3434;
  productId:0x0440;
  slots:NapeReceiverSlot[];
}
export interface NapePollingState {
  usbMask:number;
  usbExponent:number;
  usbRate:number;
  usbOptions:number[];
  receiverMask:number;
  receiverExponent:number;
  receiverRate:number;
  receiverOptions:number[];
}
export interface NapeSnapshot {
  connection:NapeConnection;
  firmware:string;
  layerCount:number;
  currentLayer:number;
  currentOrientation:number;
  layerOrientations:number[];
  dpiGearCount:number;
  activeDpiStage:number;
  dpiStages:number[];
  /** All five stored words, including opaque disabled entries, when readable. */
  storedDpiStages?:number[];
  polling:NapePollingState;
  receiver?:NapeReceiverIdentity;
  buttonKeymaps?:number[][];
  encoderKeymaps?:number[][];
  gestures?:number[];
}

function bytes(view:DataView):Uint8Array<ArrayBuffer> {
  if (!(view instanceof DataView) || view.byteLength !== NAPE_REPORT_BYTES) throw new Error('Invalid Nape reply length.');
  return Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
}

export function encodeNapeCommand(command:number, subcommand?:number, values:readonly number[] = []):Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(command) || command < 0 || command > 0xff || (subcommand !== undefined && (!Number.isInteger(subcommand) || subcommand < 0 || subcommand > 0xff)) || values.length > 30) {
    throw new Error('Invalid Nape command.');
  }
  const packet = new Uint8Array(NAPE_REPORT_BYTES);
  packet[0] = command;
  let offset = 1;
  if (subcommand !== undefined) {packet[1] = subcommand; offset = 2;}
  for (const value of values) {
    if (!Number.isInteger(value) || value < 0 || value > 0xff || offset >= packet.length) throw new Error('Invalid Nape command byte.');
    packet[offset++] = value;
  }
  return packet;
}

export function decodeNapeReply(view:DataView, command:number, subcommand?:number):Uint8Array<ArrayBuffer> {
  const reply = bytes(view);
  if (reply[0] !== command || (subcommand !== undefined && reply[1] !== subcommand)) throw new Error('Unexpected Nape command reply.');
  return reply;
}

export function validNapeDpi(value:number):boolean {
  return Number.isInteger(value) && value >= NAPE_DPI.min && value <= NAPE_DPI.max && value % NAPE_DPI.step === 0;
}

export function napeDpiTableWritable(snapshot:NapeSnapshot):boolean {
  return Number.isInteger(snapshot.dpiGearCount) && snapshot.dpiGearCount >= 1 && snapshot.dpiGearCount <= 5
    && snapshot.dpiStages.length === snapshot.dpiGearCount && snapshot.dpiStages.every(validNapeDpi)
    && Array.isArray(snapshot.storedDpiStages) && snapshot.storedDpiStages.length === 5
    && snapshot.storedDpiStages.every(value => Number.isInteger(value) && value >= 0 && value <= 65535)
    && snapshot.dpiStages.every((value,index) => value === snapshot.storedDpiStages![index]);
}

/** Capture all row references before reading any caller axis accessor. */
export function captureNapeDpiTable(stages:unknown,count:number):number[] {
  if (!Number.isInteger(count) || count < 1 || count > 5 || !Array.isArray(stages) || stages.length !== count
    || Reflect.ownKeys(stages).length !== count + 1 || Array.from({length:count},(_,index) => index).some(index => !Object.hasOwn(stages,index))) {
    throw new Error('Nape requires the current enabled DPI row count.');
  }
  const rows = Array.from({length:count},(_,index) => stages[index]) as unknown[];
  return rows.map(row => {
    if (!row || typeof row !== 'object' || Reflect.ownKeys(row).length !== 2 || !Object.hasOwn(row,'x') || !Object.hasOwn(row,'y')) throw new Error('Unsupported Nape DPI row.');
    const {x,y} = row as {x:number;y:number};
    if (!validNapeDpi(x) || !validNapeDpi(y) || x !== y) throw new Error('Nape DPI table axes must be linked on the supported grid.');
    return x;
  });
}

export function decodeNapeFirmware(view:DataView):string {
  const reply = decodeNapeReply(view, NAPE_COMMAND.firmware);
  const payload = [...reply.slice(1)].filter(value => value !== 0);
  if (!payload.length || payload.some(value => value < 0x20 || value > 0x7e)) throw new Error('Invalid Nape firmware reply.');
  return String.fromCharCode(...payload);
}

export function decodeNapeLayerCount(view:DataView):number {
  const count = decodeNapeReply(view, NAPE_COMMAND.layerCount)[1];
  if (count < 1 || count > 8) throw new Error('Unsupported Nape layer count.');
  return count;
}

export function decodeNapeCurrentLayer(view:DataView):number {
  const layer = decodeNapeReply(view, NAPE_COMMAND.currentLayer)[1];
  if (layer > 7) throw new Error('Unsupported Nape current layer.');
  return layer;
}

export function decodeNapeOrientation(view:DataView, subcommand:number):number {
  const index = decodeNapeReply(view, NAPE_COMMAND.user, subcommand)[2];
  if (index > 7) throw new Error('Unsupported Nape orientation.');
  return index * 45;
}

export function decodeNapeDpiGearCount(view:DataView):number {
  const count = decodeNapeReply(view, NAPE_COMMAND.user, NAPE_COMMAND.dpiGearCountGet)[2];
  if (count < 1 || count > 5) throw new Error('Unsupported Nape DPI gear count.');
  return count;
}

export function decodeNapeActiveDpiStage(view:DataView):number {
  const stage = decodeNapeReply(view, NAPE_COMMAND.user, NAPE_COMMAND.dpiStageGet)[2];
  if (stage > 4) throw new Error('Unsupported Nape DPI stage.');
  return stage;
}

export function decodeNapeDpiValue(view:DataView):number {
  const value = decodeNapeStoredDpiValue(view);
  if (!validNapeDpi(value)) throw new Error('Unsupported Nape DPI value.');
  return value;
}

/** Disabled words have no source-established UI range/grid invariant. */
export function decodeNapeStoredDpiValue(view:DataView):number {
  const reply = decodeNapeReply(view, NAPE_COMMAND.user, NAPE_COMMAND.dpiValueGet);
  return reply[2] | reply[3] << 8;
}

function pollingChannel(mask:number, exponent:number):{mask:number; exponent:number; rate:number; options:number[]} {
  if (!mask || (mask & 0x80) || exponent > 6 || !(mask & (1 << exponent))) throw new Error('Unsupported Nape polling table.');
  const options = NAPE_POLLING_RATES.filter((_rate, index) => Boolean(mask & (1 << index)));
  return {mask, exponent, rate:NAPE_POLLING_RATES[exponent], options:[...options]};
}

export function decodeNapePolling(view:DataView):NapePollingState {
  const reply = decodeNapeReply(view, NAPE_COMMAND.user, NAPE_COMMAND.pollingGet);
  const usb = pollingChannel(reply[5], reply[6]);
  const receiver = pollingChannel(reply[10], reply[11]);
  return {usbMask:usb.mask, usbExponent:usb.exponent, usbRate:usb.rate, usbOptions:usb.options,
    receiverMask:receiver.mask, receiverExponent:receiver.exponent, receiverRate:receiver.rate, receiverOptions:receiver.options};
}

export function napePollingExponent(rate:number):number {
  const exponent = NAPE_POLLING_RATES.indexOf(rate as typeof NAPE_POLLING_RATES[number]);
  if (exponent < 0) throw new Error('Unsupported Nape polling rate.');
  return exponent;
}

export function decodeNapeReceiver(view:DataView):NapeReceiverIdentity {
  const reply = decodeNapeReply(view, NAPE_COMMAND.receiver);
  const slots = [2, 7, 12].map((offset, slot) => {
    const status = reply[offset + 4];
    if (status !== 0 && status !== 1) throw new Error('Unsupported Nape receiver slot status.');
    return {slot, vendorId:reply[offset] | reply[offset + 1] << 8, productId:reply[offset + 2] | reply[offset + 3] << 8, active:status === 1};
  });
  const active = slots.filter(slot => slot.active);
  if (active.length !== 1 || active[0].vendorId !== 0x3434 || active[0].productId !== 0x0440) throw new Error('Receiver does not identify exactly one active Keychron Nape Pro.');
  return {activeSlot:active[0].slot, vendorId:0x3434, productId:0x0440, slots};
}

export function encodeNapeDpiStageValue(stage:number, value:number):Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(stage) || stage < 0 || stage > 4 || !validNapeDpi(value)) throw new Error('Unsupported Nape DPI stage or value.');
  return encodeNapeCommand(NAPE_COMMAND.user, NAPE_COMMAND.dpiValueSet, [stage, value & 0xff, value >> 8]);
}

export function encodeNapeActiveDpiStage(stage:number):Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(stage) || stage < 0 || stage > 4) throw new Error('Unsupported Nape active DPI stage.');
  return encodeNapeCommand(NAPE_COMMAND.user, NAPE_COMMAND.dpiStageSet, [stage]);
}

export function encodeNapeLayer(layer:number):Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(layer) || layer < 0 || layer > 7) throw new Error('Unsupported Nape layer.');
  return encodeNapeCommand(NAPE_COMMAND.user, NAPE_COMMAND.layerSet, [layer]);
}

export function encodeNapePolling(usbExponent:number, receiverExponent:number):Uint8Array<ArrayBuffer> {
  if (![usbExponent, receiverExponent].every(value => Number.isInteger(value) && value >= 0 && value <= 6)) throw new Error('Unsupported Nape polling exponent.');
  return encodeNapeCommand(NAPE_COMMAND.user, NAPE_COMMAND.pollingSet, [usbExponent, receiverExponent]);
}

export function encodeNapeOrientation(layer:number, degrees:number):Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(layer) || layer < 0 || layer > 7 || !Number.isInteger(degrees) || degrees < 0 || degrees > 315 || degrees % 45 !== 0) {
    throw new Error('Unsupported Nape layer or orientation.');
  }
  const index = degrees / 45;
  return layer === 0
    ? encodeNapeCommand(NAPE_COMMAND.user, NAPE_COMMAND.orientationSet, [index])
    : encodeNapeCommand(NAPE_COMMAND.user, NAPE_COMMAND.layerOrientationSet, [layer, index]);
}

export function napeSnapshotKey(snapshot:NapeSnapshot):string {
  return JSON.stringify(snapshot);
}
