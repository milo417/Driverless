# REALFORCE / Topre R01

## Status

Offline, unregistered, partially implemented. No physical mouse was opened, queried or modified. A source-derived replay result does not qualify a device or establish persistence.

Project session: `wc_sess_a302d7894bda40fca27ce832d17eaf48`.

Frozen input: `output/reviews/brand-parallel-20260912/two-hour-195816/requests/realforce-r01/SOURCES.json`, SHA256 `aed0706a0b6cb47023bc13dd6f83f9b5d1d4c28370d5053de968d20bd286c473`.

Evidence paths below are relative to `output/reviews/brand-parallel-20260912/pro/realforce-r01/`. Package versions identify the four containers. They are not silently assigned to every contained executable.

## Actual component ownership

The Windows Connect entry constructs `RFSWLib.MouseEntry` and invokes `Open` during enumeration, as shown by `win-connect-complete-il.log:14035-14046`. The normal selection handler routes mouse selections to `REALFORCE R2 Software.exe`. Its explicit R3/R4 and other keyboard checks lead to a different executable. See `win-connect-complete-il.log:11134-11259`. Inspection of the supplied `applicationR2.exe` then established actual mouse UI methods, including `FunctionMSensorSetting::SendDpiSettingCommand` and `UserMProfileFile::Read`.

The Windows ordinary packet implementation belongs to `RFSWLib.dll`, SHA256 `291fc248d9a9cf0b5e9275b9e4c8dfe2e5c59f60e09e1486b0c6e63e4c642a3e`, 150528 bytes. `MouseEntry` extends `RealforceMouse`, which extends `RealforceDevice`. `FROZEN_CHILD_INDEX_MATCHES.json` links the library and both mouse profile archives to the pre-existing expanded-file index.

The current macOS Connect executable contains actual native `RealforceMouse` methods, not just a filename match. `MAC_MOUSE_NATIVE.json` and `MAC_SHARED_MOUSE_PACKER.json` retain original file offsets, virtual addresses, bytes and the executable SHA. This closes the limited native buffer comparison. The complete macOS Connect-to-R2 launch/UI ownership chain and macOS read/save lifecycle remain unresolved. No mouse support claim is made for macOS R2 or R3. Windows R3 was not inspected beyond its entry identity/hash.

Legacy Windows 2.0.5 embeds `RFRApplication.RealforceMouse` directly in `application.exe`; there is no legacy `app/RFSWLib.dll`. Its class initializer contains ordinary commands `05,10,11,12,30,50,51`. The current Windows library adds a V130 settings path and a polling selector command. `legacy-.cctor.il`, `legacy-CMD_GetMouseSettings.il`, `legacy-CMD_SetSensorDpiSetting.il` and `LEGACY_MOUSE_METHODS.json` preserve the comparison. Legacy macOS 2.0.0 supplies mouse method symbols; only symbol-level comparison was completed. Neither legacy package is qualified for RM1. These are comparisons within one source family, with no duplicate runtime family registration.

## Model/profile evidence

The current built-in `.mou` archives contain `Profile.xml`. The parser takes this XML member, not the whole ZIP and not a saved user configuration.

| Profile archive | Name in original XML | Canonical model | VID | PID | Interface |
| :--- | :--- | :--- | :--- | :--- | :--- |
| M01U1101.mou | REALFORCE MOUSE | M01U | 0853 | 014C | 03 |
| M02U.mou | RM1 MOUSE | M02U | 0853 | 0158 | 03 |

The frozen official scope names RFM01 and RM1. The M02U XML explicitly supplies the RM1 name. The M01U XML supplies `REALFORCE MOUSE`; the exact RFM01 SKU/hardware descriptor correlation remains untested. A matching profile tuple is a source identity observation, not permission to open a matching device.

`MouseEntry-Open.il` dispatches the new settings layout when the source firmware comparison value is at least hexadecimal `0103`. M01U disables polling selection. The other mouse path permits it; our planning helper admits only the two exact canonical profile keys M01U and M02U. It does not normalize arbitrary device strings, accept unknown products or prove firmware compatibility.

The copied original XML fixtures retain their bytes and SHA256. The XML parser preserves the full source and unhandled root elements. Its deliberately limited, attribute-free XML subset rejects duplicate required fields, DTDs, unsupported entities, malformed tags, mixed content, oversized input and excessive nesting. It neither expands external references nor follows paths inside XML.

## Windows logical packet layout

Ordinary buffers are 65 bytes at the supplier method boundary.

| Offset | Request | Response |
| :--- | :--- | :--- |
| 0 | 00 | 00 in this Windows-only parser contract |
| 1..2 | AA AA | 55 55 |
| 3 | command | echoed command |
| 4 | continuation flag | device status |
| 5 | data length | continuation flag |
| 6 | first data byte | returned data length |
| 7 onward | remaining data | returned data |

`STATIC_CONSTANTS.json`, `RealforceDevice-.cctor.il` and `RealforceDevice-RealForceIoControl-0.il` locate the constants and transfer checks. The supplier checks response signature, command, status and exact returned data length. This implementation additionally requires a zero Windows leading byte and rejects nonzero continuation flags as its explicit single-frame policy. It does not call these feature reports or infer WebHID request parameters.

The native macOS DPI packer at virtual address `0x100070dc0` stores **12 AA AA** at the start of its buffer, with payload length 3 and argument bytes at 6, 7 and 8. The nearby DPI closure selects command 50. `encodeMacDpiBuffer` preserves that distinct source buffer shape. No stripping, adding or passing of a report ID to IOHID/WebHID is qualified.

## Implemented ordinary fields

| Operation | Source command | Implemented status |
| :--- | :--- | :--- |
| GET V120 | 05 | Windows offline builder/parser, declared data length 21 |
| GET V130 | 06 | Windows offline builder/parser, declared data length 50 |
| DPI stage | 50 | Builder and separate-GET replay verification |
| Swap primary buttons | 10 | Builder and acknowledgement parser; no remapping session |
| Lift-off distance | 51 | 2/3 mm builder and separate-GET replay verification |
| Polling selector | 52 | 1000/500/125 Hz builder, M02U-only replay setter |
| Save candidate | 04 | Offline packet builder only; session save stays disabled |
| LED/custom buttons | Several | Returned bytes retained; generalized setters incomplete |
| Power sleep | Unproven | Not exposed |
| Saved user profiles | Separate format | Import/export and persistence incomplete |

The DPI payload is `[stage, enableCode, dpiCode]`. Stages are 0..3. The current Windows UI converts checked/enabled to **0**, unchecked/disabled to **1**. It sends the slider's zero-based **0..119** value. Display text is that value plus one. Evidence: `FunctionMSensorSetting-SendDpiSettingCommand.il:60-79`, `FunctionMSensorSetting-UpdateDpiSetting.il`, `FunctionMSensorSetting-SensorDPI.il`. The physical DPI multiplier was not established from the inspected material, so this API exposes `dpiCode` and `displayStep`, not an asserted physical DPI value.

Polling raw codes are 1, 2 and 8 for 1000, 500 and 125 Hz. LoD raw codes are 2 and 3. `MOUSE_ENUMS.json` preserves the independent enum source locations. Other unknown field values remain raw and have no invented defaults.

V120 and V130 share absolute response offsets 7..27: six button values, four LED values, four enable/DPI pairs, selected stage, LoD and polling code. V130 additionally reads custom-key bytes at 28..35, B-side button values at 36..41, B-side custom keys at 42..49, map surface at 50, macro flag at 51, indicator colors at 52..53, idle LED color at 54 and idle LED seconds at 55. Absolute byte 56 is within the declared 50-byte payload but has no assigned field in the inspected getter; it is preserved along with padding 57..64.

The V120 getter declares **21 returned data bytes**, yet its custom-key branch accesses absolute offsets **28..35** beyond those declared bytes. The implementation retains all bytes from 28 onward without presenting those speculative values as verified custom keys. The supplier's synthesized V120 defaults are not represented as values read from the device.

`LedIdleShiftTimeSec` describes LED idle behavior. It supplies no evidence for device power sleep. The implemented parser calls it `idleLedSecondsRaw`.

## Replay contract and limitations

`RealforceR01ReplaySession` accepts immutable copies of transcript data only. It has no transport function, device handle, HID dependency or registry integration. A mutation replay must consume a matching SET response followed by a distinct matching GET response before its selected-field check can succeed. A bare acknowledgement never counts as verification. Returned results explicitly retain `hardwareVerified=false` and `persisted=false`.

Replay mismatches, device errors, timeouts, I/O faults and disconnects make the session unavailable until a new, separately constructed offline replay. There is no retry of an uncertain write. Concurrent operations fail with `busy`; closing aborts a pending timer and late completion cannot restore the ready state. The configurable replay timeout is a test policy, not a claimed physical-device timing guarantee.

`CMD_RegistSetting` exists in the source and calls a backup path following its acknowledgement. That alone does not qualify flash persistence, power-cycle behavior or a macOS save lifecycle. `saveSettings()` therefore raises `evidence-gap`. No firmware, reset, updater, pairing, macro or keyboard command builder is exposed.

## Validation

`VALIDATION_RUN_01.json` records actual argv, exit codes, input hashes and stdout/stderr hashes. Fixture generation verified three exact native slices against the original executable and copied two original XML members unchanged. Packet samples are explicitly source-derived synthetic fixtures, with no hardware captures.

The single targeted Node test run passed **43/43**, exit 0. The separate strict TypeScript no-emit check of these three modules passed, exit 0. Passed, unchanged tests were not rerun. No shared registry, UI, runtime, type declaration or dependency file was changed.

The initial `monodis` disassembly crashed with exit -11 while resolving the unavailable `PresentationFramework` signature. The partial stdout and failure metadata remain intact. Metadata-only inspection and the already installed `ikdasm` then succeeded without running the supplier assemblies. No tool permission denial occurred.

The original macOS container warnings also remain intact: trailing XAR data of 1812 bytes in the current package and 1873 bytes in the legacy package. Successful gzip/pkgutil checks do not remove those warnings.
