# MCHOSE A5 V3 Pro native firmware — 2026-10-14

Direct REA/Ghidra analysis of the original A5 V3 Pro V0004 image establishes a six-stage DPI path, independent axis handling, sensor register writes, software scaling above 26,000 DPI, and the settings-storage call. These are static native findings for this exact image; USB command mapping and physical behavior remain unverified.

## Original source and valid address mapping

The retained `A5V3Pro_Mouse_Main_V0004_s5s9r5k1t6pu37v6.bin` is 276,692 bytes, SHA-256 `0fbaccbbfbdeb9f8b36425aca2b334264302b594e411c4ae72c8648b9c3ec987`. The original URL is [MCHOSE's firmware CDN](https://cdn.mchose.com.cn/configCenter/static/binaries/A5V3Pro_Mouse_Main_V0004_s5s9r5k1t6pu37v6.bin). The retained decoded model configuration associates this URL with **MCHOSE A5 V3 Pro**, `Mouse_Version: 4`. Historical and fresh retrieval evidence is recorded in the machine artifact.

The image starts with MCUboot-format magic `3db8f396`, header size `0x800`, and image length `0x430ac`. At file offset `0x800`, its initial stack pointer is `0x200101b8`, reset vector `0x2d395`. A derived ELF preserves **every original byte** at ELF file offset `0x1000`, maps the original image at runtime `0x10000`, and supplies Thumb/Cortex-M33 analysis metadata. The wrapper is an analyst artifact, not a vendor executable format or recovered source symbols.

This mapping has native confirmation: `0x2d5d0` writes `0x10800` to VTOR (`0xe000ed08`) and performs synchronization barriers; `0x2d394` is the corresponding reset procedure. An earlier `0x21000` mapping trial was rejected because the reset vector mapped into unrelated code. Its evidence remains retained separately and is excluded from substantive findings. REA used Ghidra 12.1.2 with `ARM:LE:32:v8-m`. RAM/peripherals were not synthesized, and code/data boundaries require inspection; the reset decompilation includes a bad fall-through interpretation after startup, so the assembly and VTOR write establish mapping.

## DPI chain and bounds

| Procedure | Native evidence |
|---|---|
| `0x2469c` | Cycles the active index at `0x2000070b`, wrapping against count at `0x2000070c`; invalid counts fall back to six. Calls apply, settings save, and the stage-color update. The log string explicitly identifies DPI switching. |
| `0x406b2 → 0x24be0` | Normalizes stage data, applies both axes, then initializes software scaling on successful sensor application. |
| `0x24b6c` | Enforces count 1–6 and active index below count. The selected primary DPI must be 50–42,000 inclusive, otherwise it becomes 1,600. Axis separation is controlled by `0x2000070d`; with separation off, `0x24a80` copies all six primary values into the secondary table. An invalid independent secondary value falls back to the primary value. |
| `0x24aec → 0x401b6` | Clamps each axis to 26,000 before sensor programming. Values below 50 fail the sensor apply path; valid sensor values encode as integer `(DPI − 50) / 50`. This division quantizes values that are not multiples of 50. |
| `0x24aec → 0x40192 → 0x23184` | Writes bank selector `0x7f=0`, primary low/high bytes to `0x48/0x49`, secondary low/high bytes to `0x4a/0x4b`, then `0x47=1`. The register helper sends the address with bit 7 set and the value through the low-level transfer path. |
| `0x2490c` | Stores each requested-DPI/26,000 ratio and enables that axis's software scaling only above 26,000; otherwise its ratio is 1/1. |
| `0x24974`, called by `0x24eac` | Applies those ratios to signed motion deltas using integer accumulators and retained remainders. `0x24eac` reads the motion sample, calls the scaler, and accumulates the resulting deltas. This proves a native software path for higher requested DPI; it is not merely an unused ratio field. |

The table bases are `0x2000122e` (primary) and `0x20001222` (secondary), with six 16-bit entries each. Active current values are `0x2000070e` and `0x20000710`. This establishes firmware semantics, not a physical measurement of effective CPI, precision, latency, or maximum useful resolution.

## Settings storage and internal HAL boundary

The cycle path calls `0x1f2a4`. When gate `0x20005a03` is nonzero, it obtains context `0x20002c68` through `0x23e68` and calls `0x4427a(context, 0x1000, 0x20000708, 0x20)`: key `0x1000`, 32 bytes. Native analysis of `0x4427a → 0x43d56 → 0x43b1c` shows record metadata, alignment, append-offset updates, and a device write callback. The caller does not inspect the write result. This proves a gated storage request; the indirect backend's concrete flash region and successful retention on hardware remain unresolved. The full six-pair DPI table is outside this particular 32-byte block, so this call is not evidence that cycling rewrites the complete table.

The large internal dispatcher `0x27ed8` uses module and operation arguments plus a pointer/length descriptor. Its sensor module 6 routes stage reads/writes, current-axis application and motion processing. The stage setter checks index below six and values 50–42,000, updating the secondary stage too when axis separation is off. These **internal HAL operation numbers are not USB command IDs**. Some computed-call decompilation has unreliable inferred arguments; direct callee assembly and smaller procedures support the findings above. No wire format is inferred from HAL numbering.

## Reproduction and limits

Machine artifact: [mchose-firmware-mining-20261014.json](../../research/artifacts/mchose-firmware-mining-20261014.json). It records source/config provenance, the byte-preserving wrapper, each REA evidence ID and file hash, and rejected analysis attempts. Native dossiers are retained under `.mouselab-local/firmware-mining-round2-20261014/mchose/rea-base10000/`.

No firmware/vendor executable was run, no physical HID traffic or flashing occurred, and no production feature was enabled from this research. The recovered chain is specific to A5 V3 Pro V0004; it does not establish behavior for every MCHOSE model or revision.
