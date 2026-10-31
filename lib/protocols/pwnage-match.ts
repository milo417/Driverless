import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { pwnageModel } from './pwnage-models';

export function matchPwnageAdapter(device:HidDevice):RuntimeAdapterMatch|null{
  const model=device&&pwnageModel(device.productId);
  if(!device||device.vendorId!==0x3662||!model||!Array.isArray(device.collections))return null;
  if(device.collections.some(c=>!c||!Array.isArray(c.featureReports)))return null;
  const reports=device.collections.flatMap(c=>c.featureReports.filter(r=>r?.reportId===0).map(report=>({collection:c,report})));
  if(reports.length!==1)return null;
  const {collection,report}=reports[0];
  if(!Number.isInteger(collection.usagePage)||collection.usagePage<0xff00||collection.usagePage>0xffff||!Array.isArray(report.items)||!report.items.length||report.items.some(i=>!i||!Number.isInteger(i.reportSize)||!Number.isInteger(i.reportCount)||i.reportSize<1||i.reportCount<1))return null;
  if(report.items.reduce((sum,i)=>sum+i.reportSize*i.reportCount,0)!==512)return null;
  return {adapterId:'pwnage-stormbreaker-v2',model:model.model,vendorId:device.vendorId,productId:device.productId,
    connection:device.productId===model.wired?'wired':'receiver',discovery:'protocol-handshake',hardwareVerified:false,writeMode:'experimental-device',
    evidence:['Pwnage native Hub apps/hub/index.js SHA256 e3b659bbb05f197fde39421aabc692bd1dc3913e7772e2e44f813af27d30ca8e',
      'Original rust_app_bg.wasm SHA256 66d3e468d724e1a7bbe1bab2c84786c5afbf07757703b59f7d6244a9c100d913']};
}
