import { getRazerCandidate, type RazerCandidate } from './razer-candidates';
import { getRazerFeatureAccess } from './razer-access';
import type { HidDevice } from '../hid';

export interface RazerAdapterMatch {
  adapterId:RazerCandidate['adapterId']; model:string; vendorId:number; productId:number;
  candidate:RazerCandidate; connection:'wired' | 'receiver'; writeMode:'experimental-device'; hardwareVerified:false; evidence:string[];
}

export function matchRazerAdapter(device:HidDevice):RazerAdapterMatch | null {
  const candidate=device && getRazerCandidate(device.vendorId,device.productId);
  if (!candidate || !getRazerFeatureAccess(device)) return null;
  return {adapterId:candidate.adapterId, model:candidate.model, vendorId:device.vendorId, productId:device.productId, candidate,
    connection:candidate.connection, writeMode:'experimental-device', hardwareVerified:false, evidence:[...candidate.evidence]};
}
