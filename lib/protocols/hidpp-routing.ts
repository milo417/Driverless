import type {HidDevice} from '../hid';

export const HIDPP_ROUTING_SOURCE='https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/logitech/hidpp.ts';
export const HIDPP_RECEIVER_SOURCE='https://github.com/pwr-Solaar/Solaar/blob/e7304c4c451cc9bb4f206a914844525e67856a28/lib/logitech_receiver/base_usb.py';
// These identify USB transports, not the mouse currently paired to them.
export const HIDPP_RECEIVER_CANDIDATES=Object.freeze([
  {vendorId:0x046d,productId:0xc539,model:'Logitech LIGHTSPEED receiver',connection:'receiver' as const},
  {vendorId:0x046d,productId:0xc53a,model:'Logitech POWERPLAY receiver',connection:'receiver' as const},
  {vendorId:0x046d,productId:0xc53f,model:'Logitech G304 / G305 receiver',connection:'receiver' as const},
  {vendorId:0x046d,productId:0xc543,model:'Logitech G304 / G305 receiver',connection:'receiver' as const},
  {vendorId:0x046d,productId:0xc547,model:'Logitech LIGHTSPEED receiver',connection:'receiver' as const},
  {vendorId:0x046d,productId:0xc548,model:'Logitech Bolt receiver',connection:'receiver' as const},
  {vendorId:0x046d,productId:0xc54d,model:'Logitech LIGHTSPEED receiver',connection:'receiver' as const},
].map(row=>Object.freeze(row)));
// Official G HUB device definitions and upstream cable/admin-endpoint routing.
export const HIDPP_USB_ROUTING_CANDIDATES=Object.freeze([
  {vendorId:0x046d,productId:0xc088,model:'Logitech PRO Wireless',connection:'wired' as const},
  {vendorId:0x046d,productId:0xc094,model:'Logitech PRO X SUPERLIGHT',connection:'wired' as const},
  {vendorId:0x046d,productId:0xc09b,model:'Logitech PRO X SUPERLIGHT 2',connection:'wired' as const},
  {vendorId:0x046d,productId:0xc09f,model:'Logitech PRO X SUPERLIGHT 2c',connection:'wired' as const},
  {vendorId:0x046d,productId:0xc0a0,model:'Logitech PRO X SUPERLIGHT 2 DEX',connection:'wired' as const},
  {vendorId:0x046d,productId:0xc0a8,model:'Logitech PRO X 2 SUPERSTRIKE',connection:'wired' as const},
].map(row=>Object.freeze(row)));
/** Names assist identification; feature negotiation still decides each control. */
export const HIDPP_PAIRED_MODELS:Readonly<Record<string,string>>=Object.freeze({
  '4074':'Logitech G304 / G305','4079':'Logitech PRO Wireless','4093':'Logitech PRO X SUPERLIGHT',
  '407F':'Logitech G502 LIGHTSPEED','4086':'Logitech G703 HERO','4087':'Logitech G903 HERO',
  '40A9':'Logitech PRO X SUPERLIGHT 2','40B7':'Logitech PRO X SUPERLIGHT 2c','40B8':'Logitech PRO X SUPERLIGHT 2 DEX',
  '4099':'Logitech G502 X PLUS','409F':'Logitech G502 X LIGHTSPEED','40B1':'Logitech G309 LIGHTSPEED',
});
export function hidppReceiverCandidate(device:HidDevice){return HIDPP_RECEIVER_CANDIDATES.find(row=>row.vendorId===device.vendorId&&row.productId===device.productId);}
export function hidppUsbRoutingCandidate(device:HidDevice){return HIDPP_USB_ROUTING_CANDIDATES.find(row=>row.vendorId===device.vendorId&&row.productId===device.productId);}
export function hidppHasBluetoothEvidence(device:HidDevice):boolean {
  // Called only after the bounded descriptor validator has accepted the tree.
  const pending=[...device.collections];
  while(pending.length){const row=pending.shift()!;if(row.usagePage===0xff43)return true;pending.push(...(row.children??[]));}
  return false;
}
export interface HidppIdentity {key:string;wirelessId?:string;usbId?:string}
export function decodeHidppIdentity(bytes:Uint8Array):HidppIdentity {
  if(bytes.length<13)throw new Error('Incomplete HID++ device identity.');
  const hex=(raw:Uint8Array)=>[...raw].map(byte=>byte.toString(16).padStart(2,'0')).join('').toUpperCase();
  let offset=7,wirelessId:string|undefined,usbId:string|undefined;
  for(const bit of [1,2,4,8])if(bytes[6]&bit){
    if(offset+2>13)throw new Error('Invalid HID++ transport identity.');
    const id=hex(bytes.slice(offset,offset+2));offset+=2;
    if(bit===4)wirelessId=id;if(bit===8)usbId=id;
  }
  if(offset===7||hex(bytes.slice(7,offset)).replace(/0/g,'')==='')throw new Error('Missing HID++ transport identity.');
  return {key:`${hex(bytes.slice(1,5))}:${hex(bytes.slice(6,13))}`,wirelessId,usbId};
}
export const HIDPP_EXTENDED_RATES=Object.freeze([125,250,500,1000,2000,4000,8000]);
export function decodeHidppExtendedRates(bytes:Uint8Array):number[] {
  if(bytes.length<2)throw new Error('Incomplete HID++ report-rate list.');
  const bits=(bytes[0]<<8)|bytes[1],options=HIDPP_EXTENDED_RATES.filter((_,index)=>bits&(1<<index));
  if(!options.length)throw new Error('No supported HID++ report rates.');return options;
}
export function decodeHidppExtendedRate(bytes:Uint8Array,options:readonly number[]):number {
  const rate=HIDPP_EXTENDED_RATES[bytes[0]];
  if(!rate||!options.includes(rate))throw new Error('HID++ report rate is outside the device list.');return rate;
}
