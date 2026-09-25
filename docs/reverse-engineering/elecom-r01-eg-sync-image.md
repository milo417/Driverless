# ELECOM R01: EG Tool 1.6.3 offline synchronization images

## Status

This module parses an application-level synchronization image. It has no HID report framing, transport, registry registration, device discovery or device writes. It does not identify a commercial mouse from its image length. No hardware test was performed.

The implementation is `research/protocols/elecom-r01-eg-sync-image.ts`. The evidence and handoff directory is `output/reviews/brand-parallel-20260912/pro/elecom-r01/`.

Source: `EG_Tool_V163.exe`, SHA256 `3b847d26d9c6b738c7fb65d9b0d232abd6e06667592c6bf2fc09850c83c31eba`; statically extracted `elecomui.exe`, SHA256 `914f540614e2904d5f65053ca173dbaab0a52f86d3246be0bd1b95b62dd26150`. No vendor application, script, installer or library was executed.

## Independently verified internal modules

The following `Lenny.Module.<module>.Protocol.SyncPacket::Parse` methods each establish the same outer layout. Their profile interiors, transport and model identities remain separate and unqualified.

| Internal module | Method token | RVA |
| :--- | :--- | :--- |
| RG66 | 06000706 | 00032e64 |
| MG638 | 06000809 | 0003b8c8 |
| MG638A | 0600091e | 000470e8 |
| MG622AB | 06000a3e | 00052450 |
| MG622A | 06000b4c | 0005a9d4 |
| MG646A | 06000c5a | 00062f90 |
| MG647A | 06000d68 | 0006b54c |
| MG647AB | 06000eb1 | 00077ce4 |
| MG646AB | 06000ffa | 00084334 |

Exact 238-byte method bodies, file offsets, hashes and per-module IL file hashes are in `research/tests/fixtures/elecom-r01-eg-sync-source.json`. The selected IL files are retained under the handoff directory's `static/eg-tool/selected-il/`.

## Image layout

| Image offsets | Meaning established by the source |
| :--- | :--- |
| 0 | Read and discarded by the vendor parser; preserve as `unknown0`. |
| 1 | Stored as `CurrentProfileIndex`; preserve the raw byte. Index base and admissible enumeration remain unknown. |
| 2 | Read into `Stealth`, then the UI code overwrites that property with 1. Preserve the original as `stealthRaw`. |
| 3 through 144 | First opaque 142-byte profile. |
| 145 through 286 | Second opaque 142-byte profile. |
| 287 onward | Uninterpreted trailing bytes; preserved without assuming padding or a checksum. |

The CIL calls `ReadByte` at IL offsets 0001, 0009 and 0015. It loads 142 at IL_0072 before `ReadBytes` and uses a two-iteration loop ending at IL_00ea. The minimum complete prefix is therefore `3 + 2 * 142 = 287` bytes. The native application's `ReadBytes` call can accept a short read; this implementation rejects every truncated prefix before returning any parsed state.

The 65,536-byte maximum is a local allocation policy. It is not a device maximum. All byte-valued header fields are preserved without invented semantic enums. The module selector accepts only the nine exact internal names. It rejects Mouse Assistant, keyboard names and retail-model guesses such as VM500.

The image does not include a report ID or a proven response-status envelope. A valid byte length alone does not authenticate a response or establish successful device communication.

## API boundary

`parseEgToolSyncImage(module, bytes)` copies the input and returns the raw header, two independently copied opaque profiles, and trailing bytes. Buffer inputs and subviews do not alias the result. `serializeEgToolSyncImage(image)` validates byte values and block lengths and produces an offline byte image without issuing a device operation.

`parseEgToolSyncObservation(module, observation)` additionally accepts caller-defined `ok`, `error` and `disconnected` tags. It refuses reported errors or disconnections even when bytes are also supplied. These tags are host-side guards. No vendor error-code layout has been inferred or implemented. There is no cached-state fallback and no connection lifecycle.

## Unfinished device semantics

Retail mapping for VM500, VM600PE, VM510, VM610, VM501, VM501L, VM800 and VM800L remains unestablished. They are frozen official-page leads only. No VID/PID/interface/usage-page admission rule is implemented. No onboard DPI, polling-rate, button or lighting editing is exposed.

The earlier MG638 `Profile::GetRawPacket` inspection establishes separate fields for wired/wireless report rate, performance options, button matrix and lighting. The widths of all variable arrays and their physical identities were not closed. A separately observed MG638 default initializer allocates 131 bytes, while SyncPacket reads 142-byte blocks. No padding or equivalence assumption has been made.

Complete GET transport, acknowledgement/error framing, independent write readback, save/persistence and hardware behavior remain unverified. Do not register this parser as a supported device driver. Mouse Assistant's Windows and macOS packages have independent unresolved component semantics and receive no codec here.

## Verification

`node --test research/tests/hid-elecom-r01-eg-sync.test.mjs` passed 24 tests: 9 source-anchored regressions and 15 synthetic robustness tests. Source-anchored tests validate actual CIL bytes and independently derived image boundaries using synthetic image contents. They are not hardware captures.

The isolated TypeScript check passed with strict mode, unchecked-index checks and exact optional-property checks. Exact commands, timestamps, input hashes, stdout, stderr and exit codes are in `VALIDATION.json` and `logs/{tests,types}.log`. Passing unchanged tests were not rerun.

All three explicit rejected operations remain closed and are described in `BLOCKED_ACTIONS.json`. No retry or substitute execution was used for their constituent steps.
