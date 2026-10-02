// Independently transcribed device/transport facts from official LAMZU,
// WLMOUSE and G-Wolves model JSONs. See the brand reverse-engineering notes.
// These are protocol candidates, never a hardware-verification claim.
export interface CompxConfigCandidate {
  vendorId: number;
  productId: number;
  model: string;
  connection: 'wired' | 'receiver';
  target: 2;
  dialect: 'lamzu' | 'wlmouse' | 'gwolves';
  dpiMax: number;
  maxStages: number;
  pollingRates: readonly number[];
  profileCount: 3;
  fixedSettingsIndex?: 1;
  /** Exact selected official catalog rows all declare DPIXYEnable=1. */
  dpiXyEnable?: true;
  /** Catalog _20KFPS flag bypasses the classic firmware threshold. */
  trackingAlways?: true;
  lodOptions: readonly number[];
  expectedMouse: Readonly<{ vendorId: number; productId: number }>;
}
const WIRED = [125, 250, 500, 1000] as const;
const LAMZU_8K = [500, 1000, 2000, 4000, 8000] as const;
const WLMOUSE_8K = [125, 250, 500, 1000, 2000, 4000, 8000] as const;
const candidate = (
  vendorId: number,
  productId: number,
  model: string,
  connection: CompxConfigCandidate['connection'],
  dialect: CompxConfigCandidate['dialect'],
  dpiMax: number,
  maxStages: number,
  pollingRates: readonly number[],
  mouseVendorId = vendorId,
  mouseProductId = productId
): CompxConfigCandidate =>
  Object.freeze({
    vendorId,
    productId,
    model,
    connection,
    target: 2,
    dialect,
    dpiMax,
    maxStages,
    pollingRates: Object.freeze([...pollingRates]),
    profileCount: 3,
    ...(dialect === 'lamzu' || dialect === 'wlmouse'
      ? {
          dpiXyEnable: true as const,
          ...(dialect === 'wlmouse' || /Atlantis OG Champion|Atlantis Mini/.test(model)
            ? { trackingAlways: true as const }
            : {})
        }
      : {}),
    lodOptions: Object.freeze(dpiMax === 26000 ? [1, 2] : [0.7, 1, 2]),
    expectedMouse: Object.freeze({ vendorId: mouseVendorId, productId: mouseProductId })
  });

const WLMOUSE_MODELS = [
  ['BEAST MIAO', 0xa867, 0xa866, 30000],
  ['STRIDER', 0xa873, 0xa872, 30000],
  ['YING', 0xa875, 0xa874, 30000],
  ['SWORD X', 0xa879, 0xa878, 30000],
  ['BEAST MINI', 0xa886, 0xa885, 26000],
  ['BEAST MINI PRO', 0xa869, 0xa868, 30000],
  ['BEAST MAX', 0xa881, 0xa880, 30000],
  ['BEAST X', 0xa884, 0xa883, 26000],
  ['BEAST X PRO', 0xa871, 0xa870, 30000],
  ['BEAST G', 0xa861, 0xa860, 30000]
] as const;

// Aurora's classic page-command models. The 3554 Atlantis branch uses EEPROM;
// 54H20/LM20 require sensor-dependent DPI limits/steps and are not implied here.
// Each tuple records exact wired, 1K and 8K endpoints, including their VID.
const LAMZU_MODELS = [
  ['Maya X', 0x373e, 0x001c, 0x001d, 0x373e, 0x001e],
  ['TACHI', 0x37b0, 0x0005, 0x000b, 0x37b0, 0x000c],
  ['INCA 8K', 0x37b0, 0x0009, 0x000f, 0x37b0, 0x0010],
  ['Maya', 0x37b0, 0x0011, 0x0013, 0x37b0, 0x0015],
  ['PARO', 0x37b0, 0x0007, 0x000d, 0x37b0, 0x000e],
  ['THORN', 0x37b0, 0x0017, 0x0019, 0x37b0, 0x001b],
  // 0003 is Aurora's shared 1K identity, despite also appearing in this row.
  ['THORN V2', 0x37b0, 0x0021, null, 0x37b0, 0x0023],
  ['Tachi Lite', 0x37b0, 0x001c, null, 0x37b0, 0x001e],
  // The declaration's 00ff 1K placeholder is not admitted.
  ['MayaX V2', 0x37b0, 0x001f, null, 0x373e, 0x0016],
  ['Atlantis OG Champion', 0x37b0, 0x0025, null, 0x37b0, 0x0027],
  ['Atlantis Mini', 0x37b0, 0x0028, 0x002b, 0x37b0, 0x002a]
] as const;

export const COMPX_CONFIG_CANDIDATES: readonly CompxConfigCandidate[] = Object.freeze([
  // Official GW_056 / HTXU: new cm Feature0 protocol. The neighboring 5618
  // receiver belongs to the older Output8 EEPROM family and is not implied.
  ...([0x5608, 0x5617] as const).map(productId =>
    Object.freeze({
      ...candidate(
        0x33e4,
        productId,
        'G-Wolves HTX Ultra 8K',
        productId === 0x5608 ? 'wired' : 'receiver',
        'gwolves',
        30000,
        7,
        WLMOUSE_8K,
        0x33e4,
        0x5608
      ),
      fixedSettingsIndex: 1 as const
    })
  ),
  ...LAMZU_MODELS.flatMap(([model, vid, wired, oneK, eightKVid, eightK]) => [
    candidate(vid, wired, `LAMZU ${model}`, 'wired', 'lamzu', 30000, 5, WIRED),
    ...(oneK === null
      ? []
      : [candidate(vid, oneK, `LAMZU ${model}`, 'receiver', 'lamzu', 30000, 5, WIRED, vid, wired)]),
    candidate(eightKVid, eightK, `LAMZU ${model}`, 'receiver', 'lamzu', 30000, 5, LAMZU_8K, vid, wired)
  ]),
  ...WLMOUSE_MODELS.flatMap(([model, wired, receiver, dpiMax]) => [
    candidate(
      0x36a7,
      wired,
      `WLMOUSE ${model}`,
      'wired',
      'wlmouse',
      dpiMax,
      6,
      model === 'BEAST G' ? WLMOUSE_8K : WIRED
    ),
    candidate(
      0x36a7,
      receiver,
      `WLMOUSE ${model}`,
      'receiver',
      'wlmouse',
      dpiMax,
      6,
      WLMOUSE_8K,
      0x36a7,
      wired
    )
  ])
]);
// Shared receivers 37b0:0001/0003, 36a7:a882 / 373e:0065, HUAN's special
// DPI path/shared receiver a863, and bootloaders are deliberately absent.
