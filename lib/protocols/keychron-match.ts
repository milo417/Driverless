import type { HidCollection, HidDevice, HidReport } from '../hid';
import { KEYCHRON_CANDIDATES, KEYCHRON_M6_SOURCE } from './keychron-candidates';

export const KEYCHRON_LAUNCHER_SOURCE='https://launcher.keychron.com/main.66f2309431d82464.js';

export interface KeychronM6Match {
  adapterId:'keychron-m6-config';vendorId:number;productId:number;model:string;connection:'wired'|'receiver';
  writeMode:'experimental-device';hardwareVerified:false;evidence:string[];settingsOutputBytes:number;settingsInputBytes:number;
}

export function byteLength(report:HidReport):number {
  if(!report || !Array.isArray(report.items) || !report.items.length || report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items) {
    if(!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize<1 || item.reportSize>32 || item.reportCount<1 || item.reportCount>1024)return -1;
    bits+=item.reportSize*item.reportCount;
  }
  return bits%8?-1:bits/8;
}

export function matchKeychronAdapter(device:HidDevice):KeychronM6Match|null {
  if(!device || !Array.isArray(device.collections) || device.collections.length>64)return null;
  const model=KEYCHRON_CANDIDATES.find(row=>device.vendorId===row.vendorId && device.productId===row.productId);
  if(!model)return null;
  const queue:{node:HidCollection;depth:number;protectedParent:boolean}[]=device.collections.map(node=>({node,depth:0,protectedParent:false}));
  const counts=new Map<number,number>();let visited=0,controlCollections=0,match:{out:number;input:number}|undefined;
  while(queue.length) {
    const {node,depth,protectedParent}=queue.shift()!;
    if(++visited>64 || depth>8 || !node || !Array.isArray(node.children) || !Array.isArray(node.inputReports) || !Array.isArray(node.outputReports) || !Array.isArray(node.featureReports)
      || !Number.isInteger(node.usagePage) || node.usagePage<0 || node.usagePage>65535 || !Number.isInteger(node.usage) || node.usage<0 || node.usage>65535)return null;
    const protectedNode=protectedParent || node.usagePage<0xff00;
    if(node.usagePage===0xffc1 && node.usage===1)controlCollections++;
    for(const reports of [node.inputReports,node.outputReports,node.featureReports])for(const report of reports) {
      if(!report)return null;
      if([0xb3,0xb4,0xb5,0xb6].includes(report.reportId))counts.set(report.reportId,(counts.get(report.reportId)??0)+1);
    }
    const input=node.inputReports.find(r=>r.reportId===0xb4),output=node.outputReports.find(r=>r.reportId===0xb3);
    const setInput=node.inputReports.find(r=>r.reportId===0xb6),setOutput=node.outputReports.find(r=>r.reportId===0xb5);
    if(!protectedNode && node.usagePage===0xffc1 && node.usage===1 && input && output && setInput && setOutput) {
      const out=byteLength(setOutput),ack=byteLength(setInput);
      if(byteLength(input)!==63 || byteLength(output)!==63 || out<20 || out>63 || ack<(model.connection==='receiver'?17:3) || ack>63 || match)return null;
      match={out,input:ack};
    }
    queue.push(...node.children.map(node=>({node,depth:depth+1,protectedParent:protectedNode})));
  }
  if(!match || controlCollections!==1 || [0xb3,0xb4,0xb5,0xb6].some(id=>counts.get(id)!==1))return null;
  return {...model,adapterId:'keychron-m6-config',writeMode:'experimental-device',hardwareVerified:false,evidence:[KEYCHRON_M6_SOURCE,KEYCHRON_LAUNCHER_SOURCE],settingsOutputBytes:match.out,settingsInputBytes:match.input};
}
