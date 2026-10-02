import type { HidDevice, HidReport } from '../hid';

// Facts inspected from the official Bibimbap cMouse 1.3.12 source, 2026-09-09.
export const PULSAR_C_SOURCE = 'https://bbb.pulsar.gg/cMouse/js/app.7df3eacb.js';
export const PULSAR_C_CONFIG_SOURCE = 'https://bbb.pulsar.gg/cMouse/cfg.json';
export const PULSAR_C_SENSOR_SOURCE = 'https://bbb.pulsar.gg/cMouse/sensor.json';
export type PulsarCSensor = 'pulsar x1' | '3950' | '3955';
export interface PulsarCCandidate {
  readonly vendorId: 0x3710;
  readonly productId: number;
  readonly model: string;
  readonly connection: 'wired' | 'receiver' | 'unknown';
}
export const PULSAR_C_CANDIDATES: readonly PulsarCCandidate[] = Object.freeze([
  Object.freeze({ vendorId: 0x3710, productId: 0x3414, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3415, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3501, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3502, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3503, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3504, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3505, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3506, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3507, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3508, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3509, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3510, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3511, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3512, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3513, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3514, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3515, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3516, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3517, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3518, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3519, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3520, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3521, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3522, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3523, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3524, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3525, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3526, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3527, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3528, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3529, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3601, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x3603, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x5406, model: 'Pulsar cMouse', connection: 'receiver' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x5407, model: 'Pulsar cMouse', connection: 'receiver' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x5501, model: 'Pulsar cMouse', connection: 'receiver' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x5502, model: 'Pulsar cMouse', connection: 'receiver' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x5503, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x5504, model: 'Pulsar cMouse', connection: 'receiver' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x5601, model: 'Pulsar cMouse', connection: 'receiver' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x5603, model: 'Pulsar cMouse', connection: 'receiver' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7501, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7502, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7503, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7504, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7505, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7506, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7507, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7508, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7509, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7510, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7601, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7602, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7603, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7604, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x7605, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x9502, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x9503, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x9601, model: 'Pulsar cMouse', connection: 'wired' }),
  Object.freeze({ vendorId: 0x3710, productId: 0x9602, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0xf004, model: 'Pulsar cMouse', connection: 'unknown' }),
  Object.freeze({ vendorId: 0x3710, productId: 0xf005, model: 'Pulsar cMouse', connection: 'unknown' })
]);
export interface PulsarCIdentity {
  readonly cid: number;
  readonly mid: number;
  readonly sensor: PulsarCSensor;
  readonly dpiMax: number;
  readonly debounceMax: number;
}
export const PULSAR_C_IDENTITIES: readonly PulsarCIdentity[] = Object.freeze([
  Object.freeze({ cid: 87, mid: 1, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 2, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 3, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 4, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 5, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 6, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 7, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 8, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 9, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 10, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 11, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 12, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 13, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 14, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 15, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 16, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 17, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 18, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 19, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 20, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 21, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 22, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 23, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 24, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 25, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 26, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 27, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 28, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 29, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 30, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 31, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 32, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 33, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 34, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 35, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 36, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 37, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 38, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 39, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 40, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 41, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 42, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 43, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 44, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 45, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 46, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 47, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 48, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 49, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 50, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 51, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 52, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 53, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 54, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 55, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 56, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 57, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 58, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 59, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 60, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 61, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 62, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 63, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 64, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 65, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 66, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 67, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 68, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 69, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 70, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 71, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 72, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 73, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 74, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 75, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 76, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 77, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 78, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 79, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 80, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 81, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 82, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 83, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 84, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 85, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 86, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 87, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 88, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 89, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 90, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 91, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 92, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 93, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 94, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 95, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 96, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 97, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 98, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 99, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 100, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 101, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 102, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 103, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 104, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 105, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 106, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 107, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 108, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 109, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 110, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 111, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 112, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 113, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 114, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 115, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 116, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 117, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 118, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 119, sensor: 'pulsar x1', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 120, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 121, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 122, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 123, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 124, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 125, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 126, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 127, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 128, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 129, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 130, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 131, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 132, sensor: '3950', dpiMax: 32000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 133, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 134, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 135, sensor: '3955', dpiMax: 42000, debounceMax: 15 }),
  Object.freeze({ cid: 87, mid: 136, sensor: '3955', dpiMax: 42000, debounceMax: 15 })
]);
export function getPulsarCCandidate(vendorId: number, productId: number): PulsarCCandidate | undefined {
  return PULSAR_C_CANDIDATES.find(row => row.vendorId === vendorId && row.productId === productId);
}
export function getPulsarCIdentity(cid: number, mid: number): PulsarCIdentity | undefined {
  return PULSAR_C_IDENTITIES.find(row => row.cid === cid && row.mid === mid);
}
function fitsReport(report: HidReport): boolean {
  if (!report || report.reportId !== 8 || !Array.isArray(report.items)) return false;
  if (!report.items.length) return true;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportCount < 1
    )
      return false;
    bits += item.reportSize * item.reportCount;
    if (bits > 32768) return false;
  }
  return bits >= 128 && bits % 8 === 0;
}
/** Match the declared report role; actual identity/settings GETs establish the protocol. */
export function hasPulsarCChannel(device: HidDevice): boolean {
  return (
    Array.isArray(device.collections) &&
    device.collections.some(
      collection =>
        collection &&
        Array.isArray(collection.inputReports) &&
        Array.isArray(collection.outputReports) &&
        collection.inputReports.some(fitsReport) &&
        collection.outputReports.some(fitsReport)
    )
  );
}
