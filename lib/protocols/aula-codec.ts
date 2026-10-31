import {decodeEepromScalar,decodeEepromRate,encodeEepromConfigWrite,encodeEepromHandshake,encodeEepromRateScalarWrite,encodeEepromSensorModeWrite} from './eeprom16-codec';

export const AULA_PIDS=[62737,62933,64310,64309] as const;
export const AULA_SLEEP_SECONDS=[10,30,60,120,180,300,600,900] as const;
export const AULA_ADDRESSES={'motion-sync':171,'angle-snapping':175,ripple:177,lod:10,debounce:169,sleep:173,'polling-rate':0,'sensor-mode':185} as const;
export const AULA_RATES=[125,250,500,1000,2000,4000,8000] as const;
export type AulaSetting=keyof typeof AULA_ADDRESSES;
export interface AulaIdentity {cid:number;mid:number;type:number;model:string;connection:'wired'|'receiver'}
export interface AulaDpiState {count:number;active:number;stages:number[]}
export const AULA_DPI_LIMITS=Object.freeze({min:100,max:26000,step:100,slots:8});
const models:Record<string,string>={'5:2':'V1','5:0':'V1','4:3':'V1 Pro','4:5':'V1 Pro','8:2':'V3','8:0':'V3','7:3':'V3 Pro','7:5':'V3 Pro','9:0':'V3 SE','9:2':'V3 SE'};

export function encodeAulaIdentityRead():Uint8Array<ArrayBuffer>{
  return encodeEepromHandshake(Uint8Array.of(211,49,94,112));
}
export function decodeAulaIdentity(data:Uint8Array):AulaIdentity{
  if(data.length<7||data[4]!==132||!Object.hasOwn(models,`${data[5]}:${data[6]}`))throw new Error('Unrecognized AULA native identity.');
  const [cid,mid,type]=data.slice(4,7);
  return {cid,mid,type,model:`AULA ${models[`${mid}:${type}`]}`,connection:type===0||type===5?'receiver':'wired'};
}
export function validAulaSetting(setting:AulaSetting,value:number):boolean{
  if(!Object.hasOwn(AULA_ADDRESSES,setting)||!Number.isInteger(value))return false;
  if(setting==='sleep')return AULA_SLEEP_SECONDS.some(seconds=>seconds===value);
  if(setting==='polling-rate')return AULA_RATES.some(rate=>rate===value);
  if(setting==='lod')return value===1||value===2;
  if(setting==='debounce')return value>=0&&value<=15;
  return value===0||value===1;
}
export function decodeAulaSetting(bytes:Uint8Array,setting:AulaSetting):number{
  const raw=decodeEepromScalar(bytes,AULA_ADDRESSES[setting]);
  const value=setting==='sleep'?raw*10:setting==='polling-rate'?decodeEepromRate(raw):raw;
  if(!validAulaSetting(setting,value))throw new Error(`Unrecognized AULA ${setting} value.`);
  return value;
}
export function encodeAulaSetting(setting:AulaSetting,value:number):Uint8Array<ArrayBuffer>{
  if(!validAulaSetting(setting,value))throw new Error(`Unsupported AULA ${setting} value.`);
  if(setting==='polling-rate')return encodeEepromRateScalarWrite(value);
  if(setting==='sensor-mode')return encodeEepromSensorModeWrite(value);
  const raw=setting==='sleep'?value/10:value;
  return encodeEepromConfigWrite(AULA_ADDRESSES[setting],Uint8Array.of(raw,(85-raw)&255));
}
export function aulaPollingOptions(pid:number,identity:AulaIdentity):number[]{
  const maximum=[64310,64309].includes(pid)&&[3,5].includes(identity.type)?8000:1000;
  return AULA_RATES.filter(rate=>rate<=maximum);
}

/** Original native Mouse-Btys7r-O init explicitly selects the 3395 transport
 * for these endpoints. Admit the reviewed V1/V3 and Pro identity lanes only;
 * V3 SE and FB35 have no sensor-specific DPI conclusion in this review. */
export function aulaDpiScope(pid:number,identity:AulaIdentity):boolean{
  if(identity.cid!==132)return false;
  return (pid===62737&&identity.type===2&&[5,8].includes(identity.mid))||
    (pid===62933&&identity.type===0&&[5,8].includes(identity.mid))||
    (pid===64310&&identity.type===3&&[4,7].includes(identity.mid));
}
function validAulaDpi(value:number):boolean{
  return Number.isInteger(value)&&value>=AULA_DPI_LIMITS.min&&value<=AULA_DPI_LIMITS.max&&value%AULA_DPI_LIMITS.step===0;
}
/** Decode only the common base encoding that the original writer produces:
 * two equal low bytes, matching high-bit nibbles, no extension-mode flags.
 * Unknown/asymmetric enabled slots stay opaque rather than being normalized. */
export function decodeAulaDpi(bytes:Uint8Array,known:Uint8Array,pid:number,identity:AulaIdentity):AulaDpiState{
  if(!aulaDpiScope(pid,identity))throw new Error('AULA DPI sensor/model lane is outside the reviewed scope.');
  if(bytes.length!==260||known.length!==260||known.some(value=>value!==1))throw new Error('AULA DPI requires complete independent configuration readback.');
  const count=decodeEepromScalar(bytes,2),active=decodeEepromScalar(bytes,4);
  if(count<1||count>AULA_DPI_LIMITS.slots||active>=count)throw new Error('Invalid AULA DPI count or active stage.');
  const stages=Array.from({length:count},(_,index)=>{
    const record=bytes.slice(12+index*4,16+index*4),flags=record[2];
    if((record.reduce((sum,value)=>sum+value,0)&255)!==85||record[0]!==record[1]||
      (flags&0x33)!==0||(flags&15)!==(flags>>>4))throw new Error('AULA DPI record is asymmetric, extended or has an invalid checksum.');
    const dpi=(record[0]+((flags>>>2)&3)*256+1)*50;
    if(!validAulaDpi(dpi))throw new Error('AULA stored DPI is outside the reviewed target range.');
    return dpi;
  });
  return {count,active,stages};
}
function aulaDpiPacket(address:number,data:Uint8Array):Uint8Array<ArrayBuffer>{
  if(!((address===4&&data.length===2)||(address>=12&&address<=40&&(address-12)%4===0&&data.length===4)))throw new Error('Unsupported AULA DPI write range.');
  const packet=new Uint8Array(16);packet.set([7,0,address>>>8,address&255,data.length]);packet.set(data,5);
  packet[15]=(85-8-packet.subarray(0,15).reduce((sum,value)=>sum+value,0))&255;
  return packet;
}
/** Original Set_MS_DPIValue: exactly one four-byte record, never a whole page. */
export function encodeAulaDpiStage(index:number,value:number,count:number):Uint8Array<ArrayBuffer>{
  if(!Number.isInteger(count)||count<1||count>8||!Number.isInteger(index)||index<0||index>=count||!validAulaDpi(value))throw new Error('Unsupported AULA DPI stage or value.');
  const code=value/50-1,low=code&255,high=code>>>8,flags=(high<<2)|(high<<6);
  return aulaDpiPacket(12+index*4,Uint8Array.of(low,low,flags,(85-low-low-flags)&255));
}
export function encodeAulaActiveDpiStage(index:number,count:number):Uint8Array<ArrayBuffer>{
  if(!Number.isInteger(count)||count<1||count>8||!Number.isInteger(index)||index<0||index>=count)throw new Error('Unsupported AULA active DPI stage.');
  return aulaDpiPacket(4,Uint8Array.of(index,(85-index)&255));
}
