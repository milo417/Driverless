# SteelSeries Prime Mini firmware mining — 2026-10-14

This pass recovered the native command dispatcher, polling selector validation, CPI preset storage and sensor writes, debounce filter/configuration distinction, and flash save/integrity path from the **wired Prime Mini 1.0.11** firmware. These are static findings for this exact payload. No firmware or vendor executable ran, no USB/HID traffic was sent, and no production code or tests changed. Hardware acceptance remains unverified.

Machine-readable findings, command table and all REA evidence identifiers: [`steelseries-firmware-mining-20261014.json`](../../research/artifacts/steelseries-firmware-mining-20261014.json). Local raw dossiers and unchanged-payload analysis containers are under `.mouselab-local/firmware-mining-round2-20261014/steelseries/`.

## Identity and provenance

- Original: `.mouselab-local/pipelines/brand-round2-20260908/steelseries/unpacked/apps/engine/firmware/272111693/firmware-prime-mini-1.0.11.bin`.
- Size: **41,984 bytes**. SHA-256: `e3f1a3e698cbfebc9854391c01ec945d496d2564cda299722279237dcff1eb2b`.
- Adjacent `version.json`: `firmware_version=1.0.11`, `device_name=prime_mini`. Image contains `1.0.11 +b30061bc`.
- Existing official installer record: [`steelseries-round2.json`](../../research/artifacts/steelseries-round2.json), [SteelSeries GG 118 installer](https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe). The locally rehashed installer matches its recorded SHA-256 `a7c2865262a8f3237212d5edf2e4a7152127a82b56488805580ed6f759c97e53`. Existing archive extraction log connects its Engine firmware tree. This pass did not fetch the network again.
- Vendor Prime Mini descriptor identifies VID:PID `1038:184d`, bootloader PID `184e`. These are host resource observations, not enumeration from hardware.

The inventory's identical GG 119 extraction is a duplicate of this payload, not a second independently analyzed firmware version. GG 121 freshness is not claimed.

## Architecture, mapping and analytic seeds

The image is ARM little-endian Cortex-M Thumb. **File offset 0 maps to runtime `0x3800`**:

1. Initial stack pointer is `0x20000bd0`; reset pointer `0x3c59` maps to file `0x458`. There, REA recovers MSP initialization, RAM copying and clearing, then calls main `0x4fa8`.
2. Default interrupt pointer `0x3cfd` maps to file `0x4fc`, an infinite loop. The other vectors likewise reach coherent handlers under this mapping.
3. Main calls `0x7ac0(0,0x3800)`. Its body writes SCB VTOR `0xe000ed08`. This independently corroborates the mapping.
4. Startup copies `0x90` bytes from runtime `0x837c` to `0x20000010`, and clears `0x200000a0` through `0x200009cc` exclusive.

No exact MCU or specific Cortex-M revision is established. REA native `BinarySession`/`executeFunctionAnalysisEvidence` used Ghidra 12.1.2 and explicit generic `ARM:LE:32:Cortex`. GNU objdump supplied an independent address/disassembly cross-check.

REA opens transparent ELF analysis containers because this payload is headerless. All original bytes are preserved at ELF file offset `0x1000`, with no code patches or synthetic RAM/peripheral mappings:

| Container | SHA-256 | Status |
|---|---|---|
| `prime-mini-analysis.elf` | `8ab0fc0a3b6fded2db1eac13ef646d97b0f402497e6abccb1732dbb97c25500d` | Rejected base-zero trial; never used for conclusions |
| `prime-mini-base3800.elf` | `4999a7701202d1faa49dfefe7020e26fa6784797cdf1cc21f17aa3056ec42c49` | Correct base; vector symbols only |
| `prime-mini-seeded.elf` | `234fce8148b3ebbe55cdabfeff54783ef92d07bbfd01dbfe35ee6ed748a4da97` | Correct base; observed callback pointers seeded as symbols |

The initial provider pass did not create some indirect handlers. Those requests returned explicit “No procedure exists” errors. A new container adds analyst function symbols only at Thumb pointers independently read from the command table `0x817c`, USB callback registration literals, and continuation literal `0x5a90`. Successful second-pass dossiers are in `seeded-functions/` and `remaining-functions/`. Symbols named `analyst_observed_pointer_*` are analytic seeds, not original source symbols. The wrapper builder and provenance JSON record them. One duplicate evidence filename caused the extraction helper's intentional `EEXIST` safeguard to close its session; later requests used a fresh directory. Every owned session closed.

Host `prime_mini.scm` and rivalcfg `prime_mini.py` supplied command/name/unit leads. The dispatcher, handler bounds, RAM addresses and sensor/flash paths below were independently recovered from firmware code.

## Dispatcher and useful command families

`0x6040` consumes the queued command and searches **20 records of 12 bytes** at `0x817c`. It masks `input[0] & 0x7f`. A set high bit selects the read callback at record+4; a clear high bit selects write at record+8. A read response starts with the command including its high bit. A write response initializes `[command,0]`; even an ignored invalid value can receive this generic success-shaped response.

Normal responses are 64 bytes sent through endpoint 4. A separate control-transfer path uses RAM `0x20000374` and capacity `0x202`, returning before that endpoint send. The callback at `0x5b30` queues received payload for callback argument 3 via `0x6018`; the native USB mode state selects the response path. Report ID insertion/padding at the host boundary needs device confirmation.

| Setting | Write/read opcodes | Read/write entries | Firmware behavior |
|---|---|---|---|
| Polling | `2b` / `ab` | `5bec` / `5c00` | Selector 1..4 only; read returns one byte |
| Single CPI preset | `2c` / `ac` | `5cc8` / `5efc` | Index 0..4; two stored value bytes; read adds enabled flag |
| CPI presets | `2d` / `ad` | `5cfc` / `5ebc` | Count 1..5, active<count, five 16-bit values |
| Active CPI index | `2e` / `ae` | `5d6c` / `5e94` | New active index must be below preset count |
| Debounce config pairs | `29` / `a9` | `5c1c` / `5c40` | Six interleaved byte pairs; config staging only in setter |
| Button mappings | `2a` / `aa` | `5c64` / `5c98` | 30 bytes plus 10 bytes, totaling eight five-byte records |
| Save | `11` | `5bc8` / `5e64` | Save all three profile records |
| Version | `90` read | `5f84` | Table command `10` plus read bit; 6 bytes normally or 64 with selector 1 |

The complete 20-row table is in the JSON. `ad` is obtained by the dispatcher read bit; it is not a separate table entry.

## Polling and CPI sensor chain

Polling selector lives at `0x2000015b`. `0x5c00` stores only 1..4 and ignores other values while returning handler success. Main `0x54e8` computes `1 << (selector-1)`, with fallback 8 for invalid stored values, both on entry and when its countdown expires. That gives 1,2,4,8 scan intervals. The host descriptor maps selectors to 1000,500,250,125 Hz. Timer setup `0x610c` divides system clock by 1000; actual bus cadence was not measured.

For CPI, `0x5ebc` stores active index at `0x20000166`, count at `0x20000167`, and copies exactly ten bytes from command offset 3 into `0x2000015c`. It requires count 1..5 and active<count. It does **not** enforce the advertised per-value bounds in this handler. Read `ad` returns `[ad,count,active,<five LE16 units>]` at the start of a normal response. Host resources define 50 DPI per unit and advertise 1..`0x168` units; this is not a measured sensor calibration.

Both the batch setter and active-index setter call `0x3e6c`. The single-preset setter calls it only when modifying the active preset. Behind sensor-ready flag `0x200000c8`, it selects the stored unsigned 16-bit value and performs:

```text
sensor_write(0x0d, value > 99 ? 4 : 0)
sensor_write(0x0f, high_byte(value))
sensor_write(0x0e, low_byte(value))
```

This establishes the firmware chain from command data through selected preset to sensor registers. It does not establish the exact sensor model or justify out-of-range writes.

## Debounce: staged settings versus active filtering

`29` takes six interleaved pairs in command bytes 1..12 and deinterleaves them into arrays `0x20000181..186` and `0x20000187..18c`; `a9` reverses this. No per-byte range check appears in the setter. Crucially, **the setter does not reinitialize the live filter states**.

Startup `0x4b58` passes those six pairs into `0x6a12`, which creates four-byte states at `0x20000216 + 4*i`: press threshold, release threshold, stable state, mismatch counter. `0x4abc` samples six GPIOs, converts active-low input to a pressed boolean, runs `0x6a1e`, and assembles the resulting button mask. The filter chooses the press threshold while stable state is 0, otherwise the release threshold. It counts consecutive disagreement, resets on agreement, and toggles stable state only when **counter > threshold**. The counter is a byte; the maximum-value edge case needs hardware validation.

There are overrides that prevent interpreting `29` as a general live debounce control:

- Startup first forces the first two configured press thresholds to 6. After initialization it calls `0x4b44`, overriding the first two **live** threshold pairs to `0/20`.
- Main can call `0x4b30`, changing those first two live pairs to `10/20`. After 50 elapsed tick-counter units it can restore `0/20` through `0x4b44`.
- The command setter only modifies the stored arrays. The observed path does not call either initializer.

These are sample-count thresholds. Exact milliseconds, hardware switch behavior, and persistence/restart effects of a new configuration remain unverified. A driver should not claim unrestricted live debounce support from this evidence.

## Save, integrity and sensor startup

`11` invokes `0x4070` with profile indices 0,1,2. `0x3f84` derives flash addresses `(index+0x78)*0x200`, giving `0xf000`, `0xf200`, `0xf400`; it erases, computes/stores a CRC, writes 128 words, and checks each word by reading it back. The CRC at `0x3f50` uses initial `0xffffffff`, reflected polynomial `0xedb88320`, and final complement. The three CRC-covered lengths are `0x65`, `0x37`, `0x20`. Startup `0x40a4` checks version tags and CRC and restores defaults on failure. These flash records lie beyond supplied image runtime end `0xdc00`, so their live contents were not observed.

Sensor startup is also present. `0x6d20` writes reset `3a=5a`, reads registers 2..6, writes the `13` setup sequence, transfers a block through register `62`, compares register `2a` against block byte 1, checks `26=be` and `25=ef`, then polls `3d` for `c0` up to 55 times. The transfer object at `0x7fe0` contains callback pointers to chip-select/transfer/delay routines; `0x6bfe` sets the address high bit on writes. A separate eight-byte exchange at `0x6e24` uses status register `6e`, data register `6f`, and 32 rounds using tables `0x826c`/`0x8274`. `0x3ed4` records success in sensor-ready and applies CPI. The exact model, exchange purpose and delay units remain open.

## Verification boundary

The JSON links 75 successful REA dossiers to exact wrapper hashes and provider/profile identities. Independent byte parsing verified the command table, original SHA, wrapper payload equality, vector destinations and VTOR mapping. Static discoveries are sufficient to design narrowly scoped protocol fixtures and further capture plans. They do not establish hardware acceptance, measured timing, cross-model compatibility, or permission to enable new writes. No changes to production device support were made.
