# SteelSeries Aerox 3 Wireless DLE mouse 1038:187A — registered read-only evidence

This registered adapter provides a narrow, read-only ordinary USB mouse path for the Aerox 3 Wireless DLE. It applies only to the `1038:187A` mouse on its vendor `FFC0:0001` interface. The `187B` mouse bootloader, `1878/1879` receiver, Bluetooth mode, and the separate `FFC1:0001` sync interface are outside scope. No hardware has been tested, so the adapter reports source-derived nominal settings rather than measured performance or verified device state.

The reviewed original SteelSeries GG 118.0.0 package contains mouse firmware physical package `272111738`, version `1.14.1`, SHA-256 `e7d815e5c2454ed0c112dd2beafed4e90fe5905eba8e1b4bacf8438dcf142e80`. The own host descriptors route the DLE mouse to `aerox_3_wireless_dle_shared`, then `aerox_3_wireless_shared` and `truemove-air`; the actual DLE ASAR configuration route selects converter 47578. The normal host source specifies 1000 ms initial wait and 1 ms spacing. Those values describe the vendor host implementation, not measured minimum delays.

Own firmware analysis shows read-only GET `90/0` and `90/1` return NUL-terminated `1.14.1` and build `af9aec7889204db703db29d701910f6cd67006fd`, respectively, without an opcode echo. GET `AB` reports polling, `AD` a five-slot CPI table, `AC/0..4` individual slots, `AE` the active slot, and `92` a cached battery byte. These are logical response prefixes in 64-byte reports; the firmware's reply builder does not clear the remaining bytes. The host's version API only sends `90/0`, so the build response relies on the separate own-native finding.

The exact host converter and included sensor table agree on 180 explicit raw-to-CPI pairs, nominally 100–18,000 DPI in 100-DPI steps. The remaining 76 byte values have no explicit mapping and should stay unknown. Configured polling codes `0/1/2/3` map to 1000/500/250/125 Hz. The battery byte has low-seven-bit code and high-bit charging flag; own native code 1 is supported, while zero is the initial BSS cache value and does not mean 0% before initialization. After the initial producer samples once, it copies that sample into eight signed ring entries. A byte `0x94` maps to nominal 95% with charging true; unsupported low-seven-bit codes omit both derived percentage and charging.

The own USB source selects one childless `FFC0:0001` HID collection on interface 3, report ID 0, Input 64 bytes, Output 64 bytes and Feature capacity 512 bytes. The reader uses only full 64-byte Output GET requests and 64-byte Input replies. Feature I/O, configuration, mode changes, unreviewed GETs, initialization, pairing, shutdown and save/reset writes are excluded. Two complete 13-query rounds compare defined setting prefixes and cross-check all five `AC` slots against `AD` plus `AE`; the volatile battery cache is excluded from settings equality. All configuration APIs remain unavailable.

Full 64-byte software replies and matching identities do not authenticate the whole firmware image, prove physical packet length, or prove freshness. A short terminal USB transfer can succeed with old tail bytes; consistent historical replies are indistinguishable from current ones by this protocol. The software replay covers these boundaries, but hardware behavior remains unverified.

The own DLE table has no command record0x13; no GET93 sampling semantics is borrowed from another model. BSS initially zeros the cache, but host observation before initialization is unproved. Unknown raw0 remains unknown; native code1 is supported without becoming a universal initial/current guarantee. The normal reply callback is installed by the own lifecycle event2; common setup across numeric modes does not imply all modes have an active normal interface. An absent callback causes a terminal timeout, with no init or mode writes.

## Source and runtime validation

Four own-source lanes were frozen separately and rerun by the parent: host123static/516literal/26spans; parent-native166static/1541literal/25spans; independent-native154static/1603literal/27spans; USB286checks/57spans/65literal count predicates. These counts describe different scopes and are not added as independent discovery counts. Source bytes were disassembled or parsed, not executed or emulated.

The exact six-file candidate was applied and registered after the successful full13 snapshot. Applied tests pass95/95; shared catalog checks pass52/52; TypeScript and targeted lint pass with0errors/0warnings.

A separate source-derived peer, importing no candidate fixture/test oracle, passed1055tracked observations and14actual React/JSDOM mounts through the registered factory. The parent independently reran the frozen replay with the same result. It covers exact26GET order,180nominal pairs and76holes, all256packed/poll values, unknown raw0 and known0x81, historical opaque tails, unknown stage/count/active values, ownership/close/cancellation/faults, absent callback timeout, all20writers with zero I/O and bilingual read-only controls. A matching historical full reply sequence deliberately succeeds; freshness is not claimed.

The evidence JSON includes source/admission manifests, exact applied-file hashes, separate historical staged and registered releases, production snapshots, and actual parent replay results. Earlier source-only and staged statuses remain historical; their false registration flags are not rewritten into later claims. No hardware validation, firmware flashing, vendor execution or deployment occurred.

## Reproduce

```sh
node --test tests/hid-steelseries-aerox3-wireless-dle-*.test.mjs
node --test tests/adapter-coverage-parity.test.mjs tests/catalog-support.test.mjs
npm run check:types
DLE_REPLAY_MODE=registered node .mouselab-local/strengthen-goal-20261021/aerox3-dle-mouse-runtime-independent/replay.mjs
```

Source scripts and release hashes are recorded in [the evidence JSON](../../research/artifacts/steelseries-aerox3-wireless-dle-20261021.json). Registered replay pins include7byte-identical production snapshots; replay intentionally tests the live registry.
