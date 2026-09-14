# Zaunkoenig M2K/M3K configuration

The `zaunkoenig-m2k-m3k-config` runtime adapter implements the configuration protocol published by the [official Zaunkoenfigurator](https://zaunkoenig.co/zaunkoenfigurator). It reads firmware, current DPI, polling rate, lift-off distance, angle snapping and left/right button swapping, and writes each supported setting independently. The shared mouse-session registry and research harness include the adapter. Hardware verification remains false; this work used source inspection and simulated HID devices.

The source was fetched again on 2026-09-09 and matched the inspected page: SHA-256 `ca20bc2da6cadc02b2f9d0e1e2ad45d2a6ffb5b3f2875344c129a406784fb188`. The relevant implementation is the page's `deviceReadVersion`, `deviceReadConfig`, `deviceWriteConfig`, `deviceParseConfig`, `deviceBuildConfig` and model-specific configuration controls. No vendor JavaScript was executed.

| Model | USB identity | DPI | Lift-off distance |
| --- | --- | --- | --- |
| M2K | `0483:A3CF` | 100–12,000, step 100 | 2 or 3 mm |
| M3K | `0483:A462` | 50–20,000, step 50 | 1, 2 or 3 mm |

Connection requires the exact model VID/PID, unique Feature reports 2 and 3 on vendor page `FF00`, a `parawizard new v0.8` firmware response, and a valid configuration word returned consistently twice. The source uses Feature 2 for the firmware string and Feature 3 for configuration. GET replies include the report-ID byte; the configuration word starts at byte 1 in little-endian order. DataView offsets are respected. Declared descriptor lengths must be bounded and byte aligned when present; empty report-item metadata is resolved by validating the actual GET response. The source does not establish one fixed descriptor length, so the adapter does not infer one from the four-byte SET payload.

| Configuration bits | Meaning |
| --- | --- |
| 0–8 | DPI index; `(index + 1) × model step` |
| 9–10 | Model-specific lift-off distance code |
| 11–12 | Polling index: 8,000, 4,000, 2,000 or 1,000 Hz |
| 13 | USB high-speed mode |
| 14 | Angle snapping |
| 15 | Swap left and right buttons |

At full USB speed, the available and reported polling rate is 1,000 Hz; the stored polling-index bits remain intact. USB speed and reset controls are not exposed by this adapter. Each ordinary Feature 3 SET contains exactly four payload bytes: the updated configuration word followed by a zero reset word. The setter preserves every bit outside the requested field.

Reads require experimental-read consent and writes require explicit confirmation. Before a write, the adapter obtains a fresh firmware/configuration snapshot and rejects a stale edit. After the single SET, it independently reads firmware and the configuration word twice and requires the complete expected word. Malformed replies, readback mismatches, timeouts, unplugging and cancellation terminate the session without retrying the write. A late `open()` completion is closed by the shared HID ownership helper.

Validation: all 12 tests in `tests/hid-zaunkoenig.test.mjs` pass, including both identities through the shared registry, descriptor variations, all valid 16-bit configurations, field preservation, full-speed polling, consent, no-op and stale-edit behavior, ignored/wrong writes, malformed replies, cancellation, unplugging and late-open cleanup. TypeScript and targeted ESLint checks also pass. Physical M2K/M3K reads and writes remain untested.
