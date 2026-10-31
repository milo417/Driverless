# ROCCAT Kone EMP: original firmware contract, 2026-10-21

The retained original Kone EMP 1.17 firmware contradicts two assumptions in the earlier libratbag-derived adapter: its Feature collection is top-level **usage page `000b`, usage `0000`**, and **Feature 5 has three payload bytes and a four-byte numbered reply**. These are original descriptor and instruction facts. The admission and readback correction is implemented and synthetically tested. This report does not claim physical WebHID validation.

The earlier [2026-09-09 report](roccat-kone-emp-20260909.md) is a historical account of the secondary-source implementation. Its vendor-page assumption, Feature 5 capacity and `[5,3,profile]` reply must not be reused as original evidence. The machine-readable [original contract artifact](../../research/artifacts/roccat-kone-emp-native-controls-20261021.json) preserves the full descriptor walk, original hashes, branch destinations and byte-range hashes.

## Retained originals and address mapping

| Original | Size | SHA-256 |
| --- | ---: | --- |
| `data/KONE_EMP/firmware/KONE_EMP_V1.17.bin` | 57,008 | `530a001ba2d3a78626473b5b06da4dd0cacd3db07ecfa1188d0e090871791a9e` |
| `data/KONE_EMP/firmware/firmware_upgrade.ini` | 50 | `51237620542b3e53611f1a7ef6e92f4995eca705b9ef13173a3e217badcaa1f4` |

The official [Swarm 1 download endpoint](https://acpv.prod.turtlebeach.com/swarm1/download/driver/2/4023) supplied module **1.0624**, fetched on **2026-09-11**, for PID `2E24`. The retained archive `kone-emp_159-1.0624-1.0624-5089-v1.7z` is **3,191,071 bytes**, SHA-256 `3ab41601eb65fb6fa1f044700ff47f447c2891975799d8159ad87c549d061e2d`; its bytes were independently rehashed successfully. Only this stable public endpoint is published; temporary storage authorization parameters remain local.

Both are retained under `.mouselab-local/strengthen-goal-20261021/roccat-native/original/`, extracted from the local original vendor package. The INI explicitly contains `name=KONE_EMP`, `version=117`, `auto_reset_version=103`.

The raw image loads at **`0x2000`**, not zero. Its initial SP is `0x10001398` and reset vector `0x22b1`. At file offset `0x2b0`, VA `0x22b0` contains the reset `ldr/blx/ldr/bx` sequence; VA `0x22b8` through `0x22c2` contain the default self-loop handlers matching the remaining vectors. Original pointers at file `0xee8/0xeec/0xf00/0xf08` reference VA `0x9514/0x9526/0x93be/0x94d2`. All instruction addresses below are **VA = file offset + `0x2000`**.

## Exact USB and HID descriptors

The 18-byte USB device descriptor at file `0x7514` identifies **VID `1e7d`, PID `2e24`**. Its `bcdDevice=0x0100` does not identify firmware 1.17. The configuration at file `0x7526` has two interfaces:

| Interface | Class/subclass/protocol | Endpoint | HID report descriptor |
| --- | --- | --- | --- |
| 0 | `03/01/02` | IN `81`, 64 bytes, interval 1 | file `0x73be`, 273 bytes (`0x111`) |
| 1 | `03/00/01` | IN `82`, 64 bytes, interval 1 | file `0x74d2`, 63 bytes (`0x3f`) |

Interface 0 report-descriptor SHA-256 is `20c956fcaa6f85ab5cc4a1691702acf263060ee5d278d2babc930b19574e05e8`. Interface 1 SHA-256 is `2567684c327111d44b14c1d189e70ca75dbabd6e4c08d10a8bd678e12e48fd6c`.

The full raw interface-0 tree contains these collections. Report sizes exclude the numbered ID.

| Path | Usage page / usage | Type and aggregate payload bits |
| --- | --- | --- |
| `0` → `0.0` | `0001/0002` → `0001/0001` | Input ID 1: 56 bits |
| `1` | `000c/0001` | Input ID 2: 16 bits |
| `2` | `0001/0080` | Input ID 32: 8 bits |
| `3` | `000a/0000` | Input ID 3: 32 bits |
| `4` | **`000b/0000`** | Features only; no children, Input or Output |

Feature root `4` starts at file `0x7454` with bytes `05 0b 09 00 a1 01`. Its complete Feature payload map is:

| ID | Bytes | ID | Bytes | ID | Bytes |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 2 | 5 | **3** | 6 | 40 |
| 7 | 70 | 8 | **1025** | 9 | 5 |
| 10 | 29 | 12 | 3 | 13 | **1025** |
| 14 | 2 | 15 | 5 | 16 | 15 |
| 17 | 2 | 18 | 7 | 26 | **1025** |
| 27 | **1025** | 28 | 2 | | |

Interface 1 is the separate keyboard root `0001/0006`, unnumbered Input 8 bytes and Output 1 byte. None of the Feature IDs above appears in another raw collection.

The native USB dispatcher independently connects these bytes to enumeration: VA `0x2c94–0x2cde` selects report-descriptor pointers and their stored lengths by interface. This is stronger than finding an isolated descriptor-like byte pattern.

## Original GET and SET paths

USB class dispatch at VA `0x2fda–0x303c` handles GET_REPORT; Feature type 3 reaches `0x22cc`, then `0x377e` with the requested ID. SET_REPORT uses the receive buffer selection at `0x303e–0x305c`; its completed data reaches `0x22f0`, then `0x3896`. Byte offsets in this section include the report ID.

| Report | Original construction or consumption | Instruction anchors |
| --- | --- | --- |
| GET 4 | `[4, status, 0]`, status read from RAM `0x10001fb4` | `0x37d0–0x37dc` |
| SET 4 | Native byte 1 low nibble selects read profile; byte 2 stores request type; byte 1 upper nibble is stored separately | `0x38ca–0x38e4` |
| GET 5 | **`[5,4,current-profile-byte,opaque-byte]`** | `0x37de–0x37ec` |
| SET 5 | Consumes bytes 2 and 3, changes active profile state and applies it; outside the current controls scope | `0x38e6–0x3904` |
| GET 6 | Copies a complete 41-byte numbered bank indexed by read profile, then regenerates checksum | `0x37ee–0x380a` |
| SET 6 | Uses native byte 2 as bank index, copies all 41 bytes, recomputes checksum and applies the bank if active | `0x3906–0x3922`, `0x3182–0x31ce` |
| GET 9 | **`[9,6,0x75,dynamic-byte,6,1]`** | `0x383a–0x384e`, `0x388c` |

GET 5 uses RAM `0x10000214+0x14` for the active-profile byte and `+0x16` for its final byte. GET 6 uses the separate read-profile field `+0x15`; therefore the Feature 4 bank selector is not itself an active-profile change. For selector type `0x80`, SET 4 stores these fields, takes the `type > 0x17` path and finishes with ready status 1 at `0x3b24–0x3b28`. It does not need an invented alternate report length.

The final GET 5 byte is retained as opaque. The dynamic GET 9 byte comes from RAM `0x10001fb9`; this review does not establish its meaning. The narrow 1.17 gate requires the source-derived fixed GET 9 bytes while retaining and comparing the entire six-byte identity packet across snapshots and writes. The value `0x75` is decimal 117 and agrees with the original INI. No default may be invented for either opaque byte.

The checksum is a 16-bit additive sum of native bytes `0..38`, stored little-endian at `39/40`. The generic helper at `0x31d0–0x321e` sums `length-2` bytes. The 41-byte store routine at `0x3182–0x31ce` separately demonstrates the same checksum and offsets. This proves how the device produces the checksum; the observed SET path **recomputes** it rather than proving that firmware rejects an incoming bad checksum.

## DPI and preservation limits

The complete settings bank is preserved through native GET/SET, including unknown bytes and disabled slots. Activation at `0x7206–0x7226` copies native bytes `3..38` to the working image and copies working offset `0x0e` (native 17) into the active-stage field.

The enabled mask is native byte 6, working offset 3. Stage cycling at `0x4a16–0x4ada` tests `1 << stage` with stage indices 0–4 and skips disabled entries. This is original support for the five-bit mask and stage indexing.

The five bytes at native `7..11` are used by the sensor path: `0x8bb6–0x8bfe` selects working offsets `4..8`; `0x918a–0x9190` also indexes that first array by active stage and passes the result to sensor register `0x0f`. The second five-byte array at native `12..16` is stored and returned in the same complete bank. Secondary libratbag calls these arrays X and Y, but this firmware review has **not** established independent Y hardware behavior, a coupling policy, or the physical DPI units/range. Keeping a stored Y byte is distinct from proving its physical effect.

Native byte 18 is split into low nibble and bit 4 at `0x7250–0x7260`. The low-nibble scheduling path at `0x322c–0x326c` selects intervals 8, 4, 2 or 1 for codes 0, 1, 2 or the remaining branch. Bit 4 has separate state; its meaning is not established here. A conservative adapter may reject configurations carrying that unknown flag. It must not silently clear or overwrite it.

## Browser qualification and admission boundary

The raw `000b/0000` root is not broadly forbidden merely because its usage page is below `ff00`. Pinned Chromium [IsAlwaysProtected](https://github.com/chromium/chromium/blob/44a2fbaa05ff6ee65e502e566be4cb7224e92fe5/services/device/public/cpp/hid/hid_report_utils.cc#L36-L67) treats Keyboard and selected Generic Desktop usages as protected and returns false for this page. The [WebHID blocklist algorithm](https://wicg.github.io/webhid/#hid-blocklist) and pinned [Chromium static blocklist](https://github.com/chromium/chromium/blob/44a2fbaa05ff6ee65e502e566be4cb7224e92fe5/services/device/public/cpp/hid/hid_blocklist.cc#L38-L111) provide no matching blanket ROCCAT exclusion in the reviewed sources.

[Browser filtering](https://github.com/chromium/chromium/blob/44a2fbaa05ff6ee65e502e566be4cb7224e92fe5/content/browser/hid/hid_service.cc#L250-L409) can remove protected reports and empty siblings; Windows [synthesizes descriptions from preparsed data](https://github.com/chromium/chromium/blob/44a2fbaa05ff6ee65e502e566be4cb7224e92fe5/services/device/hid/hid_service_win.cc#L353-L384). Thus live admission should check the exact surviving top-level Feature root, its unique relevant IDs and **aggregate bits**, rather than require every raw mouse/system sibling or identical item segmentation. A complete Feature-map check must permit the proven 1025-byte reports. Relevant duplicate Feature IDs anywhere else must reject admission. This is a scoped original contract, not permission to accept arbitrary non-vendor collections.

This browser qualification is source review, not evidence that a particular OS exposes, opens or transfers to a physical EMP. The local supporting policy report and pinned source hashes are under `.mouselab-local/strengthen-goal-20261021/roccat-native/webhid-admission.md` and `webhid/qualification.json`.

## Reproduction and evidence level

Run the local `firmware/verify-source.py` with the bundled Python runtime (Capstone installed), as recorded in the JSON artifact. It verifies the original firmware hash, address mapping, six descriptor pointers, USB VID/PID, all configuration entries, balanced complete HID descriptors, Feature capacities and GET/SET branch destinations. **17 checks pass**, with **25 instruction spans** saved as annotated assembly and exact byte-range hashes. Branch-table bytes are explicitly marked as data. The script only reads bytes and disassembles selected ARM Thumb instructions.

No hardware, firmware, original DLL or vendor application was executed. No profile switching, macros, firmware writes, new DPI table, Y-only control or polling-bit-4 capability is established by this work. The implementation in `roccat-candidates.ts`, `roccat-codec.ts` and `roccat-session.ts` now uses this original contract. It rejects the historical three-byte Feature 5 reply and guessed vendor-page roots. A snapshot performs GET 9 → GET 5 → Feature 4 read-bank selector and ready polling → GET 6 → GET 5 → GET 9, repeated twice. All 41 settings bytes, all 4 profile bytes and all 6 identity bytes are compared before and after a settings write. The entire valid firmware identity is pinned for the owned session.

The independent fixture imports no production codec and is checked against the retained original descriptor evidence. `node --test tests/hid-roccat.test.mjs tests/hid-roccat-native-contract.test.mjs` passes **59/59 tests**. Cases include each required Feature capacity, 1025-byte reports and alternative item segmentation, old/unknown firmware and legacy replies, opaque profile changes, dynamic identity changes, complete preservation, unknown polling bit 4 rejection, stale queued edits and cancellation/late-open/ownership behavior. Targeted ESLint reports zero errors or warnings; `npx tsc --noEmit --incremental false` passes. Shared registry, coverage and harness integration is tracked separately.

The final publication boundary also has four regressions for cancellation after the last identity transfer: connect, read, confirmed write and no-op. Before the fix all four returned success after cancellation; a microtask trace additionally recorded `disconnect` before `statechange`. Final state projection now rechecks the owned connection before publication or no-op return. The raw failing and corrected traces remain in the local proof directory.
