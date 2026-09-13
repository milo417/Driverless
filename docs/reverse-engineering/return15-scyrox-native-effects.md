# Scyrox native configuration and DPI effects

Return15, 2026-09-12. This is a bounded native/Web comparison and software implementation. It does not complete the whole S-center distribution, establish every firmware variant, or constitute hardware acceptance.

## Source chain

The supplied `driver.rar` has SHA-256 `4882c682870a80220ab480b0a9a65ae8a27c49d6d45b73b4593fefa4652532d3` and contains `ScyRox_v1.0.1.3_2026.07.16_setup.exe`, SHA-256 `dca9859f0d460252f97a1bf4293a82d31111f22352dccde7024df09eae0b1313`. Static Inno extraction produced 555 members. This count is an extraction inventory, not a semantic review count.

The main inspected members are the x64 `ScyRox.exe` (`5e99595613969da0a830ba88ef65908b1af866006ea04ff4aa24fe4b5472495d`), x64 `HIDUsb.dll` (`6ce1feaad5b0edda3a01a906458fc30e93e1563ba708f31eda3192de347cbd79`), x86 `HIDUsb.dll` (`104e19384b6429e1bfa882c0480f86114eb0a8b83ce170277c0f57a4e5dda1b4`), selected INI data, English labels, and the supplied header. The header is GB18030; its old sensor list cannot override the binary and configuration declarations.

Previously processed S-center Web text was read first. Nine relevant methods were then independently extracted from the complete saved original Web file, SHA-256 `d560f4865814980807d4e2a58d6340474405c66b75626f572077ea370236532f`. Their ordered semantic syntax trees agree with the processed material. Four initial printer strings differed in formatting; that initial result is retained alongside the semantic recheck.

Full source paths, member sizes, raw code offsets, range hashes and the limited scopes are in `output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return15/scyrox-native/NATIVE_WEB_EFFECT_COMPARISON.json` and its referenced reports. Vendor programs were never executed.

## Implemented settings

| Setting | Configuration address | Values and behavior |
| --- | --- | --- |
| DPI indicator mode | 76, enabled at 82 | Stored mode 1 is steady; 2 is breathing. UI 0 writes enabled=0 and preserves mode. Enabling writes the requested mode first, then enabled=1, skipping unchanged records. |
| DPI indicator brightness | 78 | Levels 1 through 10 map to 16, 30, 60, 90, 128, 150, 180, 210, 230, 255. These are levels, not percentages. |
| DPI indicator speed | 80 | Levels 1 through 5 from the native slider. No time unit or perceptual direction is inferred. |

Each address contains a value/checksum pair whose byte sum modulo 256 is 85. The x64 serializer writes mode, brightness, speed and enabled fields in that order when the corresponding host values differ. Its Windows packet includes report ID 8; the browser sends that report ID separately from the 16-byte body. The Web `E5`, `M5`, `T5`, `k5` and `st` methods independently confirm the same addresses, conversion and mode/enable order.

The native speed slider is initialized to 1 through 5, while a related spin box permits 1 through 10. This release exposes the confirmed slider subset. Other raw speeds are retained; they are not classified as hardware-unsupported. Brightness values outside the exact ten-value table are also retained without substitution. In particular, raw 0, 120 and 240 do not silently become valid default levels.

The parser assesses each field independently. Unknown mode/enabled combinations hide only the mode editor. A bad brightness record does not suppress a valid speed control or other mouse settings. Brightness and speed edit stored parameters without activating lighting. No command initializes DPI slots, changes their colors, resets a profile, or updates firmware.

## Identity and scope

Existing CID62/MID and transport checks remain authoritative. The existing V8 internal revisions 1/10/11 and V6 revisions 2/12/13 have commercial names. Eleven existing PAW3955 revisions 5/6/7/8/9/14/15/16/17/18/19 remain unnamed. No USB candidate, registry entry or model admission was added.

The new tests cover all 17 internal revisions with representative `3554:F5F6` wired and `3554:F5F4` receiver identities. These 34 simulated conditions are not 34 retail mice. Other existing PID/firmware/OS combinations and physical illumination remain unverified. Only successful reads of the relevant checksummed records expose a control.

## Save and readback

The implementation uses the existing serialized Scyrox transaction: copy the requested value, retain the displayed full snapshot, independently read the current state before writing, and reject stale or queued edits. Every changed record receives one SET, an independent target GET, and two complete configuration reads. Model, pairing and profile guards remain active. The final snapshot must match the requested change and preserve all other bytes, including DPI axes, colors, shortcuts and macros.

Mode selection can require two records. A failure after saving mode and before enabling the light is a partial result. The session reports failure and performs neither an automatic retry nor rollback. A transport acknowledgement, the native client's shadow buffer, or a cached UI value cannot prove persistence.

## Native differences that remain explicit

The desktop Config.ini declares 17 model parameter blocks. MID5/6 have a 40000 DPI ceiling there, compared with 50000 in the saved Web configuration. Native 3950 ranges begin at 100 while the Web evidence admits 50. Firmware-specific applicability is unresolved, so the existing DPI capability and matcher were not altered by this lighting batch.

The separate 1.ini template declares CID105 and other PIDs. A shared receiver does not authorize inheriting those identities into Scyrox CID62. Both architectures' Config.ini, header and English labels are byte-identical, but this does not establish all compiled code as identical.

The package filename supplies a version label; both application PE version resources say 0.0.0.0. Neither establishes the connected mouse firmware. Native 20K setter selection branches and angle write ordering differ from the Web path. The selector-to-runtime identity relation requires further analysis before any corresponding product change.

Native parsers substitute defaults after some invalid checksums, and the serializer updates its host shadow before I/O completion. Driverless intentionally retains unknown values and independently verifies device reads. Wheel/release timing exports and storage fields still lack sufficient validated UI range/caller evidence; no such controls were enabled.

## Verification

The new effects suite has 57 tests. Before implementation it recorded 5 passes and 52 failures. The first implemented run across five files recorded 240/241; the remaining error was the new test using `id` instead of the shared command's actual `groupId` field. Correcting that test payload produced 241/241 without altering device pacing or product behavior.

The actual React mount completed 34 conditions, each with five user saves and seven changed-record SETs. It checks drafts, busy locking, the real ten-option brightness select, independent readback, cleared drafts and preserved memory. The first mount used the wrong selector for that select element and failed before any save. The correction targets the actual element and retains all assertions.

Final selected regression: 27 files, 969 tests, 947 passes, 22 existing Valkyrie failures, no skips or cancellations, process exit 1. ESLint exits 0. TypeScript exits 2 with the previous Endgame unit TS2322. The historical 25 metadata/MCHOSE/Pulsar failures, Razer, and separate Keychron/SteelSeries branch work are outside this selection. This is not a release-ready state or a complete-project pass.

## Remaining boundaries

The earlier extracted V6/V8 upgrade programs are distinct from the configuration application and from each other. Their later .NET metadata inspection request was explicitly blocked, as was the dedicated stop-record creation. Those requests remain stopped, and their proposed output files are not claimed to exist. This batch has not established equality with the separately referenced Web ZIP files or inspected embedded updater firmware.

All prior exact stopped operations remain stopped, including the active-shortcut replacement lifecycle. No shared UI/types/registry, package dependencies, other parallel branches, physical HID, firmware, online data, deployment or shared service settings were changed. Full native component analysis, other settings, complete lifecycle coverage and physical acceptance remain open.
