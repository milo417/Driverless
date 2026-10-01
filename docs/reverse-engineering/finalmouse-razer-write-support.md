# Finalmouse and Razer settings writes

Implemented 2026-09-08. This supersedes the read-only implementation scope in the older brand research notes. The adapters now transmit DPI and polling settings, require a separate device GET to confirm them, and publish `DeviceRuntimeState` compatible `dpi` and `pollingRate` fields. Both remain `hardwareVerified: false`, `identityVerified: false`, and `writeMode: experimental-device`. Storage persistence has not been tested, so neither adapter promises volatile-only changes or survival across power cycles.

The implementation is independently written from official client protocol facts and a public Razer capture. Vendor programs were inspected as inert files; none were executed or redistributed. No physical HID was accessed.

## Finalmouse

Adapter ID: `finalmouse-xpanel-config`. Admission remains the five exact `361d` USB identities and unique 63-byte input/output report descriptors established in the earlier [Finalmouse review](finalmouse.md). Receiver IDs establish a protocol family, not a retail model. Bootloader and keyboard IDs remain excluded.

The [official control module](https://xpanel.finalmouse.com/_app/immutable/chunks/Do-R1UTi.js) uses 63-byte output frames. Both ULX and SLX SET operations use command `10` for DPI and `11` for polling, with a two-byte little-endian payload. The header is `[04, 80|command, 02]`. ULX GET uses `03/04`, whereas SLX GET uses `10/11`; GET carries an empty payload. ULX uses report IDs 4/5, SLX 1/2.

The session waits for successful `sendReport` completion and drains input notifications for a local 30 ms guard interval while no query is pending. It then sends an independent empty-payload GET. A valid reply that still differs from the requested value schedules another GET after at most 50 ms, within a retry window equal to the session timeout (1800 ms by default); each GET also retains its normal transport timeout. The SET is sent exactly once. After the target matches, a complete final snapshot must still confirm the target and preserve all other established settings before publishing. Parser, transport, identity, unplug and cancellation errors terminate verification immediately. Persistent mismatches fail with a `readback-mismatch` device error whose message names the setting, the expected value and the last observed value. DPI and polling-rate errors also carry the setting key and both numbers, so the error text can show them.

The official setters have no acknowledgement promise or required SET response, so the adapter imposes none. The guard and retry timings are local scheduling choices, not vendor timing guarantees. A synthetic receiver whose DPI update takes 120 ms reproduced the previous false failure: the sole verification GET returned the old DPI at 30 ms and the session closed at 31 ms, although the requested DPI subsequently took effect. The delayed-readback regression now covers DPI and polling for both ULX and SLX, structured receiver/TMR values, permanent mismatch diagnostics and interruption during settling. This establishes the scheduling defect; the actual user's radio latency has not been measured. ULX SET notifications `10/11` cannot satisfy its GET queries `03/04`. SLX reuses command IDs and has no transaction token, so a delayed SET notification cannot be distinguished on the wire from a GET response; the subsequent separate snapshot queries provide additional readback but do not establish strict transaction correlation against arbitrarily delayed notifications.

The [official DPI page](https://xpanel.finalmouse.com/_app/immutable/nodes/9.B9MpUuCH.js) exposes a custom slider from 400 to 12800 in steps of 100. The [polling page](https://xpanel.finalmouse.com/_app/immutable/nodes/17.v_gsm6uM.js) exposes 500/1000/2000/4000/8000 Hz but gates 8000 on firmware beginning `8.`. This adapter has no firmware query, so its base options stop at 4000. It additionally permits 8000 only after an actual settings GET has observed that rate in this session. This is an operating-value observation, not a claim that a firmware version was verified.

| Official source | SHA-256 |
| --- | --- |
| `Do-R1UTi.js`, 33830 bytes | `5e9ae6ea31c1a47e52ff202a1041cdfbf7a24d8a5db9239610f17b10bdc26ea6` |
| `9.B9MpUuCH.js`, 2830 bytes | `80ddb876501c085aad4e3c1a0b6a883cf427c212c90fa50bf642d0c864002ea4` |
| `17.v_gsm6uM.js`, 9962 bytes | `3f1c19b468f90ca515d7e93f3701b5bb1fe80917095b3c41db4f40d59e3a6018` |


### DPI stage review — 2026-09-08

The five Finalmouse endpoints retain scalar DPI and polling controls. The reviewed official source does **not** establish an independently editable DPI stage table or a DPI-only active-stage command, so this adapter does not expose `setDpiStage` or `setActiveDpiStage`.

The DPI page's buttons are literal values `[400, 800, 1600, 3200, 6400]`. Its handler calls the same scalar `setDpi(value)` wrapper used by the custom slider; it does not send a slot index. Treating these preset buttons as stored hardware stages would invent device state.

The protocol's `0x39` command does select a **complete configuration profile**, and `0x3a` requests/writes profile data. The profile serializer includes DPI, LOD, MotionSync, scroll mode/timeout, both TMR actuation thresholds, both click modes and an enabled flag. Using profile selection as the shared DPI-stage selector would therefore also change unrelated settings. Furthermore, the reviewed dispatcher has no `CMD_ID_PROFILE_DATA` response case: its request helper and write serializer alone do not establish a complete independently verified profile readback contract. No profile switching or rewriting was added.

These conclusions were checked against the unchanged official hashes above, using zero-based UTF-8 byte offsets:

| Source | Location | Fact |
| --- | --- | --- |
| `9.B9MpUuCH.js` | 1323, `const I` | Five UI preset values. |
| `9.B9MpUuCH.js` | 1716, `function P` | Preset/custom handler sends only the numeric DPI. |
| `Do-R1UTi.js` | 31971, `function bs` | Public DPI helper forwards to scalar `setDpi`. |
| `Do-R1UTi.js` | 8582, `function xr` | Full profile serializer includes sensor, scroll and switch settings. |
| `Do-R1UTi.js` | 8756, 8788, 8830, 8893, 8935; `Wr/Kr/Xr/Yr/jr` | Profile selection, profile query and profile-data write helpers. |
| `Do-R1UTi.js` | 26154, `function Is` | Reviewed response dispatcher handles profile selection/enable/name/LED, but lacks profile-data decoding. |

This is a limit of the reviewed source evidence, not a claim that no firmware can support additional functionality. No vendor code or real HID was executed during this follow-up.

## Razer

Adapter ID: `razer-viper-v4-config`. Admission remains Viper V4 Pro `1532:00e5` wired and `1532:00e6` receiver with the exact captured single Consumer Control collection and 90-byte Feature report 0. No other Razer model is admitted by vendor resemblance.

The [public capture archive](https://github.com/user-attachments/files/29881488/viper-v4-pro-openrazer-2760-2026-07-10.zip), linked from [OpenRazer issue 2760](https://github.com/openrazer/openrazer/issues/2760#issuecomment-4933462400), was downloaded again and its existing SHA-256 matched: `746a881e02604cab1145ca6cbe1c7165720a102cb7bd62aad17b867dd9fc3411` (36975 bytes). It records Synapse 4.0.662 and firmware 1.1.1.0. These are the capture author's device/software, not locally verified hardware.

DPI SET is class/command `04/06`. Its payload begins `[01, activeStage, count]`, then seven-byte entries `[zeroBasedIndex, X_BE16, Y_BE16, 00, 00]`. Payload size is `3 + 7*count`; GET `04/86` instead returns 80 bytes and one-based entry indices. The codec deliberately distinguishes these layouts. At invocation, both setters capture the last published DPI table, active stage, and polling rate. Before SET, independent repeated table/rate GETs must agree with that displayed snapshot; an external change or earlier queued write rejects without SET or publishing a new state. The session remains available for an explicit refresh, after which a new user action may write. Battery and charging do not enter this comparison. The captured storage selector is fixed at 1; no independently readable profile is exposed. A DPI write changes only the confirmed active entry's X/Y. Other entries, count, and active stage are preserved. The entire independent GET table must then match, including inactive entries.

The [official Viper V4 product client](https://synapse.razer.com/products/229/static/js/main.a022140a.js), referenced by the [product page](https://synapse.razer.com/products/229/), defines a model configuration with product 229, dongle 230, `minDPI:100`, `maxDPI:5e4`, and `dpiStep:1`. Its sensitivity slider uses that same configuration's bounds and step. The adapter therefore exposes 100–50000 DPI with integer precision. This UI definition plus the capture's exact 1234 and 12345 values supports the one-unit step. The bundle also contains a separate configuration with step 50; the slider-linked model definition and observed non-multiple values are the basis for using 1 here.

The downloaded product bundle is 2619272 bytes, SHA-256 `d55c374d7798686faa23823b75a7236cc386acb0810b67afec90216ae8f2a6ea`. The model/slider definitions occur near text offsets 2036380 and 2039840 in the minified file. It was only searched as text.

Polling SET `00/40` and GET `00/c0` use `[01, code]`, with codes `40/10/08/04/02/01` for 125/500/1000/2000/4000/8000 Hz. Successful SET status alone is insufficient: a subsequent GET must confirm the requested rate. Busy replies are polled without resending the write, with finite attempts. Status, transaction, command, checksum, reserved fields, padding and exact length are validated. The leading `01` is the captured storage argument; persistence semantics are not inferred beyond that fact.

| Independently parsed archive member | SHA-256 |
| --- | --- |
| `viper-v4-pro-wired-dpi-stages-control-only.pcap` | `ae3ff20b04faad883bace23d63f1b44593057122aa9b37fa7ae3da43a41bdf37` |
| `viper-v4-pro-wired-polling-control-only.pcap` | `c08f4af9a2de7196fc2bc8dbcb45fa253381bc4c52f0578f6c35db8fff7dee05` |
| `viper-v4-pro-wireless-config-control-only.pcap` | `74f3e67def9ccdc2dcb24266cee198e07dc779c8272f912d48dc9780ea479197` |

The existing [Razer review](razer.md) records the official Windows installer URL/hash and official product manifests. The inert installer does not provide grounds to expand the exact USB allowlist. No unlicensed OpenMouse or GPL implementation was copied.

## Verification

`node --test tests/hid-finalmouse.test.mjs tests/hid-razer.test.mjs` passed 58/58 tests. It exercises both Finalmouse report families and Razer's captured write vectors, descriptor gates, serialized write/GET sequences, displayed-snapshot stale rejection before SET, explicit refresh recovery, queued-write snapshot isolation, battery-only changes, table preservation, consent/range checks, mismatched readback, corrupt replies, hanging transport, cancellation, disconnects and ownership. These tests use independently written simulated transports. Hardware recovery, radio settling, persistent storage and firmware variations remain untested.
