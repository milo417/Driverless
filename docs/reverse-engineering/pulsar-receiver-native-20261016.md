# Pulsar receiver USB commands and persistent state — 2026-10-16

Native analysis of the verified `Pulsar-8K-Dongle-Merge-3710-5501-V2.07.bin` image now connects a USB HID request to a checked proprietary command packet, opcode dispatch, and persistent-record writers. It also identifies an association-like radio exchange and its state changes. These are static firmware observations; setting names and successful physical pairing are not established.

## Source and new initialized-data recovery

The [preceding decoding report](pulsar-firmware-decoding-20261015.md) records the complete historical archive/installer chain. This pass rechecked original container SHA-256 `a13cc21fa977b3d269bd8cb9ab28f4e8d6e539c95ac797ed118ad14e87852a48`, its selected payload, and the exact address-aware CRC removal. The result still equals the previous 191,428-byte decoded image, SHA-256 `2a5905c65a26f745bd0fafcc5f8a354c370165279ff95c13c6875bf06b635f47`. Earlier files were preserved.

REA/Ghidra 12.1.2 shows `0x0202659c` iterating three 16-byte scatter records at `0x020339f0..0x02033a20`. The first invokes byte transform `0x020265de` with source `0x02033b00`, destination `0x28002800`, and output length `0x4d0`. Its assembly specifies literal copies, zero runs, and backward copies. An independent bounded Python implementation consumes **653 bytes**, stops at exactly **1,232 output bytes**, and leaves three zero alignment bytes before the next source block at `0x02033d90`. This reconstructs startup data without executing firmware instructions.

The reconstructed initialized data has SHA-256 `08b5ae6b5f38b37ae15c2530cf1ec18c1a1c244899710e576654bf02cd9261d9`. A new analysis ELF maps only that proven initialized range in addition to the unchanged decoded flash. The other two scatter handlers were separately read in native code: `0x02033912` copies words and `0x02033922` writes zero words. Their destinations are recorded, but copied RAM code and BSS are deliberately absent from this ELF. Analyst symbols seed observed vector-table and scatter-handler pointers; they are not vendor symbols or processor identification.

## USB identity and report sizes

The initialized device descriptor at `0x28002c90` is `120100020000004010370155070201020301`: VID **0x3710**, PID **0x5501**, device version **0x0207**. The configuration has three HID interfaces and interrupt IN endpoints `0x81`, `0x82`, `0x83`. The alternate-speed configuration bytes are also retained. Function `0x0202f164` writes UTF-16 USB strings “Pulsar” and “Pulsar Link 8K Dongle”. These are shipped descriptor/initializer evidence, not a live enumeration.

| Interface | Report descriptor bytes | Selected report layout |
|---|---:|---|
| 0 | 87 | Unnumbered mouse input, 7 bytes |
| 1 | 239 | Report 8 input/output: 16 payload bytes plus report ID; report 6 feature: 7 payload bytes plus report ID; further input IDs 16, 2, 5, 3, 11 |
| 2 | 57 | Unnumbered keyboard input: 8 bytes; output: 1 byte |

The `usb-descriptors.json` artifact retains every report byte, item parse, bit total, configuration descriptor, and initialized address. Report sizes are derived from descriptor items, independently of native packet-length comparisons.

## Report 8 reaches a checked opcode dispatcher

The observed path is:

1. The shared USB control-handler body recognizes class request `9` (SET_REPORT), stages report/interface/length fields, and enables data reception for reports 6 or 8 on a non-keyboard interface. Native handler `0x02027cdc` subsequently requires **interface 1, report ID 8, first data byte 8, and total length 0x11** before calling `0x020266e0`.
2. `0x020266e0` copies all 17 bytes to `0x28002db5..0x28002dc5`, sets ready flag `0x28002db0`, and clears reply/forwarding flags.
3. Main loops call `0x0202af00`. It consumes that flag, requires report byte 0 equal to 8, and calls checksum checker `0x0202b790` over 17 bytes. The byte sum modulo 256 must equal **0x55**. After copying the packet to `0x28002dc6`, it switches on **byte 1**. Byte 5 supplies a length/count for several commands; data starts at byte 6; byte 16 is the checksum.
4. Replies use buffer `0x280035ba`, report ID 8, status at byte 2, result count at byte 5, and data at byte 6. `0x02026df8` creates byte 16 as `0x55 − sum(first 16 bytes)` modulo 256. Reply scheduling writes the endpoint-2 selection and FIFO registers, matching the descriptor's report-8 input path.

The provider groups the setup-handler's shared code into a noncontiguous function nominally named `FUN_02028968`, including `0x020273b4..0x02027553` and descriptor selection at `0x02027970..`. This report cites instruction ranges and the downstream contiguous functions instead of treating that nominal entry as the beginning of every branch.

## Commands with a native persistence chain

Offsets below refer to the 17-byte report, including its report ID. These are firmware state fields; user-facing names are unresolved.

| Opcode | Observed behavior | Persistence evidence |
|---|---|---|
| `0x14` | Requires byte 5 = 10; copies bytes 6–15 into `0x28003745..0x2800374e` | Calls `0x0202e5d0`: builds 12 bytes (ten state bytes, zero, checksum), calls block helper with address `0x77000`/length `0x1000`, then program helper for 12 bytes |
| `0x15` | Returns the same ten state bytes | Startup `0x0202d290` loads 12 bytes from `0x77000`, validates the same checksum, and installs defaults if invalid |
| `0x23` / `0x24` | Set/read byte at `0x28003895` | Setter calls `0x0202e588`, storing four bytes at `0x76000` |
| `0x25` / `0x26` | Set/read byte at `0x28003896` | Same four-byte record writer; startup `0x0202d594` reloads it, clamps the first byte above 7 to 6, and normalizes the second to a boolean |

The four-byte `0x76000` record contains the two fields followed by zero bytes; this writer adds no checksum. The `0x77000` record does use the 0x55 byte-sum check. Native lower helpers `0x02028e38`/`0x02028f00` perform block-oriented controller operations; `0x02029834`/`0x0202995c` perform data programming through the same `0x460200xx` register group. Actual persistence on hardware and the physical flash device are not tested.

## Association-like state and its remaining boundary

Report-8 opcode `0x05` (byte 5 = 2) sets state byte `0x280037b8` to 1, sets request flag `0x28002e60`, loads countdown `0x28002dfc` with 20000, and installs candidate/filter bytes. Opcode `0x06` returns the state and a derived countdown value. Separately, the USB report-6 path requires interface 1, ID 6, first byte 6, and total length 8. Subcommand `0xa0` enters a similar state transition; `0xa1` and `0xa3` set other mode flags.

Function `0x0202f288` constructs an exchange buffer containing identity/candidate bytes, drives a `0x4a100xxx` peripheral register group, and checks four returned bytes against the transmitted values. The matching branch sets state `0x280037b8` to **3**, sets `0x28003889` to 1, and invokes `0x0202e650`. That helper stores a checksum-bearing four-byte record at **0x7a000**, which startup `0x0202d4b0` reloads. The timeout exit sets state to **2**. `0x0202ec70` arms 20000 or 250 countdown units; the timer-like handler at `0x02028d94` decrements the counter and raises an expiration flag. The unit duration is unknown.

A separate conditional path `0x0202b628 → 0x0202e4d8` commits two changed nonzero peer-like bytes to **0x7b000**, reads them back, and validates the checksum. Startup restores that record. Together these observations support an **association/pairing interpretation**, but no RF specification, successful pairing, authenticated peer identity, or complete entry dispatch into every mode has been established. The static call to `0x0202f288` is not resolved by the provider's caller inventory, so its role is grounded in its body and shared state rather than a claimed complete main-mode call graph.

One additional limit: the report descriptor advertises eight total bytes for feature report 6, while the GET_REPORT-6 branch constructs up to nine and then clamps to the requested length. No runtime behavior or host compatibility conclusion is drawn from this static discrepancy.

## Evidence and limits

Machine artifact: [pulsar-receiver-native-20261016.json](../../research/artifacts/pulsar-receiver-native-20261016.json). Local scripts, descriptor binaries, initialized data, native dossiers, selected assembly, wrapper provenance, and the second session's REA evidence bundle reside in `.mouselab-local/firmware-mining-round4-20261016/pulsar/` with hashes in the artifact. Both owned REA sessions closed successfully and their PTYs exited.

No firmware/vendor execution, HID traffic, flashing, pairing, or production changes occurred. This work identifies native command and persistence behavior; it does not enable a Driverless capability or supply a verified user-facing settings map. Nordic/CH32 payload decoding remains outside this result.
