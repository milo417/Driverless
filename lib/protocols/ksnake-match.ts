import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { KSNAKE_CANDIDATES, KSNAKE_HARDWARE_SOURCE, KSNAKE_MODEL_SOURCE, KSNAKE_PANEL_SOURCE } from './ksnake-candidates';

export interface KsnakeAdapterMatch extends RuntimeAdapterMatch {
  adapterId:'ksnake-x11-config';connection:'wired'|'receiver';writeMode:'experimental-device';
  inputBytes:number;pollingRates:readonly number[];
}

export function reportBytes(report:HidReport):number {
  if(!report || !Array.isArray(report.items) || !report.items.length || report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){if(!item || !Number.isInteger(item.reportSize)||!Number.isInteger(item.reportCount)||item.reportSize<1||item.reportSize>32||item.reportCount<1||item.reportCount>1024)return -1;bits+=item.reportSize*item.reportCount;}
  return bits%8?-1:bits/8;
}

export function matchKsnakeAdapter(device:HidDevice):KsnakeAdapterMatch|null {
  const candidate=device&&KSNAKE_CANDIDATES.find(row=>row.vendorId===device.vendorId&&row.productId===device.productId);
  if(!candidate || !Array.isArray(device.collections)||!device.collections.length||device.collections.length>64)return null;
  const queue:{node:HidCollection;depth:number}[]=device.collections.map(node=>({node,depth:0}));
  let visited=0,channels=0,inputBytes=0;
  while(queue.length){
    const {node,depth}=queue.shift()!;
    if(++visited>64||depth>8||!node||!Array.isArray(node.children)||!Array.isArray(node.inputReports)||!Array.isArray(node.outputReports))return null;
    if(node.usagePage===0xff01&&node.usage===0x10){
      const inputs=node.inputReports.filter(report=>report?.reportId===0),outputs=node.outputReports.filter(report=>report?.reportId===0);
      if(inputs.length!==1||outputs.length!==1||reportBytes(outputs[0])!==64)return null;
      const length=reportBytes(inputs[0]);if(length<56||length>64)return null;
      channels++;inputBytes=length;
    }
    queue.push(...node.children.map(node=>({node,depth:depth+1})));
  }
  if(channels!==1)return null;
  return {...candidate,adapterId:'ksnake-x11-config',writeMode:'experimental-device',hardwareVerified:false,inputBytes,evidence:[KSNAKE_PANEL_SOURCE,KSNAKE_MODEL_SOURCE,KSNAKE_HARDWARE_SOURCE]};
}
