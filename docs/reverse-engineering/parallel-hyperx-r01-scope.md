# HyperX R01 experimental boundary

The new modules are isolated source-backed experiments. They are not a registered adapter and do not open HID devices. No model is newly supported in the public Driverless catalog.

## Source-backed semantics

NGENUITY 2.38 `NGenuity2Helper.exe`, SHA-256 `2d6bc3c58a37afc0b0fb537dd3b8eb9cd7d493b5c850de36b56bd580fad711b8`:

* `MousePulsefireHasteWireless.ApplySensorDPIs` iterates `MousePreset.DPIs`; each item has one `Dpi`. It divides that value by 100 and stores one byte. The base mouse class caps it at 16000. The full valid user-facing lower bound is not established here.
* `CMDMSPulsefireHasteWirelessApplyDPISettings.Execute`, original method token `0x06002493`, code bytes `[0x6fc30,0x6fea9)`, writes `D3 02 stage 02 value 00`. The index is a DPI stage, with five slots. It also contains separate `D3 03` stage RGB writes, LOD and stage selection, followed by `DE 03` and a 1000 ms wait.
* `CMDMSPulsefireHasteWirelessGetProfileData.Execute`, token `0x06002467`, bytes `[0x6f750,0x6f81d)`, independently queries `50 03`, `50 00`, `50 04`.
* `ProfilePulsefireHasteWireless.LoadBuffer`, token `0x06002456`, bytes `[0x6f420,0x6f506)`, decodes the profile starting at Windows-buffer offset 5. It reads five uint16 DPI words, five RGB triples, six three-byte button records, and a polling byte. The experiment keeps DPI words and polling data raw.

All offsets in the code use 65-byte Windows buffers, including the leading byte. They are not automatically WebHID report IDs or 64-byte browser payloads. The full method bytes and disassembled class spans are in the HyperX R01 delivery directory.

## Execution surface

The experimental client has one write operation: change one DPI-stage indicator color. It captures all three complete pages, compares a fresh preflight snapshot, sends only that stage's color and `DE 03`, waits, and issues fresh queries for all three pages. Every byte outside the intended RGB triple must remain identical. ACKs, echoes, partial reads and requested values never produce a successful receipt. Errors after a write attempt leave an explicit unverified outcome and fault the port.

The supplied port must already have exclusive ownership, fresh correlated responses, bounded I/O and an independently established model/firmware/report layout. There is no physical port implementation in R01. Same-opcode `50` replies lack a proven transaction identifier here; a bridge must resolve stale-reply and subcommand correlation before physical use. No simulated result proves hardware persistence or a working browser descriptor.

## Deliberately unavailable

There is no `setDpi`, dual-axis setter, polling setter, LOD setter, stage-count setter or generic command execution method on the client. The pure candidate builders only encode original command bytes. The observed `53` query discards its response in this legacy code, so the upstream `53` field map has not been promoted to original-verified status. The relationship between the `50 03` raw DPI words and current sensor-register units remains open. A color readback on `50 03` after `DE 03` is still an experiment pending physical confirmation.

Original wired Haste uses a different Feature Report family (`04 56/66` read selection, `04 57/67` write selection). Its transport and data layout must remain separate. NGENUITY 3.0 contains a CommunicationHub service and generated message schemas; those IPC messages are not direct HID report layouts.
