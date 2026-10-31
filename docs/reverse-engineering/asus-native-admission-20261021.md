# ASUS wired native admission correction — 2026-10-21

All three existing wired ASUS candidates now require `FF01/0001`. The previous Gladius matcher accepted any vendor usage page; the original ASUS HAL's exact model table and actual enumeration code independently establish the narrower condition. This changes interface admission, not the model population or editable settings.

The [machine evidence](../../research/artifacts/asus-native-admission-20261021.json) retains original table bytes, vtable entries, native code ranges and implementation/test hashes. The binary is the statically extracted `AacMouseHal_x86.dll`, 3,315,552 bytes, SHA-256 `0a555a4b2671fad15d90d5b43c11636882f3677428c9821f5fc150caee4d15bc`, image base `10000000`. The extraction and independently confirmed two/four-stage settings layout are described in the [ASUS table report](asus-fixed-dpi-table-20261021.md#original-asus-sdkhal-follow-up).

## Original predicate and active use

Table `10306ef8` has 40-byte rows. Its first four little-endian words are VID, PID, primary Usage and primary UsagePage:

| Candidate | Row address | File offset | Original words |
| --- | --- | --- | --- |
| Gladius II Origin PNK | `10306f98` | 3170712 | `0b05 18cd 0001 ff01` |
| Gladius II Origin | `10307060` | 3170912 | `0b05 1877 0001 ff01` |
| Keris | `10307290` | 3171472 | `0b05 195c 0001 ff01` |

Machine code `100b8787..100b87c6` passes this table into factory `101cb590`. Its primary mode calls enumerator `101b8690`, which compares all four row values. Collector `101bf890` obtains actual VID/PID from `HidD_GetAttributes` and Usage/Page from `HidP_GetCaps`. This proves use of these rows, rather than relying on unused names or constants. The table also has separate secondary fields, zero/zero for these models; this review does not infer another interface or broaden the primary channel from them.

## Native framing and remaining descriptor limit

`HidControl` constructor `101b9a30` installs vtable `102d36d4`. Its sender at slot `+4`, `101ba530`, allocates a 65-byte native buffer, prefixes one report-ID byte, copies the supplied 64 protocol bytes, and invokes `WriteFile`. Reader at slot `+0c`, `101bab50`, reads 65 bytes and passes bytes 1..64 to the existing 64-byte model callback. This corroborates the protocol payload boundary.

The report ID is derived dynamically from HID button/value caps through `101bed60`, with a zero fallback. It is **not** a model-specific constant in the original DLL. The runtime continues to accept only live report-ID 0 Input/Output reports of exactly 64 bytes. That is a narrower reviewed scope; no raw descriptor, physical report ID, browser enumeration, SAVE acceptance or power-cycle persistence is established by this code.

## Verification

An independent byte verifier passed against the exact HAL hash, all three table rows, the vtable, three construction/call windows and eight native functions: 15 original-byte spans. The new descriptor regressions passed for Keris and failed for both Gladius models before the correction. Afterward, all three ASUS suites passed **49/49**, with no skips. They verify foreign vendor pages/usages and numbered channels are rejected before opening hardware, and retain the existing settings/table behavior. No vendor code or physical HID operation was executed.

Local reproduction:

```sh
python3 .mouselab-local/strengthen-goal-20261021/asus-native-admission/verify-transport.py
node --test tests/hid-asus.test.mjs tests/hid-asus-dpi-table.test.mjs tests/hid-asus-native-admission.test.mjs
```
