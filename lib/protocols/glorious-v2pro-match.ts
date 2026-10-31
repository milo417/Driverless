import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { GLORIOUS_V2PRO_INFO_SOURCE, gloriousV2ProInfoCandidate, gloriousV2ProInfoTransport } from './glorious-v2pro-info';

export function matchGloriousV2ProInfo(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=gloriousV2ProInfoCandidate(device);
  return candidate&&gloriousV2ProInfoTransport(device)?{...candidate,adapterId:'glorious-v2pro-info',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',evidence:[GLORIOUS_V2PRO_INFO_SOURCE]}:null;
}
