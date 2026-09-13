import { validEndgameDpi, type EndgameCandidate } from './endgame-candidates';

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
