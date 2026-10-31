# KO-ONE original firmware mining — 2026-10-14

Direct static REA/Ghidra analysis of the original KO-ONE `v01.09.02.05` image corroborates the stock Hyper and independent X/Y commands and resolves additional profile, button, and startup-copy paths. No firmware execution, HID communication, flashing, or custom firmware installation occurred. The new host controls are described separately in [KO-ONE stock controls](koone-stock-controls-20261014.md).

## Original bytes and scope

The freshly downloaded [official HEX](https://panel.crdrako.com/Config/fwfiles/TD013/54H_mouse_Cpurad_App_v01.09.02.05.hex) is 424,147 bytes, SHA-256 `fd5bc42050cfc26d5e415fe208dd44560ed09ffe512a030f870a546459ae95d6`. It exactly matches the original image retained by [hyperdrako](https://gitlab.jaceee.dev/open/hyperdrako) at commit `8091fa635256c8516fc6af6ef4128e746844f0f0`. Third-party source and reports supplied investigation leads; conclusions below come from the original image and retained REA evidence.

All HEX checksums validate. Its 9,432 data records contain 150,723 populated bytes across `0x0e067000–0x0e08bcd4` (exclusive end), with 17 unpopulated bytes. Entry is `0x0e07363d`; the first vector word is `0x23018780`. The zero-filled 150,740-byte normalization has SHA-256 `b7196dca4c75aa9639e0f0b97f927ca47e6a86d20cfe216c1f5e0fe13a773c21`. Every populated byte matches the HEX; zero fill follows the inspected loader and matches the demo's embedded stock image. An earlier `0xff`-filled normalization is retained separately and is not the analysis input.

The image contains directly decodable Thumb code and readable Zephyr/thread/sensor strings. This establishes that this application image can be statically analyzed without decrypting it. It does not establish the format of every CompX firmware, bootloader authentication policy, cross-model compatibility, or acceptance of modified images.

## Analysis method and limitations

REA native admission does not accept this raw HEX/MCU format. A transparent ELF32 analysis container maps unchanged payload bytes at their original addresses and declares observed vector entries as analyst symbols. The container SHA-256 is `95c922d67d629bf86f148e72251aeb19d162174385d21a99898065a162448150`; it is not a flash image. The installed REA 6.4.0 / Ghidra 12.1.2 path was used directly.

Automatic generic `ARM:LE:32:v8` selection truncated the reset routine at `MSPLIM`/`PSPLIM`. Explicit `REA_GHIDRA_LANGUAGE_ID=ARM:LE:32:v8-m` recovers these instructions and the command handlers. Failed/limited earlier interpretations remain in the local evidence. Decompiler output still has boundary artifacts: the reset function continues into literal words after a non-returning startup call, and some startup routines end in bad-data warnings. Those tails are not treated as executable logic. Command switch cases are checked against decoded instructions and typed jump-table targets; generated C is not original source.

The startup chain reaches `0x0e07c1f8`, which copies:

| Flash source | RAM destination | Length |
|---|---|---:|
| `0x0e08967c` | `0x23003820` | `0x2648` |
| `0x0e086ab4` | `0x23000c58` | `0x2bc8` |

The copy implementation at `0x0e084ca4` is a byte-copy loop. A second analysis container adds precisely these two mappings using the same source-file bytes; SHA-256 `070fdaa3112552a3010eddffcc6997cc790d67899c5cf6499f15417f0fb7432e`. No runtime mutation, peripheral contents, or BSS state is invented. Mapping provenance and segment hashes are recorded in the artifact.

## Command routing and profile fields

Command thread `0x0e0701f8` uses frame base `0x23009ce4`: status at offset 0, target at 2, length at 3, group at 4, opcode at 5, payload at 6. It sets status `0xa0` before dispatch and converts unchanged status to `0xa1`; an unknown group receives `0xa3`. Group 0 calls `0x0e06fc50`, group 1 calls `0x0e06ee3c`, and groups 2/3/4 call separate handlers. The nonzero-target reply path copies `length + 6` bytes and calls a transport thunk; complete USB/radio ingress and timing are outside this pass.

Profile records use stride `0xd6`. Current profile is a zero-based byte at `0x230064f4`; requests use a one-based profile payload. The following addresses are for profile 1; add `(profile - 1) * 0xd6` for other records. This identifies storage structure, not authorization to expose alternate-profile writes.

| Setting | Group / SET / GET | Stored address | Direct observation |
|---|---|---|---|
| Hyper | `1 / 0x0b / 0x8b` | `0x23006547` | SET stores normalized Boolean; GET returns it with length 2 |
| Independent X/Y flag | `1 / 0x0d / 0x8d` | `0x23006548` | SET stores normalized Boolean; GET returns the same byte |
| Competition | `1 / 0x13 / 0x93` | `0x2300654b` | Separate Boolean; enable is rejected for internal sensor selector 2 |
| Panel debounce | `0 / 0x08 / 0x88` | `0x230064f7` | SET writes the byte and reloads active debounce state |
| SpeedClick pair | `0 / 0x1a / 0x9a` | `0x23006502`, `0x23006503` | Two normalized Boolean fields; GET length 3 |

The Hyper case starts at `0x0e06f43e`. It also consults polling/profile/competition state and calls the sensor function table's mode callback with 4 or 5 on selected paths. This corroborates the original panel's interdependence of Hyper and polling; it does not justify inventing a combined competition/Hyper setting. The host implementation follows the exact panel gate of at most 1000 Hz.

DPI table SET `1/0x01` decodes separate big-endian X/Y halfwords; GET `1/0x81` encodes both axes independently. The table update also refreshes sensor values when the requested profile is active. The examined image clamps the stored stage count to five, while its copy loop uses the supplied count. The sixth pair would write `0x23006543–0x23006546`, which are the adjacent polling, MotionSync, angle-snapping, and ripple fields. This is a concrete table boundary, not simply a UI preference. The host encoder is therefore limited to five stages; a read reporting more than five that passes the existing structural/nonzero decoder checks keeps raw telemetry and unrelated settings but hides and rejects DPI/table/stage writes. Normal tables retain their current count and selected stage.

## Button state and remaining capability gaps

`0x0e06a86c` loads six adjacent active-profile bytes `0x230064f7–0x230064fc` into `0x2300aa97–0x2300aa9c`. Panel debounce SET changes the first of those bytes, then calls this loader. The third-party button report calls this command “group 2”; the original thread dispatcher establishes that the wire group is **0**, matching Driverless's existing implementation.

The mapped RAM alone did not make all callback functions discoverable. A separate REA pass seeds only three candidate flash callbacks from the pinned report (`0x0e068d8c`, `0x0e068dd8`, `0x0e068fe4`), whose PUSH prologues match original bytes. REA records the seed SHA-256 in its analysis profile. Their decoded calls then recover RAM edge handler `0x23000e10` and timer handler `0x23000f3c` without seeding those RAM entries. The callback names are analyst annotations, not recovered symbols. This establishes the callback-to-handler paths, while full interrupt registration remains outside this pass.

The handlers index a 12-byte button state record at `0x2300a977 + button * 12`. Edge handling distinguishes level 0 and nonzero, dispatches a down/up event through `0x230016ac`, and checks an active lockout flag at record offset 10. Four direct getters establish separate time values:

| Getter | RAM byte | Observed use |
|---|---|---|
| `0x0e06a89c` | `0x2300aa97` | Delay before reporting a press; zero dispatches at the edge |
| `0x0e06a8b4` | `0x2300aa98` | Delay before reporting a release; zero dispatches at the edge |
| `0x0e06a8c0` | `0x2300aa99` | Lockout after reporting a press |
| `0x0e06a8cc` | `0x2300aa9a` | Lockout after reporting a release |

Timer helper `0x23000c60` selects per-button work objects. Its scheduler `0x0e07b788` calls `0x0e082c9c` first; the latter clears/checks pending bit 3 and reaches timeout removal `0x0e083094` → list unlink `0x0e07c258`. A nonzero requested delay then reaches timeout insertion `0x0e07c290`. These static paths support rescheduling of a pending timeout rather than leaving the old timeout untouched. Event timing at expiry boundaries, stock values loaded from persistent settings, and physical button behavior remain untested. The host exposes only the existing source-defined debounce control; the other three values are research findings, not newly writable settings.

SpeedClick SET additionally copies request bytes into globals `0x230083c8` and `0x230083c4`. When `0x2300836c == 3`, it calls `0x0e06996c` / `0x0e069aac` with button selectors 1 and 2. Those routines select callback pointers and invoke distinct setup/teardown helpers. This is a real stock path, but the complete switch-type meanings and supported hardware combinations remain unresolved.

Capability GET `0/0x95` copies from `0x23006798` and returns length 8. The official UI checks per-button values and disables SpeedClick when the relevant value equals 2. The full capability domain, initialization source, and variant mapping are not established here, so SpeedClick remains unexposed. Alternate-profile transactions, custom hyperdrako sensor/FPS/phase-lock/debounce commands, bootloader policy, and hardware timing also remain outside the proven host feature set.

Machine-readable source identities, REA evidence references, profile fields, mapping provenance, and limitations: [koone-firmware-mining-20261014.json](../../research/artifacts/koone-firmware-mining-20261014.json). Raw analysis and reproducibility scripts are retained under `.mouselab-local/firmware-mining-20261014/koone-native/` and `tools/`.
