# MSI R01 saved-source boundaries

Evidence-only, unregistered. No HID codec, device session or write operation is supplied by this round. The delivery root is `output/reviews/brand-parallel-20260912/pro/msi/`.

## Desktop package and assigned families

The reused official MSI Center ZIP has SHA256 `9e493824b39e2af944428f4cf0a77a698b7f73549a5de04c0ae7ebb35af4f8c7`, 582099676 bytes. Its separate version layers are Center 2.0.73.0, SDK 3.2026.0810.01, Gaming Gear installer 2.0.0.115, UI 2.0.0.150 and API 2.0.0.76. Numeric device identities, runtime component selection and compatibility were not established.

`BUNDLED_VERSION_EVIDENCE.json` records GM51W mouse/dongle strings 1.00.26 and 1.00.16, and VERSA 300 Elite mouse/dongle strings 1.84 and 1.10. The source is `gaming-gear-static/app/Data/Device.dat`, SHA256 `c00b0450c86c7d4c01fe9e75a47adf73fb3bd23fb34b61ddc76b7fed5a629093`. These are package table values. No firmware images or compatibility thresholds follow from them.

`DESKTOP_MODEL_SOURCE_INDEX.json` preserves acquisition locator names and file offsets. For example Class_Mouse_GM51W is located at string offset 0x325f50 and Class_Mouse_VERSA300Elite at 0x338636. These offsets are not method RVAs or call-graph evidence. All method tokens and call relationships remain unknown.

The exact UI/API disassembly operation was refused. Its unexecuted helper `disassemble.py` and constituent operations remain closed. Read `FAILURES_AND_LIMITS.json` before any future action; this document does not authorize reconstruction or delegation. Earlier original hash checks and the accepted resource-only manifest listing are retained as prior evidence.

## Portal routes and source anchors

The entry source `web/assets/index-CfEAjw1_.js` has SHA256 `ad6117ae1f1227c5b8b83248ba27eff16da9d37c36d5761043412ca94a457d81`. The route window is UTF-8 bytes [397034,398200), line 74. `READY` plus activeTab `VERSA 300 WIRELESS 8K` selects lazy symbol kg and the 300 chunk. The corresponding 500 activeTab selects Vg and the 500 chunk. These are frontend routes only.

The 300 chunk SHA256 is `d6799cb35b45b8e912b55f0a33a833b1a623c28308b5872425dd55e01b13227a`; its command helper is UTF-8 bytes [17174,17652). The 500 chunk SHA256 is `ae7c7d1ec8b232277b4f6ffbd0fc05c4e674717795fcdba61d5cf52179e61b02`; its helper is bytes [16983,17461). Both helpers serialize GamingGear messages using the 300 Name strings, then resolve success from a 100 ms timer. That completion has no response association in the helper and provides no persistence proof.

The entry's GamingGear response window is bytes [387211,388832), line 74. Init.Success gates the projection of CurrentProfileData; DPILevel_cur is decremented for UI state, while the outgoing SetDPILevel payload carries the UI index. Native conversion, report framing, freshness and transaction association are unknown. The frontend DPI slider range 100..26000 in increments of 100 must not become a GM51W or Elite hardware range.

`WEB_SOURCE_EVIDENCE.json` records 14 exact windows with original URL, retrieval time, whole-file SHA, line and separate Unicode-scalar, UTF-16 and UTF-8 ranges. The snapshot recorder checked the exact byte windows once. `PORTAL_MODEL_MESSAGE_MATRIX.json` records Get/Set payload field names and their limits. No vendor script was executed.

The shared `VERSA-Dji8ubWA.js` file contains four embedded image constants and exports. It supplies no reviewed mouse transport implementation. A bounded search of the entry and three named VERSA resources found no exact GM51/CLUTCH/Elite strings; it does not establish absence of other model-specific web programs.

## Bridge and qualification

The saved frontend checks Windows NT and constructs a localhost:8088 WebSocket. The observed Store product URI names MSI Portal X Launcher, whose installer and internal bridge/device libraries are absent. No local endpoint was contacted. WebHID support, complete runtime dependencies and hardware compatibility remain unproven.

GM51 wired, VERSA 300 Elite MLG, both 8K families, PRO and dock remain separate from the two assigned desktop families. Neither full parent availability nor frontend messages justify registration. Static checks are recorded in `VALIDATION_COVERAGE.json`; synthetic protocol tests, TypeScript entries, real-device tests and UI tests are all zero.

Independent acquisition needs and integration gates are in `ACQUISITION_REQUESTS.md` and `INTEGRATION_REQUESTS.md`. Preserve all historical stops, the four MSI HTTP 403 targets, and the new managed-disassembly stop. No new implementation batch was started.
