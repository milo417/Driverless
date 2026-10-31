# SteelSeries GG 118: Rival 3 hardware configuration

The exact wired Rival 3 `1038:1824`, firmware `0.81`, now has an independently implemented experimental WebHID adapter. It reads the actual active DPI, all five preset entries and polling rate; edits a selected or active DPI entry, switches the active stage, or changes polling rate; preserves the other observed settings; and checks fresh hardware replies before publishing success. This is source and synthetic-test verification, with no physical mouse test.

Aerox 3 remains research-only. Its vendor collection and polling query are now identified, but its complete DPI query and preservation path have not been established. Neither model requires a native bridge because of a protected collection in the inspected firmware: the configuration collection is vendor-defined `FFC0:0001`. This does not establish compatibility across operating systems, all firmware versions or other PIDs.

## Official acquisition and static extraction

On 2026-09-08, the [official GG download page](https://steelseries.com/gg/download) linked `https://steelseries.com/gg/downloads/gg/latest/windows`. The redirect delivered [SteelSeriesGG118.0.0Setup.exe](https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe): 430,429,552 bytes, SHA-256 `a7c2865262a8f3237212d5edf2e4a7152127a82b56488805580ed6f759c97e53`.

`7z` statically unpacked `apps/engine/`. The actual native resources inspected include `SteelSeriesEngine.exe`, `SSEdevice.dll`, device specifications, and the bundled mouse firmware. `SSEdevice.dll` imports `HidP_GetCaps`, `HidD_GetInputReport`, `ReadFile` and `WriteFile`; these are evidence of the native HID transport, not browser support by themselves.

The `.edevice` resources are OpenPGP-encrypted device declarations, not USB report descriptors. A reviewed static extraction helper from [steelpatcher](https://github.com/hurryman2212/steelpatcher/tree/34fc95ab746f555e575ee3d1e3f0398e7a71e373), `ggpatcher/descriptor.py`, MIT license, recovered the embedded descriptor password from the native Go function and decrypted 106 mouse resources. Only the Python extraction functions ran. No patching, firmware flashing, vendor execution, or real HID operation occurred. The local Python cryptography installation required changing the CFB import namespace in memory; cipher semantics stayed the same. The password was not written to tracked files.

The helper verifies armor CRC24, the OpenPGP prefix check and MDC SHA-1. Independent validation then compared the official resource's 84 CPI mappings against the runtime array, located the raw HID report descriptors in vendor firmware, and disassembled the actual GET/SET command branches. The declarations are retained under the ignored local evidence directory; tracked files contain derived protocol facts and independently written code.

All source/native/resource hashes and local evidence paths are recorded in [the artifact](../../research/artifacts/steelseries-round2.json).

## A dangerous official declaration error

Rival 3's official `get_polling_rate` declaration specifies outgoing `04 00`. Firmware proves that `04` is the polling **setter**, including when its third byte is zero. It must never be used as a query. The runtime uses the real query `14 00`.

File offsets in `firmware-rival-3-0x51.bin`, SHA-256 `1e99964eea4b933a1e6673b9e9f9f25e44106785244f8560ac605574b5052883`:

| Evidence | File offset | Meaning |
|---|---:|---|
| `04` dispatch | `0x0f38` | Routes to polling setter |
| `04` handler | `0x1070` | Reads request byte 2 and modifies polling RAM; no query response |
| `14` dispatch | `0x0eaa` | Routes to actual polling query |
| `14` handler | `0x1168` | Reads current polling RAM and maps it to reply enum |
| `1B` dispatch / handler | `0x0e62` / `0x1230` | Constructs the complete DPI-table reply |
| `0B` handler | `0x1108` | Replaces count, active index and five DPI codes |
| Response path | `0x0e8c` | Sends 32 bytes from the zero-initialized reply buffer |
| Firmware query | `0x12e2` | Returns minor `0x51`, with remaining bytes zero |

The local disassembly log adds `0x5000` to file offsets for readable addresses. That display base is not an assertion of the MCU's memory map. All offsets above refer directly to file bytes.

## Exact browser collection and packets

The raw USB HID descriptor at Rival 3 firmware file offset `0x4f40` declares one top-level application collection `FFC0:0001`, unnumbered input 32 bytes, output 32 bytes and feature 514 bytes. The adapter requires exactly this single collection and report shape, without nested collections. The separate `FF00:0001` synchronization interface and ordinary mouse/keyboard collections are rejected.

WebHID `sendReport(0, payload)` transmits a 32-byte payload. WebHID input events contain 32 data bytes without the native API's artificial leading report-ID byte. All requests are zero-padded. The runtime accepts only the precise payload lengths, known values, expected selectors and zero padding established in the firmware.

| Operation | Output payload prefix | Hardware input payload prefix |
|---|---|---|
| Firmware GET | `10 00` | `51 00`, remaining bytes zero |
| Full DPI GET | `1B 00` | `1B 00 count activeOneBased code1 code2 code3 code4 code5` |
| Per-slot GET | `13 00 slotZeroBased` | `code dcpi countMinusOne activeZeroBased` |
| Full DPI SET | `0B 00 count activeOneBased code1 code2 code3 code4 code5` | No setting echo relied upon |
| Polling GET | `14 00` | `level`, remaining bytes zero |
| Polling SET | `04 00 level` | No setting echo relied upon |
| Save request | `09 00` | No durable-flash acknowledgement established |

Polling levels are `1 → 1000`, `2 → 500`, `3 → 250`, `4 → 125 Hz`. DPI uses 84 discrete TrueMove Core encodings for 200–8500 CPI in 100-CPI steps; a linear byte-to-DPI formula would be wrong. Each read also checks the five per-slot DCPI values, including disabled slots, and rejects nonzero or unsupported encodings. It does not guess a DPI from a hidden multiplier.

The older alternate Rival 3 PID `184C`, bootloader `1825`, other firmware replies, Aerox models, Rival 310 and all unknown identities are outside the runtime allowlist. The official resource states Rival 3 recovery mode can reuse the ordinary PID; a matching PID alone is therefore insufficient. Recovery silence or incomplete settings queries fail closed.

## Session safety and verification

Each operation uses a per-device owner and serialized queue. Reads need explicit experimental-read confirmation; writes need explicit confirmation. Timeout, unplug, unexpected input, malformed data, cancellation or descriptor change invalidate the session and prevent queued follow-up writes. Late `open()` completion retains ownership until cleanup closes the handle.

A displayed state is based on two matching complete hardware snapshots. A write captures that displayed snapshot at invocation, before it enters the queue, then obtains two fresh complete snapshots. Any changed slot, active index, count, DCPI or polling value rejects the write and terminates this session; reconnect and read settings before editing again. A no-op performs no settings mutation or save request.

A real write changes only the selected DPI table byte, active-stage byte, or polling enum. It then reads hardware twice to check the live result before requesting a flash save. After a delay it reads hardware twice again and publishes only if the settings match the expected preserved state. The save request has no independently established durable-flash status: post-save RAM readback is not a power-cycle persistence test.

The 2026-09-09 active-stage addition follows Fable 5.1's [READY-1 instructions](../audit/fable-source-instructions-20260909/native-components.md). Decrypted `rival-3.scm` lines 240–272 declare `level_active` as one-based in the complete `0B` SET / `1B` GET table. Firmware offsets `0x1108–0x1152` and `0x1230` independently establish the conversion to internal zero-based RAM and back. The encoder changes only table byte 3, retains all five stored codes including disabled slots, and reuses the same save transaction. No-op stage selection performs no SET or save. Count changes remain outside this addition.

Input responses are unnumbered and some queries have no command echo. Serialized requests, isolated descriptor selection, exact validation and rejection of unsolicited input reduce ambiguity; they are not cryptographic device attestation. No default or last-written setting is exposed as hardware truth.

The audited firmware's `0B` handler ends at file offset `0x1152` with a branch to `0x0DCC`; `09` ends at `0x11B2` with the same destination. `0x0DCC` restores the stack and `0x0DCE` returns, without passing through the reply path at `0x0E8C–0x0EA4`. These handlers therefore do not emit the setting/save echoes hypothesized during code review. This establishes only those handlers' behavior, not an absence of all asynchronous firmware input.

## Aerox 3 and public-source cross-check

Aerox 3 `1038:1836` firmware `firmware-aerox_3-v1.0.22.bin`, SHA-256 `e7497935a528db2e4df740e57fb74e760e8ccfe272965d145aaaf288f689a7b1`, has a raw descriptor at file offset `0x4820`: `FFC0:1`, report 0, input/output 64 bytes and feature 514 bytes. Its official resource declares polling GET `AB`, polling SET `2B level`, DPI SET `2D count activeZeroBased fiveCodes`, and save `11`. The full DPI read path and firmware handler validation remain unresolved, so no Aerox runtime was added.

[libratbag](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/driver-steelseries.c) has a protocol-2 `92` query that decodes two DPI slots and a protocol-3 `16` query that only decodes the active slot. Its polling value remains initialized to a default in that backend. [rivalcfg](https://github.com/flozz/rivalcfg/blob/f16c521e36635e447372336561c085eeb854b2b8/rivalcfg/devices/rival3.py) corroborates Rival 3 interface 3, identity and SET encodings, but is not independent DPI/polling readback evidence.

The local OpenMouse pin was treated as a lead only. Its SteelSeries settings came from defaults or session write caches. No OpenMouse implementation code was copied; the official firmware evidence supersedes the inference that these mice have no hardware settings query.

## Own review and checks

- `node --test tests/hid-steelseries.test.mjs`: 17 tests passed on 2026-09-09, including active-stage input validation, full-table preservation, stale and queued snapshots, contradictory live slot replies, and post-save failure. The original session/transport and retryable-close checks remain covered.
- `npm run check:types`: passed.
- A separate artifact-generation check verified all 84 runtime DPI codes against the decrypted official resource and compared both firmware descriptors byte-for-byte.
- No physical device was opened, written or flashed. No vendor program ran. No shared registry, catalog or metadata files were edited in this subtask.

## Subsequent runtime hardening

The [legacy Rival 3 follow-up](steelseries-rival3-firmware-refresh-20261021.md) brackets every complete settings read with fresh full firmware replies and captures table axis values once before validation and queueing. Its integrated 85-case suite passes. The Aerox research-only statements above describe the original historical study; later Aerox runtime admission and firmware refresh are documented separately.
