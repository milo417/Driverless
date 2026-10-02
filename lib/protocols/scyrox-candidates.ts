/** Source-pinned Scyrox cfg.json routes. USB IDs select a link, never a sensor. */
export const SCYROX_SOURCE = 'https://www.scyrox.net/assets/index-DUfu8aky.js';
export const SCYROX_CONFIG_SOURCE = 'https://www.scyrox.net/cfg.json';
export const SCYROX_SENSOR_SOURCE = 'https://www.scyrox.net/sensor.json';
export const SCYROX_CANDIDATES = [
  ...[0xf5f4, 0xf5f7, 0xf517].map(productId => ({
    vendorId: 0x3554,
    productId,
    model: 'Scyrox receiver',
    connection: 'receiver' as const
  })),
  ...[0xf5f6, 0xf515].map(productId => ({
    vendorId: 0x3554,
    productId,
    model: 'Scyrox wired mouse',
    connection: 'wired' as const
  }))
];
export interface ScyroxModel {
  model: string;
  mids: readonly number[];
  sensor: '3950' | '3955';
  maxDpi: number;
  maxDebounce: number;
}
export const SCYROX_MODELS: readonly ScyroxModel[] = [
  { model: 'Scyrox V8', mids: [1, 10, 11], sensor: '3950', maxDpi: 30000, maxDebounce: 30 },
  { model: 'Scyrox V6', mids: [2, 12, 13], sensor: '3950', maxDpi: 30000, maxDebounce: 30 },
  // These configuration branches do not publish a commercial model name.
  { model: 'Scyrox PAW3955', mids: [5, 6], sensor: '3955', maxDpi: 50000, maxDebounce: 15 },
  {
    model: 'Scyrox PAW3955',
    mids: [7, 8, 9, 14, 15, 16, 17, 18, 19],
    sensor: '3955',
    maxDpi: 50000,
    maxDebounce: 30
  }
];
export function findScyroxModel(cid: number, mid: number): ScyroxModel | undefined {
  return cid === 62 ? SCYROX_MODELS.find(model => model.mids.includes(mid)) : undefined;
}
export function scyroxLod(model: ScyroxModel): [number, number][] {
  return model.sensor === '3950'
    ? [
        [0.7, 3],
        [1, 1],
        [2, 2]
      ]
    : [
        [0.7, 1],
        [0.9, 2],
        [1.2, 3],
        [1.4, 4],
        [1.6, 5]
      ];
}
export const SCYROX_SLEEP_CODES = [1, 3, 6, 30, 60, 180];
