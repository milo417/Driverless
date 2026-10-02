export const FAMILIES = Object.freeze(
  [
    {
      id: 'gwolves-htm',
      label: 'G-Wolves legacy HTM readback',
      kind: 'runtime-implementation',
      adapterIds: ['gwolves-htm-readback'],
      files: [
        'lib/protocols/gwolves-htm-session.ts',
        'lib/protocols/gwolves-htm-codec.ts',
        'lib/protocols/gwolves-htm-candidates.ts',
        'lib/protocols/hid-feature-group.ts'
      ],
      tests: ['tests/hid-gwolves-htm.test.mjs']
    },
    {
      id: 'steelseries-aerox3',
      label: 'SteelSeries Aerox 3 wired',
      kind: 'runtime-implementation',
      adapterIds: ['steelseries-aerox3'],
      files: [
        'lib/protocols/steelseries-aerox-session.ts',
        'lib/protocols/steelseries-aerox-codec.ts',
        'lib/protocols/steelseries-codec.ts',
        'lib/protocols/steelseries-candidates.ts'
      ],
      tests: [
        'tests/hid-steelseries-aerox.test.mjs',
        'tests/hid-steelseries-buttons.test.mjs',
        'tests/hid-steelseries-reactive.test.mjs',
        'tests/hid-steelseries-table.test.mjs'
      ]
    },
    {
      id: 'incott',
      label: 'Incott G-series native configuration',
      kind: 'runtime-implementation',
      adapterIds: ['incott-gseries-config'],
      files: ['lib/protocols/incott-session.ts', 'lib/protocols/incott-codec.ts'],
      tests: ['tests/hid-incott-session.test.mjs', 'tests/hid-incott-codec.test.mjs']
    },
    {
      id: 'pwnage',
      label: 'Pwnage native configuration variants',
      kind: 'runtime-implementation',
      adapterIds: ['pwnage-stormbreaker-v2'],
      files: [
        'lib/protocols/pwnage-session.ts',
        'lib/protocols/pwnage-codec.ts',
        'lib/protocols/pwnage-models.ts',
        'lib/protocols/pwnage-power-codec.ts',
        'lib/protocols/pwnage-dpi-codec.ts',
        'lib/protocols/pwnage-button-codec.ts'
      ],
      tests: [
        'tests/hid-pwnage.test.mjs',
        'tests/hid-pwnage-family.test.mjs',
        'tests/hid-pwnage-power.test.mjs',
        'tests/hid-pwnage-dpi.test.mjs',
        'tests/hid-pwnage-buttons.test.mjs',
        'tests/hid-pwnage-sensors.test.mjs'
      ]
    },
    {
      id: 'aula',
      label: 'AULA native EEPROM configuration',
      kind: 'runtime-implementation',
      adapterIds: ['aula-native-eeprom'],
      files: ['lib/protocols/aula-session.ts', 'lib/protocols/aula-codec.ts'],
      tests: [
        'tests/hid-aula-session.test.mjs',
        'tests/hid-aula-native-oracle.test.mjs',
        'tests/hid-aula-polling.test.mjs'
      ]
    },
    {
      id: 'valkyrie',
      label: 'Valkyrie M5 family wired configuration',
      kind: 'runtime-implementation',
      adapterIds: ['valkyrie-m5-config'],
      files: [
        'lib/protocols/valkyrie-codec.ts',
        'lib/protocols/valkyrie-candidates.ts',
        'lib/protocols/valkyrie-session.ts',
        'lib/protocols/core/descriptor.ts'
      ],
      tests: ['tests/hid-valkyrie.test.mjs']
    },
    {
      id: 'scyrox',
      label: 'Scyrox wired and receiver configuration',
      kind: 'runtime-implementation',
      adapterIds: ['scyrox-config'],
      files: [
        'lib/protocols/scyrox-codec.ts',
        'lib/protocols/scyrox-candidates.ts',
        'lib/protocols/scyrox-session.ts',
        'lib/protocols/eeprom16-codec.ts'
      ],
      tests: ['tests/hid-scyrox.test.mjs']
    },
    {
      id: 'darmoshark',
      label: 'Darmoshark dms and dms_v2 wired configuration',
      kind: 'runtime-implementation',
      adapterIds: ['darmoshark-config'],
      files: [
        'lib/protocols/darmoshark-codec.ts',
        'lib/protocols/darmoshark-candidates.ts',
        'lib/protocols/darmoshark-session.ts'
      ],
      tests: ['tests/hid-darmoshark.test.mjs']
    },
    {
      id: 'asus',
      label: 'ASUS ROG wired configuration',
      kind: 'runtime-implementation',
      adapterIds: ['asus-wired-config'],
      files: [
        'lib/protocols/asus-codec.ts',
        'lib/protocols/asus-candidates.ts',
        'lib/protocols/asus-session.ts',
        'lib/protocols/core/descriptor.ts'
      ],
      tests: ['tests/hid-asus.test.mjs']
    },
    {
      id: 'roccat',
      label: 'ROCCAT Kone EMP configuration',
      kind: 'runtime-implementation',
      adapterIds: ['roccat-kone-emp-config'],
      files: [
        'lib/protocols/roccat-codec.ts',
        'lib/protocols/roccat-candidates.ts',
        'lib/protocols/roccat-session.ts'
      ],
      tests: ['tests/hid-roccat.test.mjs']
    },
    {
      id: 'rapoo',
      label: 'Rapoo VT_nrf54L wired configuration',
      kind: 'runtime-implementation',
      adapterIds: ['rapoo-vt-config'],
      files: [
        'lib/protocols/rapoo-codec.ts',
        'lib/protocols/rapoo-candidates.ts',
        'lib/protocols/rapoo-session.ts'
      ],
      tests: ['tests/hid-rapoo.test.mjs']
    },
    {
      id: 'hidpp',
      label: 'Logitech HID++ 2.0 wired and receiver',
      kind: 'runtime-implementation',
      adapterIds: ['logitech-hidpp20-wired', 'logitech-hidpp20-discovered', 'logitech-hidpp20-receiver'],
      files: [
        'lib/protocols/hidpp-session.ts',
        'lib/protocols/hidpp-codec.ts',
        'lib/protocols/hidpp-extended-codec.ts',
        'lib/protocols/hidpp-discovery.ts',
        'lib/protocols/hidpp-routing.ts',
        'lib/protocols/core/descriptor.ts'
      ],
      tests: ['tests/hid-runtime.test.mjs']
    },
    {
      id: 'koone',
      label: 'CRDRAKO KO-ONE',
      kind: 'runtime-implementation',
      adapterIds: ['koone-wired-config', 'koone-receiver-config'],
      files: [
        'lib/protocols/koone-session.ts',
        'lib/protocols/koone-button-codec.ts',
        'lib/protocols/compx-classic-buttons.ts',
        'lib/protocols/compx-session.ts',
        'lib/protocols/compx-codec.ts',
        'lib/protocols/compx-candidates.ts'
      ],
      tests: ['tests/hid-koone.test.mjs'],
      // Full snapshots include source-defined settle delays for every setting.
      // The expanded preservation/queue scenarios take more than 200 seconds.
      timeoutMs: 360000
    },
    {
      id: 'compx',
      label: 'CompX page configuration',
      kind: 'runtime-implementation',
      adapterIds: ['compx-page-config', 'compx-page-readonly'],
      files: [
        'lib/protocols/compx-session.ts',
        'lib/protocols/compx-codec.ts',
        'lib/protocols/compx-classic-buttons.ts',
        'lib/protocols/compx-candidates.ts'
      ],
      tests: ['tests/hid-compx.test.mjs', 'tests/hid-gwolves-new.test.mjs'],
      // Complete classic mode and button snapshots include source-defined delays
      // and take over six minutes after adding all parameterized-button cases.
      timeoutMs: 600000
    },
    {
      id: 'finalmouse',
      label: 'Finalmouse XPanel',
      kind: 'runtime-implementation',
      adapterIds: ['finalmouse-xpanel-config'],
      files: ['lib/protocols/finalmouse-session.ts', 'lib/protocols/finalmouse-codec.ts'],
      tests: ['tests/hid-finalmouse.test.mjs']
    },
    {
      id: 'razer',
      label: 'Razer mouse configuration',
      kind: 'runtime-implementation',
      adapterIds: ['razer-viper-v4-config', 'razer-mouse-config'],
      files: [
        'lib/protocols/razer-session.ts',
        'lib/protocols/razer-codec.ts',
        'lib/protocols/razer-candidates.ts',
        'lib/protocols/razer-access.ts',
        'lib/protocols/razer-current-dpi.ts'
      ],
      tests: ['tests/hid-razer.test.mjs', 'tests/hid-razer-current-dpi.test.mjs'],
      // Firmware, rotation and power preservation make the full suite about 270 s.
      timeoutMs: 360000
    },
    {
      id: 'pulsar',
      label: 'Pulsar VMOUSE',
      kind: 'runtime-implementation',
      adapterIds: ['pulsar-vmouse-config'],
      files: ['lib/protocols/pulsar-vmouse-session.ts', 'lib/protocols/pulsar-vmouse-codec.ts'],
      tests: ['tests/hid-pulsar.test.mjs']
    },
    {
      id: 'ninjutso',
      label: 'Ninjutso Sora V2',
      kind: 'runtime-implementation',
      adapterIds: ['ninjutso-sora-v2'],
      files: ['lib/protocols/ninjutso-session.ts', 'lib/protocols/ninjutso-codec.ts'],
      tests: ['tests/hid-ninjutso.test.mjs']
    },
    {
      id: 'eeprom16',
      label: 'ATK and VGN EEPROM report 8',
      kind: 'runtime-implementation',
      adapterIds: ['atk-eeprom-config', 'vgn-eeprom-config'],
      files: [
        'lib/protocols/eeprom16-session.ts',
        'lib/protocols/eeprom16-codec.ts',
        'lib/protocols/eeprom16-controlprofiles.ts',
        'lib/protocols/atk-eeprom-candidates.ts',
        'lib/protocols/vgn-candidates.ts'
      ],
      tests: ['tests/hid-eeprom16.test.mjs']
    },
    {
      id: 'endgame',
      label: 'Endgame Gear OP1/XM2 configuration',
      kind: 'runtime-implementation',
      adapterIds: ['endgame-op1-config', 'endgame-profile-config'],
      files: [
        'lib/protocols/endgame-session.ts',
        'lib/protocols/endgame-codec.ts',
        'lib/protocols/endgame-candidates.ts',
        'lib/protocols/endgame-profile-session.ts',
        'lib/protocols/endgame-profile-codec.ts',
        'lib/protocols/endgame-profile-state.ts',
        'lib/protocols/endgame-profile-candidates.ts'
      ],
      tests: [
        'tests/hid-endgame.test.mjs',
        'tests/hid-endgame-profile.test.mjs',
        'tests/hid-endgame-profile-native-oracle.test.mjs'
      ]
    },
    {
      id: 'keychron-m6',
      label: 'Keychron M6',
      kind: 'runtime-implementation',
      adapterIds: ['keychron-m6-config'],
      files: [
        'lib/protocols/keychron-session.ts',
        'lib/protocols/keychron-codec.ts',
        'lib/protocols/keychron-candidates.ts',
        'lib/protocols/core/descriptor.ts'
      ],
      tests: ['tests/hid-keychron.test.mjs']
    },
    {
      id: 'gwolves',
      label: 'G-Wolves HTX Ultra wired',
      kind: 'runtime-implementation',
      adapterIds: ['gwolves-htx-config'],
      files: [
        'lib/protocols/gwolves-session.ts',
        'lib/protocols/gwolves-codec.ts',
        'lib/protocols/gwolves-candidates.ts',
        'lib/protocols/core/descriptor.ts'
      ],
      tests: ['tests/hid-gwolves.test.mjs']
    },
    {
      id: 'steelseries-rival3',
      label: 'SteelSeries Rival 3',
      kind: 'runtime-implementation',
      adapterIds: ['steelseries-rival3'],
      files: [
        'lib/protocols/steelseries-session.ts',
        'lib/protocols/steelseries-codec.ts',
        'lib/protocols/steelseries-candidates.ts'
      ],
      tests: ['tests/hid-steelseries.test.mjs']
    },
    {
      id: 'keychron-nape',
      label: 'Keychron Nape Pro',
      kind: 'runtime-implementation',
      adapterIds: ['keychron-nape-pro'],
      files: [
        'lib/protocols/nape-session.ts',
        'lib/protocols/nape-codec.ts',
        'lib/protocols/nape-candidates.ts'
      ],
      tests: ['tests/hid-nape.test.mjs']
    },
    {
      id: 'glorious-eternal',
      label: 'Glorious Model O Eternal configuration',
      kind: 'runtime-implementation',
      adapterIds: ['glorious-eternal-config'],
      files: [
        'lib/protocols/glorious-codec.ts',
        'lib/protocols/glorious-candidates.ts',
        'lib/protocols/glorious-session.ts',
        'lib/protocols/hid-feature-group.ts'
      ],
      tests: ['tests/hid-glorious.test.mjs'],
      researchCaseId: 'glorious-model-o-eternal'
    },
    {
      id: 'zaunkoenig',
      label: 'Zaunkoenig M2K/M3K configuration',
      kind: 'runtime-implementation',
      adapterIds: ['zaunkoenig-m2k-m3k-config'],
      files: [
        'lib/protocols/zaunkoenig-candidates.ts',
        'lib/protocols/zaunkoenig-codec.ts',
        'lib/protocols/zaunkoenig-session.ts'
      ],
      tests: ['tests/hid-zaunkoenig.test.mjs']
    },
    {
      id: 'mchose-a7-v2-pro',
      label: 'MCHOSE M HUB configuration',
      kind: 'runtime-implementation',
      adapterIds: ['mchose-mhub-config'],
      files: [
        'lib/protocols/mchose-codec.ts',
        'lib/protocols/mchose-candidates.ts',
        'lib/protocols/mchose-session.ts',
        'lib/protocols/core/descriptor.ts'
      ],
      tests: ['tests/hid-mchose.test.mjs'],
      researchCaseId: 'mchose-a7-v2-pro'
    },
    {
      id: 'pulsar-cmouse',
      label: 'Pulsar Bibimbap cMouse configuration',
      kind: 'runtime-implementation',
      adapterIds: ['pulsar-cmouse-config'],
      files: [
        'lib/protocols/pulsar-cmouse-codec.ts',
        'lib/protocols/pulsar-cmouse-candidates.ts',
        'lib/protocols/pulsar-cmouse-session.ts'
      ],
      tests: ['tests/hid-pulsar-cmouse.test.mjs']
    },
    {
      id: 'corsair',
      label: 'Corsair NXP live configuration',
      kind: 'runtime-implementation',
      adapterIds: ['corsair-nxp-config'],
      files: ['lib/protocols/corsair-codec.ts', 'lib/protocols/corsair-session.ts'],
      tests: ['tests/hid-corsair.test.mjs']
    },
    {
      id: 'ksnake',
      label: 'K-snake X11 USB and receiver',
      kind: 'runtime-implementation',
      adapterIds: ['ksnake-x11-config'],
      files: [
        'lib/protocols/ksnake-codec.ts',
        'lib/protocols/ksnake-candidates.ts',
        'lib/protocols/ksnake-session.ts',
        'lib/protocols/core/descriptor.ts'
      ],
      tests: ['tests/hid-ksnake.test.mjs']
    },
    {
      id: 'attackshark-ch585',
      label: 'Attack Shark X3 Pro CH585 offline decoder',
      kind: 'research-codec',
      adapterIds: [],
      files: ['research/protocols/attackshark-codec.ts'],
      tests: ['research/tests/hid-attackshark.test.mjs'],
      researchCaseId: 'attackshark-x3-pro-ch585'
    },
    {
      id: 'attackshark-pan1080',
      label: 'Attack Shark X3 Pro Pan1080 offline decoder',
      kind: 'research-codec',
      adapterIds: [],
      files: ['research/protocols/attackshark-pan1080-codec.ts'],
      tests: ['research/tests/hid-attackshark-pan1080.test.mjs'],
      researchCaseId: 'attackshark-x3-pro-pan1080'
    }
  ].map(family =>
    family.kind === 'runtime-implementation'
      ? { ...family, files: [...family.files, 'lib/protocols/hid-close.ts'] }
      : family
  )
);

const BY_ADAPTER_ID = new Map(
  FAMILIES.flatMap(family => family.adapterIds.map(adapterId => [adapterId, family]))
);

export function familyForAdapter(adapterId) {
  return BY_ADAPTER_ID.get(adapterId) ?? null;
}

export const EXCLUDED_COMPONENTS = Object.freeze([
  {
    id: 'via-keyboard',
    reason: 'VIA is a definition-driven keyboard workflow and is outside the mouse protocol harness.',
    files: ['lib/protocols/via-session.ts', 'lib/protocols/via-codec.ts'],
    tests: ['tests/hid-via.test.mjs']
  }
]);
