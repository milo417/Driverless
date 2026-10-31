import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { getRapooCandidate, getRapooTransport, RAPOO_DECLARATIONS_SOURCE, RAPOO_DPI_SOURCE, RAPOO_POLLING_SOURCE, RAPOO_SOURCE } from './rapoo-candidates';

export function matchRapooAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=device&&getRapooCandidate(device.vendorId,device.productId);
  return candidate&&getRapooTransport(device)?{
    adapterId:'rapoo-vt-config',model:candidate.model,vendorId:candidate.vendorId,productId:candidate.productId,
    connection:'wired',discovery:'protocol-handshake',hardwareVerified:false,writeMode:'experimental-device',
    evidence:[RAPOO_SOURCE,RAPOO_DECLARATIONS_SOURCE,RAPOO_DPI_SOURCE,RAPOO_POLLING_SOURCE],
  }:null;
}
