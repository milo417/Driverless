import type { DeviceRuntimeState } from './runtime';
import type { PulsarCIdentity } from './pulsar-cmouse-candidates';

// Original Bibimbap 1.3.12 cfg.json (dc85f446...) supplies physical slot indices.
// X5/MID111 uses slot 6, leaving slot 5 unexposed. Five-button models have no
// configurable DPI button. This table is independent of shared-brand drivers.
const SIX_BUTTON_MIDS = new Set([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,95,96,97,98,102,103,104,105,106,107,109,110,112,114,116,117,118,119,120,122,123,124,125,130,131,132]);
const FIVE_BUTTON_MIDS = new Set([36,67,68,69,91,92,93,94,99,100,101,108,113,115,121,126,127,128,129,133,134,135,136]);
export function pulsarCButtonSlots(identity: PulsarCIdentity): number[] {
  if (identity.cid !== 87) return [];
  return SIX_BUTTON_MIDS.has(identity.mid) ? [0,1,2,3,4,5] : FIVE_BUTTON_MIDS.has(identity.mid) ? [0,1,2,3,4] : identity.mid === 111 ? [0,1,2,3,4,6] : [];
}
const ACTIONS = [
  { id:'mouse:left', type:1, parameter:0x0100, label:{zh:'左键',en:'Left click'}, category:'mouse' },
  { id:'mouse:right', type:1, parameter:0x0200, label:{zh:'右键',en:'Right click'}, category:'mouse' },
  { id:'mouse:middle', type:1, parameter:0x0400, label:{zh:'中键',en:'Middle click'}, category:'mouse' },
  { id:'mouse:back', type:1, parameter:0x0800, label:{zh:'后退',en:'Back'}, category:'mouse' },
  { id:'mouse:forward', type:1, parameter:0x1000, label:{zh:'前进',en:'Forward'}, category:'mouse' },
  { id:'dpi:cycle', type:2, parameter:0x0100, label:{zh:'循环 DPI 档位',en:'Cycle DPI stages'}, category:'dpi' },
  { id:'dpi:up', type:2, parameter:0x0200, label:{zh:'提高 DPI 档位',en:'Next higher DPI stage'}, category:'dpi' },
  { id:'dpi:down', type:2, parameter:0x0300, label:{zh:'降低 DPI 档位',en:'Next lower DPI stage'}, category:'dpi' },
  { id:'wheel:up', type:11, parameter:0x0100, label:{zh:'向上滚动',en:'Scroll up'}, category:'mouse' },
  { id:'wheel:down', type:11, parameter:0x0200, label:{zh:'向下滚动',en:'Scroll down'}, category:'mouse' },
  { id:'disabled', type:0, parameter:0, label:{zh:'禁用',en:'Disabled'}, category:'mouse' },
] as const;
const labels = [
  {zh:'左键',en:'Left button'}, {zh:'右键',en:'Right button'}, {zh:'中键',en:'Middle button'},
  {zh:'后退键',en:'Back button'}, {zh:'前进键',en:'Forward button'}, {zh:'DPI 键',en:'DPI button'}, {zh:'DPI Shift 键',en:'DPI Shift button'},
];
function actionAt(bytes: readonly number[], slot: number): string {
  const offset = slot * 4, type = bytes[offset], parameter = bytes[offset + 1] * 256 + bytes[offset + 2];
  return ACTIONS.find(action => action.type === type && action.parameter === parameter)?.id ?? `raw:${bytes.slice(offset,offset+3).map(value=>value.toString(16).padStart(2,'0')).join('')}`;
}
export function pulsarCButtonCapabilities(bytes: readonly number[], identity: PulsarCIdentity): DeviceRuntimeState['buttonActions'] {
  const slots = pulsarCButtonSlots(identity);
  if (!slots.length || bytes.length !== (Math.max(...slots) + 1) * 4 || !bytes.every(value => Number.isInteger(value) && value >= 0 && value <= 255)
    || slots.some(slot => (bytes.slice(slot*4,slot*4+4).reduce((a,b)=>a+b,0) & 255) !== 0x55)) return undefined;
  return {
    actions:ACTIONS.map(({id,label,category})=>({id,label:{...label},category})),
    buttons:slots.map(slot=>({id:slot+1,label:{...labels[slot]},current:actionAt(bytes,slot),
      options:ACTIONS.filter(action=>action.id==='mouse:left' || slots.some(other=>other!==slot && actionAt(bytes,other)==='mouse:left')).map(action=>action.id)})),
  };
}
export function encodePulsarCButton(bytes: readonly number[], identity: PulsarCIdentity, button: number, actionId: string): {address:number;data:Uint8Array} {
  const capability = pulsarCButtonCapabilities(bytes,identity), action = ACTIONS.find(item=>item.id===actionId);
  if (!Number.isInteger(button) || !action || !capability?.buttons.find(item=>item.id===button)?.options.includes(actionId)) throw new Error('Unsupported Pulsar button action. Keep a physical left-click button.');
  const data = Uint8Array.of(action.type,action.parameter>>8,action.parameter&255,0);
  data[3] = (0x55-data[0]-data[1]-data[2])&255;
  return {address:96+(button-1)*4,data};
}
