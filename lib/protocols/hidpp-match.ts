import { hasLongChannel, HIDPP_DISCOVERY_SOURCE, isHidppDiscoveryIdentity } from './hidpp-discovery';
import { HIDPP_MODELS } from './adapter-metadata';
import type { HidDevice } from '../hid';
import { HIDPP_DIRECT_MODELS, HIDPP_RECEIVER_SOURCE, HIDPP_ROUTING_SOURCE, hidppHasBluetoothEvidence, hidppReceiverCandidate, hidppUsbRoutingCandidate } from './hidpp-routing';

export interface RuntimeAdapterMatch {
  adapterId:string; model:string; evidence:string[]; vendorId:number; productId:number;
  /** Descriptor candidate: capabilities exist only after connect succeeds. */
  discovery?:'protocol-handshake';
  connection:'wired' | 'receiver' | 'unknown'; hardwareVerified:false;
  writeMode:'experimental-volatile' | 'experimental-device' | 'read-only';
}

export const SOURCE = 'https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/';

export function matchRuntimeAdapter(device:HidDevice):RuntimeAdapterMatch | null {
  const known = device.vendorId === 0x046d && Object.prototype.hasOwnProperty.call(HIDPP_MODELS, device.productId);
  const receiver=hidppReceiverCandidate(device),usb=hidppUsbRoutingCandidate(device);
  if ((!isHidppDiscoveryIdentity(device)&&!receiver&&!usb) || !hasLongChannel(device) || hidppHasBluetoothEvidence(device)) return null;
  if(receiver)return {adapterId:'logitech-hidpp20-receiver',model:receiver.model,vendorId:device.vendorId,productId:device.productId,connection:'receiver',hardwareVerified:false,discovery:'protocol-handshake',writeMode:'read-only',evidence:[HIDPP_ROUTING_SOURCE,HIDPP_RECEIVER_SOURCE]};
  if(usb)return {adapterId:'logitech-hidpp20-discovered',model:usb.model,vendorId:device.vendorId,productId:device.productId,connection:'wired',hardwareVerified:false,discovery:'protocol-handshake',writeMode:'read-only',evidence:[HIDPP_ROUTING_SOURCE,HIDPP_DISCOVERY_SOURCE]};
  // A vendor-listed name replaces the placeholder and nothing else: these stay
  // descriptor-discovered, connection unknown and read-only until the handshake.
  const listed = device.vendorId === 0x046d ? HIDPP_DIRECT_MODELS[device.productId] : undefined;
  return {adapterId:known ? 'logitech-hidpp20-wired' : 'logitech-hidpp20-discovered', model:known ? HIDPP_MODELS[device.productId] : listed ?? 'Logitech HID++ endpoint', vendorId:device.vendorId, productId:device.productId, connection:known ? 'wired' : 'unknown', hardwareVerified:false,
    discovery:known ? undefined : 'protocol-handshake', writeMode:known ? 'experimental-volatile' : 'read-only',
    evidence:[`${SOURCE}src/hidpp20.c`, known ? `${SOURCE}data/devices/logitech-g102-g203.device` : HIDPP_DISCOVERY_SOURCE]};
}
