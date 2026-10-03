import { INCOTT_MODEL_NAMES } from './incott-codec';
import { AULA_PIDS, AULA_MODEL_NAMES } from './aula-codec';
import { PWNAGE_MODELS } from './pwnage-models';
import { HTM_ENDPOINTS } from './gwolves-htm-candidates';
import { AEROX3 } from './steelseries-aerox-codec';
import { ATK_NATIVE_CANDIDATES } from './atk-native-eeprom-data';
// USB candidates shared by the catalog and runtime matchers. Descriptor checks
// and read/write consent remain in the session modules. A USB candidate alone
// never establishes the connected firmware or hardware validation scope.
import { COMPX_CONFIG_CANDIDATES } from './compx-candidates';
import { ATK_EEPROM_CANDIDATES } from './atk-eeprom-candidates';
import { VGN_EEPROM_CANDIDATES } from './vgn-candidates';
import { ENDGAME_CANDIDATES } from './endgame-candidates';
import { ENDGAME_PROFILE_CANDIDATES } from './endgame-profile-candidates';
import { KEYCHRON_CANDIDATES } from './keychron-candidates';
import { GWOLVES_CANDIDATES } from './gwolves-candidates';
import { STEELSERIES_CANDIDATE } from './steelseries-candidates';
import { NAPE_CANDIDATES } from './nape-candidates';
import { GLORIOUS_ETERNAL_CANDIDATE } from './glorious-candidates';
import { KSNAKE_CANDIDATES } from './ksnake-candidates';
import { RAZER_BROWSER_CANDIDATES } from './razer-candidates';
import { ZAUNKOENIG_CANDIDATES } from './zaunkoenig-candidates';
import { CORSAIR_NXP_CANDIDATES } from './corsair-codec';
import { MCHOSE_CANDIDATES } from './mchose-candidates';
import { PULSAR_C_CANDIDATES } from './pulsar-cmouse-candidates';
import { HIDPP_RECEIVER_CANDIDATES, HIDPP_USB_ROUTING_CANDIDATES } from './hidpp-routing';
import { RAPOO_CANDIDATES } from './rapoo-candidates';
import { ASUS_WIRED_CANDIDATES } from './asus-candidates';
import { ROCCAT_CANDIDATES } from './roccat-candidates';
import { VALKYRIE_CANDIDATES } from './valkyrie-candidates';
import { SCYROX_CANDIDATES } from './scyrox-candidates';
import { DARMOSHARK_CANDIDATES } from './darmoshark-candidates';
export const HIDPP_MODELS: Readonly<Record<number, string>> = Object.freeze({
  0xc084: 'Logitech G102 / G203 Prodigy',
  0xc092: 'Logitech G102 / G203 LIGHTSYNC',
  0xc09d: 'Logitech G102 / G103 / G203'
});

export const COMPX_DEVICES: Record<string, readonly [string, 'wired' | 'receiver', 0 | 2]> = {
  '373e:6a': ['CRDRAKO KO-ONE', 'wired', 2],
  '373e:6b': ['CRDRAKO KO-ONE', 'receiver', 2],
  '373e:1c': ['LAMZU Maya X', 'wired', 2],
  '373e:1d': ['LAMZU Maya X', 'receiver', 2],
  '373e:1e': ['LAMZU Maya X', 'receiver', 2],
  '37b0:9': ['LAMZU INCA 8K', 'wired', 2],
  '37b0:10': ['LAMZU INCA 8K', 'receiver', 2]
};

export const FINALMOUSE_DEVICES: Record<number, readonly [string, 'wired' | 'receiver', 'ulx' | 'slx']> = {
  0x0100: ['Finalmouse ULX receiver protocol candidate', 'receiver', 'ulx'],
  0x0300: ['Finalmouse SLX receiver protocol candidate', 'receiver', 'slx'],
  0x0301: ['Finalmouse SLX receiver protocol candidate', 'receiver', 'slx'],
  0x0310: ['Finalmouse SLX wired mouse protocol candidate', 'wired', 'slx'],
  0x0311: ['Finalmouse SLX wired mouse protocol candidate', 'wired', 'slx']
};

export const PULSAR_DEVICES: Readonly<Record<number, 'wired' | 'receiver'>> = {
  0x9604: 'wired',
  0x5602: 'receiver'
};
export type AdapterFeature =
  | 'dpi'
  | 'polling'
  | 'lod'
  | 'debounce'
  | 'motion-sync'
  | 'angle-snapping'
  | 'sleep'
  | 'buttons'
  | 'macros'
  | 'lighting'
  | 'battery'
  | 'firmware'
  | 'angle-tuning'
  | 'ripple';
export type AdapterCandidate = {
  vendorId: number;
  productId: number;
  model: string;
  connection: 'wired' | 'receiver' | 'unknown';
  adapterId: string;
  writeMode: 'read-only' | 'experimental-volatile' | 'experimental-device';
  hardwareVerified: false;
  /** Settings established by the USB adapter match itself. */
  features: readonly AdapterFeature[];
  /** Settings exposed only after a model, firmware, feature reply or current setting is validated. */
  conditionalFeatures: readonly AdapterFeature[];
  /** Read-only settings across both evidence buckets. */
  readOnlyFeatures: readonly AdapterFeature[];
  catalogModels?: readonly string[];
  // Known user-visible defects; absence of a hardware test is not a defect.
  knownIssues?: readonly { zh: string; en: string }[];
};
type FeaturePolicy = {
  features?: readonly AdapterFeature[];
  conditionalFeatures?: readonly AdapterFeature[];
  readOnlyFeatures?: readonly AdapterFeature[];
};
const FEATURE_POLICIES: Readonly<Record<string, FeaturePolicy>> = Object.freeze({
  'incott-gseries-config': { conditionalFeatures: ['dpi', 'polling'] },
  'pwnage-stormbreaker-v2': { conditionalFeatures: ['dpi', 'polling', 'buttons', 'lighting'] },
  'aula-native-eeprom': {
    conditionalFeatures: ['polling', 'lod', 'debounce', 'motion-sync', 'angle-snapping', 'ripple', 'sleep']
  },
  'gwolves-htm-readback': { features: ['dpi', 'polling'] },
  'steelseries-aerox3': {
    conditionalFeatures: ['dpi', 'polling', 'buttons', 'lighting', 'firmware'],
    readOnlyFeatures: ['firmware']
  },
  'endgame-profile-config': {
    features: ['dpi', 'polling', 'lod', 'buttons'],
    conditionalFeatures: ['lighting', 'firmware'],
    readOnlyFeatures: ['firmware']
  },
  'valkyrie-m5-config': {
    conditionalFeatures: ['dpi', 'polling', 'lod', 'motion-sync', 'angle-snapping', 'lighting', 'firmware'],
    readOnlyFeatures: ['firmware']
  },
  'scyrox-config': { conditionalFeatures: ['dpi', 'polling', 'sleep', 'buttons', 'macros'] },
  'darmoshark-config': {
    features: ['dpi', 'polling', 'sleep', 'buttons', 'battery', 'firmware'],
    readOnlyFeatures: ['battery', 'firmware']
  },
  'asus-wired-config': { features: ['dpi', 'polling', 'firmware'], readOnlyFeatures: ['firmware'] },
  'roccat-kone-emp-config': { features: ['dpi', 'polling'] },
  'rapoo-vt-config': { features: ['dpi', 'polling'] },
  'corsair-nxp-config': {
    features: ['dpi', 'polling', 'lod', 'angle-snapping', 'firmware'],
    readOnlyFeatures: ['polling', 'firmware']
  },
  'mchose-mhub-config': {
    conditionalFeatures: [
      'dpi',
      'polling',
      'debounce',
      'sleep',
      'lod',
      'motion-sync',
      'angle-snapping',
      'buttons',
      'battery',
      'firmware'
    ],
    readOnlyFeatures: ['battery', 'firmware']
  },
  'pulsar-cmouse-config': { conditionalFeatures: ['dpi', 'polling', 'lighting'] },
  'logitech-hidpp20-receiver': { conditionalFeatures: ['dpi', 'polling'] },
  'logitech-hidpp20-discovered': { conditionalFeatures: ['dpi', 'polling'] },
  'ksnake-x11-config': {
    features: ['dpi', 'polling', 'battery', 'firmware'],
    conditionalFeatures: ['lod', 'buttons'],
    readOnlyFeatures: ['battery', 'firmware']
  },
  'zaunkoenig-m2k-m3k-config': {
    features: ['dpi', 'polling', 'lod', 'angle-snapping', 'buttons', 'firmware'],
    readOnlyFeatures: ['firmware']
  },
  'logitech-hidpp20-wired': { conditionalFeatures: ['dpi', 'polling'] },
  'compx-page-readonly': { features: ['dpi', 'polling', 'battery', 'firmware'] },
  'koone-wired-config': {
    features: ['dpi', 'polling', 'battery', 'firmware'],
    conditionalFeatures: [
      'lod',
      'debounce',
      'motion-sync',
      'angle-snapping',
      'angle-tuning',
      'sleep',
      'buttons',
      'macros',
      'lighting'
    ],
    readOnlyFeatures: ['battery', 'firmware']
  },
  'koone-receiver-config': {
    conditionalFeatures: [
      'dpi',
      'polling',
      'battery',
      'firmware',
      'lod',
      'debounce',
      'motion-sync',
      'angle-snapping',
      'angle-tuning',
      'sleep',
      'buttons',
      'macros',
      'lighting'
    ],
    readOnlyFeatures: ['battery', 'firmware']
  },
  'compx-page-config': {
    conditionalFeatures: [
      'dpi',
      'polling',
      'lod',
      'debounce',
      'motion-sync',
      'angle-snapping',
      'angle-tuning',
      'ripple',
      'sleep',
      'lighting',
      'battery',
      'firmware',
      'buttons',
      'macros'
    ],
    readOnlyFeatures: ['battery', 'firmware']
  },
  'finalmouse-xpanel-config': {
    features: ['dpi', 'polling'],
    conditionalFeatures: ['lod', 'motion-sync', 'firmware'],
    readOnlyFeatures: ['firmware']
  },
  'razer-viper-v4-config': {
    features: ['dpi', 'polling'],
    conditionalFeatures: ['battery'],
    readOnlyFeatures: ['battery']
  },
  'razer-mouse-config': { features: ['dpi', 'polling'] },
  'pulsar-vmouse-config': {
    features: ['dpi', 'polling', 'battery', 'firmware'],
    conditionalFeatures: ['lod', 'motion-sync'],
    readOnlyFeatures: ['battery', 'firmware']
  },
  'ninjutso-sora-v2': {
    conditionalFeatures: ['dpi', 'polling', 'lod', 'motion-sync', 'buttons', 'macros', 'battery', 'firmware'],
    readOnlyFeatures: ['battery', 'firmware']
  },
  'atk-eeprom-config': {
    conditionalFeatures: [
      'dpi',
      'polling',
      'lod',
      'debounce',
      'motion-sync',
      'angle-snapping',
      'sleep',
      'buttons',
      'macros'
    ]
  },
  'vgn-eeprom-config': {
    features: [
      'dpi',
      'polling',
      'lod',
      'debounce',
      'motion-sync',
      'angle-snapping',
      'ripple',
      'sleep',
      'buttons'
    ],
    conditionalFeatures: ['macros']
  },
  'endgame-op1-config': { features: ['dpi', 'polling'], conditionalFeatures: ['lod', 'motion-sync'] },
  'keychron-m6-config': {
    features: ['dpi', 'polling', 'battery', 'lod', 'sleep'],
    readOnlyFeatures: ['battery']
  },
  'gwolves-htx-config': { features: ['dpi', 'polling'] },
  'steelseries-rival3': {
    conditionalFeatures: ['dpi', 'polling', 'firmware'],
    readOnlyFeatures: ['firmware']
  },
  'keychron-nape-pro': { features: ['dpi', 'polling', 'firmware'], readOnlyFeatures: ['firmware'] },
  'glorious-eternal-config': { features: ['dpi', 'polling'] }
});
function featurePolicy(
  adapterId: string,
  productId: number,
  connection: AdapterCandidate['connection'],
  writeMode: AdapterCandidate['writeMode']
): Required<FeaturePolicy> {
  let source = FEATURE_POLICIES[adapterId] ?? {};
  if (
    adapterId === 'compx-page-config' &&
    COMPX_CONFIG_CANDIDATES.some(row => row.productId === productId && row.dialect === 'gwolves')
  ) {
    source = {
      conditionalFeatures: [
        'dpi',
        'polling',
        'lod',
        'debounce',
        'motion-sync',
        'angle-snapping',
        'angle-tuning',
        'sleep',
        'lighting',
        'buttons',
        'battery',
        'firmware'
      ],
      readOnlyFeatures: ['battery', 'firmware']
    };
  }
  if (
    adapterId === 'razer-mouse-config' &&
    RAZER_BROWSER_CANDIDATES.some(row => row.productId === productId && row.battery)
  ) {
    source = {
      ...source,
      conditionalFeatures: [...(source.conditionalFeatures ?? []), 'battery'],
      readOnlyFeatures: [...(source.readOnlyFeatures ?? []), 'battery']
    };
  }
  if (
    adapterId === 'razer-mouse-config' &&
    RAZER_BROWSER_CANDIDATES.some(row => row.productId === productId && row.overallBrightness)
  )
    source = { ...source, conditionalFeatures: [...(source.conditionalFeatures ?? []), 'lighting'] };
  let features = [...(source.features ?? [])],
    conditionalFeatures = [...(source.conditionalFeatures ?? [])];
  const readOnlyFeatures = [...(source.readOnlyFeatures ?? [])];
  // Receiver USB identities which name only a transport cannot guarantee the attached model.
  if (
    connection === 'receiver' &&
    ['compx-page-config', 'keychron-m6-config', 'keychron-nape-pro'].includes(adapterId)
  ) {
    conditionalFeatures = [...new Set([...features, ...conditionalFeatures])];
    features = [];
  }
  // These Sora endpoints expose polling readback, but only the reviewed 3950 receivers write it.
  if (adapterId === 'ninjutso-sora-v2' && ![0xae8c, 0xae8a].includes(productId))
    readOnlyFeatures.push('polling');
  if (writeMode === 'read-only') readOnlyFeatures.push(...features, ...conditionalFeatures);
  return {
    features: Object.freeze([...new Set(features)]),
    conditionalFeatures: Object.freeze([
      ...new Set(conditionalFeatures.filter(feature => !features.includes(feature)))
    ]),
    readOnlyFeatures: Object.freeze([...new Set(readOnlyFeatures)])
  };
}
const candidate = (
  vendorId: number,
  productId: number,
  model: string,
  connection: AdapterCandidate['connection'],
  adapterId: string,
  writeMode: AdapterCandidate['writeMode'] = 'read-only'
): AdapterCandidate => ({
  vendorId,
  productId,
  model,
  connection,
  adapterId,
  writeMode,
  hardwareVerified: false,
  ...featurePolicy(adapterId, productId, connection, writeMode)
});
export const ADAPTER_CANDIDATES: readonly AdapterCandidate[] = [
  ...[0x622c, 0x522c].map(pid => ({
    ...candidate(
      0x093a,
      pid,
      'Incott configuration endpoint',
      pid === 0x522c ? 'receiver' : 'wired',
      'incott-gseries-config',
      'experimental-device'
    ),
    catalogModels: [...new Set(Object.values(INCOTT_MODEL_NAMES))].map(name => `Incott ${name}`)
  })),
  ...PWNAGE_MODELS.flatMap(row => [
    candidate(0x3662, row.wired, row.model, 'wired', 'pwnage-stormbreaker-v2', 'experimental-device'),
    candidate(0x3662, row.receiver, row.model, 'receiver', 'pwnage-stormbreaker-v2', 'experimental-device')
  ]),
  ...AULA_PIDS.map(pid => ({
    ...candidate(
      0x3554,
      pid,
      'AULA native configuration endpoint',
      'unknown',
      'aula-native-eeprom',
      'experimental-device'
    ),
    catalogModels: AULA_MODEL_NAMES.map(name => `AULA ${name}`)
  })),
  ...HTM_ENDPOINTS.map(row =>
    candidate(row.vendorId, row.productId, row.model, 'wired', 'gwolves-htm-readback', 'read-only')
  ),
  candidate(
    AEROX3.vendorId,
    AEROX3.productId,
    'SteelSeries Aerox 3',
    'wired',
    'steelseries-aerox3',
    'experimental-device'
  ),
  ...ATK_NATIVE_CANDIDATES.filter(
    row =>
      !ATK_EEPROM_CANDIDATES.some(
        existing => existing.vendorId === row.vendorId && existing.productId === row.productId
      )
  ).map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'atk-eeprom-config',
      'experimental-device'
    )
  ),
  ...VALKYRIE_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'valkyrie-m5-config',
      'experimental-device'
    )
  ),
  ...SCYROX_CANDIDATES.map(row =>
    candidate(row.vendorId, row.productId, row.model, row.connection, 'scyrox-config', 'experimental-device')
  ),
  ...DARMOSHARK_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'darmoshark-config',
      'experimental-device'
    )
  ),
  ...ASUS_WIRED_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'asus-wired-config',
      'experimental-device'
    )
  ),
  ...ROCCAT_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'roccat-kone-emp-config',
      'experimental-device'
    )
  ),
  ...RAPOO_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'rapoo-vt-config',
      'experimental-device'
    )
  ),
  ...CORSAIR_NXP_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'corsair-nxp-config',
      'experimental-volatile'
    )
  ),
  ...MCHOSE_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'mchose-mhub-config',
      'experimental-device'
    )
  ),
  ...PULSAR_C_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'pulsar-cmouse-config',
      'experimental-device'
    )
  ),
  ...HIDPP_RECEIVER_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'logitech-hidpp20-receiver',
      'experimental-volatile'
    )
  ),
  ...HIDPP_USB_ROUTING_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'logitech-hidpp20-discovered',
      'experimental-volatile'
    )
  ),
  ...ZAUNKOENIG_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'zaunkoenig-m2k-m3k-config',
      'experimental-device'
    )
  ),
  ...Object.entries(HIDPP_MODELS).map(([pid, model]) =>
    candidate(0x046d, Number(pid), model, 'wired', 'logitech-hidpp20-wired', 'experimental-volatile')
  ),
  ...Object.entries(COMPX_DEVICES)
    .filter(([id]) => ['373e:6a', '373e:6b'].includes(id))
    .map(([id, [model, connection]]) => {
      const [vid, pid] = id.split(':').map(value => parseInt(value, 16));
      const koone = vid === 0x373e && [0x006a, 0x006b].includes(pid);
      return candidate(
        vid,
        pid,
        model,
        connection,
        koone ? `koone-${connection}-config` : 'compx-page-readonly',
        koone ? 'experimental-device' : 'read-only'
      );
    }),
  ...COMPX_CONFIG_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'compx-page-config',
      'experimental-device'
    )
  ),
  ...Object.entries(FINALMOUSE_DEVICES).map(([pid, [model, connection]]) =>
    candidate(
      0x361d,
      Number(pid),
      model.replace(/ (receiver|wired mouse) protocol candidate$/, ''),
      connection,
      'finalmouse-xpanel-config',
      'experimental-device'
    )
  ),
  ...RAZER_BROWSER_CANDIDATES.map(row =>
    candidate(row.vendorId, row.productId, row.model, row.connection, row.adapterId, 'experimental-device')
  ),
  ...Object.entries(PULSAR_DEVICES).map(([pid, connection]) =>
    candidate(
      0x3710,
      Number(pid),
      'Pulsar eS Xlite',
      connection,
      'pulsar-vmouse-config',
      'experimental-device'
    )
  ),
  ...[0xae11, 0xae12, 0xae13, 0xae14, 0xae15, 0xae16].map(pid =>
    candidate(0x1915, pid, 'Ninjutso Sora V2', 'wired', 'ninjutso-sora-v2', 'experimental-device')
  ),
  ...[0xae1c, 0xae8c, 0xae8a].map(pid =>
    candidate(0x1915, pid, 'Ninjutso Sora V2 receiver', 'receiver', 'ninjutso-sora-v2', 'experimental-device')
  ),
  ...ATK_EEPROM_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'atk-eeprom-config',
      'experimental-device'
    )
  ),
  ...VGN_EEPROM_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'vgn-eeprom-config',
      'experimental-device'
    )
  ),
  ...ENDGAME_CANDIDATES.map(row =>
    candidate(row.vendorId, row.productId, row.model, 'wired', 'endgame-op1-config', 'experimental-device')
  ),
  ...ENDGAME_PROFILE_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      'wired',
      'endgame-profile-config',
      'experimental-device'
    )
  ),
  ...KEYCHRON_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'keychron-m6-config',
      'experimental-device'
    )
  ),
  ...GWOLVES_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'gwolves-htx-config',
      'experimental-device'
    )
  ),
  candidate(
    STEELSERIES_CANDIDATE.vendorId,
    STEELSERIES_CANDIDATE.productId,
    STEELSERIES_CANDIDATE.model,
    'wired',
    'steelseries-rival3',
    'experimental-device'
  ),
  ...NAPE_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'keychron-nape-pro',
      'experimental-device'
    )
  ),
  candidate(
    GLORIOUS_ETERNAL_CANDIDATE.vendorId,
    GLORIOUS_ETERNAL_CANDIDATE.productId,
    GLORIOUS_ETERNAL_CANDIDATE.model,
    'wired',
    'glorious-eternal-config',
    'experimental-device'
  ),
  ...KSNAKE_CANDIDATES.map(row =>
    candidate(
      row.vendorId,
      row.productId,
      row.model,
      row.connection,
      'ksnake-x11-config',
      'experimental-device'
    )
  )
];

/** Catalog identity kinds whose identifiers are USB vendor and product IDs. Protocol reply IDs, keyboard and demo identities are not. */
export const USB_IDENTITY_KINDS: ReadonlySet<string> = new Set([
  'usb-product',
  'receiver-or-accessory',
  'vendor-declared-transport'
]);

type CatalogIdentity = {
  identityKind: string;
  identifiers: readonly { vendorId: number; productId: number }[];
};
export function catalogSupport(record: CatalogIdentity) {
  const usbIdentity = USB_IDENTITY_KINDS.has(record.identityKind);
  const identifiers = [
    ...new Map(record.identifiers.map(id => [`${id.vendorId}:${id.productId}`, id])).values()
  ];
  const matches = usbIdentity
    ? identifiers.flatMap(id => {
        const match = ADAPTER_CANDIDATES.find(
          item => item.vendorId === id.vendorId && item.productId === id.productId
        );
        return match ? [match] : [];
      })
    : [];
  return { matches, partial: matches.length > 0 && matches.length < identifiers.length };
}

export function adapterFunctions(adapter: AdapterCandidate, en: boolean) {
  if (
    adapter.adapterId === 'compx-page-config' &&
    COMPX_CONFIG_CANDIDATES.some(
      row =>
        row.vendorId === adapter.vendorId && row.productId === adapter.productId && row.dialect === 'gwolves'
    )
  )
    return en
      ? 'Read battery and firmware, then edit up to seven independent X/Y DPI stages, stage count, active stage, polling, LOD, Motion Sync, angle snapping, angle, sleep, four-part debounce, SPDT, competitive mode, lift/wheel debounce, DPI colors/effects and named button actions in settings bank 1; receiver transactions verify the attached mouse and every write requires independent readback'
      : '读取电量和固件，并在设置组 1 读取和修改最多七档独立 X/Y DPI、档数、当前档位、回报率、LOD、Motion Sync、直线修正、角度、休眠、四段去抖、SPDT、竞技模式、抬起/滚轮消抖、DPI 颜色灯效和已接入的按键动作；接收器操作核验所连接的鼠标，每次写入独立回读';
  if (
    adapter.adapterId === 'razer-mouse-config' &&
    RAZER_BROWSER_CANDIDATES.some(
      row => row.vendorId === adapter.vendorId && row.productId === adapter.productId && row.overallBrightness
    )
  )
    return en
      ? 'Read and change current DPI and polling; valid replies also enable stage editing and overall brightness (0–255), with independent readback. No hardware verification; macOS may require Input Monitoring permission for the browser'
      : '读取和调节当前 DPI、回报率；有效回复还提供档位编辑和整体亮度（0–255），每次修改独立回读。未实机验证；macOS 可能需要浏览器的输入监控权限';
  if (adapter.adapterId === 'keychron-m6-config' && adapter.connection === 'receiver')
    return en
      ? 'M6 FFC1 interface on the shared Link-KM receiver: require exactly one active 3434:D060 from B5/03; read DPI stages, polling and battery; edit individual DPI stages, active stage, polling, LOD and sleep with independent identity/settings readback; other paired models are not established'
      : '共享 Link-KM 接收器上的 M6 FFC1 接口：B5/03 须返回唯一活动 3434:D060；读取 DPI 档位、回报率和电量，修改各档 DPI、当前档位、回报率、LOD 与休眠并独立回读身份和设置；其他配对型号尚未确认';
  if (
    adapter.adapterId === 'razer-mouse-config' &&
    RAZER_BROWSER_CANDIDATES.some(
      row => row.vendorId === adapter.vendorId && row.productId === adapter.productId && row.battery
    )
  )
    return en
      ? 'Read and change current DPI and polling; supported models also read battery from a valid reply, and valid returned stage tables enable stage editing and switching. Actual Feature replies determine available controls; macOS may require Input Monitoring permission for the browser'
      : '读取和调节当前 DPI、回报率；支持的型号还按有效回复读取电量，设备返回有效档位表时提供档位编辑和切换。连接后通过实际 Feature 配置回复确认功能，macOS 可能需要浏览器的输入监控权限';
  const text: Record<string, [string, string]> = {
    'incott-gseries-config': [
      '先读取实际型号、传感器和配置；有效读回后可编辑 DPI、X/Y 档位表、当前档位与连接限定回报率，每次修改独立回读。未实机验证。',
      'Read the actual model, sensor and profile before editing DPI, X/Y stages, active stage and connection-specific polling, with independent settings readback. No hardware verification.'
    ],
    'pwnage-stormbreaker-v2': [
      '四款指定型号的有线与接收器接口：按有效回复开放 DPI、档位、回报率、传感器、电源、颜色、按键与快捷键，每次写入独立回读。未实机验证。',
      'Four named models and their wired/receiver pairs: valid replies expose DPI stages, polling, sensor, power, colors, buttons and shortcuts with independent readback. No hardware verification.'
    ],
    'aula-native-eeprom': [
      '先核验 CID/MID、连接及当前配置，再按实际回复开放回报率、LOD、消抖、Motion Sync、直线与波纹修正、休眠和传感器模式。可按读回的档位数选择当前 DPI 档位，数值 DPI 编辑未实现；共享 USB 编号不证明品牌。未实机验证。',
      'Verify CID/MID, connection and current profile before exposing polling, LOD, debounce, Motion Sync, angle snapping, ripple, sleep and sensor mode from actual replies. Active DPI stage selection uses the returned stage count; numeric DPI editing is not implemented. Shared USB IDs do not establish the brand. No hardware verification.'
    ],
    'gwolves-htm-readback': [
      '旧 HTM 接口仅可读取当前配置、DPI 与回报率，不开放写入。未实机验证。',
      'Legacy HTM interfaces expose active-profile, DPI and polling readback only; no writes or hardware verification.'
    ],
    'steelseries-aerox3': [
      'Aerox 3 有线、固件 1.0.22 +1922679c：显示该已适配固件版本，读取和修改 DPI 档位、当前档位、回报率、按键及限定灯光控件并独立回读。未实机验证。',
      'Aerox 3 wired firmware 1.0.22 +1922679c: display the adapted firmware version, then read and edit DPI stages, active stage, polling, buttons and scoped lighting controls with independent readback. No hardware verification.'
    ],
    'endgame-profile-config': [
      'XM1r、OP1 和 OP1 RGB 有线：在当前配置读取和修改四个 DPI 档位及独立 X/Y、档位选择、回报率、LOD、传感器开关、DPI 颜色、中键、前进/后退键及滚轮两个方向的动作和键盘组合键；OP1 RGB 另有外壳灯光。有效回复可只读显示固件版本；六页按原厂顺序保存并独立回读，宏和固件更新未开放。',
      'XM1r, OP1 and OP1 RGB wired: read and edit four DPI slots with independent X/Y, stage selection, polling, LOD, sensor switches, DPI colors, the configurable middle/side buttons and wheel directions, and keyboard shortcuts in the active profile. OP1 RGB also exposes case lighting. A valid reply exposes read-only firmware metadata. Six pages use the native save order and independent readback; macros and firmware updates are unavailable.'
    ],
    'valkyrie-m5-config': [
      'M5 / M5 Lite / M5 Pro 已列出的有线端点：核验实际型号、固件和当前配置，读取固件版本及完整八槽 X/Y DPI 与颜色；在六档写入范围内编辑已启用的 DPI 档位及当前档位，修改回报率和可读的 LOD、直线修正、Motion Sync。每次修改保留其他设置并独立回读。',
      'Listed M5 / M5 Lite / M5 Pro wired endpoints: verify the actual model, firmware and profile; read firmware and all eight X/Y DPI and color slots, edit enabled DPI stages and active stage within the six-stage write scope, polling and readable LOD, angle snapping and Motion Sync. Preserve other settings and independently reread every edit.'
    ],
    'scyrox-config': [
      '已列出的 Scyrox 有线及接收器端点：按实际 CID/MID 选择 PAW3950 或 PAW3955 布局，提供 X/Y DPI、当前档位、回报率、按键动作与快捷键，以及六个对应按键的宏槽。宏支持编辑、绑定、1–250 次播放和确认删除；传感器与休眠控件由实际读回值决定。接收器核验配对身份，每次修改保留其他设置并独立回读。',
      'Listed Scyrox wired and receiver endpoints: actual CID/MID selects the PAW3950 or PAW3955 layout for X/Y DPI, active stage, polling, button actions and keyboard shortcuts, plus six button-specific macro slots. Macros support editing, binding, 1–250 repeats and confirmed deletion. Sensor and sleep controls depend on actual readback. Receiver identity, surrounding settings and independent verification are preserved for every edit.'
    ],
    'darmoshark-config': [
      '已列出的 Darmoshark 有线端点：按官方产品定义选择 dms 或 dms_v2 布局；读取电量和固件，读取和修改五档 X/Y DPI、当前档位、回报率、传感器设置、休眠、五键及滚轮双向动作和键盘组合键，保留其余配置并独立回读',
      'Listed Darmoshark wired endpoints use the source-declared dms or dms_v2 layout; read battery and firmware, and edit five X/Y DPI stages, active stage, polling, sensor settings, sleep, five-button and wheel-direction actions and keyboard shortcuts. Preserve other settings and independently reread every edit.'
    ],
    'asus-wired-config': [
      'ROG Keris / Gladius II Origin 已列出的有线端点：读取固件版本，读取和修改当前配置的各档 DPI 与回报率；Gladius II Origin 另可切换当前档位。保存后独立回读完整设置并核对配置编号，保留其他设置。',
      'Listed ROG Keris / Gladius II Origin wired endpoints: read firmware, stored DPI stages and polling in the current profile; edit DPI and polling, while Gladius II Origin also supports active-stage selection. Save then independently reread the complete settings and profile identity, preserving unrelated fields.'
    ],
    'roccat-kone-emp-config': [
      'Kone EMP 有线：读取和修改当前配置的已启用 DPI 档、当前档位与回报率；保留独立 Y、灯光和其他配置，校验完整记录并在写入后独立回读。',
      'Kone EMP wired: read and edit enabled DPI stages, active stage and polling in the current profile; preserve independent Y, lighting and other settings, validate the complete record and independently reread after writing.'
    ],
    'rapoo-vt-config': [
      'VT0 / VT3S / VT3 已列出的有线端点：读取和修改当前配置的 DPI 档位、当前档位与回报率；保留独立 Y 和其他设置，每次 EEPROM 写入后独立回读配置及当前配置编号。',
      'Listed VT0 / VT3S / VT3 wired endpoints: read and edit DPI stages, active stage and polling in the current profile; preserve independent Y and other settings, with independent configuration and profile readback after each EEPROM write.'
    ],
    'corsair-nxp-config': [
      'NIGHTSWORD RGB：读取当前和各档 DPI、回报率、固件；修改已启用的编号 DPI 档、当前档位、直线修正和设备原始抬升等级，保留独立 Y 与颜色并独立回读。当前配置生效；Sniper 档和回报率写入未开放。',
      'NIGHTSWORD RGB: read current/stored DPI, polling and firmware; edit enabled numbered stages, active stage, angle snapping and raw lift levels, preserving independent Y and RGB with independent readback. Applies to the live configuration; Sniper and polling writes are unavailable.'
    ],
    'mchose-mhub-config': [
      'M HUB：连接后通过 GET06 确认实际鼠标型号和连接方式并读取电量与固件；读取和修改各档 X DPI、当前档位、回报率、消抖、休眠、LOD、Motion Sync、直线修正、六键动作与键盘组合键，保留独立 Y 和其余完整配置，写入后独立回读。具体范围由型号和实际配置决定。',
      'M HUB: GET06 identifies the actual mouse and transport and reads battery and firmware; read and change stored X DPI, active stage, polling, debounce, sleep, LOD, Motion Sync, angle snapping, six-button actions and keyboard shortcuts while preserving independent Y and the remaining configuration, with independent readback. Available ranges depend on the identified model and settings.'
    ],
    'pulsar-cmouse-config': [
      'Bibimbap cMouse：官方 USB 候选通过实际 CID/MID 确认 x1、3950 或 3955 配置格式；读取和修改 DPI 档位、当前档位、回报率、档位颜色与有效回复提供的传感器设置，写入后独立回读。USB 候选数不代表型号数。',
      'Bibimbap cMouse: official USB candidates use actual CID/MID replies to select the x1, 3950 or 3955 format; read and edit DPI stages, active stage, polling, stage colors and sensor settings exposed by valid replies, with independent readback. USB candidate counts are not model counts.'
    ],
    'logitech-hidpp20-receiver': [
      '接收器连接后逐个探测配对槽位并确认实际鼠标身份；通过设备功能表读取和临时修改 DPI、回报率，提供软件控制与板载模式切换。功能取决于实际配对鼠标，USB 接收器型号本身不保证鼠标功能。',
      'Probe paired slots and confirm the connected mouse identity; negotiate features for current DPI and polling reads/live edits, with software-control and onboard-mode switching. The paired mouse determines controls; the USB receiver model alone does not establish them.'
    ],
    'logitech-hidpp20-discovered': [
      '有线端点连接后探测 HID++ 配置地址并读取实际功能表；按鼠标返回的功能提供 DPI、回报率与控制模式设置。',
      'Probe the wired HID++ configuration address and actual feature table, then expose the DPI, polling and control-mode settings reported by the mouse.'
    ],
    'ksnake-x11-config': [
      'X11：读取和修改各档 DPI（200–12000）、当前档位与回报率；USB 为 1000 Hz，2.4G 为 125/250/500/1000 Hz；读取电量和固件，实际回复确认后提供 LOD 和按键动作，每次写入独立回读',
      'X11: read and edit DPI stages (200–12000), active stage and polling; USB offers 1000 Hz and 2.4G offers 125/250/500/1000 Hz; read battery and firmware, with LOD and button actions available from valid replies and independent readback after writes'
    ],
    'zaunkoenig-m2k-m3k-config': [
      'M2K / M3K：读取固件版本，读取和修改当前 DPI、回报率、抬升距离、直线修正与左右键交换；保留 USB 速度和其他设置，保存后独立回读确认',
      'M2K / M3K: read firmware and change current DPI, polling, lift-off distance, angle snapping and left/right button swap; preserve USB speed and other settings, with independent readback after saving'
    ],
    'logitech-hidpp20-wired': [
      '读取和临时修改 DPI、回报率（取决于固件）',
      'Read and temporarily change DPI and polling rate (firmware dependent)'
    ],
    'compx-page-readonly': [
      '读取 DPI 档位、当前档位、回报率、电量、充电状态、固件版本和当前配置',
      'Read DPI stages, active stage, polling rate, battery, charging, firmware version and active profile'
    ],
    'koone-wired-config': [
      '读取 DPI、各档数值、当前档位、回报率、电量和固件；型号标记 006A、配置 1 可按有效读回调节 LOD、消抖、Motion Sync、直线修正、角度、休眠、DPI 颜色、五键动作、键盘组合键及三槽设备宏。宏写入需完整内容和所有配置引用，删除前需解绑；新增能力有源码与模拟验证，未逐项实测',
      'Read DPI, stage values, active stage, polling, battery and firmware; the 006A model marker and profile 1 expose LOD, debounce, Motion Sync, angle snapping, angle tuning, sleep, DPI colors, five-button actions, keyboard shortcuts and three device-macro slots after valid readback. Macro writes require complete contents and all-profile references; unbind before deletion. Added controls have source and synthetic evidence, not per-control hardware validation'
    ],
    'koone-receiver-config': [
      '读取 DPI、各档数值、当前档位、回报率、电量和固件；型号标记 006A、配置 1 按真实回复开放 LOD、消抖、Motion Sync、直线修正、角度、休眠、DPI 颜色、五键动作、键盘组合键及三槽设备宏。未读回的能力保留未知状态；宏写入需完整读取所有配置引用，删除前需解绑',
      'Read DPI, stage values, active stage, polling, battery and firmware; the 006A model marker and profile 1 expose LOD, debounce, Motion Sync, angle snapping, angle tuning, sleep, DPI colors, five-button actions, keyboard shortcuts and three device-macro slots from actual replies. Unread capabilities remain unknown; macro writes require complete all-profile references; deletion requires unbinding'
    ],
    'compx-page-config': [
      '读取 DPI 档位、回报率、电量和固件；调节各档 DPI、当前档位、回报率、LOD、消抖、Motion Sync、直线修正、波纹修正、角度、休眠与六档指示颜色；已核验的 LAMZU/WLMOUSE 型号还可编辑独立 X/Y DPI 表、五键动作与键盘组合键，以及源码确认的三或四槽设备宏，具体范围由连接后的型号和设置决定',
      'Read DPI stages, polling, battery and firmware; change individual DPI stages, active stage, polling, LOD, debounce, Motion Sync, angle snapping, ripple control, angle tuning, sleep and six stage colors; verified LAMZU/WLMOUSE models also expose independent X/Y DPI tables, five-button actions, keyboard shortcuts and three or four source-defined device macro slots within the connected model’s reported settings'
    ],
    'finalmouse-xpanel-config': [
      '读取和修改 DPI、回报率；实际回复确认后提供 LOD 和 Motion Sync，遵循 8 kHz 限制；ULX 固件 8.0.3 起及 SLX 可读写 Bhop 方向与时间窗口，修改后独立读回确认',
      'Read and change DPI and polling; actual replies may enable LOD and Motion Sync within 8 kHz restrictions; ULX firmware 8.0.3+ and SLX may expose Bhop direction and time window, with independent readback'
    ],
    'razer-viper-v4-config': [
      '读取 DPI 档位、回报率和电量；单独修改各档 DPI、切换当前档位和调节回报率',
      'Read DPI stages, polling and battery; edit individual DPI stages, select the active stage and change polling'
    ],
    'razer-mouse-config': [
      '读取和调节当前 DPI、回报率；设备返回有效档位表时提供档位编辑和切换。连接后通过实际 Feature 配置回复确认功能，macOS 可能需要浏览器的输入监控权限',
      'Read and change current DPI and polling; valid returned stage tables also enable stage editing and switching. Actual Feature replies determine available controls; macOS may require Input Monitoring permission for the browser'
    ],
    'pulsar-vmouse-config': [
      '读取 DPI 档位、回报率、电量和固件；调节各档 DPI、当前档位与回报率，保留实际 X/Y 绑定方式；实际回复确认后提供 LOD 和 Motion Sync',
      'Read DPI stages, polling, battery and firmware; edit individual DPI stages, active stage and polling while preserving actual X/Y binding; confirmed replies also enable LOD and Motion Sync'
    ],
    'ninjutso-sora-v2': [
      '识别实际型号后读取电量和固件，并读取和调节 DPI 档位、回报率、LOD、Motion Sync、防误触发、7 键功能及 6 槽设备宏；3395 支持宏绑定和解除绑定，3950 暂限宏内容编辑；未识别的设备数据保持只读',
      'After identifying the actual model, read battery and firmware and expose DPI stages, polling, LOD, Motion Sync, slam-click filtering, seven button functions and six device macro slots; macro binding changes are supported on 3395, while 3950 is limited to macro contents; unrecognized device data stays read-only'
    ],
    'atk-eeprom-config': [
      '识别内部型号后调节 DPI、档位、回报率、LOD、消抖、Motion Sync、直线修正、休眠、按键动作与键盘组合键；已读回的十二槽宏可编辑、绑定和删除，共享接收器需核验鼠标型号',
      'Identify the internal model, then edit DPI stages, polling, sensor settings, sleep, button actions and keyboard shortcuts; read, edit, bind and delete twelve device macro slots. Shared receivers require a matching attached mouse'
    ],
    'vgn-eeprom-config': [
      '读取和修改 DPI（50–26000）、档位、回报率、LOD、消抖、Motion Sync、直线修正、波纹修正、休眠、按键动作与键盘组合键；已确认型号提供对应按键的六槽宏编辑、绑定和删除',
      'Read and change DPI (50–26000), stages, polling, sensor settings, sleep, button actions and keyboard shortcuts; confirmed models expose six per-button macro slots for editing, binding and deletion'
    ],
    'endgame-op1-config': [
      '读取并单独修改已保存的 DPI 档位与回报率；按当前设置调节 Motion Sync，OP1 另可调节 LOD；设备未提供当前档位，无法在此切换',
      'Read and edit individual stored DPI stages and polling; current settings may enable Motion Sync, with LOD also available on OP1; the active stage is not reported, so switching is unavailable'
    ],
    'keychron-m6-config': [
      '读取 DPI 档位、回报率和电量；修改各档 DPI、当前档位、回报率、LOD 和休眠时间，独立读取完整设备状态确认',
      'Read DPI stages, polling and battery; edit individual DPI stages, active stage, polling, LOD and sleep timeout, confirmed by independent full device status reads'
    ],
    'gwolves-htx-config': [
      '仅 HTX Ultra 有线接口：读取当前档位，独立修改各档 DPI（50–32000）与回报率；共享接收器尚未适配',
      'HTX Ultra wired interface only: read the active stage, edit individual DPI stages (50–32000) and polling; the shared receiver is not adapted'
    ],
    'steelseries-rival3': [
      '仅 Rival 3 有线、固件 0.81：读取并显示固件版本，读取和切换当前档位、单独修改 DPI 档位（200–8500）与回报率，保存前后独立读回确认；其他固件尚未适配',
      'Rival 3 wired firmware 0.81 only: read and display firmware, read and select the active stage, and edit individual DPI stages (200–8500) and polling, with independent readback before and after saving; other firmware is not adapted'
    ],
    'keychron-nape-pro': [
      'Nape Pro 轨迹球：读取当前档位、方向和固件，修改各档 DPI（400–4000）、切换当前档位与当前连接的回报率；共享接收器需确认唯一活动设备为 Nape Pro，修改后独立读回',
      'Nape Pro trackball: read the active stage, orientation and firmware; edit DPI stages (400–4000), select the active stage and change polling for the current connection; the shared receiver requires exactly one active Nape Pro, with independent readback'
    ],
    'glorious-eternal-config': [
      'Model O Eternal：选择已存配置 1–3，读取和修改各档 DPI（50–12000）与回报率，完整记录独立回读确认；需要同一浏览器设备暴露两个配置通道，活动配置未读取',
      'Model O Eternal: select stored profile 1–3, read and edit individual DPI stages (50–12000) and polling with complete-record independent readback; requires both configuration channels on one browser device; the active profile is not queried'
    ]
  };
  return text[adapter.adapterId]?.[en ? 1 : 0] ?? (en ? 'No controls available' : '无可用控制功能');
}
