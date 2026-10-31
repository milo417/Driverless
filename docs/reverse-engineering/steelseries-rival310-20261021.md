# SteelSeries Rival 310: bounded native reads, 2026-10-21

This candidate implements a read-only session for the ordinary wired Rival 310, USB `1038:1720`, on its exact vendor interface and reported revision **1.36**. It admits only six normal GET opcodes, with a one-based selector for the two stored CPI slots. It reports source-qualified nominal DPI and polling settings without implementing settings changes, save, macros, arbitrary memory reads or firmware operations. No physical device was used.

The retained original GG118 firmware package calls itself `1.36.0.0`; the device's native getter returns only `24 01`, meaning revision 1.36. The session cannot authenticate the firmware image hash or distinguish builds that report the same two-byte revision. Neither the package suffixes nor the retained file hash are represented as bytes read from hardware.

## Original qualification

The decisive sources are the retained GG118 Rival 310 descriptor, its actual MCU firmware, package manifest and original host SQL migration. Their hashes and native byte ranges are recorded in [the evidence artifact](../../research/artifacts/steelseries-rival310-20261021.json). A local static verifier checks these facts without running vendor code:

```text
python3 .mouselab-local/strengthen-goal-20261021/rival310-native/verify_original.py
```

The 24,576-byte image SHA-256 is `f4f73e1807700e4071c388501e8923fb8e4303d632fceebc21056f8c8bf4a4ca`. Its runtime base is `08002000`, reset vector `080069bd`, and reset code at `080069bc` copies initialized data from ROM `08006e00` to RAM `2000012c..200002cc`. This matters because the USB descriptors are referenced through their relocated RAM addresses, rather than directly through their file locations.

| Original object | File offset | Relocated RAM reference | Fact |
|---|---|---|---|
| USB configuration | `4e04`, 84 bytes | `20000130`, getter `08002aac` | Three interfaces; vendor input endpoint `81`, 64 bytes |
| USB device descriptor | `4e5c`, 18 bytes | `20000188`, getter `08002cc4` | VID `1038`, PID `1720`, bcdDevice `0124` |
| Vendor report descriptor | `4f78`, 37 bytes | `200002a4`, report table at `08006b40` | Collection `ffc0/1`, unnumbered input/output 64 bytes and Feature **262** bytes |

The original SCM agrees on `10381720`, usage `ffc0/1`, HIDIO 65 and HIDFEATURE 263. Those host sizes include the report-ID placeholder; WebHID payload sizes are 64 and 262. A 514-, 263- or 642-byte Feature layout is rejected. The matcher excludes bootloader `1721`, Sensei 310 `1722`, Howl/PUBG editions and all adjacent IDs. It also rejects extra collections, children, numbered reports, duplicate reports and altered field sizes/counts. Product-name strings do not confer admission.

## Normal request and response contract

`0800446c` loads an opcode, tests its high bit and searches 12-byte table records using `opcode & 7f`. The original GET table at `08006c54` has 16 records; only the following verified normal GETs are exposed. Each transmitted body is exactly 64 bytes, with selector byte one equal to zero. No generic opcode or address API is exported.

| GET | Request prefix, excluding report ID | Native handler | Normal 64-byte response prefix |
|---|---|---|---|
| Revision | `90 00` | `08002c48` | `24 01`; 62 zero bytes |
| Stored CPI summary | `92 00` | `0800351a` | `01 active raw1 00 raw2 00 rgb0[3] rgb1[3]`; zeros after byte 11 |
| One stored CPI byte | `d3 00 stage` | `08002b70` | One raw byte; stage is **1 or 2 at request byte 2** |
| Polling selector | `d4 00` | `08002b4c` | One raw selector byte |
| Active stage | `d6 00` | `08002b38` | Native RAM index plus one: 1 or 2 |
| Device mode | `fd 00` | `08002b00` | One raw mode byte |

The dispatcher passes `request + 1` to handlers. Thus D3's native `arg[1]` is request byte 2; it must not inherit Prime's different slot request layout. The summary's first byte is the literal **one**, not the current polling selector. Its last six used bytes come from time-dependent RGB calculations. They are retained in the raw snapshot but excluded from stored-settings stability comparison.

The normal response path `08004398` zeroes a 64-byte buffer, invokes the getter and submits all 64 bytes on endpoint `81`. It does **not** echo the opcode or selector, and has no transaction nonce. The session therefore permits one outstanding request, checks exact response shape/padding, cross-checks summary slots against D3 and active stage against D6, and reads two complete rounds before publishing. Each round starts and ends with the native revision check. Polling selector and mode must also agree across the two rounds. The session does not treat serialized reads as authenticated physical provenance or proof against an adversarial replay of structurally valid bytes.

Unsolicited/duplicate input, wrong report ID/length/padding, identity changes, unknown revision, timeout, cancellation and unplug terminate the session. Late input is never reused after timeout. A valid but inconsistent settings observation fails without publication and may be retried with a fresh explicit read after settings settle. Open ownership, late-open cleanup and publication checks follow the project's existing lifecycle pattern; protocol byte conclusions come from this model's original image.

## What the candidate exposes

Standard runtime state reports `read-only`, `hardwareVerified:false`, native revision 1.36 and the observed active stage. The original GG118 host model bindings and shared CPI widget now close the nominal unit mapping: **raw 0..119 → 100 + 100×raw DPI**, exactly 100..12000 in steps of 100; polling selectors **1/2/3/4 → nominal 1000/500/250/125 Hz**. The independent host/native chain, exact module byte offsets, source hashes and limits are retained in [the 310 unit proof](steelseries-310-units-20261021.md) and [its artifact](../../research/artifacts/steelseries-310-units-20261021.json). This describes intended nominal configuration, not measured physical displacement accuracy or USB packet frequency.

Telemetry publishes linked `dpiX/dpiY` when the observed active slot is convertible. It publishes the two-row `dpiStages` only when both slots are known; a valid active slot remains available even when its peer is unknown. Raw CPI 120..255 is never extrapolated, and unknown polling selectors 0/5..255 never acquire the original UI's default 1000 Hz. Unknown entries retain their complete raw snapshot and receive limitation issues; an unknown polling selector does not hide known DPI, or vice versa. No `dpi`, `dpiStageControls`, `dpiTable`, `pollingRate` or `activeDpiStage` editing capability object is published. Required setters still reject without I/O.

`getRawSnapshot()` returns a cloned **last validated snapshot**, including original response frames; it neither performs new I/O nor independently establishes DPI support. Inconsistent reads clear the retained snapshot; terminal sessions reject access to it. Native mode values remain uninterpreted raw bytes.

The initial native-only review had just two original default pairs, raw 7↔800 and raw 15↔1600, which alone were insufficient to infer a full domain. The later unit proof statically connects each model's own configuration entry to the original base model's scale 100, raw min/max 0/119, offset 100 and the actual CPI binding arithmetic. Both independent native images copy stored bytes unchanged to sensor register `0f`. The polling proof also closes the SysTick /1000 and countdown/reload path; no default or timing measurement is inferred.

All reads retain their independent summary/slot/active checks, both full rounds and revision bookends. The proven native `aa55f0` asynchronous CPI notification does not add a nonce or broaden input handling: it still terminates this strict session as unexpected input. Native SET54, SET56 and SAVE59 remain research only; no write or arbitrary-memory GET A0 is admitted.

## Independent verification and limits

The test device imports no production codec. It assembles literal requests/replies from the original handlers, preserves zero echo, puts D3's stage at request byte 2, varies dynamic RGB between rounds and returns offset DataViews. Tests cover strict identity/layout gates, native revision limits, full independent reads, raw-byte preservation, no write paths, changing settings, malformed/duplicate responses, queued requests, firmware changes, timeout/late responses, cancellation, selected-device unplug, open ownership and cancellation during publication.

Targeted codec/session tests: **36 passed, zero failures/skips** for this model; **72/72** across Rival/Sensei. The added checks cover all 120 nominal CPI codes, invalid raw 120..255, all four polling selectors and unknown sentinels, both active slots, partial unknown values and unchanged strict notification termination. Scoped ESLint and whole-project TypeScript passed. The original-source verifier passed; the full unit proof was independently rerun with **57 checks, 20 native spans and seven host anchors**. These are static-source and synthetic transport tests, not real HID, browser or power-cycle verification. Registry/metadata admission remains a separate coordinating integration step.

```text
node --test tests/hid-steelseries-rival310*.test.mjs
node_modules/.bin/eslint lib/protocols/steelseries-rival310-{codec,session}.ts tests/hid-steelseries-rival310*.test.mjs tests/helpers/steelseries-rival310-device.mjs
node_modules/.bin/tsc --noEmit --incremental false
```

## Subsequent write-boundary study

The [independent write and fixed-snapshot study](steelseries-rival310-write-boundaries-20261021.md) confirms that SET56 persists inside the setter. DPI/polling live setters and a finite 244-byte current-record read shape are now source-qualified, but readiness and save completion remain unresolved. The registered session stays read-only.
