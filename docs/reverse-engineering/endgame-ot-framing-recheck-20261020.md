# Endgame OT framing recheck — 2026-10-20

**Keep the current production transport.** The retained Endgame v1.6.400 program supplies **65 bytes to native node-hid: report ID 0 followed by 64 payload bytes**. The current local session's `sendFeatureReport(0, packet)` with a 64-byte packet preserves that contract. The newer OpenMouse implementation's default 63-byte payload and shifted command position contradict this original. Neither side supplies a captured physical OT report descriptor, so this finding does not claim hardware verification.

No production file was changed. This review performed static file inspection and bounded native decompilation only; no vendor code, HID request, installer, or firmware routine was executed. The owned REA session was closed.

## Original call chain

The complete retained installer is `Endgame-Gear-Configuration-Software-OP1-and+OP1-RGB-1.6.400.exe`, 78,218,286 bytes, SHA256 `7475de90d0eae6e9530285332ddefd99b7c5a71f3556816b0146824f1abd97f8`. Its previously statically extracted `main-es2015.js` hashes to `2f5c4095fc26f66408cd3e689851d5373ab2eae70c10449c588c073cc483be67`. Both hashes were checked again against the retained bytes.

In that shipped JavaScript, lines 6075–6085 define `OS_PACKET_ADJUST = 1`, retain the same value on Windows, and compute `OS_DATA_SIZE = 64 + OS_PACKET_ADJUST`. Command, packet ID, and data offsets are `1 + adjust`, `2 + adjust`, and `3 + adjust`. `ComContext` allocates arrays of that size. Lines 6234–6253 pass the complete array to `sendFeatureReport` and call `getFeatureReport(0, OS_DATA_SIZE)` without reducing the length. The interface predicate is `FFA1:00A5`.

| Field | Native array index | WebHID payload index |
| --- | ---: | ---: |
| Native API report ID | 0 | separate argument `0` |
| Reserved protocol byte | 1 | 0 |
| Command | 2 | 1 |
| Packet ID | 3 | 2 |
| Profile data | 4 | 3 |
| Total buffer size | 65 | 64 |

The shipped `node_modules/node-hid/src/HID.cc` copies every array element into its native vector and passes `message.data()` and `message.size()` to `hid_send_feature_report`. Its shipped Windows `hidapi/windows/hid.c` forwards that pointer and length to `HidD_SetFeature`. This native layer does not insert another leading zero or remove one.

The actual shipped `build/Release/HID.node`, SHA256 `3b5148abfffb6bb8a8a473c03def537c8fa4f0b907a641cc479258e3a120ff04`, corroborates those source files under Ghidra 12.1.2:

- Native binding caller `0x180004190` copies the supplied array and passes its vector start plus end-minus-start byte length.
- `hid_send_feature_report` at `0x18000cde0` replaces RCX with the device handle, preserving RDX (buffer) and R8 (length) for the indirect call at `0x18000cdf3`. Assembly resolves the argument preservation that the decompiler's unknown indirect signature omits.
- `hid_init` at `0x18000be50` resolves the pointer at `0x18004c8a8` to `HidD_SetFeature`.
- `hid_get_feature_report` at `0x18000ce90` uses the supplied buffer and length for `DeviceIoControl`; its return-count adjustment is native receive bookkeeping, not evidence of a 63-byte descriptor.

## Reconciliation with OpenMouse

The reviewed snapshot is [OpenMouse mouse-protocol commit bac0315](https://github.com/OpenMouse-Project/mouse-protocol/tree/bac031567b28f2a55c616fc525b03f2d5fa452cc). Its OT documentation asserts `OS_DATA_SIZE = 64`; the retained v1.6.400 program actually computes 65. Its codec treats a 64-byte object containing a report prefix as its packet; the driver removes byte 0 before WebHID transmission, defaulting to 63 payload bytes. Its descriptor-derived sizing does not resolve the disagreement: packet slicing cannot recreate the reserved byte absent from that representation.

The upstream test at `src/drivers/endgame/egg-ot-hid.test.ts:126` supplies `reportCount: 63` inside a synthetic device. It is an input assumption, not a descriptor read from hardware. Upstream OT documentation explicitly says no OT mouse has been exercised on hardware. A later commit date cannot promote that synthetic descriptor over the original call chain.

The local `endgame-profile-native-oracle.json` and `-v2.json` each contain 114 normalized 64-byte frames. They support the existing codec's profile packing, including command index 1. Their stated method evaluates selected packers on synthetic objects with an in-memory recorder. They do **not** independently validate native transfer success or physical descriptor size. V2's keyboard-page correction does not change this transport evidence limit.

## Validation and remaining evidence

The coordinating parent ran the existing `tests/hid-endgame-profile.test.mjs` and `tests/hid-endgame-profile-native-oracle.test.mjs` on the shared current tree and reported a pass. Those are offline session/packing regressions, not physical device tests. This agent did not duplicate that run.

The unresolved part is a physical `FFA1:00A5` report-0 descriptor and a successful exchange from an authorized XM1r/OP1/OP1 RGB. No such capture was found in the retained materials inspected here. The shipped native calls support retaining 64-byte WebHID payloads; they do not prove every firmware variant's descriptor. Do not broaden matching to 63 or change offsets without that independent evidence.

The machine-readable index is [endgame-ot-framing-recheck-20261020.json](../../research/artifacts/endgame-ot-framing-recheck-20261020.json). It records all 15 source paths and hashes, native addresses, evidence IDs, extracted line ranges, and limits. Full owned REA outputs and numbered source excerpts remain under `.mouselab-local/openmouse-followup-20261020/endgame/`.
