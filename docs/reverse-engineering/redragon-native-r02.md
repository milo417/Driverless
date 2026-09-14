# Redragon native R02

Status: experimental, unregistered, synthetic transport only. No hardware or UI validation.

Evidence root: `output/reviews/brand-parallel-20260912/pro/redragon/`.

## Separate source families

M814RGB-PRO and the published M814W alias refer to the saved software 1.0.0.4 package with SHA-256 `74ee2f0f97cf552c63714253e06b6244bb14cb10acce67854308c7327169080d`. Its main executable SHA-256 is `80d8102311f4ab05c9669db0f7500ee439724f629ff87ed4d3984764ef3c1b2c`; embedded x64 HIDUsb SHA-256 is `a64dab55235916b10f76432b926589a820bcbb59c1adff585b4204dd9da8c021`.

M816-STD uses the separate software 1.0.0.43 package with SHA-256 `11b424f5343bb55eda692f7a52ab516f9ad1b821f69a519e09b3a986c7703e5c`. Its main executable SHA-256 is `f59265cd11e6c816627007b8151a038e8851aef559e96bd9d98dcbecba3e5832`; embedded x64 HIDUsb SHA-256 is `abbc0a8175fe91471ae6e082abacd69137ac725f22079104478e6ff0b7a9e6e1`.

Both main executables and embedded libraries were extracted and disassembled as data. No vendor code was loaded for execution. `NATIVE_EXTRACTION.json` and `MANAGED_DISASSEMBLY.json` retain original URLs, file paths, hashes and commands.

The loaded INI metadata resolves to VID 0x3554, CID 23 and interface/collection selectors 1/5. M814 has MID 7, mouse PID 0xF55E and receiver PIDs 0xF55D/0xF55F. M816 has MID 26, mouse PID 0xF511 and receiver PID 0xF5D5. These are package-bound enumeration candidates, not hardware-approved registry entries. Software versions are not firmware versions.

`DriveConfig::GetDriveConfig` reads Config.ini, decodes Base64, removes Company from VID/PID tokens and parses hexadecimal values. CID removes DriveName and parses decimal. `FormMain::GetDriveInfo` consumes the IDs in enumeration; `GetDeviceInfo` checks returned CID/MID. This upgrades the R01 text-label evidence without establishing a complete descriptor/firmware allowlist. See `MANAGED_METHOD_INDEX.json`, `MANAGED_CALL_CHAIN_EVIDENCE.json` and `NATIVE_PROTOCOL_EVIDENCE.json`.

## Ordinary configuration wire evidence

Windows I/O uses a 17-byte report buffer, including report ID 8. The body is command, status, big-endian address, length, ten data bytes and checksum. The sum of all 17 bytes modulo 256 is 0x55. `nativeReadFrame` admits only the 192-byte ordinary configuration region, with one to ten bytes per request.

GET command 0x08 reads the image in 20 chunks. SET command 0x07 writes only one reviewed scalar and its adjacent scalar checksum. The current exposed writes are report-rate raw codes 1/2/4/8, the active DPI slot, and the debounce raw byte. No Hz or millisecond interpretation is asserted. All 192 bytes are retained; unknown fields are not rebuilt from defaults. Fifteen observed scalar/checksum pairs are decoded. Other structures remain opaque.

M814 uses the write builder at HIDUsb RVA 0x5C20 and differential writer at 0x5EE0. M816 uses an inline builder in the differential writer at 0x79C0. Both write debounce at raw address 0xA9. M816 has an additional high-bit length mode. Its normal mouse Start clears that mode, while KeyboardStart enables it. The implementation excludes that keyboard mode.

The profile query is command 0x0E. The callback consumes the first response payload byte as the selected slot and presents four slots for the successful response branch. The decoder restricts indices to 0..3, preserves additional declared payload bytes and refuses absent data. The vendor's null-response fallback to one profile is deliberately not used. `PROFILE_CIL_EVIDENCE.json` and `PROFILE_DISPATCH.json` retain the exact source ranges. Actual response-length/header variants across firmware still require validation.

Vendor GET matching is weaker than the new decoder: some paths primarily compare the command. The new decoder additionally requires checksum, bounded length and matching header/address. These fail-closed restrictions have synthetic coverage and may reject an unobserved firmware response. They are not a claim that every device echoes every header field.

The vendor differential writer changes its local comparison copy before the queued SET completes. That copy and the SET ACK cannot prove persistence. The new session always performs independent GETs after the SET.

## Session guarantees and limitations

`RedragonNativeSyntheticSession` performs identity observation, profile GET, two complete sequential image reads, a second profile GET and a second identity observation. Before writing it compares a fresh whole image with the caller's revision. After a single narrow SET and validated ACK, it independently repeats the complete read and compares every image byte.

The synthetic transport owns request sequence/context metadata and a per-instance symbol. CID/MID, instance, firmware and host configuration identity currently arrive as synthetic host witnesses. Only the profile slot and configuration image use implemented native frames. A physical identity-challenge exchange and descriptor selection remain absent. A null host configuration witness keeps writes closed.

One peer object has one session owner. Requests are serialized; concurrent operations are rejected. Close holds the peer lease until pending I/O settles. Timeout, wrong correlation, identity change or profile change quarantines the peer. A late operation cannot publish a snapshot or release a quarantined peer for reuse. Writes are never automatically replayed.

This is optimistic read/compare/write, not device-side atomic compare-and-swap. Two scans detect observed instability but cannot exclude an external change and reversal between reads. A narrow write can still race another application's write to the same field. The implementation does not claim to solve a hardware transaction problem that the source has not established.

## Closed and unproven features

Motion Sync, ripple control and line correction remain read-only. The source exposes raw fields and setters, but its UI also gates visibility using sensor-specific support data. The exact follow-up gate-loading query was refused. `BLOCKED_ACTIONS.json` preserves the target and its constituent steps. Do not recreate those excerpts, repeat or substitute the query, inspect equivalent resources for that target, or delegate it. The current write API rejects all three fields.

DPI value tables, button maps, macros, lighting, LOD and power-setting writes are not admitted. No reset, pairing or firmware-update function is implemented. Bluetooth is not admitted. Neither M814W aliasing nor a matching VID/PID removes these boundaries.

## Other Redragon families

M995 Wired was statically separated into Qt/RDCfg, HIDApi and HidDevice components. Its saved language configuration names G881-B, while a separate M995 configuration contains profile defaults. Those literals do not establish an M995 physical matcher. M995 Pro contains OemDrv and a distinct Cfg.ini, including untraced 0x25A7/0xFA7B/0xFA7C literals. No M995 codec or binding is registered. Extraction commands, hashes and the initial unsupported RAR decoder failures are retained.

The saved HUBX web application was rehashed. Its reviewed literal catalog has 25 entries and zero mice; no M814/M816/M995 binding was added. The inherited 55-byte sensor experiment and assumed 63-byte envelope remain unmodified. Its old cross-brand tests were not rerun.

Current test results and exact input hashes are in the latest `VERIFYnn/RESULTS.json` selected by R02 DELIVERY.json. Earlier successful tests are historical versions, including the now-closed sensor writes, and must not be treated as current admission.
