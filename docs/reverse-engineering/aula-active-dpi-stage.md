# AULA active DPI stage selection

The existing AULA native EEPROM session exposes **Active DPI stage** in Performance when page 0 returns valid stage-count and current-index pairs. Displayed stages are one-based and the options are exactly `1..count`. No numeric sensitivity values, stored-stage values, colors, stage-count edits or reset actions are exposed by this change.

## Source and scope

The reviewed original source is AULA HUB `Mouse-Btys7r-O.js`, SHA256 `68674b3b52da0c9c1de7b24f1c7918e7bdac1dfa51cb077c408e7926cb1fbce6`, from native package `f18f4bfa2a6d66f24bed8d2c17b61eff8530ebc9ad0615344f72003f5bf9db08` (parent ASAR SHA256 `31f5e5c3269956f4d92cf9a87405f82555fbd141a6017c391859b3768aa6906b`). The fixture in `tests/fixtures/aula-native-active-stage.json` records original-method vectors and exact source span hashes. The original methods were executed in an isolated VM with a recording send stub; they were not copied into product code.

Existing gates remain: VID `0x3554`; PIDs 62737, 62933, 64310, 64309; one unprotected vendor collection with usage page `0xFF02`, usage 2 and exactly one 16-byte input/output report 8; CID 132 and the already admitted MID/type pairs; receiver online and known profile 0..3 for writes. No new models or endpoints are admitted.

## Returned data and write

EEPROM bytes 2/3 contain count and complement; bytes 4/5 contain zero-based index and complement. Both pairs must sum modulo 256 to `0x55`, with count 1..8 and index below count. Eight is the reviewed storage bound, not a default stage count. Missing or malformed pairs suppress the stage control until a successful explicit refresh. Missing profile leaves the control read-only.

`Set_MS_CurrentDPI` writes address 4, length 2. Selecting displayed stage 2 sends report 8 with the 16-byte payload `070000040201540000000000000000eb`. A separate bounded encoder admits only index 0..7; the session further restricts it to the returned count. The generic EEPROM configuration-write range is unchanged.

A queued edit captures the shown identity, profile, raw bytes and known mask. Before SET, the existing two-sample snapshot must preserve the shown data, including count and index, and retain every previously known byte. An unchanged index sends no SET. After one SET, an independent two-sample snapshot (including page 0 GET) must confirm the requested index and preserve identity, profile and every known raw byte except 4/5. Any loss of previously known data rejects the operation. This stricter known-mask requirement is local to active-stage selection; older writers retain their existing comparison behavior. Bytes never observed are not claimed verified.

Existing source-owned reply matching is retained, including GET address selection and command-based SET acknowledgement matching. An acknowledgement alone never confirms the stage. Failures do not retry, roll back, reset, change profile or rewrite count, numeric DPI or colors. A mismatch leaves the result unconfirmed and requires refresh; shared session cancellation and close ownership remain in force.

## Numeric DPI remains deferred

The reviewed source initializes `deviceInfo.mouseCfg.sensor.type` to 3950, while endpoint initialization writes a separate `deviceInstance.sensorType` property. Admitted PID 64309 has no closing mapping in the reviewed switch. This affects the numeric DPI bytes, so no sensor encoding, numeric range or value is inferred from templates or marketing labels. Numeric DPI editing remains unavailable pending evidence connecting each admitted model/endpoint to its actual decoder and encoder.

Validation uses source-generated vectors and synthetic HID devices, including malformed pairs, bounds, queued and preflight drift, known-page loss, independent readback mismatch, reply correlation and lifecycle failures. No hardware, persistence or current public vendor-bundle verification is claimed.
