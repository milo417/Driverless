import type { HidCollection, HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { CORSAIR_NXP_CANDIDATES, CORSAIR_NXP_SOURCE } from './corsair-codec';

export function matchCorsairAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const row=device&&CORSAIR_NXP_CANDIDATES.find(item=>item.vendorId===device.vendorId&&item.productId===device.productId);
  if(!row||!Array.isArray(device.collections))return null;
  const seen=new Set<HidCollection>(),queue=[...device.collections];let count=0;
  while(queue.length){
    const item=queue.shift()!;if(!item||seen.has(item)||seen.size>=64||!Array.isArray(item.children)||!Array.isArray(item.featureReports))return null;seen.add(item);
    const reports=item.featureReports.filter(report=>report?.reportId===0);
    if(reports.length){
      if(item.usagePage!==0xffc2||item.usage!==4||reports.length!==1)return null;
      const parts=reports[0].items;
      if(!Array.isArray(parts)||parts.length>64)return null;
      if(parts.length){let bits=0;for(const part of parts){if(!part||!Number.isInteger(part.reportSize)||!Number.isInteger(part.reportCount)||part.reportSize<1||part.reportSize>32||part.reportCount<1||part.reportCount>512)return null;bits+=part.reportSize*part.reportCount;}if(bits!==512)return null;}
      count++;
    }
    queue.push(...item.children);
  }
  return count===1?{adapterId:'corsair-nxp-config',vendorId:row.vendorId,productId:row.productId,model:row.model,connection:row.connection,writeMode:'experimental-volatile',hardwareVerified:false,evidence:[CORSAIR_NXP_SOURCE]}:null;
}
