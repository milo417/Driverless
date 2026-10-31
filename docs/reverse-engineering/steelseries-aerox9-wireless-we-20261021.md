# SteelSeries Aerox 9 Wireless WE mouse 1038:1876 — registered read-only evidence

This registered adapter provides a narrow, read-only USB path for the **WE normal mouse 1038:1876** on its vendor `FFC0:0001` interface. Receiver `1874`, receiver bootloader `1875`, mouse bootloader `1877`, ordinary Aerox 9 `185A`, Bluetooth and the separate `FFC1:0001` sync interface are outside scope. No physical hardware has been tested. Reported CPI and polling are nominal settings derived from exact source mappings, not measured sensor or USB rates.

The original GG package's own physical mouse firmware is package `272111734`, version `1.5.2`, SHA-256 `e9ddf4ba46c94698d95ee2f36ed847ea65b532a0ebcfb317f988b28d9ce9cba0`. The freshly decrypted WE host source selects `aerox_9_wireless_we_shared → aerox_9_wireless_shared → truemove-air`. The original ASAR WE configuration route `71131 → 47623` supplies its own inline 180-pair CPI converter; WE device route `31287 → 70772 → 48230 → 42928` reaches the actual multi-CPI UI. The WE card binds physical mouse `272111734` and receiver `272111732`. Normal host timing is 1000 ms initial, 10 ms between commands, 100 ms post-deploy; the separate bootloader's 1 ms spacing does not apply to normal `1876`. Authored host pacing is not a measured minimum-safe delay.

Own firmware analysis admits read-only GET `90/0` and `90/1` as no-echo, NUL-terminated `1.5.2` and build `28c47573221ea5ea90866248f873b1a1aef68bc1`. GET `AB` reports polling, `AD` a five-slot CPI table, `AC/0..4` the individual slots, `AE` active slot, and `92` one cached battery byte. Requests and replies are full 64-byte software buffers, but the firmware leaves reply tails opaque and can report short terminal USB success while retaining old request-tail bytes. A full software buffer is therefore not proof of actual physical transfer length or a cleared tail. Host GET90 only defines selector 0; selector 1/build relies on independent own-native evidence.

The original inline converter and explicitly included sensor table agree on **180 exact raw/CPI pairs**, nominally 100–18,000 CPI by 100. The other 76 byte values have no explicit pair and stay raw/unknown; neither UI fallback nor a formula is canonical direct telemetry. Configured polling selectors `0/1/2/3` map to nominal `1000/500/250/125 Hz`; unknown selectors stay unknown. Battery status is packed: low seven bits are a level code, and bit 7 is a charging flag. Own native code 1 is supported; zero is the initial BSS cache state, and the initial producer samples once and copies it into **two signed slots**. Cache age and visibility before initialization remain unproved. For code 1..21, the host formula is `5*(code−1)%`; `0x94` yields 95% and charging true. Unsupported low-seven-bit codes omit both derived percentage and charging.

The own USB source selects one childless `FFC0:0001` HID collection with report ID 0, 64-byte Input/Output reports and 512-byte Feature capacity. The direct reader uses only zero-padded 64-byte Output GET requests and Input replies. Feature I/O, sampling GET `93`, configuration, initialization, mode changes, pairing, save/reset and all 20 setting writers are excluded. Two complete 13-query rounds compare defined settings prefixes, cross-check five individual `AC` records against `AD` and `AE`, and exclude the volatile battery cache from settings equality. Missing Input callback must time out without compensating writes.

The source-derived identity and two rounds cannot authenticate the full firmware image or freshness: a consistent historical complete reply can still pass. Separate WE staged and registered runtime/UI replays verify the implemented guards and read-only presentation; neither establishes physical behavior without hardware.

## Source and runtime validation

Four own-source lanes were frozen separately and rerun by the parent: host122static/516literal/26spans; parent-native155static/1541literal/33spans; independent-native142static/1603literal/29spans; USB294checks/60spans/65literal count predicates. Counts describe different scopes and are not added as independent discovery counts. The parent and independent source lanes disclose their navigation/scaffold provenance; each reasserts original own-image bytes. No firmware or vendor program was executed or emulated.

The exact six-file candidate was applied and registered after the successful full13 snapshot. Applied tests pass95/95; shared catalog checks pass53/53; TypeScript and targeted lint pass with0errors/0warnings. These results do not claim a new full-project snapshot.

A separate source-derived peer, importing no candidate fixture/test oracle, passed1065tracked observations and15actual React/JSDOM mounts through the registered factory. The parent independently reran the frozen peer with the same result. It covers26GET order,180nominal CPI pairs and76holes, all256packed/poll values, unknown raw0 and known0x81, historical opaque tails, unknown stage/count/active values, ownership/close/cancellation/faults, absent callback timeout, all20writers with zero I/O and bilingual read-only controls. A matching historical full reply sequence deliberately succeeds; freshness is not claimed.

The normal USB reply record is selected by the own backend event2; common setup across numeric modes does not establish that every mode has an active normal callback. The runtime times out when replies are absent without sending init or mode writes. Native successful short completions can retain request-tail history; software full64 framing cannot establish physical actual-count semantics.

The evidence JSON includes source/admission manifests, exact applied-file hashes, separate historical staged and registered releases, seven production snapshots, and actual parent replay results. Earlier source-only and staged flags remain historical. No hardware validation, firmware flashing or deployment occurred.

## Reproduce

```sh
node --test tests/hid-steelseries-aerox9-wireless-we-*.test.mjs
node --test tests/adapter-coverage-parity.test.mjs tests/catalog-support.test.mjs
npm run check:types
WE_REPLAY_MODE=registered node .mouselab-local/strengthen-goal-20261021/aerox9-we-mouse-runtime-independent/replay.mjs
```

Exact source scripts, artifacts and hashes are recorded in [the evidence JSON](../../research/artifacts/steelseries-aerox9-wireless-we-20261021.json). Registered replay pins include seven byte-identical production snapshots and intentionally exercise the live registry.
