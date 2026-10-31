import {finishDarmosharkPacket} from './darmoshark-codec';
import {DARMOSHARK_CANDIDATES} from './darmoshark-candidates';

// Exact wired definitions with a non-null light module.
export const DARMOSHARK_LIGHT_PIDS:readonly number[]=Object.freeze(DARMOSHARK_CANDIDATES.filter(row=>row.hasLightDefinition).map(row=>row.productId));
export type DarmosharkLightPages=[Uint8Array,Uint8Array];
export const DARMOSHARK_COLOR_EFFECTS=Object.freeze([
  Object.freeze({mode:0,id:'darmoshark-light-color-0',label:Object.freeze({zh:'常亮颜色',en:'Static effect color'})}),
  Object.freeze({mode:2,id:'darmoshark-light-color-2',label:Object.freeze({zh:'呼吸颜色',en:'Breathing effect color'})}),
]);
const recordLocations=[{page:0,offset:7},{page:0,offset:35},{page:1,offset:4}] as const;
export const DARMOSHARK_LIGHT_CONTROLS=Object.freeze([
  Object.freeze({key:'brightness' as const,max:5,modes:Object.freeze([0,1,2]),label:Object.freeze({zh:'亮度',en:'Brightness'})}),
  Object.freeze({key:'speed' as const,max:4,modes:Object.freeze([1,2]),label:Object.freeze({zh:'速度',en:'Speed'})}),
]);
export type DarmosharkLightControl='brightness'|'speed';
export function darmosharkLightControl(pages:DarmosharkLightPages,mode:number,key:DarmosharkLightControl):number|undefined {
  decodeDarmosharkLightMode(pages);
  const control=DARMOSHARK_LIGHT_CONTROLS.find(row=>row.key===key);
  if(!control?.modes.includes(mode))return;
  const {page,offset}=recordLocations[mode],record=pages[page].subarray(offset,offset+28);
  if(record[0]!==0||record[1]!==7||record[4]!==0||record[5]!==0)return;
  const value=record[key==='speed'?2:3];
  return value<=control.max?value:undefined;
}
export function planDarmosharkLightControl(pages:DarmosharkLightPages,mode:number,key:DarmosharkLightControl,value:number):{packet:Uint8Array;expected:DarmosharkLightPages} {
  const control=DARMOSHARK_LIGHT_CONTROLS.find(row=>row.key===key);
  if(!control||darmosharkLightControl(pages,mode,key)===undefined)throw new Error('This Darmoshark effect control is unavailable.');
  if(!Number.isInteger(value)||value<0||value>control.max)throw new Error('Invalid Darmoshark effect control value.');
  const {page,offset}=recordLocations[mode],expected:DarmosharkLightPages=[pages[0].slice(),pages[1].slice()];
  expected[page][offset+(key==='speed'?2:3)]=value;
  const packet=new Uint8Array(64);packet.set([5,0,0x9d,4,mode]);packet.set(expected[page].subarray(offset,offset+28),5);
  return {packet:finishDarmosharkPacket(packet),expected};
}
export function encodeDarmosharkLightRead(page:number):Uint8Array {
  if(page!==0&&page!==1)throw new Error('Invalid Darmoshark light page.');
  const bytes=new Uint8Array(64);bytes.set([5,page,0x83,1]);return finishDarmosharkPacket(bytes);
}
export function encodeDarmosharkLightMode(mode:number):Uint8Array {
  if(!Number.isInteger(mode)||mode<0||mode>3)throw new Error('Invalid Darmoshark light mode.');
  const bytes=new Uint8Array(64);bytes.set([5,0,0x82,5,mode]);return finishDarmosharkPacket(bytes);
}
export function decodeDarmosharkLightMode(pages:DarmosharkLightPages):number {
  if(!Array.isArray(pages)||pages.length!==2||pages.some((p,i)=>!(p instanceof Uint8Array)||p.length!==64||p[0]!==5||p[1]!==i||p[3]!==1)||pages[0][6]>3)throw new Error('Invalid Darmoshark light pages or mode.');
  return pages[0][6];
}
export function sameDarmosharkLights(a:DarmosharkLightPages|undefined,b:DarmosharkLightPages|undefined):boolean {
  if(!a||!b)return a===b;
  return a.every((p,i)=>p.slice(4,63).every((value,j)=>value===b[i][j+4]));
}
export function expectedDarmosharkLightMode(pages:DarmosharkLightPages,mode:number):DarmosharkLightPages {
  decodeDarmosharkLightMode(pages);encodeDarmosharkLightMode(mode);
  const next:DarmosharkLightPages=[pages[0].slice(),pages[1].slice()];next[0][6]=mode;return next;
}
export function darmosharkLightColor(pages:DarmosharkLightPages,mode:number):{r:number;g:number;b:number}|undefined {
  decodeDarmosharkLightMode(pages);
  if(!DARMOSHARK_COLOR_EFFECTS.some(effect=>effect.mode===mode))return;
  const {page,offset}=recordLocations[mode],record=pages[page].subarray(offset,offset+28);
  // The OEM writer fixes these bytes. Do not overwrite an unknown variant.
  if(record[0]!==0||record[1]!==7||record[4]!==0||record[5]!==0)return;
  return {r:record[6],g:record[7],b:record[8]};
}
export function planDarmosharkLightColor(pages:DarmosharkLightPages,mode:number,color:{r:number;g:number;b:number}):{packet:Uint8Array;expected:DarmosharkLightPages} {
  if(!darmosharkLightColor(pages,mode))throw new Error('This Darmoshark effect record has no verified color edit layout.');
  if(!color||Object.keys(color).length!==3||!['r','g','b'].every(key=>Object.hasOwn(color,key))
    ||![color.r,color.g,color.b].every(value=>Number.isInteger(value)&&value>=0&&value<=255))throw new Error('Invalid Darmoshark effect color.');
  const {page,offset}=recordLocations[mode],expected:DarmosharkLightPages=[pages[0].slice(),pages[1].slice()];
  expected[page].set([color.r,color.g,color.b],offset+6);
  const packet=new Uint8Array(64);packet.set([5,0,0x9d,4,mode]);
  packet.set(expected[page].subarray(offset,offset+28),5);
  return {packet:finishDarmosharkPacket(packet),expected};
}
