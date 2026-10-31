# Attack Shark R6 firmware mining — 2026-10-14

Static REA analysis of the retained original R6 840 mouse firmware establishes stock Tracking Mode, MotionSync, LOD 0.7 mm encoding, six DPI stages, per-axis software DPI scaling, and deferred profile persistence. No vendor program or target firmware was executed; no HID, device, flashing, or network mutation occurred. This does not establish physical device acceptance or measured sensor behavior.

## Exact source association

The retained `5a89c91e9b13-env-models.json` explicitly selects `ModelEN=R6`, `FWFolder=R6`, `DeviceFWFile_00=XMG_R6_8K_Mouse_840_APP_3950_v0.00.03.01_20250905.hex`, wired `373E:0021`, 8K receiver `373E:0022`, and bootloader `373E:B021/B022`. It lists new protocol, six stages, maximum DPI 42,000, DPIXY enabled, Tracking Mode enabled, Hyper Mode disabled, and LOD `0.7;1;2`.

This association does not depend on a directory name: bundle `f1111db9ce77-index-57749736.js` maps the original `Config/fwfiles/R6/...hex` key; asset bundle `e59a9749e2aa-index-e086c818.js` names the exact `...20250905-718dafb2.hex` asset; original firmware contains `ATTACK SHARK` and `R6 Mouse` at `0x2fc54/0x31810` and again `0x47390/0x4739d`. REA finds a reference to `R6 Mouse` from the initialization routine containing `0x317a4`.

Historical acquisition entries in `gaming-brands/web-finish.log` record the model table at `https://www.xvalleyinno.top/AttackShark/Config/env-models.json`, and the exact hashed HEX asset at that site's `/AttackShark/static/hex/` path. The `https://www.attackshark.cn/WebDriven/static/hex/` entry says `reused-sha256`; its `bytes=5` field is not a second complete download. No current availability was checked. Exact retained paths, SHA-256 hashes, offsets, and excerpts are in the artifact and `.mouselab-local/firmware-mining-round2-20261014/attackshark/association-evidence.json`.

## Original and analysis inputs

| Input | Identity / address facts |
|---|---|
| Original HEX | SHA-256 `718dafb28d3ee4558759546461abdd8346e8782483aac9d9d1fe1b4f9be828f7` |
| Decoded bytes | 136,028 bytes; SHA-256 `a0755929b939366a69cd21cca041588f69707d49b54a0a9e68282df8b263fdfd` |
| Runtime range | `0x27000–0x4835c`, exclusive end; SP `0x2000d290`; reset vector `0x274a5` |
| HEX validation | Every checksum/record length valid, EOF present, no holes or overlapping data records |
| Primary ELF wrapper | SHA-256 `bfe985ad0de3c23e75342e127f1c8b9d68fd92f245cddc168905a59415808ff1` |
| Seeded ELF wrapper | SHA-256 `3733025d0d8a6e92a675cf7f21b41a2d0fbd3bebcbc71010018b907e52a6b0d1` |

REA's native admission uses transparent ELF32 analysis containers: every decoded source byte is unchanged at file offset `0x1000`, mapped at the observed runtime base. These are analysis artifacts, not vendor images or flashing inputs. Primary wrapper symbols are 32 observed vector entries. The second wrapper additionally names the observed odd callback pointer `0x41f19` and nine bounds-derived low-opcode TBH targets so Ghidra can analyze initially undefined blocks. The ten extra symbols are analyst seeds, not recovered source symbols. RAM/peripherals are not fabricated or mapped. The seeded blocks retain inherited `r4=payload`; their synthetic function signatures are not source declarations.

Direct REA BinarySession used Ghidra 12.1.2, `ARM:LE:32:Cortex`, and default auto-analysis. The Cortex-M vector style, decoded Thumb instructions, VFP instructions, and floating-point value flow support this analysis choice; the filename's `840`/`3950` labels alone do not prove physical silicon identities. Full REA evidence, assembly, readable pseudocode, byte slices, hashes, failed unseeded callback lookup, wrapper provenance, and helper scripts are retained locally. All three native sessions closed successfully.

## Connected stock controls

Reset analysis reaches main `0x36104`, which repeatedly calls dispatcher `0x3cfc8`, queue executor `0x42b18`, and persistence routine `0x3bf10`. Dispatcher frame base is `0x200061e4`, group byte 4, opcode byte 5, payload byte 6. Group 1 calls settings handler `0x3d0c4`. It starts with status `0xa0`, finishes unchanged status as `0xa1`, and uses `0xa2/0xa3` for observed rejection/default paths.

The retained stock SDK `7daea1570be1-index-1e70e4b0.js` names these methods and emits group 1 with profile at byte 6 and value at byte 7 for this model's new protocol. Its `setReport/getReport` use feature report ID zero. This is static stock source evidence; the firmware receive path and live exchange have not been completed.

| Stock control | Setter/getter | Native profile byte | Connected apply path |
|---|---|---|---|
| Tracking Mode | `0x13/0x93` | `0x20004527+(profile-1)*0xfd` | Selects sensor mode 5; staged 111-row register program |
| MotionSync | `0x09/0x89` | `0x20004522+(profile-1)*0xfd` | `0x42230 → callback 0x42290 → writer 0x43e00` |
| DPIXY | `0x0d/0x8d` | `0x20004529+(profile-1)*0xfd` | Stored Boolean plus profile persistence; further axis behavior not assigned from this setter alone |
| LOD | `0x08/0x88` | `0x20004523+(profile-1)*0xfd` | `0x41d24`, bank `0x18`, register `0x7a` |
| Ripple Control | `0x0a/0x8a` | `0x20004525+(profile-1)*0xfd` | Calls `0x42614` for active profile; not traced further here |

Nonzero profile is checked in these settings blocks; a complete upstream profile range validation is unresolved.

### Tracking Mode is a sensor program, with rate-dependent ordinary modes

Stock `setTrackingMode/getTrackingMode` use `0x13/0x93`, and the captured UI calls `setTrackingMode(e.profileSelectValue,a)`. Native setter `0x3d916` normalizes the value to a Boolean in the profile byte. Enabling it on the active profile selects mode 5 through `0x41e58(5,0)` and writes `8` to peripheral address `0x4000150c`. Active ordinary-mode branches select mode 4 for encoded polling field at least `0x20`, or mode 2 below it, and write `4` to that peripheral. The peripheral's timing unit is not assigned here.

Mode setter `0x41e58` stores selector `0x20003260` and queues callback `0x41f18`. The eight-slot queue lives at `0x20005a27`; enqueue `0x42a54` bounds the slot search at eight. Executor `0x42b18` invokes the selected callback and removes it on return 1, subject to observed queue/gating flags.

Callback `0x41f18` applies mode 5 from **111 three-byte rows** at `0x2000349d`, one row per callback step when gate `0x200040da` permits it. Every recovered row is type zero and calls register writer `0x43e00`. It begins `48=3f,49=00,4a=3f,4b=00,47=01,7f=07,40=41`. On completion it reapplies the current DPI through `0x423c0(...,1)`, sets state `0x2000325e=3`, clears the row index, and returns 1. Mode 4 separately uses 90-row tables, choosing them using both sensor-axis values against 7,000.

The table is backed by an observed startup record at `0x47b88`: compressed source `0x47c7c`, destination `0x20003200`, output length `0x11f8`, decoder `0x2755c`. A strict bounded static Python translation consumes 1,758 source bytes ending at `0x4835a` and produces 4,600 initialized bytes, SHA-256 `af6b35876110fa095c0123048fffb0309243eb7ed142d96771c902308b22db39`. This derived data contains the exact tables used by the callback. All 111 decoded register/value rows independently match the first 111 argument pairs constructed for writer calls in direct mode-5 routine `0x28314`; the direct routine contains 122 writer calls total. This constant/move extraction is a structural consistency check, without emulating callee clobbers. The output is reconstructed initialization data, not a live RAM capture; no target code was executed.

### MotionSync reaches a specific register bit

Setter `0x09` calls `0x42230(value,0)` for the active profile and queues callback `0x42290`. The callback selects `7f=0d`, writes `48=fc` for off or `48=fd` for on, then restores `7f=00`. Writer `0x43e00` emits two-byte `(register|0x80),value` transfers via `0x43e54`, subject to its readiness flag. Here the stock method name ties the Boolean to **MotionSync**, rather than relying on family resemblance. Physical timing and live sensor application remain unmeasured.

### Six stages, software DPI scaling, and LOD 0.7

The low setter dispatch is Thumb `TBH` at `0x3d0de`, guarded by opcode `<9`, with nine halfwords at `0x3d0e2`. Raw halfwords determine `target=0x3d0e2+2*entry`; seeded REA block analysis recovers:

| Opcode | Block | Observed behavior |
|---|---|---|
| `0x01` | `0x3d272` | Stores stage count capped at six; each stage has big-endian X/Y uint16 values copied into four-byte native records |
| `0x02` | `0x3d452` | Selects a stage, obtains its X/Y values, and applies them through `0x423c0` |
| `0x03` | `0x3d552` | Sets current X/Y directly, clamping each stored value to 30,000 |
| `0x04` | `0x3d6c4` | Angle Snap Boolean; exact stock method uses opcode 4 |
| `0x08` | `0x3d74a` | Accepts masked LOD values 1, 2, 7 |

The count cap does **not** bound the stage copy loop: the loop compares against inbound count, not the stored capped byte. This pass makes no malformed requests and does not infer a complete validation boundary from that cap. Likewise the active-stage setter checks a six-stage limit; lower-bound validation should not be assumed from the decompiler expression alone.

The 30,000 direct-current-DPI clamp does not establish a 30,000 overall maximum. The stage path passes requested X/Y to `0x41b98`: each axis above 30,000 programs a 30,000 sensor value while storing floating-point scale `requested/30000`. Motion parser `0x422e0` obtains signed X/Y samples and calls transform `0x4198c`; that transform scales each axis independently, retains fractional residuals, and bounds signed output magnitude. Thus a 42,000 stage is consistent with a 1.4 software scale. This is native value-flow evidence, not a measured DPI result; selecting and directly setting current DPI take materially different code paths.

For LOD, stock `setLOD` encodes `0.7` as `0x87`. Native `0x3d74a` masks the high bit, accepts 7, and stores the original byte. Direct apply `0x41d24` maps `0x87 → bank18/register7a=00`; plain 1 maps to `85`, and plain 2 to `8f`. The queued LOD callback was not separately seeded in this pass, so these are stored encoding plus direct apply observations.

## Profile persistence and limits

Settings paths call `0x3f438(8)`, setting dirty bit 0 in `0x20003218` and counter `0x2000321a=300`. Main-loop flush `0x3bf10`, once its gates and counter permit, stores length `0x2ff`, computes checksum over `0x2fd` bytes, and calls erase/write helpers with flash `0xec000` and profile buffer `0x20004428`, length `0x2ff`. Other branches handle a `0x2e` block at `0xeb000` and `0x857` bytes at `0x8c000`. Counter units, power-loss behavior, successful live flash writes, exact bootloader authentication, complete inbound framing, and hardware compatibility remain open.

No addresses or model identities were copied from Chilkey. No production implementation, tests, patch image, or device-support claim was added. Machine-readable results and integrity manifest: `research/artifacts/attackshark-firmware-mining-20261014.json`.
