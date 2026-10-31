import type { HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { groupSelectedFeatureInterfaces } from './hid-feature-group';
import { HTM_COMMAND_REPORT, HTM_DATA_REPORT } from './gwolves-htm-codec';

export const HTM_ENDPOINTS = [
  {vendorId:0x258a,productId:0x0027,model:'Legacy HTM-compatible endpoint'},
  {vendorId:0x33e4,productId:0x6101,model:'G-Wolves legacy HTM endpoint'},
  {vendorId:0x33e4,productId:0x6102,model:'G-Wolves legacy HTM endpoint'},
] as const;

export const SOURCE='https://cdn.shopifycdn.net/s/files/1/0540/7981/5877/files/G-Wolves_HTM_Setup_V1.0.5_20240528.exe?v=1719320390';

export const endpoint=(device:HidDevice)=>device&&HTM_ENDPOINTS.find(row=>row.vendorId===device.vendorId&&row.productId===device.productId);

export function bytes(report:HidReport):number {
  if(!Array.isArray(report.items)||!report.items.length||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){
    if(!item||!Number.isInteger(item.reportSize)||!Number.isInteger(item.reportCount)||item.reportSize<1||item.reportSize>32||item.reportCount<1||item.reportCount>4096)return -1;
    bits+=item.reportSize*item.reportCount;
  }
  return bits%8?-1:bits/8;
}

export function matchHtmAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const row=endpoint(device);
  if(!row||!Array.isArray(device.collections)||!device.collections.length||device.collections.length>32)return null;
  const queue=device.collections.map(node=>({node,depth:0}));let count=0,command=0,data=0;
  while(queue.length){
    const {node,depth}=queue.shift()!;
    if(++count>64||depth>8||!node||!Array.isArray(node.children)||!Array.isArray(node.featureReports))return null;
    let controls=0;
    for(const report of node.featureReports){
      if(report?.reportId!==HTM_COMMAND_REPORT&&report?.reportId!==HTM_DATA_REPORT)continue;
      if(++controls>1)return null;
      if(depth!==0||node.usagePage!==0xff00||node.usage!==1||bytes(report)!==(report.reportId===HTM_COMMAND_REPORT?5:519))return null;
      if(report.reportId===HTM_COMMAND_REPORT)command++;else data++;
    }
    queue.push(...node.children.map(child=>({node:child,depth:depth+1})));
  }
  if(command!==1||data!==1)return null;
  return {adapterId:'gwolves-htm-readback',...row,connection:'wired',discovery:'protocol-handshake',hardwareVerified:false,writeMode:'read-only',evidence:[SOURCE]};
}

export function groupHtmChooserSelection(devices:readonly HidDevice[]):HidDevice|null {
  if(devices.length<2||!endpoint(devices[0])||devices.some(device=>device.vendorId!==devices[0].vendorId||device.productId!==devices[0].productId||!Array.isArray(device.collections)))return null;
  const carrying=(id:number)=>devices.filter(device=>device.collections.some(collection=>collection?.featureReports?.some(report=>report?.reportId===id)));
  const command=carrying(HTM_COMMAND_REPORT),data=carrying(HTM_DATA_REPORT);
  if(command.length!==1||data.length!==1||command[0]===data[0])return null;
  const group=groupSelectedFeatureInterfaces(devices,new Map([[HTM_COMMAND_REPORT,command[0]],[HTM_DATA_REPORT,data[0]]]));
  return matchHtmAdapter(group)?group:null;
}
