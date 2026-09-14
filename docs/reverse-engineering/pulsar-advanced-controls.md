# Pulsar eS Xlite advanced controls

The two existing endpoints gain LOD and MotionSync. This remains source-reviewed, synthetic-tested and hardware-unverified. No endpoint was added and no vendor program or physical HID was executed.

Evidence: official `https://bbb.pulsar.gg/vMouse/assets/index--Ohq-9Y9.js`, SHA-256 `a27c8ce5976e7a4e7b386caf9f32035f8134d3e6c7bbbca941c926c78ba190bc`, statically inspected as text. The `$o` / `er` tables and `readLod` / `writeLod` establish exact codes 1/2/4/7/11 for 0.7/0.8/1/1.2/1.4 mm. Unknown fallback codes are deliberately not interpreted. `readSensorSetting` / `writeSensorSetting` establish command 8 with two bytes: mode and strict MotionSync boolean. The setter preserves the returned mode.

Feature 14 remains 63 payload bytes. LOD GET/SET prefixes are `A5 09 01 01` / `A5 09 02 01 code`; sensor GET/SET are `A5 08 01 02` / `A5 08 02 02 mode bool`. The two new fields are read twice per snapshot. New controls appear only when the source-defined current values are known; raw unknown values remain in the preservation comparison.

Completed optional replies that fail framing/command/length/status checks, or exhaust the finite pending-response budget, hide the corresponding capability so old firmware can retain DPI/stage/rate controls. Failed or unsettled sends/receives remain terminal: the session never proceeds with a still-pending transport promise. A capability that changes between repeated reads causes a stale-read failure.

All writes retain invocation-time snapshots, identity/profile/selection checks and independent full known-settings readback. They publish only after comparison succeeds. No-op and unsupported inputs perform no SET. Debounce and sleep remain excluded: their semantics or complete source layouts are not established here. Close errors retain ownership through the shared retryable closer.

The official `readDpiValue` returns both axis values and the binding flag independently, without requiring equal X/Y. Reads preserve such a bound stage. An explicit current or stored-stage DPI edit is a no-op only when both bound axes already match the requested value; otherwise it aligns Y while preserving the active stage and other stages.


## Angle and sensor mode controls

The same pinned official vMouse bundle establishes three additional controls for the existing two endpoints. Hashed UTF-8 byte spans and scope are recorded in [the control facts](../../research/artifacts/pulsar-angles-sensor-mode-20260909.json). No cMouse identity or protocol is inferred from this source.

- Angle snapping uses command 28, one byte. GET is `A5 1C 01 01`, and SET is `A5 1C 02 01 enabled`, with strict 0/1 values.
- Angle tuning uses command 24 and two bytes: enable and signed 8-bit degrees. GET is `A5 18 01 02`; SET is `A5 18 02 02 enabled angle`. The official getter explicitly subtracts 256 for values above 127, and the setter explicitly adds 256 for negative degrees. The official UI clamps integers to −30 through 30 and enables tuning exactly when the degree is nonzero. The implementation exposes the scalar only when both returned bytes match that interpretation. Disabled nonzero angles, enabled zero, invalid enables and out-of-range degrees stay preserved without an editable control; none is flattened to zero. Setting zero on a canonical state explicitly disables tuning.
- Sensor mode is exposed as the `sensorMode` setting group with a `mode` field: 0 Standard, 1 Gaming. Command 8 is already part of the full snapshot. Its second byte is MotionSync: changing mode preserves MotionSync, and changing MotionSync preserves mode. Both bytes must be interpretable as 0/1 before either control appears.

Angle queries use the existing bounded optional-response path and are read twice per snapshot. Unknown raw values remain in telemetry and every preservation comparison. All three setters validate without I/O, bind to the invocation-time state, reread identity/profile and settings before writing, then independently reread the complete snapshot. Tests cover every integral angle for both admitted endpoints, independent X/Y preservation, signed boundary wire vectors, no-op, unknown and unavailable values, stale/queued edits, changed identity/profile, ignored writes and unrelated readback drift. This remains source-reviewed and synthetic-tested; hardware and persistence are unverified.


## Stored DPI stage colors

The same pinned vMouse source defines `readDpiLed` and `writeDpiLed` as command 3 with four payload bytes: one-based stage index, red, green and blue. GET uses `A5 03 01 04 stage`; SET uses `A5 03 02 04 stage r g b`. Each channel is a complete byte, 0–255. The official store updates a color using the independent color setter, with no DPI or active-stage write. Exact hashed spans are in [DPI color facts](../../research/artifacts/pulsar-dpi-colors-20260909.json).

The adapter exposes the shared `dpiColors.colors` and `setDpiColor(stage,{r,g,b},consent)` interface for currently enabled stages. Every enabled stage is read independently twice, with its returned stage index checked. All must be available to expose the color table; unsupported or malformed replies hide colors without inventing defaults or removing other valid controls. Raw per-stage results remain in the complete preservation comparison even when color editing is unavailable. A hung optional transport is terminal, as for other optional settings.

An edit changes one stage's three color bytes, preserves all other colors and settings, and publishes only after an independent full readback. Validation, stage bounds and consent are checked before I/O, and input colors are captured at invocation. Tests cover six stages, both existing endpoints, inactive-stage edits, RGB boundaries, no-op, partial availability and wrong stage echoes, unknown-color preservation by unrelated writes, stale/queued requests, changed identity/profile, ignored writes, altered other colors or DPI axes, repeated-read drift and optional transport timeout. Hardware and persistence remain unverified.


## Final snapshot consistency checks

An independent review reproduced late drift during the last optional color GET: preflight could send a SET after firmware, a non-target DPI stage or polling had changed, and post-write readback could publish success using the earlier sample. Every snapshot now rereads all enabled DPI stages, both axes and their binding flag, then polling, profile, selection, attachment and finally firmware after the angle/color reads. A mismatch at preflight sends no SET; a mismatch after one SET closes without publishing success. Optional missing and unknown values keep their existing capability and preservation behavior.

The [independent review artifact](../../research/artifacts/pulsar-final-snapshot-review-20260909.json) records the reproduction and correction. The added synthetic matrix covers both existing endpoints, all three drifting fields, preflight/readback phases, and color, angle and sensor-mode writes.
