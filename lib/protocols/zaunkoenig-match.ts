import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { getZaunkoenigCandidate, getZaunkoenigTransport, ZAUNKOENIG_SOURCE } from './zaunkoenig-candidates';

export function matchZaunkoenigAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=device&&getZaunkoenigCandidate(device.vendorId,device.productId);
  return candidate&&getZaunkoenigTransport(device) ? {adapterId:'zaunkoenig-m2k-m3k-config',model:candidate.model,
    vendorId:candidate.vendorId,productId:candidate.productId,connection:'wired',discovery:'protocol-handshake',
    hardwareVerified:false,writeMode:'experimental-device',evidence:[ZAUNKOENIG_SOURCE]} : null;
}
