# MCHOSE A5 V3 Pro native command path — 2026-10-15

This continues the [V0004 native firmware analysis](mchose-firmware-mining-20261014.md), connecting native command callbacks to the six-stage DPI/sensor/storage path. It recovers a `0x4d` frame family with 16-bit commands. These are findings for this exact A5 V3 Pro main image; they do not establish physical HID report IDs, a complete auxiliary-controller bridge, or compatibility with the older inverted Feature12 `SET57/GET67` M HUB protocol.

## Same original, explicit analysis seeds

Original image: 276,692 bytes, SHA-256 `0fbaccbbfbdeb9f8b36425aca2b334264302b594e411c4ae72c8648b9c3ec987`, with official URL/model/config association and independent fresh-byte comparison in the preceding artifact. Runtime base `0x10000`, vector table `0x10800`, reset `0x2d395` remain supported by original bytes and native VTOR code.

A byte-preserving ELF adds analyst labels only for the original callback-pointer table at `0x4d798..0x4d900`: 45 rows of `(LE32 command, Thumb callback)`, including one null callback for `0x0600`. A second wrapper additionally seeds `0x42d97` and `0x42da9`, callback pointers visibly registered by native initializer `0x2b75c`. Both wrappers retain the complete original image unchanged at file offset `0x1000`. REA/Ghidra uses `ARM:LE:32:v8-m` and Cortex-M33 attributes. These labels are analyst inputs, not recovered vendor symbols. Initial missing-function queries are retained separately, not treated as code evidence.

## Frame construction and callback registration

Native `0x41f26` and `0x41f8c` build frames with marker `0x4d`, bytes 1 and 2 set to one, payload length at byte 3, LE16 command at bytes 4–5, caller-provided fields at 6–7, and payload at byte 8. The checksum byte follows the payload and is XOR of frame bytes from byte 2 through the final payload byte. `0x41f26` permits at most 25 payload bytes and returns `payloadLength + 9`; `0x41f8c` permits at most 48 payload bytes, zero-pads, and returns 64. Their selector is `0x42004`.

Initializer `0x2b75c` registers `0x42d96` via `0x4118a → internal HAL module 1/op 2`, and `0x42da8` via `0x411fe → module 2/op 2`. Those module labels alone do not establish an external USB feature-report number. Both registered callbacks reach shared parser/dispatcher code at `0x29e6c`. The parser reads the marker, LE16 command and payload length, and dispatches through exactly 45 table rows (`0x29f04..0x29f40`, `0x2a02a..0x2a02e`). Incoming checksum verification is conditional on byte 2 bit 0; it is not mandatory for every accepted frame. The compact route requires a complete `payloadLength + 9` buffer and at most 25 payload bytes before copying. The route selected by `0x42d96` instead clamps its payload copy to 54 bytes, with checksum-position bounds checked after the copy when the checksum flag is set. It must not be described as having the same pre-copy length validation as the compact route. Physical buffer allocation and outer transport checks remain outside this result.

The dispatcher passes at most 48 payload bytes to ordinary handlers, or at most 54 for `0x09f0`, then sends a response only if the handler returns zero and supplies a nonzero response length. Native assembly confirms the table lookup and indirect call. Ghidra merges shared tail blocks into noncontiguous callback bodies and folds the known route selector in pseudocode; a query for `0x29e6c` therefore reports containing entry `0x42d96`. The artifact records requested and resolved addresses separately.

## Concrete DPI command path

The original table maps command **`0x0103` to `0x2b0b8`**, the complete axis-table setter. Its native payload interpretation is:

| Payload offset | Observed use |
|---|---|
| 0 | Not used to select a profile by this handler; it reads the currently stored active profile through `0x42a4e`. |
| 1 | Axis selector, validated as 0 or 1. |
| 2 | Axis separation flag; zero joins the axes, any nonzero value follows the separate-axis path. |
| 3 | Enabled stage count, validated 1–6. |
| 4 | Active stage, validated below the supplied count. |
| 5–16 | Up to six LE16 DPI values; each enabled entry must be 50–42,000 inclusive. |

The handler requires at least 17 payload bytes. It loads the active profile's arrays, changes the selected axis, updates count/index/separation, and copies the selected axis to the other axis when separation is off. It then calls the normalizer and `0x40c90 → internal sensor HAL module 6/op 1`, which reaches the sensor application and software scaling established in the preceding report. It requests profile-table storage through `0x29cf8` and returns a one-byte status through the frame builder; zero requires both the sensor-apply path and profile-store path to report success. A later general-save call is made but its return is not included in this command's combined status.

The handler does not impose a 50-DPI multiple check: the sensor encoding still quantizes via `(min(DPI,26000) − 50) / 50`, and values above 26,000 use the independently recovered motion-scaling path. This describes the firmware's accepted integer range, not a recommendation to broaden host UI bounds.

The original table also maps **`0x0104` to `0x2aee0`**. Its payload contains a stage at offset 1, axis at 2, and LE16 DPI at 3. It requires an enabled stage below six, axis 0/1 and DPI 50–42,000. When the requested stage differs from the active stage and the value changes, this routine shifts intervening stage entries before inserting the supplied value; then it changes the active stage and applies/persists the result. Consequently it cannot be assumed to be a simple isolated stored-slot edit. In joined-axis mode it shifts both tables; in separated mode it shifts the selected axis table. These paths were inspected statically, not exercised on a mouse.

## Full DPI table storage, distinct from the 32-byte settings record

`0x29cf8` serializes each axis into 15 bytes: separation, enabled count, active index, then six LE16 DPI values (`0x41e0c`). Profile-specific logical storage IDs come from `0x41ec2/0x41ed4`; `0x24074` adds `0x1001` before calling the underlying record writer.

| Profile | Primary record key | Secondary record key |
|---:|---:|---:|
| 0 | `0x101e` | `0x101f` |
| 1 | `0x1022` | `0x1023` |
| 2 | `0x1025` | `0x1026` |

Both 15-byte records are attempted. The wrapper treats an underlying zero result or an exact returned byte count as success; negative errors propagate and other positive lengths become an error. This resolves where the complete DPI arrays are submitted for storage, beyond the earlier 32-byte current-settings key `0x1000`. The physical flash backend and retention across power loss remain unverified.

## Evidence and scope

Machine record: [mchose-native-command-path-20261015.json](../../research/artifacts/mchose-native-command-path-20261015.json). REA dossiers, original callback bytes, wrapper provenance and checks are retained under `.mouselab-local/firmware-mining-round3-20261015/mchose-wire/`.

No production feature, device eligibility, codec or test was changed. No physical HID traffic, firmware/vendor execution or flashing occurred. Recovered decompiler signatures sometimes omit register/stack arguments; packet fields, payload bounds and storage constants were checked against original assembly. The old M HUB adapter is not reclassified as supporting this native frame family.
