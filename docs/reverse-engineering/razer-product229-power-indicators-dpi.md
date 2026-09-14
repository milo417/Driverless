# Viper V4 independent DPI, power and receiver indicators

Driverless adds independent X/Y DPI table editing, enabled stage count, idle sleep, low-battery mode threshold and three receiver indicator settings to the existing exact Viper V4 endpoints `1532:00e5` and `1532:00e6`. These paths are source reviewed and tested with a simulated transport; they have not been verified on physical hardware.

The [source facts](../../research/protocol-extraction/razer/product229-power-indicators-dpi.json) record the complete hashes and UTF-8 byte spans of the official product 229 [Web bundle](https://synapse.razer.com/products/229/static/js/main.a022140a.js) and [native UI bundle](https://apps.razer.com/synapse/products/229/ui/static/js/main.cf16b04c.js). They were inspected directly as inert text; vendor code was not executed. These product-specific facts do not expand the USB allowlist or confer these settings on other Razer models.

| Setting | GET / SET, class and command | User values |
| --- | --- | --- |
| DPI table | `04/86` / `04/06` | 1–5 stages, independent X/Y, 100–50,000 in increments of 1 |
| Idle sleep | `07/83` / `07/03` | 1–15 minutes, encoded as big-endian seconds |
| Low-battery threshold | `07/81` / `07/01` | 5–100%, increments of 5; available at up to 1000 Hz |
| Receiver indicators | `07/95` / `07/15` | Off, battery, connection quality, polling rate or DPI stage for each of three lights |

The DPI range and independent axes come from the actual product UI. The native count selector offers 2–5 stages; the single-stage path was already established by the [captured one-stage SET](finalmouse-razer-write-support.md). The table editor retains the active stage until the user switches to a remaining stage. GET stage IDs are one-based; SET IDs are zero-based. Every X and Y value remains independent.

Threshold GET converts the byte with `floor(raw / 255 * 100)`, while SET uses `ceil(percent / 100 * 255)`. The raw byte remains part of the preservation snapshot. The UI only offers a threshold whose decoded value fits the supported range and increment. It hides the control above 1000 Hz and exposes it again after an independently confirmed lower polling rate. Sleep values outside whole minutes from 60–900 seconds likewise remain readable raw values without authorizing a sleep mutation.

The indicator getter is receiver-only: physical PID `00e6`, product configuration `hasIndicatorLEDs`. Its three-byte command differs from the older one-byte indicator command. Although the helper allocates an 80-byte buffer, the selected Protocol25 writer copies only the declared three-byte payload. The SET helper constructs its result from requested values, so the implementation treats command success as transport acknowledgment and requires a separate three-byte GET. Unknown indication codes preserve the raw triplet and hide the editable group.

Every write captures a detached draft and the displayed configuration before entering the queue. Fresh preflight reads compare DPI, polling, calibration, raw power and indicator settings. Out-of-band changes reject before SET and require a refresh. The postwrite read verifies the requested change and all unrelated configuration. Snapshot hydration rechecks polling after power reads, preventing a stale polling value from incorrectly enabling the threshold control. Battery charge percentage and charging status remain transient telemetry.

The existing single-SET busy polling, cancellation, disconnect, timeout and ownership rules apply. A successful ACK with an ignored write or an unrelated readback change produces no success state. Readback failure ends the session without automatic rollback or repeated mutation. Unknown sleep, threshold, indication and calibration values are never replaced with defaults during a different edit.

Tests cover source vectors, table count and independent axes, draft isolation, strict bounds, sparse arrays, endpoint exclusions, threshold polling dependencies, raw-value preservation, stale state, ignored SET, unrelated changes, malformed or unstable GET and polling drift during hydration. The [Smart Tracking height report](razer-product229-web-smart-height.md) documents the earlier calibration path and the remaining asymmetric offset discrepancy.
