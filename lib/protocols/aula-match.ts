import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { AULA_PIDS } from './aula-codec';

export function reportBytes(report:HidReport):number{
  if(!Array.isArray(report.items)||!report.items.length)return -1;
  return report.items.reduce((bits,item)=>Number.isInteger(item.reportSize)&&Number.isInteger(item.reportCount)&&item.reportSize>0&&item.reportCount>0?bits+item.reportSize*item.reportCount:NaN,0)/8;
}

export function matchAulaAdapter(device:HidDevice):RuntimeAdapterMatch|null{
  if(!device||device.vendorId!==0x3554||!AULA_PIDS.some(pid=>pid===device.productId)||!Array.isArray(device.collections))return null;
  const queue:{node:HidCollection;protectedParent:boolean}[]=device.collections.map(node=>({node,protectedParent:false}));
  let seen=0,input=0,output=0,valid=0;
  while(queue.length){
    const {node,protectedParent}=queue.shift()!;
    if(++seen>64||!node||!Array.isArray(node.children)||!Array.isArray(node.inputReports)||!Array.isArray(node.outputReports))return null;
    const ins=node.inputReports.filter(r=>r?.reportId===8),outs=node.outputReports.filter(r=>r?.reportId===8);input+=ins.length;output+=outs.length;
    if(!protectedParent&&node.usagePage===0xff02&&node.usage===2&&ins.length===1&&outs.length===1&&reportBytes(ins[0])===16&&reportBytes(outs[0])===16)valid++;
    queue.push(...node.children.map(child=>({node:child,protectedParent:protectedParent||node.usagePage<0xff00})));
  }
  if(valid!==1||input!==1||output!==1)return null;
  return {adapterId:'aula-native-eeprom',model:'AULA native configuration endpoint',vendorId:device.vendorId,productId:device.productId,connection:'unknown',
    discovery:'protocol-handshake',hardwareVerified:false,writeMode:'read-only',evidence:['AULA HUB native index-npIkQlTa.js SHA256 0b97fd16dc42ad77da883c318af8924318aeebd759270c944518c8afe7278090',
      'AULA Mouse-Btys7r-O.js SHA256 68674b3b52da0c9c1de7b24f1c7918e7bdac1dfa51cb077c408e7926cb1fbce6']};
}
