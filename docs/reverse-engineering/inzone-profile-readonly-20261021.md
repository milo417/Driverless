# Sony current-profile read-only settings, 2026-10-21

This extends the wired `sony-inzone-info` adapter with read-only current-profile DPI and selected polling telemetry. It does not create editing capabilities, add settings writers, expand receiver support or change the shared runtime/UI contract. The earlier [identity admission report](inzone-bequiet-admission-20261021.md) remains the historical record of the initial information-only path.

All evidence is from retained original Sony material. Vendor JavaScript, the desktop assembly and firmware were not executed. No hardware, browser or network I/O was used.

## Original GET contract

The original web asset SHA256 is `08a7f4f6e49b3cc3179ad3d096ae51b4c01c134d5aaa14836ca3197ef8116e86`. Exact UTF-8 byte ranges and hashes are retained in `research/artifacts/inzone-profile-readonly-20261021.json`.

| GET | Output0 header | Reply payload |
| --- | --- | --- |
| Device information | `a0 00 00 00` |18 bytes: PID/VID, three firmware fields, active profile, SKU |
| Enabled profiles | `a0 01 00 00` |1 byte: low four profile bits |
| Profile settings | `a0 05 P0 00` |10 bytes, where `P` is profile1..4 |

Each output body is64 bytes; bytes after the header are zero. `Vr` starts packet0 and sets its high nibble from the supplied profile. `Bl extends Zr` has zero request data length, and `getProfileFunction(profile)` uses GET index5. The source's `Ac` decoder reads enable bits0..3 in profile1..4 order and rejects masks above15. `Ul` requires10 settings bytes and decodes:

| Byte | Meaning and validation |
| --- | --- |
|0 | Selected polling code0..4 →500/1000/2000/4000/8000Hz |
|1 | Sensor snap0/1 |
|2 | LOD enum0/1/2: short/middle/long, with no inferred millimeter value |
|3..4 | DPI code u16le; DPI=`(code+1)*50`, range100..30000, step50 |
|5 | Motion sync0/1 |
|6 | LED alpha/brightness0..100 |
|7..9 | RGB integer bytes |

The retained original desktop `inzonehub.dll`, SHA256 `77082a578f25b2ef6722e256fd7f53de0d69678a8c852a7aaf4e8f569c542a5f`, independently corroborates DPI decoding. `MouseParam/ProfileFunctionElement::SetParam` token `060023ea` contains `code*50+50`, at original assembly offsets640988 and641154. Its entire391-byte IL method hash and both exact instruction patterns are rechecked against the original DLL by the local evidence builder. These native findings corroborate the selected decoding rule; they do not establish desktop transport parity or hardware acceptance.

## Complete mirrored snapshots

One read sends this fixed serialized sequence:

```text
identity → enable → settings(active profile)
settings(same profile) → enable → identity
```

Mirroring the second round brackets both settings reads with identity and enable reads. The observed current profile must be enabled. Publication requires both complete18-byte identity payloads, both1-byte enable masks and both10-byte settings images to match byte-for-byte, including all firmware/SKU fields and unedited lighting bytes. This rejects a profile, mask, sensor field or color changing during the transaction. A later refresh starts from newly observed identity and can follow a different enabled current profile; it does not mutate a previously returned state object.

Each reply must match command, index, profile high nibble, part low nibble and expected declared payload length. Device-error envelopes fail closed. A reply for another GET index cannot satisfy the pending read. A relevant wrong-profile or wrong-part reply terminates the session. Valid battery/charge notifications cannot complete any query; a profile notification invalidates the transaction. Physical disconnect, descriptor drift, timeout, send failure, malformed input and cancellation still reject queued work and invoke the shared owned-HID cleanup path.

The original source has no demonstrated transaction sequence number. Two independent GETs and complete payload equality do not prove physical freshness against a duplicate same-header reply, or atomicity against a change that returns to its old value. These remain capture limitations. Bytes beyond each declared typed payload are unclassified report padding and are not described as additional settings.

## Telemetry without editing capabilities

`telemetry.dpiX` contains the DPI read from the current enabled profile. No Y-axis value or independent-axis capability is inferred from the single source field. `dpi`, `dpiTable`, `dpiStageControls`, `pollingRate`, `motionSync`, `angleSnapping`, `liftOffDistance` and `settingGroups` capability objects remain absent. Existing write methods continue to reject without output.

Polling values need a separate boundary. Sony's original help explicitly substitutes2000 and8000 into its statement that selected high rates fall back to1000Hz during a wired connection. Consequently:

- Selected500/1000 is exposed as `telemetry.pollingRateHz`, accompanied by a Chinese/English limitation explaining that this is a read configuration value, not measured USB throughput.
- Selected2000/4000/8000 omits `telemetry.pollingRateHz`. A Chinese/English limitation retains the selected value and Sony's wired1000Hz fallback statement. The adapter does not pretend to have measured the fallback.

The full10-byte settings image is retained as hex in the sensor feature issue's diagnostic `message`, together with the interpreted snap, motion and LOD enum values. Its localized user-facing label explains the read-only scope and that other sensor fields have no separate display yet. This avoids inventing public telemetry properties or using editable capability objects to display read-only observations. No battery percentage is derived from Sony's categorical battery GET.

The wired candidate and descriptor policy remain unchanged: Sony054c:0fae, source-derived usage pageff00, unique Input0/Output0 each64 bytes. No raw HID descriptor capture or receiver admission is claimed. `hardwareVerified:false` and `writeMode:'read-only'` remain the shared evidence contract.

## Verification

`node --test tests/hid-inzone-info.test.mjs`: **63/63 passed**, retaining all32 original admission/lifecycle cases and adding31 settings cases. The independent helper asserts literal allowed GET headers and zero payload, and forbids every SET/mode/save/update command. New cases cover100/30000 DPI boundaries, every polling code and localized high-rate fallback, disabled/invalid masks, out-of-range sensor fields, full identity/mask/DPI/color drift, wrong-profile/part replies, GET isolation and refresh onto another active profile.

Targeted ESLint passed with zero warnings. `npx tsc --noEmit --pretty false` passed. The byte evidence builder verifies two original hashes,11 exact original web snippets, both native DPI instruction patterns, the391-byte native method hash and baseline/current hashes of the three modified files.

Reproduce the static verifier with:

```text
python3 .mouselab-local/strengthen-goal-20261021/inzone-settings/build_evidence.py
```

Baselines and logs are under `.mouselab-local/strengthen-goal-20261021/inzone-settings/`. All tests are synthetic; actual-device telemetry and USB polling behavior remain unverified.
