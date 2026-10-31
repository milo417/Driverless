import type { HidDevice } from '../hid';
import { groupSelectedFeatureInterfaces } from './hid-feature-group';
import type { RuntimeAdapterMatch } from './runtime';
import { GLORIOUS_ETERNAL_CANDIDATE as C, gloriousRuntimeEligible } from './glorious-candidates';

export function matchGloriousAdapter(device:HidDevice):RuntimeAdapterMatch | null {
  return gloriousRuntimeEligible(device) ? {adapterId:'glorious-eternal-config',model:C.model,vendorId:C.vendorId,productId:C.productId,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[C.sourceUrl]} : null;
}

/** One chooser result is one physical device, including its separate interfaces. */
export function groupGloriousChooserSelection(devices:readonly HidDevice[]):HidDevice|null {
  if(devices.length<2 || devices.some(device=>device.vendorId!==C.vendorId || device.productId!==C.productId))return null;
  const owners=(id:number)=>devices.filter(device=>device.collections.some(collection=>collection.featureReports.some(report=>report.reportId===id)));
  const data=owners(4),query=owners(5);
  if(data.length!==1 || query.length!==1 || data[0]===query[0])return null;
  const combined=groupSelectedFeatureInterfaces(devices,new Map([[4,data[0]],[5,query[0]]]));
  return gloriousRuntimeEligible(combined)?combined:null;
}
