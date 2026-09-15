import type { ZaunkoenigCandidate } from './zaunkoenig-candidates';

export const ZAUNKOENIG_POLLING_RATES = Object.freeze([8000,4000,2000,1000]);
export interface ZaunkoenigConfig {
  word:number;
  dpi:number;
  dpiIndex:number;
  pollingIndex:number;
  pollingRate:number;
  lodCode:number;
  liftOffDistance:number;
  highSpeedUsb:boolean;
  angleSnapping:boolean;
  swapButtons:boolean;
}
export type ZaunkoenigChange =
  | {kind:'dpi';value:number}
  | {kind:'polling';value:number}
  | {kind:'lod';value:number}
  | {kind:'angle-snapping';value:boolean}
  | {kind:'usb-speed';value:boolean}
  | {kind:'swap-buttons';value:boolean};

function featureView(view:DataView,reportId:number,minPayloadBytes:number):void {
  if (!(view instanceof DataView) || view.byteLength<minPayloadBytes+1 || view.byteLength>1025) throw new Error('Malformed Zaunkoenig Feature response length.');
  if (view.getUint8(0)!==reportId) throw new Error(`Zaunkoenig Feature report ${reportId} reply ID mismatch.`);
}
export function decodeZaunkoenigVersion(view:DataView):string {
  featureView(view,2,1);
  let version='';
  for (let offset=1;offset<view.byteLength;offset++) {
    const byte=view.getUint8(offset);
    if (byte===0) break;
    if (byte<0x20 || byte>0x7e) throw new Error('Malformed Zaunkoenig firmware version.');
    version+=String.fromCharCode(byte);
  }
  // The official page checks this firmware family before interpreting the word.
  if (!/parawizard new v0\.8(?:\.|\s|$)/.test(version)) throw new Error('Unsupported Zaunkoenig firmware. The configurator requires parawizard new v0.8 firmware.');
  return version;
}
export function decodeZaunkoenigWord(word:number,candidate:ZaunkoenigCandidate):ZaunkoenigConfig {
  if (!Number.isInteger(word) || word<0 || word>0xffff) throw new Error('Invalid Zaunkoenig configuration word.');
  const dpiIndex=word&0x1ff;
  const dpi=(dpiIndex+1)*candidate.dpiStep;
  if (dpi>candidate.dpiMax) throw new Error('Zaunkoenig DPI exceeds the connected model range.');
  const lodCode=(word>>>9)&3;
  if (!Object.hasOwn(candidate.lod,lodCode)) throw new Error('Unknown Zaunkoenig lift-off distance for this model.'); // value: an unknown LOD code is a value, not an identity
  const highSpeedUsb=(word&0x2000)!==0;
  const pollingIndex=(word>>>11)&3;
  return {word,dpi,dpiIndex,lodCode,liftOffDistance:candidate.lod[lodCode],highSpeedUsb,pollingIndex,
    pollingRate:highSpeedUsb ? ZAUNKOENIG_POLLING_RATES[pollingIndex] : 1000,
    angleSnapping:(word&0x4000)!==0,swapButtons:(word&0x8000)!==0};
}
export function decodeZaunkoenigConfig(view:DataView,candidate:ZaunkoenigCandidate):ZaunkoenigConfig {
  featureView(view,3,2);
  if ((view.byteLength-1)%2) throw new Error('Malformed Zaunkoenig configuration word alignment.');
  return decodeZaunkoenigWord(view.getUint16(1,true),candidate);
}
export function zaunkoenigPollingOptions(config:ZaunkoenigConfig):number[] {
  return config.highSpeedUsb ? [...ZAUNKOENIG_POLLING_RATES] : [1000];
}
export function encodeZaunkoenigConfig(word:number,candidate:ZaunkoenigCandidate):Uint8Array<ArrayBuffer> {
  decodeZaunkoenigWord(word,candidate);
  // The second word is the reset control; ordinary writes always send zero.
  const frame=new Uint8Array(4);
  new DataView(frame.buffer).setUint16(0,word,true);
  return frame;
}
export function patchZaunkoenigConfig(config:ZaunkoenigConfig,candidate:ZaunkoenigCandidate,change:ZaunkoenigChange):ZaunkoenigConfig {
  const current=decodeZaunkoenigWord(config.word,candidate);
  let mask:number,value:number;
  switch (change.kind) {
    case 'dpi':
      if (!Number.isInteger(change.value) || change.value<candidate.dpiStep || change.value>candidate.dpiMax || change.value%candidate.dpiStep) throw new Error(`Zaunkoenig DPI must be ${candidate.dpiStep}–${candidate.dpiMax} in steps of ${candidate.dpiStep}.`);
      mask=0x01ff;value=change.value/candidate.dpiStep-1;break;
    case 'polling': {
      if (!zaunkoenigPollingOptions(current).includes(change.value)) throw new Error('Polling rate is unavailable at the current Zaunkoenig USB speed.');
      if (!current.highSpeedUsb) return current;
      mask=0x1800;value=ZAUNKOENIG_POLLING_RATES.indexOf(change.value)<<11;break;
    }
    case 'lod': {
      const selected=Object.entries(candidate.lod).find(([,mm])=>mm===change.value);
      if (!selected) throw new Error('Unsupported Zaunkoenig lift-off distance.');
      mask=0x0600;value=Number(selected[0])<<9;break;
    }
    case 'angle-snapping':
    case 'swap-buttons':
      if (typeof change.value!=='boolean') throw new Error('Zaunkoenig toggle must be a boolean.');
      mask=change.kind==='angle-snapping' ? 0x4000 : 0x8000;value=change.value ? mask : 0;break;
    case 'usb-speed':
      if (typeof change.value!=='boolean') throw new Error('Zaunkoenig USB mode must be a boolean.');
      mask=0x2000;value=change.value?mask:0;break;
    default:throw new Error('Unsupported Zaunkoenig setting.');
  }
  return decodeZaunkoenigWord((current.word&~mask)|value,candidate);
}
