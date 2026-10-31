# Rival 310 write and fixed snapshot boundaries, 2026-10-21

Rival 310 remains read-only. Its ordinary `1038:1720` firmware has live DPI and polling setters, but switching the active stage persists the value inside the setter itself. The current getters do not observe all bytes written by SAVE, sensor readiness or completion of deferred persistence. The original native evidence therefore does not justify enabling any of these writers.

The retained MCU image is `firmware-rival-310-1.24-B136.bin`, SHA-256 `f4f73e1807700e4071c388501e8923fb8e4303d632fceebc21056f8c8bf4a4ca`. All addresses below were derived independently from this image at base `08002000`. The reported version `1.36` is a two-byte revision; it does not authenticate this exact image or distinguish every build with the same reply. No Sensei firmware substitutes for these findings.

## Setter and save behavior

| Command | Original behavior | Admission consequence |
|---|---|---|
| `53 00 stage raw` | Updates stored CPI at state+553/554; valid stages are 1 or 2. Any raw byte is accepted natively; previously established nominal units cover a narrower range. | Live-only, but setting application also depends on an unobserved readiness field. |
| `54 00 selector` | Updates polling at state+555 for selectors 1–4; ignores other selectors. | Live-only; complete preserving SAVE comparison remains missing from the runtime. |
| `56 00 stage` | Updates active stage and, in ordinary startup mode, immediately writes one byte of persistent resource 4 at offset 42. | Cannot be verified before persistence; do not expose an active-stage writer. |
| `59` | Queues a later main-loop operation that writes the complete 244-byte current configuration record to resource 4. | No ordinary completion ACK; live settings equality does not prove that the deferred save ran or finished. |

The setters do not send ordinary USB acknowledgments. Their dispatch flags choose immediate versus queued execution, not an ACK contract. The ordinary startup path uses boot-selection byte `2000010c = 1`; a different value changes the PID to `1721`. There is no mode setter in the inspected ordinary SET table. A speculative mode change, reset or SAVE cannot repair these evidence gaps.

The active-stage persistence chain reaches the actual SPI `06` write-enable and `02` program operations. SAVE uses the same persistent writer. Its status wait is bounded, and the final program operation has no final busy wait before returning. Even observing the queued opcode clear would establish only that the handler returned, not durable completion.

Sensor application separately tests byte `20001077`. Zero suppresses the sensor operation even when RAM changes. This field and the queued opcode at `20000f70` are outside the saved configuration record and outside the currently admitted settings getters.

## Fixed current-record read qualification

A separate source-only study tied the exact SAVE source to current RAM `20000810..20000903`, 244 bytes. Native A0 copies a caller address and size into the ordinary 64-byte reply buffer, with no capacity check. A single 244-byte request would overrun that buffer. No arbitrary-address or variable-length API was implemented or admitted.

Four finite offline request shapes cover the exact record: addresses `20000810`, `20000850`, `20000890`, `200008d0`, with lengths 64, 64, 64 and 52. The final reply has 12 zero padding bytes from response-buffer clearing. The payload carries the little-endian address at byte 2 and length at byte 6; replies begin with raw data and have no command, address or sequence echo.

Record offsets 42–45 independently correspond to active stage, the two stored CPI values and polling, allowing a future finite reader to cross-check ordinary D6/D3/D4 getters. All 244 bytes would need preservation and comparison. The dynamic RGB exclusion used by the separate summary reply cannot be applied to this record. Four chunks are not an atomic snapshot, and repeated equal reads cannot authenticate freshness or firmware identity.

This closes static framing and source-range questions only. No new runtime reader or writer was created. Readiness, completion, revision identity and physical persistence remain separate limits.

## Validation

The first study passed 48 static checks across 20 original spans. The fixed-range study passed 32 checks across 11 spans, including one synthetic assembly calculation. Both verifiers were independently rerun by the integrating agent. The [artifact](../../research/artifacts/steelseries-rival310-write-boundaries-20261021.json) retains exact original hashes, byte spans, request shapes, scripts and results. No physical HID, vendor program, firmware, browser or updater was executed.
