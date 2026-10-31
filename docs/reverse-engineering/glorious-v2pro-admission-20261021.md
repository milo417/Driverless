# Glorious V2Pro information runtime admission — 2026-10-21

The existing source-derived information session is now registered for eleven exact cable endpoints. It reads firmware and battery only. The catalog, driver registry, source coverage ledger and research harness agree on that scope. This is not configuration support or physical acceptance.

## Original evidence and admission

[Evidence JSON](../../research/artifacts/glorious-v2pro-admission-20261021.json) records original CORE 2.1.21.4 source SHA-256 `9de8428785a7a0aee5aa965a782d41c891152411cb47051fa386ac802149bb75`, 11 exact model-object spans and 10 protocol/handler spans. The ignored static verifier `.mouselab-local/strengthen-goal-20261021/glorious/verify-source.mjs` rechecks the source hash, original USB definitions, usage selectors and model-to-handler mappings without executing vendor JavaScript.

VID258A cable PIDs are 2011, 2012, 2013, 2015, 2017, 2018, 2019, 201A, 201B, 201C and 201D. Each maps explicitly to `MouseV2ProDeviceHandler` with vendor usage FFFF/0000. Receivers, ambiguous2014, bootloaders and Classic are excluded. Browser admission requires exactly one unnumbered 64-byte Feature channel with that usage. A vendor collection nested beneath a non-vendor collection is rejected, as are ambiguous or malformed descriptors. These descriptor checks are admission constraints, not captured descriptors from eleven physical devices.

CORE sends seven-byte native buffers including report ID0. Browser payloads exclude that report-ID byte: firmware `00 00 02 03 00 81`, battery `00 00 02 02 00 83`. Original native GET requests65 bytes; the browser gate is64 payload bytes. The decoder also accepts an explicit zero report prefix on a65-byte wrapper response.

## Firmware correlation limit

The original firmware parser checks success A1 and reads version bytes6–9. It **does not establish a reply opcode echo of81**. The original battery parser does establish reply byte5=83. The new rejection of known83 battery replies prevents a delayed battery record from being displayed as a version, on both the first and final firmware reads.

Other firmware header values remain unspecified. Serialized firmware/battery/firmware queries and equal versions provide consistency checks, not proof of transaction correlation or freshness. The runtime does not infer a firmware allowlist or unlock settings from those readings. Battery percentages outside0–100 and invalid battery replies remain unavailable; actual zero is retained instead of the original application's substitution to1.

## Lifecycle and user-facing scope

Discovery inspects IDs/descriptors only. Session creation requires actual Feature methods; connection requires explicit read consent. It retains device ownership through failed or unfinished open/close operations using the common HID closer. Cancellation, physical disconnect, transport rejection and timeouts invalidate the session, and no command retries automatically.

An invalid battery payload may leave a valid firmware reading available. A genuine transport failure remains terminal. The state advertises `read-only` and `hardwareVerified:false`. Its evidence is source review plus synthetic tests; it makes no firmware identity attestation. DPI, polling, button, macro, reset, update and all configuration write methods remain absent or explicit rejections.

## Validation

The source-derived synthetic information suite passes46 tests, including all eleven IDs, exact query bytes, no settings traffic, zero battery, optional invalid replies, initial/final battery-to-firmware mixups, descriptor errors, cancellation, delayed open, failed and unfinished close, ownership and transport failures. It does not prove device firmware compatibility, operating-system acceptance or measured timing. Registry/catalog consistency is tested separately through the common driver factory with I/O forbidden during selection.
