import {
  decodeEepromScalar,
  decodeEepromRate,
  encodeEepromConfigWrite,
  encodeEepromHandshake,
  encodeEepromRateScalarWrite,
  encodeEepromSensorModeWrite
} from './eeprom16-codec';

export const AULA_PIDS = [62737, 62933, 64310, 64309] as const;
export const AULA_SLEEP_SECONDS = [10, 30, 60, 120, 180, 300, 600, 900] as const;
export const AULA_ADDRESSES = {
  'motion-sync': 171,
  'angle-snapping': 175,
  ripple: 177,
  lod: 10,
  debounce: 169,
  sleep: 173,
  'polling-rate': 0,
  'sensor-mode': 185
} as const;
export const AULA_RATES = [125, 250, 500, 1000, 2000, 4000, 8000] as const;
export type AulaSetting = keyof typeof AULA_ADDRESSES;
export interface AulaIdentity {
  cid: number;
  mid: number;
  type: number;
  model: string;
  connection: 'wired' | 'receiver';
}
const models: Record<string, string> = {
  '5:2': 'V1',
  '5:0': 'V1',
  '4:3': 'V1 Pro',
  '4:5': 'V1 Pro',
  '8:2': 'V3',
  '8:0': 'V3',
  '7:3': 'V3 Pro',
  '7:5': 'V3 Pro',
  '9:0': 'V3 SE',
  '9:2': 'V3 SE'
};
export const AULA_MODEL_NAMES = Object.freeze([...new Set(Object.values(models))]);

export function encodeAulaIdentityRead(): Uint8Array<ArrayBuffer> {
  return encodeEepromHandshake(Uint8Array.of(211, 49, 94, 112));
}
export function decodeAulaIdentity(data: Uint8Array): AulaIdentity {
  if (data.length < 7 || data[4] !== 132 || !Object.hasOwn(models, `${data[5]}:${data[6]}`))
    throw new Error('Unrecognized AULA native identity.');
  const [cid, mid, type] = data.slice(4, 7);
  return {
    cid,
    mid,
    type,
    model: `AULA ${models[`${mid}:${type}`]}`,
    connection: type === 0 || type === 5 ? 'receiver' : 'wired'
  };
}
export function validAulaSetting(setting: AulaSetting, value: number): boolean {
  if (!Object.hasOwn(AULA_ADDRESSES, setting) || !Number.isInteger(value)) return false;
  if (setting === 'sleep') return AULA_SLEEP_SECONDS.some(seconds => seconds === value);
  if (setting === 'polling-rate') return AULA_RATES.some(rate => rate === value);
  if (setting === 'lod') return value === 1 || value === 2;
  if (setting === 'debounce') return value >= 0 && value <= 15;
  return value === 0 || value === 1;
}
export function decodeAulaSetting(bytes: Uint8Array, setting: AulaSetting): number {
  const raw = decodeEepromScalar(bytes, AULA_ADDRESSES[setting]);
  const value = setting === 'sleep' ? raw * 10 : setting === 'polling-rate' ? decodeEepromRate(raw) : raw;
  if (!validAulaSetting(setting, value)) throw new Error(`Unrecognized AULA ${setting} value.`);
  return value;
}
export function encodeAulaSetting(setting: AulaSetting, value: number): Uint8Array<ArrayBuffer> {
  if (!validAulaSetting(setting, value)) throw new Error(`Unsupported AULA ${setting} value.`);
  if (setting === 'polling-rate') return encodeEepromRateScalarWrite(value);
  if (setting === 'sensor-mode') return encodeEepromSensorModeWrite(value);
  const raw = setting === 'sleep' ? value / 10 : value;
  return encodeEepromConfigWrite(AULA_ADDRESSES[setting], Uint8Array.of(raw, (85 - raw) & 255));
}
export function aulaPollingOptions(pid: number, identity: AulaIdentity): number[] {
  const maximum = [64310, 64309].includes(pid) && [3, 5].includes(identity.type) ? 8000 : 1000;
  return AULA_RATES.filter(rate => rate <= maximum);
}

export interface AulaActiveStage {
  count: number;
  index: number;
}
export function decodeAulaActiveStage(bytes: Uint8Array): AulaActiveStage {
  const count = decodeEepromScalar(bytes, 2),
    index = decodeEepromScalar(bytes, 4);
  if (count < 1 || count > 8 || index >= count)
    throw new Error('Unrecognized AULA active DPI stage or count.');
  return { count, index };
}
