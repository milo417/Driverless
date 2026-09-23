import {MCHOSE_KEYBOARD_USAGES} from '../../lib/protocols/mchose-codec';

/** Source-level SET55 encoding only. No session writer or GET65 pagination is admitted. */
export type MchoseMacroRow =
  | {type:'key';usage:number;pressed:boolean}
  | {type:'button';mask:1|2|4|8|16;pressed:boolean}
  | {type:'wheel';delta:-1|1}
  | {type:'delay';milliseconds:number};

export interface MchoseMacroEncoding {
  wireButtonIndex:number;
  vendorMode:0|1|2|3;
  delayOverrideMs?:number;
  rows:readonly MchoseMacroRow[];
}

export const MCHOSE_MACRO_CONDITIONS = [0x2001,0x4001,0x0001,0x6001] as const;
const keyUsages=new Set(MCHOSE_KEYBOARD_USAGES.map(row=>row.usage));
const buttonMasks=new Set([1,2,4,8,16]);
const integer=(value:number,min:number,max:number)=>Number.isInteger(value)&&value>=min&&value<=max;
function checkButton(index:number):void {
  if(!integer(index,0,5))throw new Error('Invalid MCHOSE wire button index.');
}
function press(value:boolean):void {
  if(typeof value!=='boolean')throw new Error('Expected a macro press state.');
}

/** Rows are already inverted on the wire; mouse/wheel trailing zero is literal. */
export function encodeMchoseMacroRows(rows:readonly MchoseMacroRow[]):Uint8Array<ArrayBuffer> {
  if(!Array.isArray(rows)||rows.length<1||rows.length>255)throw new Error('The SET55 count field requires 1 to 255 rows.');
  const bytes:number[]=[];
  for(const row of rows){
    if(!row||typeof row!=='object')throw new Error('Invalid MCHOSE macro row.');
    switch(row.type){
      case 'key':
        if(!keyUsages.has(row.usage))throw new Error('Unmapped MCHOSE macro key.');
        press(row.pressed);bytes.push(255,(row.pressed?0x81:0x01)^255,row.usage^255,255);break;
      case 'button':
        if(!buttonMasks.has(row.mask))throw new Error('Unmapped MCHOSE macro button.');
        press(row.pressed);bytes.push(255,(row.pressed?0x88:0x08)^255,row.mask^255,0);break;
      case 'wheel':
        if(row.delta!==1&&row.delta!==-1)throw new Error('Invalid MCHOSE macro wheel direction.');
        bytes.push(255,0x05^255,(row.delta===1?1:255)^255,0);break;
      case 'delay':
        if(!integer(row.milliseconds,0,65535))throw new Error('Macro delay does not fit the source uint16 field.');
        bytes.push(255,0x0f^255,(row.milliseconds&255)^255,(row.milliseconds>>>8)^255);break;
      default:throw new Error('Unknown MCHOSE macro row type.');
    }
  }
  return Uint8Array.from(bytes);
}

export function encodeMchoseMacroUpload(input:MchoseMacroEncoding):Uint8Array<ArrayBuffer>[] {
  if(!input||typeof input!=='object')throw new Error('Invalid MCHOSE macro input.');
  checkButton(input.wireButtonIndex);
  if(!integer(input.vendorMode,0,3))throw new Error('Unmapped MCHOSE macro condition.');
  const delay=input.delayOverrideMs??0;
  if(!integer(delay,0,65535))throw new Error('Invalid MCHOSE macro delay override.');
  const data=encodeMchoseMacroRows(input.rows),condition=MCHOSE_MACRO_CONDITIONS[input.vendorMode];
  const packets:Uint8Array<ArrayBuffer>[]=[];
  function packet(header:number[],part:Uint8Array):void {
    const bytes=new Uint8Array(64).fill(255);
    bytes.set(header.map(value=>value^255));bytes.set(part,header.length);packets.push(bytes);
  }
  // The vendor keeps length=58 even for a short final first packet.
  packet([0x55,input.wireButtonIndex,Number(data.length>52),0,0,58,1,condition&255,condition>>>8,delay&255,delay>>>8,input.rows.length],data.slice(0,52));
  for(let offset=52;offset<data.length;offset+=58){
    const part=data.slice(offset,offset+58),wireOffset=offset+6;
    packet([0x55,input.wireButtonIndex,Number(offset+part.length<data.length),wireOffset&255,wireOffset>>>8,part.length],part);
  }
  return packets;
}

/** Command 53 stores a name separately from command 55's macro contents. */
export function encodeMchoseMacroName(wireButtonIndex:number,name:string):Uint8Array<ArrayBuffer> {
  checkButton(wireButtonIndex);
  if(typeof name!=='string'||name.includes('\0'))throw new Error('Invalid MCHOSE macro name.');
  const text=new TextEncoder().encode(name);
  if(text.length>61)throw new Error('Macro name does not fit a 64-byte feature report.');
  const packet=new Uint8Array(64).fill(255);packet.set([0x53,wireButtonIndex,text.length].map(value=>value^255));
  text.forEach((byte,index)=>{packet[index+3]=byte^255;});return packet;
}
