import {validEndgameProfileKeyboardUsage} from './endgame-profile-keyboard';
import { validEndgameProfileDpi, type EndgameProfileCandidate } from './endgame-profile-candidates';

export const ENDGAME_PROFILE_REPORT = 0;
export const ENDGAME_PROFILE_BYTES = 64;
export class EndgameProfileResponseError extends Error {}
export const ENDGAME_PROFILE_PAGE_SIZES = {0:50, 1:25, 2:36, 3:12, 4:5, 6:10} as const;
export const ENDGAME_PROFILE_READ_ORDER = [0,1,2,3,4,6] as const;
export const ENDGAME_PROFILE_SAVE_ORDER = [1,2,3,4,6,0] as const;
export type EndgameProfilePage = keyof typeof ENDGAME_PROFILE_PAGE_SIZES;
export type EndgameProfilePages = Record<EndgameProfilePage, Uint8Array>;
export interface EndgameProfileSnapshot {
  pages:EndgameProfilePages;
  profile:number;
  profileCount:number;
  activeStage:number;
  flags:number;
  name:string;
  stages:{x:number; y:number; storedY:number; enabled:boolean; independent:boolean; recognized:boolean}[];
  polling?:{current:number; options:number[]};
  lod?:number;
}

const rateFor = (interval:number):number | undefined => ({0:1000,1:500,7:125})[interval];
const view = (bytes:Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const byte = (value:number) => Number.isInteger(value) && value >= 0 && value <= 255;
const storedDpi = (value:number, max:number) => value >= 50 && value <= max && value % 50 === 0;

export function encodeEndgameProfileCommand(command:17|19|51|52, data:readonly number[] | Uint8Array = []):Uint8Array<ArrayBuffer> {
  if (![17,19,51,52].includes(command) || data.length > 61 || !Array.from(data).every(byte)) throw new Error('Invalid Endgame profile command.');
  const packet = new Uint8Array(ENDGAME_PROFILE_BYTES);
  packet[1] = command;
  packet.set(data, 3);
  return packet;
}

export function encodeEndgameProfileHandshake():Uint8Array<ArrayBuffer> {
  return encodeEndgameProfileCommand(19, new TextEncoder().encode('GEGJGYIKDCGBE9DWDKB27EAA7K9Z5J1P'));
}

export function decodeEndgameProfileFeature(data:DataView):{status:number; data:Uint8Array} {
  if (!(data instanceof DataView)) throw new Error('Invalid Endgame feature reply.');
  let bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (bytes.length === 65 && bytes[0] === ENDGAME_PROFILE_REPORT) bytes = bytes.subarray(1);
  if (bytes.length !== ENDGAME_PROFILE_BYTES) throw new Error('Invalid Endgame profile reply length.');
  if (![0,20,21].includes(bytes[1])) throw new EndgameProfileResponseError('Unrecognized Endgame profile response.');
  return {status:bytes[1], data:bytes.slice(3)};
}

export function encodeEndgameProfileQuery(page:EndgameProfilePage, profile:number):Uint8Array<ArrayBuffer> {
  if (!Object.hasOwn(ENDGAME_PROFILE_PAGE_SIZES, page) || !Number.isInteger(profile) || profile < 0 || profile > 4) throw new Error('Invalid Endgame profile page or target.');
  return encodeEndgameProfileCommand(51, [page, profile]);
}

export function decodeEndgameProfilePages(pages:EndgameProfilePages, candidate:EndgameProfileCandidate):EndgameProfileSnapshot {
  const copy = {} as EndgameProfilePages;
  const base = pages[0];
  if (!base || base.length !== 50 || base[0] !== 0 || base[3] < 1 || base[3] > 5 || base[1] >= base[3] || base[2] !== base[1]) throw new Error('Invalid or inactive Endgame profile target.');
  for (const page of ENDGAME_PROFILE_READ_ORDER) {
    const bytes = pages[page];
    if (!bytes || bytes.length !== ENDGAME_PROFILE_PAGE_SIZES[page] || bytes[0] !== page || bytes[1] !== base[1] || bytes[2] !== base[2] || bytes[3] !== base[3]) throw new Error('Endgame profile pages disagree on their target.');
    copy[page] = bytes.slice();
  }
  const xView = view(base), yView = view(copy[3]);
  const stages = Array.from({length:4}, (_, index) => {
    const rawX = xView.getUint16(4 + index * 2, true), rawY = yView.getUint16(4 + index * 2, true);
    const x = rawX - rawX % 50, y = rawY - rawY % 50;
    const independent = rawY % 50 !== 0;
    return {x, y:independent ? y : x, storedY:y, enabled:rawX % 50 !== 0, independent,
      recognized:rawX % 50 <= 1 && rawY % 50 <= 1 && storedDpi(x, candidate.dpiMax) && (!independent || storedDpi(y, candidate.dpiMax))};
  });
  const activeStage = base[16] & 0x7f;
  const rates = Array.from(base.slice(18,21), rateFor);
  const current = rates[base[17]];
  const nameView = view(copy[2]); let name = '';
  for (let index = 4; index < 36; index += 2) {const unit = nameView.getUint16(index, true); if (!unit) break; name += String.fromCharCode(unit);}
  return {pages:copy, profile:base[1], profileCount:base[3], activeStage, flags:xView.getUint32(12,true), name, stages,
    ...(current ? {polling:{current, options:[...new Set(rates.filter((rate):rate is number => rate !== undefined))].sort((a,b) => a-b)}} : {}),
    ...([1,2].includes(base[23]) ? {lod:base[23]} : {})};
}

export function sameEndgameProfilePages(left:EndgameProfilePages, right:EndgameProfilePages):boolean {
  return ENDGAME_PROFILE_READ_ORDER.every(page => left[page]?.length === right[page]?.length && left[page].every((value,index) => value === right[page][index]));
}

export function encodeEndgameProfileSave(pages:EndgameProfilePages):Uint8Array<ArrayBuffer>[] {
  return ENDGAME_PROFILE_SAVE_ORDER.map(page => encodeEndgameProfileCommand(52, pages[page]));
}

/** The shared table represents four enabled linked storage slots without changing modes. */
export function endgameProfileLinkedTableWritable(snapshot:EndgameProfileSnapshot,candidate:EndgameProfileCandidate):boolean {
  return snapshot.stages.length===4 && snapshot.activeStage>=0 && snapshot.activeStage<4
    && snapshot.stages.every(stage=>stage.recognized && stage.enabled && !stage.independent && validEndgameProfileDpi(stage.x,candidate));
}

/** Capture the complete raw baseline and all row identities before reading axes. */
export function changeEndgameProfileLinkedTable(snapshot:EndgameProfileSnapshot,candidate:EndgameProfileCandidate,stages:{x:number;y:number}[]):EndgameProfilePages {
  const baseline=decodeEndgameProfilePages(snapshot.pages,candidate);
  if(!endgameProfileLinkedTableWritable(baseline,candidate))throw new Error('Endgame table requires four recognized enabled linked slots on the supported grid.');
  if(!Array.isArray(stages))throw new Error('Endgame table requires exactly four linked rows.');
  const length=stages.length;
  if(length!==4)throw new Error('Endgame table requires exactly four linked rows.');
  const rows=[stages[0],stages[1],stages[2],stages[3]];
  const values=rows.map(row=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||Reflect.ownKeys(row).length!==2||!Object.hasOwn(row,'x')||!Object.hasOwn(row,'y'))throw new Error('Invalid Endgame linked DPI row.');
    const x=row.x,y=row.y;
    if(!validEndgameProfileDpi(x,candidate)||!validEndgameProfileDpi(y,candidate)||x!==y)throw new Error('Unsupported Endgame linked DPI value or grid.');
    return x;
  });
  const pages=baseline.pages,words=view(pages[0]);
  values.forEach((value,index)=>words.setUint16(4+index*2,value+Number(baseline.stages[index].enabled),true));
  return pages;
}

export type EndgameProfileChange =
  | {kind:'dpi'; stage:number; value:number}
  | {kind:'axes'; stage:number; x:number; y:number}
  | {kind:'table'; stages:{x:number; y:number}[]}
  | {kind:'stage'; stage:number}
  | {kind:'rate'; value:number}
  | {kind:'lod'; value:number}
  | {kind:'flag'; mask:8|32|64|32768; enabled:boolean}
  | {kind:'stageMode'; stage:number; enabled:boolean; independent:boolean}
  | {kind:'color'; stage:number; r:number; g:number; b:number}
  | {kind:'button'; button:number; action:number; usage?:number; modifiers?:number}
  | {kind:'lighting'; enabled:boolean; mode:number; r:number; g:number; b:number; brightness:number; speed:number};

export function changeEndgameProfile(snapshot:EndgameProfileSnapshot, candidate:EndgameProfileCandidate, change:EndgameProfileChange):EndgameProfilePages {
  const pages = structuredClone(snapshot.pages), base = pages[0], xView = view(base), yView = view(pages[3]);
  const stageIndex = (stage:number) => {
    if (!Number.isInteger(stage) || stage < 1 || stage > 4 || !snapshot.stages[stage-1].recognized) throw new Error('Unrecognized Endgame DPI stage.');
    return stage - 1;
  };
  const dpi = (value:number) => {if (!validEndgameProfileDpi(value,candidate)) throw new Error('Unsupported Endgame DPI value or step.');};
  switch (change.kind) {
    case 'dpi': {
      const index = stageIndex(change.stage); dpi(change.value);
      xView.setUint16(4+index*2, change.value+Number(snapshot.stages[index].enabled), true);
      break;
    }
    case 'table': {
      if (!Array.isArray(change.stages) || change.stages.length !== 4) throw new Error('Endgame stores exactly four DPI slots.');
      change.stages.forEach((stage,index) => {
        stageIndex(index+1); dpi(stage.x); dpi(stage.y);
        xView.setUint16(4+index*2,stage.x+Number(snapshot.stages[index].enabled),true);
        yView.setUint16(4+index*2,stage.y+Number(snapshot.stages[index].independent || stage.x !== stage.y),true);
      });
      break;
    }
    case 'axes': {
      const index = stageIndex(change.stage); dpi(change.x); dpi(change.y);
      xView.setUint16(4+index*2, change.x+Number(snapshot.stages[index].enabled), true);
      yView.setUint16(4+index*2, change.y+Number(snapshot.stages[index].independent || change.x !== change.y), true);
      break;
    }
    case 'stage': {
      const index = stageIndex(change.stage);
      if (!snapshot.stages[index].enabled) throw new Error('Enable the Endgame DPI stage before selecting it.');
      base[16] = (base[16] & 0x80) | index;
      break;
    }
    case 'rate': {
      const index = Array.from(base.slice(18,21)).findIndex(interval => rateFor(interval) === change.value);
      if (!snapshot.polling || index < 0) throw new Error('Unavailable Endgame polling rate.');
      base[17] = index;
      break;
    }
    case 'lod':
      if (snapshot.lod === undefined || ![1,2].includes(change.value)) throw new Error('Unavailable Endgame lift-off distance.');
      base[23] = change.value;
      break;
    case 'flag':
      if (![8,32,64,32768].includes(change.mask) || typeof change.enabled !== 'boolean') throw new Error('Invalid Endgame sensor flag.');
      xView.setUint32(12,change.enabled ? snapshot.flags | change.mask : snapshot.flags & ~change.mask,true);
      break;
    case 'stageMode': {
      const index = stageIndex(change.stage), stage = snapshot.stages[index];
      if (typeof change.enabled !== 'boolean' || typeof change.independent !== 'boolean') throw new Error('Invalid Endgame stage mode.');
      if (!change.enabled && (index === snapshot.activeStage || snapshot.stages.every((item,i) => i === index || !item.enabled))) throw new Error('Select another enabled DPI stage before disabling this one.');
      xView.setUint16(4+index*2,stage.x+Number(change.enabled),true);
      const y = stage.storedY;
      if (change.independent && !storedDpi(y, candidate.dpiMax)) throw new Error('Set a valid Y value before enabling independent axes.');
      yView.setUint16(4+index*2,y+Number(change.independent),true);
      break;
    }
    case 'color': {
      const index = change.stage - 1;
      if (!Number.isInteger(index) || index < 0 || index > 3 || ![change.r,change.g,change.b].every(byte)) throw new Error('Invalid Endgame DPI color.');
      base[27+index] = change.r; base[31+index] = change.g; base[35+index] = change.b;
      break;
    }
    case 'button': {
      const index = change.button - 1;
      if (!Number.isInteger(index) || index < 2 || index > 6 || ![0,1,2,3,4,5,6,7,8,9,10,11,20,21,22,23,24,25,26,27].includes(change.action)) throw new Error('Unsupported Endgame button action.');
      if (change.action === 7 && (!validEndgameProfileKeyboardUsage(change.usage) || !byte(change.modifiers!))) throw new Error('Invalid Endgame keyboard binding.');
      base[39+index] = change.action;
      view(pages[1]).setUint16(4+index*2,change.action === 7 ? 0x0700 | change.usage! : 0,true);
      pages[1][18+index] = change.action === 7 ? change.modifiers! : 0;
      break;
    }
    case 'lighting': {
      if (!candidate.rgb || typeof change.enabled !== 'boolean' || ![0,1,2,4].includes(change.mode) || ![change.r,change.g,change.b].every(byte)
        || !Number.isInteger(change.brightness) || change.brightness < 0 || change.brightness > 100 || !Number.isInteger(change.speed) || change.speed < 0 || change.speed > 100) throw new Error('Invalid Endgame RGB setting.');
      xView.setUint32(12, change.enabled ? snapshot.flags | 4096 : snapshot.flags & ~4096, true);
      pages[6].set([change.mode,change.r,change.g,change.b,change.brightness,100-change.speed],4);
      break;
    }
    default: throw new Error('Unsupported Endgame profile edit.');
  }
  return pages;
}
