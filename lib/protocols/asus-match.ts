import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { ASUS_GHELPER_SOURCE, ASUS_KERIS_INTERFACE_SOURCE, ASUS_LIBRATBAG_SOURCE, ASUS_NATIVE_ADMISSION_SOURCE, asusWiredCandidate } from './asus-candidates';

export function matchAsusAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const row=asusWiredCandidate(device);
  return row?{adapterId:'asus-wired-config',vendorId:row.vendorId,productId:row.productId,model:row.model,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[ASUS_NATIVE_ADMISSION_SOURCE,ASUS_LIBRATBAG_SOURCE,ASUS_GHELPER_SOURCE,...(row.productId===0x195c?[ASUS_KERIS_INTERFACE_SOURCE]:[])]}:null;
}
