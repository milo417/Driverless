import { RAZER_POLLING_RATES, type RazerCodecProfile } from './razer-codec';

export const RAZER_UPSTREAM_COMMIT = '6820f9da169d354bc7e6e93a0aa8683a6bb75792';
export const RAZER_FAMILY_EVIDENCE = [
  `https://github.com/openrazer/openrazer/blob/${RAZER_UPSTREAM_COMMIT}/driver/razermouse_driver.h`,
  `https://github.com/openrazer/openrazer/blob/${RAZER_UPSTREAM_COMMIT}/driver/razermouse_driver.c`,
  `https://github.com/openrazer/openrazer/blob/${RAZER_UPSTREAM_COMMIT}/driver/razerchromacommon.c`,
  `https://github.com/openrazer/openrazer/blob/${RAZER_UPSTREAM_COMMIT}/daemon/openrazer_daemon/hardware/mouse.py`
] as const;
const BRIGHTNESS_EVIDENCE = Object.freeze([
  'https://github.com/openrazer/openrazer/blob/eea6927e6620a402b3120097baba5077826f8144/driver/razermouse_driver.c#L2264',
  'https://github.com/openrazer/openrazer/blob/eea6927e6620a402b3120097baba5077826f8144/driver/razerchromacommon.c#L714',
  'https://github.com/openrazer/openrazer/blob/eea6927e6620a402b3120097baba5077826f8144/driver/razercommon.h#L29'
]);
const SMART_REEL_EVIDENCE = Object.freeze([
  'https://github.com/openrazer/openrazer/blob/a84cd0aefe37079a92637dc8469b5fd5bcb56d5f/driver/razermouse_driver.c#L2971',
  'https://github.com/openrazer/openrazer/blob/a84cd0aefe37079a92637dc8469b5fd5bcb56d5f/driver/razermouse_driver.c#L6670',
  'https://github.com/openrazer/openrazer/blob/a84cd0aefe37079a92637dc8469b5fd5bcb56d5f/driver/razerchromacommon.c#L1609'
]);
const FIRMWARE_EVIDENCE = Object.freeze([
  'https://github.com/openrazer/openrazer/blob/a84cd0aefe37079a92637dc8469b5fd5bcb56d5f/driver/razermouse_driver.c#L775',
  'https://github.com/openrazer/openrazer/blob/a84cd0aefe37079a92637dc8469b5fd5bcb56d5f/driver/razerchromacommon.c#L64'
]);
export interface RazerCandidate {
  readonly vendorId: 0x1532;
  readonly productId: number;
  readonly adapterId: 'razer-viper-v4-config' | 'razer-mouse-config';
  readonly model: string;
  readonly connection: 'wired' | 'receiver';
  readonly profile: Readonly<RazerCodecProfile>;
  readonly dpiTransaction: number | null;
  readonly pollingTransaction: number | null;
  readonly pollingWriteTransaction: number | null;
  readonly batteryTransaction: number | null;
  readonly chargingTransaction: number | null;
  readonly overallBrightness: boolean;
  readonly scrollSmartReel: boolean;
  /** Experimental native transport facts; independent of command/brightness support. */
  readonly nativeAccess: Readonly<{
    busType: 1;
    interfaceNumber: 3;
    reportId: 0;
    reportBytes: 90;
  }> | null;
  readonly battery: boolean;
  readonly charging: boolean;
  readonly firmware: boolean;
  readonly browserAccess:
    'source-confirmed-consumer' | 'source-confirmed-mouse-feature' | 'descriptor-dependent';
  readonly delayMs: number;
  readonly evidence: readonly string[];
}
// Facts only, independently encoded from the pinned upstream device/command tables.
// Arguments: PID, model, connection, DPI max, stage transaction, polling transaction,
// battery transaction, charging transaction, response delay, extended polling max.
function device(
  productId: number,
  model: string,
  connection: 'wired' | 'receiver',
  dpiMax: number,
  dpiTransaction: number,
  pollingTransaction: number,
  batteryTransaction: number | null,
  chargingTransaction: number | null,
  delayMs: number,
  extendedMax?: number
): RazerCandidate {
  const overallBrightness = productId === 0x0099 || productId === 0x00cb;
  const scrollSmartReel = productId === 0x0099 || productId === 0x00cb;
  const firmware = productId === 0x0099 || productId === 0x00cb;
  return Object.freeze({
    vendorId: 0x1532,
    productId,
    adapterId: 'razer-mouse-config',
    model,
    connection,
    profile: Object.freeze({
      format: 'openrazer',
      polling: extendedMax ? 'extended' : 'legacy',
      dpiMax,
      pollingRates: Object.freeze(
        extendedMax ? RAZER_POLLING_RATES.filter(rate => rate <= extendedMax) : [125, 500, 1000]
      )
    }),
    dpiTransaction,
    pollingTransaction,
    pollingWriteTransaction: productId === 0x0091 ? 0xff : pollingTransaction,
    batteryTransaction,
    chargingTransaction,
    overallBrightness,
    scrollSmartReel,
    nativeAccess:
      productId === 0x0099 || productId === 0x00cb
        ? Object.freeze({ busType: 1, interfaceNumber: 3, reportId: 0, reportBytes: 90 })
        : null,
    battery: batteryTransaction !== null,
    charging: chargingTransaction !== null,
    firmware,
    browserAccess: [0x00be, 0x00bf, 0x00c1].includes(productId)
      ? 'source-confirmed-mouse-feature'
      : 'descriptor-dependent',
    delayMs,
    evidence: Object.freeze([
      ...RAZER_FAMILY_EVIDENCE,
      ...(overallBrightness ? BRIGHTNESS_EVIDENCE : []),
      ...(scrollSmartReel ? SMART_REEL_EVIDENCE : []),
      ...(firmware ? FIRMWARE_EVIDENCE : [])
    ])
  });
}
function v4(productId: number, connection: 'wired' | 'receiver'): RazerCandidate {
  return Object.freeze({
    vendorId: 0x1532,
    productId,
    adapterId: 'razer-viper-v4-config',
    model: 'Razer Viper V4 Pro',
    connection,
    profile: Object.freeze({
      format: 'captured-v4',
      polling: 'extended',
      dpiMax: 50000,
      pollingRates: RAZER_POLLING_RATES
    }),
    dpiTransaction: null,
    pollingTransaction: null,
    pollingWriteTransaction: null,
    batteryTransaction: null,
    chargingTransaction: null,
    overallBrightness: false,
    scrollSmartReel: false,
    nativeAccess: null,
    battery: true,
    charging: true,
    firmware: false,
    browserAccess: 'source-confirmed-consumer',
    delayMs: 30,
    evidence: Object.freeze([
      'https://github.com/openrazer/openrazer/issues/2760',
      'https://github.com/openrazer/openrazer/issues/2760#issuecomment-4933462400',
      'https://synapse.razer.com/dashboard/chunks/comp-AddDeviceTile.tsx-BC42gb90.js',
      'https://synapse.razer.com/products/229/static/js/main.a022140a.js',
      'https://synapse.razer.com/products/229/static/js/8953.e2e93df3.chunk.js'
    ])
  });
}

export const RAZER_CANDIDATES: readonly RazerCandidate[] = Object.freeze([
  device(0x0059, 'Razer Lancehead', 'wired', 16000, 0xff, 0x3f, 0x3f, 0x3f, 31),
  device(0x005a, 'Razer Lancehead', 'receiver', 16000, 0xff, 0x3f, 0x3f, 0x3f, 31),
  device(0x0060, 'Razer Lancehead TE', 'wired', 16000, 0xff, 0x3f, null, null, 31),
  device(0x0062, 'Razer Atheris', 'receiver', 7200, 0xff, 0x1f, 0x1f, null, 400),
  device(0x0065, 'Razer Basilisk Essential', 'wired', 6400, 0xff, 0x3f, null, null, 31),
  device(0x006f, 'Razer Lancehead Wireless', 'receiver', 16000, 0xff, 0x3f, 0x1f, 0x1f, 31),
  device(0x0070, 'Razer Lancehead Wireless', 'wired', 16000, 0xff, 0x3f, 0x1f, 0x1f, 31),
  device(0x0077, 'Razer Pro Click', 'receiver', 16000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x0078, 'Razer Viper', 'wired', 16000, 0xff, 0xff, null, null, 31),
  device(0x007a, 'Razer Viper Ultimate', 'wired', 20000, 0xff, 0xff, 0xff, 0xff, 60),
  device(0x007b, 'Razer Viper Ultimate', 'receiver', 20000, 0xff, 0xff, 0xff, 0xff, 60),
  device(0x007c, 'Razer DeathAdder V2 Pro', 'wired', 20000, 0xff, 0x3f, 0x3f, 0x3f, 60),
  device(0x007d, 'Razer DeathAdder V2 Pro', 'receiver', 20000, 0xff, 0x3f, 0x3f, 0x3f, 60),
  device(0x0080, 'Razer Pro Click', 'wired', 16000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x0083, 'Razer Basilisk X HyperSpeed', 'receiver', 16000, 0xff, 0xff, 0xff, null, 31),
  device(0x008a, 'Razer Viper Mini', 'wired', 8500, 0xff, 0xff, null, null, 31),
  device(0x008c, 'Razer DeathAdder V2 Mini', 'wired', 8500, 0xff, 0x3f, null, null, 31),
  device(0x008f, 'Razer Naga Pro', 'wired', 20000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x0090, 'Razer Naga Pro', 'receiver', 20000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x0091, 'Razer Viper 8KHz', 'wired', 20000, 0xff, 0x1f, null, null, 31, 8000),
  device(0x0094, 'Razer Orochi V2', 'receiver', 18000, 0x1f, 0x1f, 0x1f, null, 400),
  device(0x0096, 'Razer Naga X', 'wired', 18000, 0xff, 0x1f, null, null, 31),
  device(0x0099, 'Razer Basilisk V3', 'wired', 26000, 0xff, 0x1f, null, null, 31),
  device(0x009a, 'Razer Pro Click Mini', 'receiver', 12000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x009c, 'Razer DeathAdder V2 X HyperSpeed', 'receiver', 14000, 0x1f, 0x1f, 0x1f, null, 31),
  device(0x009e, 'Razer Viper Mini SE', 'wired', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 60, 1000),
  device(0x009f, 'Razer Viper Mini SE', 'receiver', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 60, 8000),
  device(0x00a1, 'Razer DeathAdder V2 Lite', 'wired', 8500, 0xff, 0x1f, null, null, 31),
  device(0x00a3, 'Razer Cobra', 'wired', 8500, 0xff, 0xff, null, null, 31),
  device(0x00a5, 'Razer Viper V2 Pro', 'wired', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00a6, 'Razer Viper V2 Pro', 'receiver', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00a7, 'Razer Naga V2 Pro', 'wired', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00a8, 'Razer Naga V2 Pro', 'receiver', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00aa, 'Razer Basilisk V3 Pro', 'wired', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00ab, 'Razer Basilisk V3 Pro', 'receiver', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00af, 'Razer Cobra Pro', 'wired', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00b0, 'Razer Cobra Pro', 'receiver', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00b2, 'Razer DeathAdder V3', 'wired', 30000, 0x1f, 0x1f, null, null, 31, 8000),
  device(0x00b4, 'Razer Naga V2 HyperSpeed', 'receiver', 30000, 0x1f, 0x1f, 0x1f, null, 31),
  device(0x00b6, 'Razer DeathAdder V3 Pro', 'wired', 35000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00b7, 'Razer DeathAdder V3 Pro', 'receiver', 35000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00b8, 'Razer Viper V3 HyperSpeed', 'receiver', 30000, 0x1f, 0x1f, 0x1f, null, 60),
  device(0x00b9, 'Razer Basilisk V3 X HyperSpeed', 'receiver', 18000, 0x1f, 0x1f, 0x1f, null, 31),
  device(0x00be, 'Razer DeathAdder V4 Pro', 'wired', 45000, 0x1f, 0x1f, 0x1f, 0x1f, 31, 8000),
  device(0x00bf, 'Razer DeathAdder V4 Pro', 'receiver', 45000, 0x1f, 0x1f, 0x1f, 0x1f, 31, 8000),
  device(0x00c0, 'Razer Viper V3 Pro', 'wired', 35000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00c1, 'Razer Viper V3 Pro', 'receiver', 35000, 0x1f, 0x1f, 0x1f, 0x1f, 60, 8000),
  device(0x00c2, 'Razer DeathAdder V3 Pro', 'wired', 35000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00c3, 'Razer DeathAdder V3 Pro', 'receiver', 35000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00c4, 'Razer DeathAdder V3 HyperSpeed', 'wired', 26000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00c5, 'Razer DeathAdder V3 HyperSpeed', 'receiver', 26000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00c7, 'Razer Pro Click V2 Vertical Edition', 'wired', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00c8, 'Razer Pro Click V2 Vertical Edition', 'receiver', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00cb, 'Razer Basilisk V3 35K', 'wired', 35000, 0x1f, 0x1f, null, null, 31),
  device(0x00cc, 'Razer Basilisk V3 Pro 35K', 'wired', 35000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00cd, 'Razer Basilisk V3 Pro 35K', 'receiver', 35000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00d0, 'Razer Pro Click V2', 'wired', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00d1, 'Razer Pro Click V2', 'receiver', 30000, 0x1f, 0x1f, 0x1f, 0x1f, 31),
  device(0x00d3, 'Razer Basilisk Mobile', 'wired', 18000, 0x1f, 0x1f, 0x1f, null, 31),
  device(0x00d4, 'Razer Basilisk Mobile', 'receiver', 18000, 0x1f, 0x1f, 0x1f, null, 31),
  device(
    0x00d6,
    'Razer Basilisk V3 Pro 35K Phantom Green Edition',
    'wired',
    35000,
    0x1f,
    0x1f,
    0x1f,
    0x1f,
    31
  ),
  device(
    0x00d7,
    'Razer Basilisk V3 Pro 35K Phantom Green Edition',
    'receiver',
    35000,
    0x1f,
    0x1f,
    0x1f,
    0x1f,
    31
  ),
  v4(0x00e5, 'wired'),
  v4(0x00e6, 'receiver')
]);

export function getRazerCandidate(vendorId: number, productId: number): RazerCandidate | undefined {
  return RAZER_CANDIDATES.find(
    candidate => candidate.vendorId === vendorId && candidate.productId === productId
  );
}

/** Known protocol identities; each connection still requires a configuration match and successful GET replies. */
export const RAZER_BROWSER_CANDIDATES = RAZER_CANDIDATES;
