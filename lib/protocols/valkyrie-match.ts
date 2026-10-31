import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { VALKYRIE_DPI_UI_SOURCE, VALKYRIE_MODEL_SOURCE, VALKYRIE_PROTOCOL_SOURCE, valkyrieCandidate } from './valkyrie-candidates';

export function matchValkyrieAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=valkyrieCandidate(device);return candidate?{adapterId:'valkyrie-m5-config',model:candidate.model,vendorId:candidate.vendorId,productId:candidate.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',evidence:[VALKYRIE_MODEL_SOURCE,VALKYRIE_PROTOCOL_SOURCE,VALKYRIE_DPI_UI_SOURCE]}:null;
}
