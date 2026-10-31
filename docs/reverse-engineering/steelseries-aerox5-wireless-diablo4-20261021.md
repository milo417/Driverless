# SteelSeries Aerox 5 Wireless Diablo IV mouse 1038:1862 — registered read-only evidence

This registered adapter provides a narrow, read-only direct USB path for the **Diablo IV normal mouse `1038:1862`** on its vendor `FFC0:0001` interface. Receiver `1860/1861`, mouse bootloader `1863`, ordinary Aerox 5 `1854`, Destiny 2 `185E`, Bluetooth and the distinct `FFC1:0001` sync interface are excluded. There has been no physical hardware test; CPI and polling are source-derived nominal settings, not measurements.

The original GG package contains own physical mouse firmware `272111714`, version `1.11.4`, SHA-256 `b83c888306ee767ef792720f03d796070c0c5c923e92d253a738981ac3849f13`. Own encrypted host descriptors select `aerox_5_wireless_diablo_4_shared → aerox_5_wireless_shared → aerox_3_wireless_shared → truemove-air`. The actual ASAR route delegates Diablo IV configuration `42533→84929→47578`, device `96997→26680→48230→42928`, while its own card `88515` binds mouse physical `272111714` and receiver `272111712`. Normal host timing is 1000 ms initial, 1 ms command spacing and 100 ms post-deploy; it is not a measured safe minimum. Bootloader `1863` has a separate update path.

Own firmware supports bounded read-only GET `90/0`, `90/1`, `AB`, `AD`, `AC/0..4`, `AE`, and cached battery `92` on the normal 64-byte path. GET90 returns NUL-terminated no-echo `1.11.4` and build `47659821e519b8a32ec220d3d9e882142dfa0668` in seven/41-byte logical prefixes; the host version API only defines selector 0, so build uses independent native evidence. No `0x13` dispatcher record was found, and no GET93 or sampling behavior is imported. Reply tails are opaque persistent bytes. Native short successful terminal transfers can leave old tail bytes in a full 64-byte software buffer; full software length is not physical-length or freshness proof.

The selected own host route and included sensor source agree on **180 explicit raw/CPI pairs**, nominal 100–18,000 CPI in 100-CPI steps. The other 76 byte values stay raw/unknown; UI and driver fallback formulas are not canonical direct telemetry. Configured polling codes `0/1/2/3` map to nominal `1000/500/250/125 Hz`. Battery GET92 returns a cached packed byte: low seven bits code 1..21, high bit charging. The host formula is `5*(code−1)%`, so `0x94` is 95% with charging true. Initial BSS cache is zero; native initialization samples once and seeds **eight signed slots**. Host visibility before initialization and cache age are unproved; unknown low codes omit both percentage and charging.

The own USB evidence selects one childless `FFC0:0001` collection with report ID 0, 64-byte Input/Output and 512-byte Feature capacity. The reader uses only zero-padded full-64 Output GETs and Input replies. Feature I/O, initialization, mode changes, sampling, pairing, save/reset and all setting writes are excluded. Two complete 13-query rounds check exact identity bookends, defined setting prefixes, five individual `AC` rows against `AD` and `AE`, with volatile battery excluded from settings equality. Missing callbacks time out without writes.

The Destiny 2 firmware has 32 byte differences from this image, including nonidentity code/data. Matching selected labels or mappings do not establish whole-image equivalence. A consistent historical complete reply could pass both rounds; the adapter cannot authenticate firmware image, freshness, atomicity or physical behavior.

## Source and runtime validation

Each own source release was frozen separately and rerun by the parent: host162static/29spans with freshly decrypted originals; parent-native154static/1541literal/32spans; independent-native160static/86anchors/1603literal/30spans; independentUSB327checks/56spans/65literal count conditions and8status predicates. Four source lanes include the explicitly derived parent-native verifier; no whole-image equivalence is asserted. These scopes overlap and are not added as independent discoveries. Every source-derived or reused navigation scaffold is disclosed in its release; original firmware is read as data, not executed.

The exact six-file candidate passed95/95 applied protocol tests. The combined edition batch passed55/55 shared catalog checks, TypeScript and targeted lint (0errors/0warnings). The shared55 is one run, not55 distinct tests per edition. A separate source-derived peer passed1068tracked observations and15actual React/JSDOM mounts via the actual registry; the parent independently reproduced that result. It covers26exact GETs,180pairs and76holes, all256packed/poll values, raw0→0x81, unknown handling, historical reply tails, transport and ownership faults, and20writers with zero I/O.

The staged peer expected the other unregistered edition to have no global adapter. After both independent adapters were registered, a separate registered peer checks the sibling resolves to its own ID, differs from this edition and remains unopened; boot/receiver rejection is unchanged. The historical staged peer/release is preserved. Matching historical complete replies deliberately pass, so this validation does not authenticate freshness or the whole image.

The normal callback depends on the reviewed backend event2; numeric-mode common initialization does not establish all modes have an active normal callback. An absent reply ends in timeout without initialization or mode writes. Own native positive/zero short terminal transfer handling and status gates retain the bounded conclusions in the source reports, not an all-fault hardware guarantee.

The evidence JSON preserves original-source/admission manifests, applied hashes, separate staged/registered reports and seven production snapshots, plus the actual parent replay. This batch follows full13; targeted results alone do not claim a new whole-project verification. No hardware validation, firmware flashing, deployment or vendor execution occurred.

## Reproduce

```sh
node --test tests/hid-steelseries-aerox5-wireless-diablo4-*.test.mjs
node --test tests/adapter-coverage-parity.test.mjs tests/catalog-support.test.mjs
npm run check:types
DIABLO_REPLAY_MODE=registered node .mouselab-local/strengthen-goal-20261021/aerox5-diablo-mouse-runtime-independent/replay-registered.mjs
```

[Exact artifacts and source hashes](../../research/artifacts/steelseries-aerox5-wireless-diablo4-20261021.json) retain the scope of each historical and current check.
