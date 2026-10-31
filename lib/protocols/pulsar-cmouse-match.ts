import type { HidDevice } from '../hid';
import type { RuntimeAdapterMatch } from './runtime';
import { getPulsarCCandidate, hasPulsarCChannel, PULSAR_C_CONFIG_SOURCE, PULSAR_C_SENSOR_SOURCE, PULSAR_C_SOURCE } from './pulsar-cmouse-candidates';

export function matchPulsarCAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=getPulsarCCandidate(device?.vendorId,device?.productId);
  if(!candidate||!hasPulsarCChannel(device))return null;
  return {adapterId:'pulsar-cmouse-config',model:device.productName?.trim()||candidate.model,vendorId:device.vendorId,productId:device.productId,
    connection:candidate.connection,discovery:'protocol-handshake',hardwareVerified:false,writeMode:'experimental-device',
    evidence:[PULSAR_C_SOURCE,PULSAR_C_CONFIG_SOURCE,PULSAR_C_SENSOR_SOURCE]};
}
