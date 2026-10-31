import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { DARMOSHARK_DPI_SOURCE, DARMOSHARK_SENSOR_SOURCE, DARMOSHARK_SOURCE, getDarmosharkCandidate, getDarmosharkTransport } from './darmoshark-candidates';

export function matchDarmosharkAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=device&&getDarmosharkCandidate(device.vendorId,device.productId);
  return candidate&&getDarmosharkTransport(device)?{
    adapterId:'darmoshark-config',model:candidate.model,vendorId:candidate.vendorId,productId:candidate.productId,
    connection:'wired',discovery:'protocol-handshake',hardwareVerified:false,writeMode:'experimental-device',
    evidence:[DARMOSHARK_SOURCE,DARMOSHARK_DPI_SOURCE,DARMOSHARK_SENSOR_SOURCE,candidate.productSource,candidate.definitionSource],
  }:null;
}
