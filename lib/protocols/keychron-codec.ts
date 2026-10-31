import type {DeviceKeyboardBinding} from './settings-types';

// Independently encoded wire facts from the M6 public protocol review.
export const KEYCHRON_M6_DPI = {min:100,max:26000,step:50} as const;
export const KEYCHRON_M6_RATES = [125,500,1000] as const;
export type KeychronM6Operation = 'dpi'|'dpi-stage'|'active-stage'|'polling-rate'|'sleep-timeout'|'lift-off-distance'|'motion-sync'|'angle-snapping'|'ripple-control';
export interface KeychronReceiverIdentity {
  raw:Uint8Array<ArrayBuffer>; activeSlot:number;
  slots:{slot:number;vendorId:number;productId:number;active:boolean}[];
}
export interface KeychronM6Metadata {
  raw:Uint8Array<ArrayBuffer>; version:number; workMode:0|1;
}
export interface KeychronM6Status {
  raw:Uint8Array<ArrayBuffer>; workMode:0|1; profile:number;
  activeStage:number; dpiLevels:number[]; stageCount:number; dpiStep:number; stages:number[];
  pollingLevels:number[]; metadata?:KeychronM6Metadata;
  pollingIndex:number; pollingCodes:number[]; rate?:number;
  lod?:number;
  sleepMinutes?:number;
  batteryPercent?:number; charging:boolean;
  receiver?:KeychronReceiverIdentity;
  buttons?:KeychronButtonRecord[];
}
export function validKeychronDpi(value:number):boolean {
  return Number.isInteger(value) && value>=100 && value<=26000 && value%50===0;
}
export function encodeKeychronStatus():Uint8Array<ArrayBuffer> {
  const bytes=new Uint8Array(63); bytes[0]=6; return bytes;
}
// Official Launcher FFC1 receiver command: B5/03, B6/03, three five-byte slots.
export function encodeKeychronReceiver():Uint8Array<ArrayBuffer> {
  const bytes=new Uint8Array(20);bytes[0]=3;return bytes;
}
export function encodeKeychronSleepRead():Uint8Array<ArrayBuffer> {
  const bytes=new Uint8Array(20);bytes.set([0x0a,0x02]);return bytes;
}
export function encodeKeychronSleepWrite(minutes:number):Uint8Array<ArrayBuffer> {
  if(!Number.isInteger(minutes) || minutes<1 || minutes>240)throw new Error('Unsupported Keychron M6 sleep timeout.');
  const bytes=new Uint8Array(20);bytes.set([0x0a,0x01,minutes]);return bytes;
}
export function decodeKeychronSleep(view:DataView):number {
  if(!(view instanceof DataView) || view.byteLength<3 || view.byteLength>63 || view.getUint8(0)!==0x0a)throw new Error('Invalid Keychron M6 sleep reply.');
  return view.getUint8(2);
}
export function decodeKeychronReceiver(view:DataView):KeychronReceiverIdentity {
  if(!(view instanceof DataView) || view.byteLength<17 || view.byteLength>63 || view.getUint8(0)!==3)throw new Error('Invalid Keychron receiver identity reply.');
  const raw=Uint8Array.from(new Uint8Array(view.buffer,view.byteOffset,view.byteLength));
  const count=raw[1];
  if(count<1 || count>3)throw new Error('Unsupported Keychron receiver slot count.');
  const slots=[2,7,12].map((offset,slot)=>{
    const status=raw[offset+4];
    if(status>1 || (slot>=count && status!==0))throw new Error('Invalid Keychron receiver slot status.');
    return {slot,vendorId:raw[offset]|raw[offset+1]<<8,productId:raw[offset+2]|raw[offset+3]<<8,active:status===1};
  });
  const active=slots.filter(slot=>slot.active);
  if(active.length!==1 || active[0].vendorId!==0x3434 || active[0].productId!==0xd060)throw new Error('Receiver must identify exactly one active Keychron M6 (3434:D060).');
  return {raw,activeSlot:active[0].slot,slots};
}
export function encodeKeychronMetadata(workMode:0|1):Uint8Array<ArrayBuffer> {
  if(workMode!==0&&workMode!==1)throw new Error('Invalid Keychron work mode.');
  const bytes=new Uint8Array(20);bytes.set([2,workMode]);return bytes;
}
export class KeychronMetadataTargetError extends Error {}
export function decodeKeychronMetadata(view:DataView,workMode:0|1):KeychronM6Metadata {
  if((workMode!==0&&workMode!==1)||!(view instanceof DataView)||view.byteLength<16||view.byteLength>63||view.getUint8(0)!==2)throw new Error('Invalid Keychron M6 metadata reply.');
  const raw=Uint8Array.from(new Uint8Array(view.buffer,view.byteOffset,view.byteLength));
  const word=(offset:number)=>view.getUint16(offset,true),version=word(1);
  if(word(3)!==0x3434||word(5)!==0xd060||(raw[9]&7)!==workMode)throw new KeychronMetadataTargetError('Keychron M6 metadata target or work mode disagrees.');
  if(!version)throw new Error('Keychron M6 protocol version is unavailable.');
  return {raw,version,workMode};
}
export function decodeKeychronStatus(view:DataView,workMode:0|1=0,metadata?:KeychronM6Metadata):KeychronM6Status {
  if (!(view instanceof DataView) || view.byteLength!==63 || view.getUint8(0)!==6 || ![0,1].includes(workMode)) throw new Error('Invalid Keychron M6 status report.');
  const raw=Uint8Array.from(new Uint8Array(view.buffer,view.byteOffset,view.byteLength));
  const dpiLevels=Array.from(raw.slice(2,5),value=>value&15),pollingLevels=Array.from(raw.slice(2,5),value=>value>>>4);
  const activeStage=dpiLevels[workMode],pollingIndex=pollingLevels[workMode],count=raw[49],sleepMinutes=raw[18];
  const values=Array.from({length:5},(_,i)=>view.getUint16(5+i*2,true));
  const stages=activeStage<=4&&values.every(validKeychronDpi)?values:[];
  const codes=count>=1&&count<=6&&pollingIndex<count?[...raw.slice(43,43+count)]:[];
  const pollingCodes=codes.every(code=>code<=2)?codes:[];
  const battery=raw[19]&127,lod=raw[15]&3;
  const status:KeychronM6Status={raw,workMode,profile:raw[1],activeStage,dpiLevels,stageCount:raw[16],dpiStep:raw[42]||50,stages,pollingLevels,pollingIndex,pollingCodes,
    ...([1,2].includes(lod)?{lod}:{}),
    ...(sleepMinutes>=1&&sleepMinutes<=240?{sleepMinutes}:{}),
    ...(battery<=100?{batteryPercent:battery}:{}),charging:!!(raw[19]&128)};
  if(metadata)status.metadata=decodeKeychronMetadata(new DataView(metadata.raw.buffer,metadata.raw.byteOffset,metadata.raw.byteLength),workMode);
  status.rate=keychronPollingRate(status);return status;
}
export function keychronMetadataFeature(status:KeychronM6Status,flag:1|2|3|4):number|undefined {
  if(!status.metadata)return;
  const metadata=decodeKeychronMetadata(new DataView(status.metadata.raw.buffer,status.metadata.raw.byteOffset,status.metadata.raw.byteLength),status.workMode);
  return metadata.version>=6?metadata.raw[[11,12,13,15][flag-1]]:flag===4?0:status.raw[flag===1?26:flag===2?53:60];
}
export function keychronPollingRate(status:KeychronM6Status):number|undefined {
  const flag=keychronMetadataFeature(status,1),planes=keychronMetadataFeature(status,3);if(flag===undefined||planes===undefined||planes&2)return;
  if(flag&16)return KEYCHRON_M6_RATES[status.pollingCodes[status.pollingIndex]];
  return status.raw[49]>=1&&status.raw[49]<=3&&status.pollingIndex<status.raw[49]?KEYCHRON_M6_RATES[status.pollingIndex]:undefined;
}
export function keychronMetadataFlags(status:KeychronM6Status):number|undefined {
  return keychronMetadataFeature(status,3);
}
export function keychronDpiWritable(status:KeychronM6Status):boolean {
  const flags=keychronMetadataFlags(status);
  return flags!==undefined&&!(flags&1)&&status.stageCount===5&&status.dpiStep===50&&status.stages.length===5
    &&status.dpiLevels.every(value=>value===status.activeStage&&value<5);
}
export function keychronPollingWritable(status:KeychronM6Status):boolean {
  const flags=keychronMetadataFlags(status);
  const gears=keychronMetadataFeature(status,1);
  const canonical=status.raw[49]>=1&&status.raw[49]<=3&&status.pollingCodes.length===status.raw[49]&&status.pollingCodes.every((code,index)=>code===index);
  const sorted=status.pollingCodes.every((code,index)=>index===0||code>=status.pollingCodes[index-1]);
  return sorted&&flags!==undefined&&gears!==undefined&&!(flags&2)&&status.rate!==undefined&&status.pollingCodes.length>0
    &&(!!(gears&16)||canonical)&&status.pollingLevels[0]===status.pollingLevels[1];
}
// Compare every status byte except identified battery/charging telemetry.
// Unidentified fields stay conservative: a change requires another read.
export function keychronConfigurationKey(status:KeychronM6Status):string {
  return Array.from(status.raw,(byte,index)=>index===19?0:byte).join(',')+'|'+(status.receiver?Array.from(status.receiver.raw).join(','):'')+'|'+(status.metadata?Array.from(status.metadata.raw).join(','):'')+'|'+JSON.stringify(status.buttons?.map(row=>[row.index,...row.raw]));
}
export function encodeKeychronWrite(status:KeychronM6Status, operation:KeychronM6Operation,value:number, stage?:number):{packet:Uint8Array<ArrayBuffer>;expected:KeychronM6Status} {
  const baseline=decodeKeychronStatus(new DataView(status.raw.buffer,status.raw.byteOffset,status.raw.byteLength),status.workMode,status.metadata);
  if(status.metadata)baseline.metadata=decodeKeychronMetadata(new DataView(status.metadata.raw.buffer,status.metadata.raw.byteOffset,status.metadata.raw.byteLength),baseline.workMode);
  if(status.receiver)baseline.receiver=decodeKeychronReceiver(new DataView(status.receiver.raw.buffer,status.receiver.raw.byteOffset,status.receiver.raw.byteLength));
  if(status.buttons)baseline.buttons=structuredClone(status.buttons);
  const performance=['lift-off-distance','motion-sync','angle-snapping','ripple-control'].includes(operation);
  if(!baseline.metadata)throw new Error('Keychron M6 control metadata is unavailable. Refresh before editing.');
  const packet=new Uint8Array(20), expectedRaw=baseline.raw.slice();
  if(operation==='dpi' || operation==='dpi-stage' || operation==='active-stage') {
    if(!keychronDpiWritable(baseline))throw new Error('Keychron M6 linked five-stage DPI readback is unavailable or mode selections disagree.');
    const active=operation==='active-stage'?value:baseline.activeStage;
    const target=operation==='dpi-stage'?stage:baseline.activeStage;
    if(!Number.isInteger(active) || active<0 || active>=baseline.stages.length) throw new Error('Keychron M6 active DPI stage is unavailable.');
    if(operation!=='active-stage' && (!validKeychronDpi(value) || !Number.isInteger(target) || target!<0 || target!>=baseline.stages.length)) throw new Error('Keychron M6 DPI stage or value is unavailable.');
    packet[0]=0x40;packet.fill(active,1,4);packet[14]=baseline.stages.length;
    const values=[...baseline.stages];if(operation!=='active-stage')values[target!]=value;
    values.forEach((dpi,i)=>new DataView(packet.buffer).setUint16(4+2*i,dpi,true));
    for(let index=2;index<=4;index++)expectedRaw[index]=(expectedRaw[index]&0xf0)|active;
    if(operation!=='active-stage')new DataView(expectedRaw.buffer).setUint16(5+2*target!,value,true);
  } else if(operation==='polling-rate') {
    const index=baseline.rate===value?baseline.pollingIndex:baseline.pollingCodes.findIndex(code=>KEYCHRON_M6_RATES[code]===value);
    if(!keychronPollingWritable(baseline)||index<0) throw new Error('Polling rate is not present in a writable nonseparate Keychron M6 device table.');
    packet.set([0x41,index,index]);packet.set(baseline.raw.slice(43,49),3);packet[9]=baseline.pollingCodes.length;
    for(let offset=2;offset<=3;offset++)expectedRaw[offset]=(index<<4)|(expectedRaw[offset]&15);
  } else if(operation==='sleep-timeout') {
    if(status.sleepMinutes===undefined||baseline.sleepMinutes===undefined)throw new Error('Keychron M6 sleep timeout is unavailable in the displayed settings.');
    packet.set(encodeKeychronSleepWrite(value));
    expectedRaw[18]=value;
  } else if(performance) {
    if(baseline.lod===undefined)throw new Error('Keychron M6 sensor settings are unavailable in the displayed settings.');
    if(operation==='lift-off-distance'){
      if(![1,2].includes(value))throw new Error('Unsupported Keychron M6 lift-off distance.');
      expectedRaw[15]=(expectedRaw[15]&0xfc)|value;
    }else{
      if(![0,1].includes(value))throw new Error('Unsupported Keychron M6 processing value.');
      const mask=operation==='motion-sync'?0x10:operation==='angle-snapping'?0x08:0x04;
      expectedRaw[15]=(expectedRaw[15]&~mask)|(value?mask:0);
    }
    packet[0]=0x42;packet[1]=expectedRaw[15]&3;
    packet[2]=expectedRaw[15]&0x04?1:2;
    packet[3]=expectedRaw[15]&0x08?1:2;
    packet[4]=expectedRaw[15]&0x10?1:2;
    packet[6]=((baseline.raw[15]>>6)&1)+1;
    packet[8]=(baseline.raw[52]&1)+1;
    packet[11]=baseline.raw[61];
  } else throw new Error('Unsupported Keychron M6 operation.');
  const expected=decodeKeychronStatus(new DataView(expectedRaw.buffer),baseline.workMode,baseline.metadata);
  if(baseline.receiver)expected.receiver=baseline.receiver;
  if(baseline.buttons)expected.buttons=structuredClone(baseline.buttons);
  return {packet,expected};
}

/** Fixed-five linked table: capture row identities before any axis getter runs. */
export function encodeKeychronDpiTable(status:KeychronM6Status,stages:{x:number;y:number}[]):{packet:Uint8Array<ArrayBuffer>;expected:KeychronM6Status} {
  // Capture the complete status first; caller accessors cannot select a newer baseline.
  const baseline=decodeKeychronStatus(new DataView(status.raw.buffer,status.raw.byteOffset,status.raw.byteLength),status.workMode,status.metadata);
  if(status.receiver)baseline.receiver=decodeKeychronReceiver(new DataView(status.receiver.raw.buffer,status.receiver.raw.byteOffset,status.receiver.raw.byteLength));
  if(status.buttons)baseline.buttons=structuredClone(status.buttons);
  if(!keychronDpiWritable(baseline))throw new Error('Keychron M6 linked five-stage DPI table is unavailable.');
  if(!Array.isArray(stages)||stages.length!==5)throw new Error('Keychron M6 requires exactly five linked DPI rows.');
  const rows=[stages[0],stages[1],stages[2],stages[3],stages[4]];
  const values=rows.map(row=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||Reflect.ownKeys(row).length!==2||!Object.hasOwn(row,'x')||!Object.hasOwn(row,'y'))throw new Error('Invalid Keychron M6 DPI table row.');
    const x=row.x,y=row.y;
    if(!validKeychronDpi(x)||!validKeychronDpi(y)||x!==y)throw new Error('Keychron M6 DPI table requires linked values on the supported grid.');
    return x;
  });
  const packet=new Uint8Array(20),raw=baseline.raw.slice();packet[0]=0x40;packet.fill(baseline.activeStage,1,4);packet[14]=5;
  const packetView=new DataView(packet.buffer),rawView=new DataView(raw.buffer);
  values.forEach((value,index)=>{packetView.setUint16(4+2*index,value,true);rawView.setUint16(5+2*index,value,true);});
  const expected=decodeKeychronStatus(new DataView(raw.buffer),baseline.workMode,baseline.metadata);
  if(baseline.receiver)expected.receiver=baseline.receiver;
  if(baseline.buttons)expected.buttons=structuredClone(baseline.buttons);
  return {packet,expected};
}

/** Exact original M6 D060 definition, not another Launcher mouse's layout. */
export const KEYCHRON_M6_BUTTONS = Object.freeze([
  { index:0, name:'Left click',zh:'左键' }, { index:2, name:'Right click',zh:'右键' }, { index:1, name:'Middle click',zh:'中键' },
  { index:4, name:'Forward',zh:'前进' }, { index:3, name:'Back',zh:'后退' }, { index:9, name:'Tilt left',zh:'滚轮左倾' },
  { index:8, name:'Tilt right',zh:'滚轮右倾' }, { index:10, name:'Side scroll right',zh:'侧滚轮向右' }, { index:11, name:'Side scroll left',zh:'侧滚轮向左' },
  { index:14, name:'Scroll up',zh:'向上滚动' }, { index:13, name:'Scroll down',zh:'向下滚动' },
] as const);
export interface KeychronButtonRecord { index:number; raw:Uint8Array<ArrayBuffer> }
export const KEYCHRON_M6_BUTTON_ACTIONS = Object.freeze([
  {id:'device.default',name:'Device default',zh:'设备默认',type:0,value:0},
  {id:'mouse.left',name:'Left click',zh:'左键',type:1,value:0x010000},
  {id:'mouse.right',name:'Right click',zh:'右键',type:1,value:0x020000},
  {id:'mouse.middle',name:'Middle click',zh:'中键',type:1,value:0x040000},
  {id:'mouse.back',name:'Back',zh:'后退',type:1,value:0x080000},
  {id:'mouse.forward',name:'Forward',zh:'前进',type:1,value:0x100000},
  {id:'scroll.up',name:'Scroll up',zh:'向上滚动',type:1,value:0x000200},
  {id:'scroll.down',name:'Scroll down',zh:'向下滚动',type:1,value:0x00fe00},
  {id:'scroll.left',name:'Scroll left',zh:'向左滚动',type:1,value:0x0000fe},
  {id:'scroll.right',name:'Scroll right',zh:'向右滚动',type:1,value:0x000002},
  {id:'dpi.cycle',name:'Cycle DPI',zh:'循环 DPI 档位',type:5,value:1},
  {id:'dpi.next',name:'Next DPI stage',zh:'提高 DPI 档位',type:5,value:2},
  {id:'dpi.previous',name:'Previous DPI stage',zh:'降低 DPI 档位',type:5,value:3},
  {id:'disabled',name:'Disabled',zh:'禁用',type:9,value:0},
] as const);
function keychronButtonIndex(index:number):void {
  if(!KEYCHRON_M6_BUTTONS.some(row=>row.index===index))throw new Error('Unknown Keychron M6 button index.');
}
export function encodeKeychronButtonRead(index:number):Uint8Array<ArrayBuffer> {
  keychronButtonIndex(index);const packet=new Uint8Array(63);packet.set([0x62,index]);return packet;
}
export function decodeKeychronButton(view:DataView,index:number):KeychronButtonRecord {
  keychronButtonIndex(index);
  if(!(view instanceof DataView)||view.byteLength!==63||view.getUint8(0)!==0x62||view.getUint8(1)!==index)throw new Error('Invalid Keychron M6 button GET reply.');
  return {index,raw:Uint8Array.from(new Uint8Array(view.buffer,view.byteOffset,view.byteLength))};
}
export function keychronButtonAction(record:KeychronButtonRecord):string {
  if(keychronButtonKeyboard(record))return KEYCHRON_M6_KEYBOARD_ACTION;
  const bytes=record.raw;
  const value=bytes[3]===1?(bytes[4]<<16|bytes[5]<<8|bytes[6]):bytes[3]===5?bytes[4]:0;
  const used=bytes[3]===1?7:bytes[3]===5?5:4;
  return !bytes.subarray(used).some(Boolean)?KEYCHRON_M6_BUTTON_ACTIONS.find(row=>row.type===bytes[3]&&row.value===value)?.id??`opaque:${record.index}`:`opaque:${record.index}`;
}
/** A restored physical left button counts as left; other device-default functions stay opaque. */
export function keychronHasLeftClick(records:KeychronButtonRecord[]):boolean {
  return records.some(row=>keychronButtonAction(row)==='mouse.left'||row.index===0&&keychronButtonAction(row)==='device.default');
}
export function encodeKeychronButtonWrite(status:KeychronM6Status,button:number,actionId:string):{packet:Uint8Array<ArrayBuffer>;expected:KeychronM6Status} {
  const index=button-1;keychronButtonIndex(index);
  if(!status.buttons||status.buttons.length!==KEYCHRON_M6_BUTTONS.length)throw new Error('Read the complete Keychron M6 button table before editing.');
  const action=KEYCHRON_M6_BUTTON_ACTIONS.find(row=>row.id===actionId);
  if(!action)throw new Error('Unsupported Keychron M6 button action.');
  const expected=structuredClone(status),record=expected.buttons!.find(row=>row.index===index);
  if(!record)throw new Error('Read this Keychron M6 button before editing.');
  const packet=new Uint8Array(63);packet.set([0x52,index,0,action.type]);
  if(action.type===1)packet.set([action.value>>>16,(action.value>>>8)&255,action.value&255],4);
  else if(action.type===5)packet[4]=action.value;
  // No-op keeps the device's exact stored representation, including reserved data.
  if(keychronButtonAction(record)!==actionId){const header=record.raw[2];record.raw=packet.slice();record.raw[0]=0x62;record.raw[2]=header;}
  if(!keychronHasLeftClick(expected.buttons!))throw new Error('Keep at least one Keychron M6 left-click assignment.');
  return {packet,expected};
}

/** Own M6 default encoder + explicit single-key caller; combinations remain unqualified. */
export const KEYCHRON_M6_KEYBOARD_ACTION = 'keyboard.key';
const keychronKeyNames:Record<number,string> = {
  40:'Enter',41:'Escape',42:'Backspace',43:'Tab',44:'Space',45:'-',46:'=',47:'[',48:']',49:'Backslash',
  51:';',52:'Quote',53:'Backtick',54:',',55:'.',56:'/',57:'Caps Lock',70:'Print Screen',71:'Scroll Lock',72:'Pause',
  73:'Insert',74:'Home',75:'Page Up',76:'Delete',77:'End',78:'Page Down',79:'Right',80:'Left',81:'Down',82:'Up',
  83:'Num Lock',84:'Numpad /',85:'Numpad *',86:'Numpad -',87:'Numpad +',88:'Numpad Enter',98:'Numpad 0',99:'Numpad .',
};
const keychronKeyboardUsages = [4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,104,105,106,107,108,109,110,111,112,113,114,115];
export const KEYCHRON_M6_KEYBOARD_USAGES = Object.freeze(keychronKeyboardUsages.map(usage=>{
  const name=usage<=29?String.fromCharCode(usage+61):usage<=39?String((usage-29)%10)
    :usage>=58&&usage<=69?`F${usage-57}`:usage>=104?`F${usage-91}`
    :usage>=89&&usage<=97?`Numpad ${usage-88}`:keychronKeyNames[usage];
  return Object.freeze({usage,label:Object.freeze({zh:name,en:name})});
}));
export function keychronButtonKeyboard(record:KeychronButtonRecord):DeviceKeyboardBinding|undefined {
  const raw=record.raw;
  if(raw.length!==63||raw[3]!==2||raw[4]!==0||!keychronKeyboardUsages.includes(raw[5])||raw.subarray(6).some(Boolean))return;
  return {usage:raw[5],modifiers:0};
}
export function encodeKeychronKeyboardWrite(status:KeychronM6Status,button:number,binding:DeviceKeyboardBinding):{packet:Uint8Array<ArrayBuffer>;expected:KeychronM6Status} {
  if(!Number.isInteger(button))throw new Error('Unknown Keychron M6 button index.');
  const index=button-1;keychronButtonIndex(index);
  if(!binding||typeof binding!=='object'||Array.isArray(binding)||Object.keys(binding).length!==2||!Object.hasOwn(binding,'usage')||!Object.hasOwn(binding,'modifiers'))throw new Error('Choose a Keychron M6 single-key binding.');
  const {usage,modifiers}=binding;
  if(!Number.isInteger(usage)||!keychronKeyboardUsages.includes(usage)||modifiers!==0)throw new Error('Keychron M6 supports one reviewed key without modifiers.');
  if(!status.buttons||status.buttons.length!==KEYCHRON_M6_BUTTONS.length)throw new Error('Read the complete Keychron M6 button table before editing.');
  const expected=structuredClone(status),record=expected.buttons!.find(row=>row.index===index);
  if(!record||keychronButtonAction(record).startsWith('opaque:'))throw new Error('This Keychron M6 button assignment is not qualified for keyboard editing.');
  const packet=new Uint8Array(63);packet.set([0x52,index,0,2,0,usage]);
  const current=keychronButtonKeyboard(record);
  if(current?.usage!==usage){const header=record.raw[2];record.raw=packet.slice();record.raw[0]=0x62;record.raw[2]=header;}
  if(!keychronHasLeftClick(expected.buttons!))throw new Error('Keep at least one Keychron M6 left-click assignment.');
  return {packet,expected};
}
