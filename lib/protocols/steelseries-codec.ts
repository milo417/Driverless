import {STEELSERIES_DPI_CODES, STEELSERIES_POLLING} from './steelseries-candidates';
export const STEELSERIES_REPORT_BYTES = 32;
export interface SteelSeriesConfig {table:Uint8Array; pollingCode:number; dcpi:readonly number[]}
export function steelSeriesCommand(command:number, ...parameters:number[]):Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(32); bytes.set([command, ...parameters]); return bytes;
}
export function steelSeriesInput(view:DataView):Uint8Array {
  if (!(view instanceof DataView) || view.byteLength !== 32) throw new Error('Invalid SteelSeries input report length.');
  return new Uint8Array(view.buffer,view.byteOffset,view.byteLength).slice();
}
export function decodeSteelSeriesTable(bytes:Uint8Array):Uint8Array {
  if (bytes.length !== 32 || bytes[0] !== 0x1b || bytes[1] !== 0 || bytes[2] < 1 || bytes[2] > 5 || bytes[3] < 1 || bytes[3] > bytes[2] || bytes.slice(9).some(Boolean)) throw new Error('Invalid SteelSeries DPI table reply.'); // value: stage count and active index are values, mixed here with length and header
  for (let i=0;i<5;i++) if (!STEELSERIES_DPI_CODES.includes(bytes[4+i]) && !(i >= bytes[2] && bytes[4+i] === 0)) throw new Error('Unknown SteelSeries DPI encoding.');
  return bytes.slice();
}
export function decodeSteelSeriesPolling(bytes:Uint8Array):number {
  if (bytes.length !== 32 || bytes[0] < 1 || bytes[0] > 4 || bytes.slice(1).some(Boolean)) throw new Error('Invalid SteelSeries polling reply.'); // value: the polling code enum is a value, mixed here with length
  return bytes[0];
}
export function steelSeriesDpi(code:number):number {
  const i = STEELSERIES_DPI_CODES.indexOf(code); if (i < 0) throw new Error('Unknown SteelSeries DPI code.'); return 200 + i * 100;
}
export function steelSeriesDpiCode(value:number):number {
  if (!Number.isInteger(value) || value < 200 || value > 8500 || value % 100) throw new Error('Unsupported SteelSeries DPI.');
  return STEELSERIES_DPI_CODES[(value-200)/100];
}
export function sameSteelSeriesConfig(a:SteelSeriesConfig,b:SteelSeriesConfig):boolean {
  return a.pollingCode === b.pollingCode && a.table.length === b.table.length && a.table.every((v,i)=>v===b.table[i]) && a.dcpi.length === b.dcpi.length && a.dcpi.every((v,i)=>v===b.dcpi[i]);
}
export function encodeSteelSeriesDpi(config:SteelSeriesConfig,stage:number,value:number):{frame:Uint8Array<ArrayBuffer>;expected:SteelSeriesConfig} {
  if (!Number.isInteger(stage) || stage < 1 || stage > config.table[2]) throw new Error('Unsupported SteelSeries DPI stage.');
  const table = decodeSteelSeriesTable(config.table); table[3+stage] = steelSeriesDpiCode(value);
  const frame = new Uint8Array(32); frame.set(table); frame[0] = 0x0b;
  return {frame,expected:{table,pollingCode:config.pollingCode,dcpi:[...config.dcpi]}};
}
/** Rival 3 0B carries the complete table; only its one-based active byte changes. */
export function encodeSteelSeriesActiveStage(config:SteelSeriesConfig,stage:number):{frame:Uint8Array<ArrayBuffer>;expected:SteelSeriesConfig} {
  const table=decodeSteelSeriesTable(config.table);
  if(!Number.isInteger(stage)||stage<1||stage>table[2])throw new Error('Unsupported SteelSeries active DPI stage.');
  table[3]=stage;
  const frame=new Uint8Array(32);frame.set(table);frame[0]=0x0b;
  return {frame,expected:{table,pollingCode:config.pollingCode,dcpi:[...config.dcpi]}};
}
export function encodeSteelSeriesPolling(config:SteelSeriesConfig,value:number):{frame:Uint8Array<ArrayBuffer>;expected:SteelSeriesConfig} {
  const code = STEELSERIES_POLLING.indexOf(value)+1; if (code === 0) throw new Error('Unsupported SteelSeries polling rate.');
  return {frame:steelSeriesCommand(0x04,0,code),expected:{table:config.table.slice(),pollingCode:code,dcpi:[...config.dcpi]}};
}

/** Preserve disabled presets and the active selector when changing the table. */
export function encodeSteelSeriesDpiTable(config:SteelSeriesConfig,stages:readonly {x:number;y:number}[]):{frame:Uint8Array<ArrayBuffer>;expected:SteelSeriesConfig} {
  const table=decodeSteelSeriesTable(config.table);
  if (!Array.isArray(stages) || stages.length<1 || stages.length>5 || table[3]>stages.length) throw new Error('Keep the active SteelSeries stage within the new table.');
  for (let index=0;index<stages.length;index++) {
    const stage=stages[index];
    if (!stage || stage.x!==stage.y) throw new Error('SteelSeries Rival 3 requires linked DPI values.');
    table[4+index]=steelSeriesDpiCode(stage.x);
  }
  table[2]=stages.length;
  const frame=Uint8Array.from(table);frame[0]=0x0b;
  return {frame,expected:{table,pollingCode:config.pollingCode,dcpi:[...config.dcpi]}};
}
