import { validEndgameDpi, type EndgameCandidate } from './endgame-candidates';
import type { DeviceKeyboardBinding } from './settings-types';

export const ENDGAME_REPORT = {command:0xa1, config:0xa0} as const;
export const ENDGAME_CONFIG_BYTES = 1024;
export const ENDGAME_CONFIG_REPORT_BYTES = 1040;
export const ENDGAME_COMMAND_REPORT_BYTES = 63;
// Offsets below address the configuration body, without its native 16-byte header.
const OFFSET = {pollingDivider:5, lod:9, sensorTuning:11, motionSync:12, stageCount:14, firstStage:35, glassMode:111, forceMaxSensorFps:113} as const;
export const XM2_LOD_MM = [0.7,0.8,0.9,1,1.1,1.2,1.3,1.4,1.5,1.6,1.7] as const;
function endgameLodOptions(candidate:EndgameCandidate,bytes:Uint8Array):number[]|undefined {
  if(candidate.family==='op1-8k'||bytes[OFFSET.glassMode]===1)return [1,2];
  if(bytes[OFFSET.glassMode]!==0)return undefined;
  return candidate.family==='op1-8k-pfle'?[0.7,1,2]:[...XM2_LOD_MM];
}
export interface EndgameDpiStage {x:number; y:number; split:boolean}
export interface EndgameConfig {
  bytes:Uint8Array; stages:EndgameDpiStage[]; enabledStages:number;
  pollingRateHz:number; motionSync:boolean; glassMode:boolean;
  liftOffDistance?:number; liftOffDistanceOptions?:number[]; motionSyncWritable:boolean;
  forceMaxSensorFps?:boolean;
  cpiDownshift?:number; smoothing?:number;
}

export type EndgameSensorSwitch = 'angleSnapping' | 'motionJitterFilter' | 'rippleControl';
export interface EndgameSensorSwitches {
  angleSnapping?:boolean; motionJitterFilter?:boolean; rippleControl?:boolean;
}

// The original OP1 8k V1.12 and XM2 8k v2 V1.07 hosts write these exact
// fields. XM2's visible Ripple Control has a no-op handler, so only OP1 has it.
export function decodeEndgameSensorSwitches(config:EndgameConfig,candidate:EndgameCandidate):EndgameSensorSwitches {
  if (!(config.bytes instanceof Uint8Array) || config.bytes.length !== ENDGAME_CONFIG_BYTES) throw new Error('Invalid Endgame configuration body.');
  if (candidate.productId !== 0x1964 && candidate.productId !== 0x1980) return {};
  const bytes=config.bytes;
  const angleSnapping=[0,1].includes(bytes[10]) ? bytes[10]===1 : undefined;
  // OP1 recomposes this byte from two known toggles. XM2 changes only bit 4,
  // so every observed value can retain its other seven bits.
  const motionJitterFilter=candidate.productId===0x1980 || [0,1,0x10,0x11].includes(bytes[6])
    ? (bytes[6]&0x10)!==0 : undefined;
  const rippleControl=candidate.productId===0x1964 && [0,1].includes(bytes[11]) ? bytes[11]===1 : undefined;
  return {
    ...(angleSnapping===undefined?{}:{angleSnapping}),
    ...(motionJitterFilter===undefined?{}:{motionJitterFilter}),
    ...(rippleControl===undefined?{}:{rippleControl}),
  };
}

export function encodeEndgameSensorSwitch(config:EndgameConfig,candidate:EndgameCandidate,kind:EndgameSensorSwitch,value:boolean):{frame:Uint8Array<ArrayBuffer>;expected:Uint8Array} {
  if (typeof value!=='boolean' || decodeEndgameSensorSwitches(config,candidate)[kind]===undefined) throw new Error('Unsupported Endgame sensor switch or current value.');
  const expected=Uint8Array.from(config.bytes);
  if (kind==='angleSnapping') expected[10]=Number(value);
  else if (kind==='rippleControl') expected[11]=Number(value);
  else if (kind==='motionJitterFilter') expected[6]=(expected[6]&0xef)|(value?0x10:0);
  else throw new Error('Unsupported Endgame sensor switch.');
  return {frame:writePacket(expected),expected};
}

// Independently traced in the original OP1 8k V1.12 and XM2 8k v2 V1.07 tools.
// Native mouse actions are bit masks; their side-button order is not the common UI order.
export const ENDGAME_BUTTON_ACTIONS = Object.freeze(([
  {id:'left-click', mask:1, label:{zh:'左键', en:'Left click'}},
  {id:'right-click', mask:2, label:{zh:'右键', en:'Right click'}},
  {id:'middle-click', mask:4, label:{zh:'中键', en:'Middle click'}},
  {id:'forward', mask:16, label:{zh:'前进', en:'Forward'}},
  {id:'back', mask:8, label:{zh:'后退', en:'Back'}},
] as const).map(action => Object.freeze({...action,label:Object.freeze({...action.label})})));
export const ENDGAME_BUTTON_LABELS = Object.freeze(([
  {zh:'左侧主键', en:'Left button'}, {zh:'右侧主键', en:'Right button'},
  {zh:'中键', en:'Middle button'}, {zh:'前进侧键', en:'Forward button'}, {zh:'后退侧键', en:'Back button'},
] as const).map(label => Object.freeze({...label})));
export const ENDGAME_KEYBOARD_ACTION_ID = 'keyboard.combo';
const keyboardKey = (usage:number, zh:string, en:string) => ({usage,label:{zh,en}});
// Every usage below has a matching explicit VK↔HID conversion in both the
// original OP1 8k V1.12 and XM2 8k v2 V1.07 tools. The source-only closure is
// recorded in endgame-keyboard-keymap; numeric fall-through is excluded.
export const ENDGAME_KEYBOARD_USAGES = Object.freeze([
  ...Array.from({length:26},(_,index) => {
    const letter=String.fromCharCode(65+index);return keyboardKey(0x04+index,letter,letter);
  }),
  ...Array.from({length:10},(_,index) => {
    const digit=(index+1)%10;return keyboardKey(0x1e+index,`${digit}`,`${digit}`);
  }),
  ...Array.from({length:12},(_,index) => keyboardKey(0x3a+index,`F${index+1}`,`F${index+1}`)),
  keyboardKey(0x2a,'退格','Backspace'), keyboardKey(0x2b,'Tab','Tab'),
  keyboardKey(0x28,'回车','Enter'), keyboardKey(0x48,'暂停','Pause'),
  keyboardKey(0x39,'大写锁定','Caps Lock'), keyboardKey(0x29,'Esc','Escape'),
  keyboardKey(0x2c,'空格','Space'),
  keyboardKey(0x4b,'上一页','Page Up'), keyboardKey(0x4e,'下一页','Page Down'),
  keyboardKey(0x4d,'End','End'), keyboardKey(0x4a,'Home','Home'),
  keyboardKey(0x50,'左箭头','Left Arrow'), keyboardKey(0x52,'上箭头','Up Arrow'),
  keyboardKey(0x4f,'右箭头','Right Arrow'), keyboardKey(0x51,'下箭头','Down Arrow'),
  keyboardKey(0x46,'截屏','Print Screen'), keyboardKey(0x49,'Insert','Insert'),
  keyboardKey(0x4c,'Delete','Delete'),
  keyboardKey(0x53,'数字锁定','Num Lock'), keyboardKey(0x47,'滚动锁定','Scroll Lock'),
  keyboardKey(0x33,'分号（美式 ;）','Semicolon (US ;)'),
  keyboardKey(0x2e,'等号 / 加号（美式 = +）','Equal / Plus (US = +)'),
  keyboardKey(0x36,'逗号（美式 ,）','Comma (US ,)'),
  keyboardKey(0x2d,'减号（美式 -）','Minus (US -)'),
  keyboardKey(0x37,'句号（美式 .）','Period (US .)'),
  keyboardKey(0x38,'斜杠（美式 /）','Slash (US /)'),
  keyboardKey(0x35,'反引号（美式）','Backtick (US)'),
  keyboardKey(0x2f,'左方括号（美式 [）','Left Bracket (US [)'),
  keyboardKey(0x31,'反斜杠（美式）','Backslash (US)'),
  keyboardKey(0x30,'右方括号（美式 ]）','Right Bracket (US ])'),
  keyboardKey(0x34,'引号（美式）','Quote (US)'),
  keyboardKey(0x62,'数字键盘 0','Numpad 0'),
  ...Array.from({length:9},(_,index) => keyboardKey(0x59+index,`数字键盘 ${index+1}`,`Numpad ${index+1}`)),
  keyboardKey(0x55,'数字键盘乘号','Numpad Multiply'),
  keyboardKey(0x57,'数字键盘加号','Numpad Add'),
  keyboardKey(0x56,'数字键盘减号','Numpad Subtract'),
  keyboardKey(0x63,'数字键盘小数点','Numpad Decimal'),
  keyboardKey(0x54,'数字键盘除号','Numpad Divide'),
].map(key => Object.freeze({...key,label:Object.freeze({...key.label})})));
const ENDGAME_KEYBOARD_USAGE_SET = new Set(ENDGAME_KEYBOARD_USAGES.map(key => key.usage));
type EndgameButtonRecord = {bytes:number[]; action?:string; keyboard?:DeviceKeyboardBinding};
export function decodeEndgameButtonRecords(config:EndgameConfig, candidate:EndgameCandidate):EndgameButtonRecord[] | undefined {
  if (![0x1964,0x1980].includes(candidate.productId)) return undefined;
  if (!(config.bytes instanceof Uint8Array) || config.bytes.length !== ENDGAME_CONFIG_BYTES) throw new Error('Invalid Endgame configuration body.');
  return Array.from({length:8}, (_, index) => {
    const bytes = Array.from(config.bytes.slice(55 + index * 7, 62 + index * 7));
    const action = bytes[0] === 0 && bytes.slice(2,6).every(byte => byte === 0)
      ? ENDGAME_BUTTON_ACTIONS.find(action => action.mask === bytes[1])?.id : undefined;
    const usage=bytes[2]|(bytes[3]<<8);
    const keyboard = bytes[0] === 2 && bytes[1] <= 15 && bytes[4] === 0 && bytes[5] === 0 && ENDGAME_KEYBOARD_USAGE_SET.has(usage)
      ? {usage,modifiers:bytes[1]} : undefined;
    return {bytes, ...(action ? {action} : {}), ...(keyboard ? {action:ENDGAME_KEYBOARD_ACTION_ID,keyboard} : {})};
  });
}

function buttonRecords(config:EndgameConfig,candidate:EndgameCandidate,button:number):EndgameButtonRecord[] {
  const records=decodeEndgameButtonRecords(config,candidate);
  if (!records || !Number.isInteger(button) || button < 1 || button > 5 || !records[button-1].action) throw new Error('Unsupported Endgame button or current assignment.');
  return records;
}
function hasOtherKnownLeft(records:EndgameButtonRecord[],button:number):boolean {
  return records.slice(0,5).some((record,index) => index !== button-1 && record.action === 'left-click');
}

export function encodeEndgameButtonAction(config:EndgameConfig, candidate:EndgameCandidate, button:number, actionId:string):{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array} {
  const records = buttonRecords(config,candidate,button);
  const action = ENDGAME_BUTTON_ACTIONS.find(action => action.id === actionId);
  if (!action) throw new Error('Unsupported Endgame basic mouse action.');
  const expected = Uint8Array.from(config.bytes);
  const offset=55+(button-1)*7;
  // The native basic handler writes type 0, action mask, and zero parameter words.
  // Preserve opaque record+6 and every other body byte.
  expected.set([0,action.mask,0,0,0,0],offset);
  if (!sameEndgameConfig(config.bytes,expected) && action.id !== 'left-click' && !hasOtherKnownLeft(records,button))
    throw new Error('Keep a known primary Left click on a physical mouse button.');
  return {frame:writePacket(expected), expected};
}

export function encodeEndgameKeyboardBinding(config:EndgameConfig,candidate:EndgameCandidate,button:number,binding:DeviceKeyboardBinding):{frame:Uint8Array<ArrayBuffer>;expected:Uint8Array} {
  const records=buttonRecords(config,candidate,button);
  if (!binding || typeof binding !== 'object' || Array.isArray(binding) || Object.keys(binding).length !== 2
    || !Object.hasOwn(binding,'usage') || !Object.hasOwn(binding,'modifiers'))
    throw new Error('Unsupported Endgame keyboard usage or modifiers.');
  const usage=binding.usage,modifiers=binding.modifiers;
  if (!Number.isInteger(usage) || !ENDGAME_KEYBOARD_USAGE_SET.has(usage)
    || !Number.isInteger(modifiers) || modifiers < 0 || modifiers > 15)
    throw new Error('Unsupported Endgame keyboard usage or modifiers.');
  const expected=Uint8Array.from(config.bytes),offset=55+(button-1)*7;
  expected.set([2,modifiers,usage&255,usage>>8,0,0],offset);
  if (!sameEndgameConfig(config.bytes,expected) && !hasOtherKnownLeft(records,button))
    throw new Error('Keep a known primary Left click on a physical mouse button.');
  return {frame:writePacket(expected), expected};
}

// These encodings are independently traced only for the two original tools.
// A filter value is unitless; F1/F0 replace the numeric filter with a GX mode.
export const ENDGAME_MULTICLICK_VALUES = Object.freeze([...Array.from({length:26},(_,index) => index),0xf1,0xf0]);
export function decodeEndgameClickSettings(config:EndgameConfig,candidate:EndgameCandidate):{left?:number;right?:number;slamclick?:boolean} {
  if (![0x1964,0x1980].includes(candidate.productId)) return {};
  if (!(config.bytes instanceof Uint8Array) || config.bytes.length !== ENDGAME_CONFIG_BYTES) throw new Error('Invalid Endgame configuration body.');
  const bytes=config.bytes,filtersAvailable=candidate.productId !== 0x1980 || bytes[114] === 1;
  return {
    ...(filtersAvailable && ENDGAME_MULTICLICK_VALUES.includes(bytes[61]) ? {left:bytes[61]} : {}),
    ...(filtersAvailable && ENDGAME_MULTICLICK_VALUES.includes(bytes[68]) ? {right:bytes[68]} : {}),
    ...(candidate.productId === 0x1980 || [0,1,16,17].includes(bytes[6]) ? {slamclick:Boolean(bytes[6]&1)} : {}),
  };
}
export function encodeEndgameClickSetting(config:EndgameConfig,candidate:EndgameCandidate,side:'left'|'right',value:number):{frame:Uint8Array<ArrayBuffer>;expected:Uint8Array} {
  const settings=decodeEndgameClickSettings(config,candidate);
  if (!['left','right'].includes(side) || settings[side] === undefined || !Number.isInteger(value) || !ENDGAME_MULTICLICK_VALUES.includes(value))
    throw new Error('This Endgame Multiclick Filter value or channel is unavailable.');
  const expected=Uint8Array.from(config.bytes);expected[side === 'left' ? 61 : 68]=value;
  return {frame:writePacket(expected),expected};
}
export function encodeEndgameSlamclick(config:EndgameConfig,candidate:EndgameCandidate,value:boolean):{frame:Uint8Array<ArrayBuffer>;expected:Uint8Array} {
  if (typeof value !== 'boolean' || decodeEndgameClickSettings(config,candidate).slamclick === undefined)
    throw new Error('This Endgame Slamclick Filter is unavailable.');
  const expected=Uint8Array.from(config.bytes);expected[6]=(expected[6]&0xfe)|Number(value);
  return {frame:writePacket(expected),expected};
}

export function encodeEndgameConfigQuery():Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(ENDGAME_COMMAND_REPORT_BYTES);
  bytes[0] = 0x12;
  return bytes;
}

/** Feature data can include the report ID on some operating systems (WebHID §7.6).
 * Accept only exact native/payload lengths; never infer framing from a status byte.
 */
export function decodeEndgameFeature(view:DataView, reportId:number):{status:'ready' | 'busy'; payload:Uint8Array} {
  const size = reportId === ENDGAME_REPORT.config ? ENDGAME_CONFIG_REPORT_BYTES
    : reportId === ENDGAME_REPORT.command ? ENDGAME_COMMAND_REPORT_BYTES : 0;
  if (!size || !(view instanceof DataView)) throw new Error('Unknown Endgame feature report.');
  let data = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (data.length === size + 1 && data[0] === reportId) data = data.subarray(1);
  else if (data.length !== size) throw new Error('Endgame feature reply length or report ID mismatch.');
  if (data[0] === 3) return {status:'busy', payload:Uint8Array.from(data)};
  if (data[0] !== 1) throw new Error(`Endgame device rejected the operation (status ${data[0]}).`);
  return {status:'ready', payload:Uint8Array.from(data)};
}

export function decodeEndgameConfig(payload:Uint8Array, candidate:EndgameCandidate):EndgameConfig {
  if (!(payload instanceof Uint8Array) || payload.length !== ENDGAME_CONFIG_REPORT_BYTES || payload[0] !== 1) throw new Error('Invalid Endgame configuration response.');
  const bytes = payload.slice(15, 15 + ENDGAME_CONFIG_BYTES);
  const enabledStages = bytes[OFFSET.stageCount];
  if (enabledStages < 1 || enabledStages > 4) throw new Error('Invalid Endgame enabled DPI stage count.');
  const divider = bytes[OFFSET.pollingDivider];
  if (!divider || 8000 % divider !== 0) throw new Error('Invalid Endgame polling divider.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stages = Array.from({length:4}, (_, index) => {
    const offset = OFFSET.firstStage + 5 * index;
    const x = view.getUint16(offset + 1, true); const y = view.getUint16(offset + 3, true);
    if (index < enabledStages && (bytes[offset] > 1 || !validEndgameDpi(candidate, x) || !validEndgameDpi(candidate, y))) throw new Error('Invalid Endgame enabled DPI stage.');
    return {x, y, split:bytes[offset] !== 0};
  });
  const glassMode = candidate.family !== 'op1-8k' && bytes[OFFSET.glassMode] !== 0;
  const lodOptions = endgameLodOptions(candidate,bytes);
  const lodValue=candidate.family==='op1-8k-pfle'&&bytes[OFFSET.lod]===0xa7?0.7:bytes[OFFSET.lod];
  const liftOffDistance = lodOptions && (candidate.family === 'xm2-8k-v2' && bytes[OFFSET.glassMode] === 0
    ? lodOptions[bytes[OFFSET.lod]] : lodOptions.includes(lodValue) ? lodValue : undefined);
  const tuning=bytes[OFFSET.sensorTuning];
  return {bytes, enabledStages, stages, pollingRateHz:8000 / divider,
    ...(candidate.family==='xm2-8k-v2'?{cpiDownshift:(tuning>>2)&3,...((tuning&3)<3?{smoothing:tuning&3}:{})}:{}),
    motionSync:bytes[OFFSET.motionSync] !== 0, glassMode,
    motionSyncWritable:[0,1].includes(bytes[OFFSET.motionSync]) && !glassMode && !(candidate.family === 'op1-8k' && divider === 1),
    ...(candidate.family === 'xm2-8k-v2' && [0,1].includes(bytes[OFFSET.forceMaxSensorFps]) ? {forceMaxSensorFps:bytes[OFFSET.forceMaxSensorFps] === 1} : {}),
    ...(liftOffDistance === undefined ? {} : {liftOffDistance,liftOffDistanceOptions:lodOptions})};
}

function writePacket(config:Uint8Array):Uint8Array<ArrayBuffer> {
  if (!(config instanceof Uint8Array) || config.length !== ENDGAME_CONFIG_BYTES) throw new Error('Endgame configuration body must contain 1024 bytes.');
  const frame = new Uint8Array(ENDGAME_CONFIG_REPORT_BYTES);
  frame[0] = 0x11; frame.set(config, 15);
  return frame;
}

export function encodeEndgameDpiStage(config:EndgameConfig, candidate:EndgameCandidate, stage:number, value:number):{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array} {
  return encodeEndgameDpiAxes(config, candidate, stage, value, value);
}

export function encodeEndgameDpiAxes(config:EndgameConfig, candidate:EndgameCandidate, stage:number, x:number, y:number):{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array} {
  if (!Number.isInteger(stage) || stage < 1 || stage > config.enabledStages) throw new Error('Select an enabled Endgame DPI stage.');
  if (!validEndgameDpi(candidate, x) || !validEndgameDpi(candidate, y)) throw new Error('Unsupported Endgame DPI value or step.');
  const expected = Uint8Array.from(config.bytes);
  const offset = OFFSET.firstStage + (stage - 1) * 5;
  expected[offset] = Number(x !== y);
  const view = new DataView(expected.buffer);
  view.setUint16(offset + 1, x, true); view.setUint16(offset + 3, y, true);
  return {frame:writePacket(expected), expected};
}

export function encodeEndgamePolling(config:EndgameConfig, candidate:EndgameCandidate, value:number):{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array} {
  if (!candidate.pollingRates.includes(value)) throw new Error('Unsupported Endgame polling rate.');
  if (config.glassMode) throw new Error('Endgame polling writes are unavailable while Glass Mode is active.');
  if (candidate.family === 'op1-8k' && value === 8000 && config.motionSync) throw new Error('Disable Motion Sync before selecting 8000 Hz.');
  const expected = Uint8Array.from(config.bytes);
  expected[OFFSET.pollingDivider] = 8000 / value;
  return {frame:writePacket(expected), expected};
}

export function encodeEndgameLiftOffDistance(config:EndgameConfig, candidate:EndgameCandidate, value:number):{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array} {
  const options = config.liftOffDistanceOptions;
  const index = options?.indexOf(value) ?? -1;
  if (config.liftOffDistance === undefined || !options || index < 0) throw new Error('Unsupported Endgame lift-off distance.');
  const xm2Mode = config.bytes[OFFSET.glassMode];
  const table=endgameLodOptions(candidate,config.bytes);
  const validTable=table&&options.length===table.length&&options.every((entry,index)=>entry===table[index]);
  if (!validTable) throw new Error('Unsupported Endgame lift-off distance.');
  const code = candidate.family === 'xm2-8k-v2' && xm2Mode === 0 ? index : candidate.family==='op1-8k-pfle'&&value===0.7?0xa7:value;
  const expected = Uint8Array.from(config.bytes);
  expected[OFFSET.lod] = code;
  return {frame:writePacket(expected), expected};
}

export function encodeEndgameMotionSync(config:EndgameConfig, candidate:EndgameCandidate, value:boolean):{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array} {
  if (typeof value !== 'boolean' || !config.motionSyncWritable || ![0,1].includes(config.bytes[OFFSET.motionSync]) || config.glassMode || (candidate.family === 'op1-8k' && config.pollingRateHz === 8000)) throw new Error('Motion Sync is unavailable for these Endgame settings.');
  const expected = Uint8Array.from(config.bytes);
  expected[OFFSET.motionSync] = Number(value);
  return {frame:writePacket(expected), expected};
}

export function encodeEndgameForceMaxSensorFps(config:EndgameConfig, candidate:EndgameCandidate, value:boolean):{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array} {
  if (candidate.family !== 'xm2-8k-v2' || typeof value !== 'boolean' || config.forceMaxSensorFps === undefined || ![0,1].includes(config.bytes[OFFSET.forceMaxSensorFps])) throw new Error('Force max Sensor FPS is unavailable for these Endgame settings.');
  const expected = Uint8Array.from(config.bytes);
  expected[OFFSET.forceMaxSensorFps] = Number(value);
  return {frame:writePacket(expected), expected};
}

export function encodeEndgameSensorTuning(config:EndgameConfig, candidate:EndgameCandidate, kind:'cpiDownshift'|'smoothing', value:number):{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array} {
  if(candidate.family!=='xm2-8k-v2'||!['cpiDownshift','smoothing'].includes(kind)||config[kind]===undefined||!Number.isInteger(value)||value<0||value>(kind==='cpiDownshift'?3:2))throw new Error('Unsupported Endgame sensor tuning mode.');
  const expected=Uint8Array.from(config.bytes);
  // The two tuning enums share the low nibble; retain every other bit.
  const mask=kind==='cpiDownshift'?12:3,shift=kind==='cpiDownshift'?2:0;
  expected[OFFSET.sensorTuning]=(expected[OFFSET.sensorTuning]&~mask)|(value<<shift);
  return {frame:writePacket(expected),expected};
}

export function sameEndgameConfig(actual:Uint8Array, expected:Uint8Array):boolean {
  return actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);
}
