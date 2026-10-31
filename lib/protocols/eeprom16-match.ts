import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { ATK_EEPROM_CANDIDATES, type AtkEepromCandidate } from './atk-eeprom-candidates';
import { ATK_NATIVE_CANDIDATES, ATK_NATIVE_SOURCE_SHA } from './atk-native-eeprom-data';
import { VGN_EEPROM_CANDIDATES } from './vgn-candidates';

export const ATK_SOURCE = 'https://bpcdn.atkgear.com/hub-v3/production/3.2.24/static/index-DepLl9Z8.js';

export const VGN_SOURCE = 'https://hub.vgnlab.com/assets/index-LRMymwW9.js';

export type Match = RuntimeAdapterMatch & {family:'atk'|'vgn';candidate:AtkEepromCandidate | typeof VGN_EEPROM_CANDIDATES[number]};

export function bytes(report:HidReport):number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize*item.reportCount;
  }
  return bits % 8 === 0 ? bits/8 : -1;
}

export function hasChannel(device:HidDevice):boolean {
  if (!Array.isArray(device.collections) || !device.collections.length) return false;
  const queue:{collection:HidCollection;depth:number;protectedAncestor:boolean}[] = device.collections.map(collection => ({collection,depth:0,protectedAncestor:false}));
  let count=0;let input=0;let output=0;let valid=0;
  while (queue.length) {
    const {collection:c,depth,protectedAncestor} = queue.shift()!;
    if (++count > 64 || depth > 8 || !c || !Array.isArray(c.children) || !Array.isArray(c.inputReports) || !Array.isArray(c.outputReports)) return false;
    if (!Number.isInteger(c.usagePage) || c.usagePage < 0 || c.usagePage > 65535 || !Number.isInteger(c.usage) || c.usage < 0 || c.usage > 65535) return false;
    const ins=c.inputReports.filter(r=>r?.reportId===8);const outs=c.outputReports.filter(r=>r?.reportId===8);
    input+=ins.length;output+=outs.length;
    if (!protectedAncestor && [0xff02,0xff04].includes(c.usagePage) && c.usage===2 && ins.length===1 && outs.length===1 && bytes(ins[0])===16 && bytes(outs[0])===16) valid++;
    queue.push(...c.children.map(collection=>({collection,depth:depth+1,protectedAncestor:protectedAncestor || c.usagePage<0xff00})));
  }
  return valid===1 && input===1 && output===1;
}

export function matchEeprom16Adapter(device:HidDevice):Match|null {
  if (!device || !Number.isInteger(device.vendorId) || !Number.isInteger(device.productId)) return null;
  const vgn=VGN_EEPROM_CANDIDATES.find(row=>row.vendorId===device.vendorId && row.productId===device.productId);
  const native=ATK_NATIVE_CANDIDATES.find(row=>row.vendorId===device.vendorId && row.productId===device.productId);
  const candidate=vgn ?? ATK_EEPROM_CANDIDATES.find(row=>row.vendorId===device.vendorId && row.productId===device.productId) ?? native;
  if (!candidate || !hasChannel(device)) return null;
  const family=vgn?'vgn':'atk';
  return {family,candidate,adapterId:`${family}-eeprom-config`,model:candidate.model,vendorId:device.vendorId,productId:device.productId,connection:candidate.connection,hardwareVerified:false,writeMode:'experimental-device',evidence:[vgn?VGN_SOURCE:native===candidate?`ATK HUB 3.2.25 native source SHA256 ${ATK_NATIVE_SOURCE_SHA}`:ATK_SOURCE]};
}
