# Prime Mini native read and preserving-write contract — 2026-10-20

The retained **wired Prime Mini `1038:184d`, firmware 1.0.11** independently establishes `90`, `ab`, `ac`, `ad`, and `ae` reads, their response fields, and the normal 64-byte Output/Input transport. This is static evidence for the experimental codec and scoped settings session; it does not establish hardware acceptance. Physical acceptance remains unobserved. No vendor executable, firmware, or device I/O ran during this work.

Machine-readable observations: [contract JSON](../../research/artifacts/steelseries-prime-mini-contract-20261020.json). This extends [the October 14 native analysis](steelseries-firmware-mining-20261014.md) by resolving report descriptors, host framing, and version encoding. The fresh OpenMouse source was a comparison lead; it did not supply the native conclusions.

## Independently checked source

Original GG 118 payload: `.mouselab-local/pipelines/brand-round2-20260908/steelseries/unpacked/apps/engine/firmware/272111693/firmware-prime-mini-1.0.11.bin`, 41,984 bytes, SHA-256 `e3f1a3e698cbfebc9854391c01ec945d496d2564cda299722279237dcff1eb2b`. The original retained vendor `prime_mini.scm` supplies the host-side 65-byte HIDIO convention. Its hash is recorded in the JSON.

Fresh GNU ARM objdump 2.46.0.20260210 disassembly was generated directly from the original binary, using binary format, forced Thumb, and runtime base `0x3800`. The byte-verification script rehashes the original, asserts exact device and control-report descriptor bytes, walks the complete 109-byte USB configuration, independently parses all 20 command callbacks, and checks the version literal and response fixture sizes. Raw artifacts and the repeatable script are in `.mouselab-local/openmouse-strengthen-20261020/native/`. No REA session was opened; retained REA dossiers were cross-checked against fresh raw-binary disassembly.

## USB and host boundary

The device descriptor at runtime `0x810c` contains VID `1038`, PID `184d`. The configuration at `0x809c` contains four HID interfaces:

| Interface | Relevant identity | Interrupt IN | Descriptor evidence |
|---|---|---|---|
| 2 | Usage page `ff00`, usage `1`; vendor sync | `83`, max packet 64 | Report descriptor `0x8054`, length 30 |
| 3 | Usage page `ffc0`, usage `1`; control | `84`, max packet 64 | Report descriptor `0x8074`, length 37 |

The interface-3 report descriptor is:

```text
06 c0 ff 09 01 a1 01 06 c1 ff 15 00 26 ff 00 75 08
09 f0 95 40 81 02 09 f1 95 40 91 02
09 f2 96 02 02 b1 02 c0
```

It declares 8-bit fields, **64-byte Input**, **64-byte Output**, and **514-byte Feature** reports. It contains no Report ID item. Interface 3 has no interrupt OUT endpoint, so its Output report travels through HID `SET_REPORT` control transfer. Firmware setup handler `0x5958`, branch `0x5a36`, recognizes `bmRequestType=21`, `bRequest=09`, report type 2 or 3, and `wIndex=3`. Completion `0x5b30` queues 64 bytes for Output mode 2 or 514 for Feature mode 3 through `0x6018`.

Normal dispatcher `0x6040` consumes the command at byte zero, copies the result to `0x20000578`, and sends exactly 64 bytes through endpoint index 4 (`84` IN). The Feature route uses a separate buffer `0x20000374` and does not perform that endpoint send. Its existence does not justify treating normal queries as 64-byte Feature reports.

The vendor host descriptor consistently includes a leading `report_id=00` in **65-byte HIDIO buffers**. This is the API's unnumbered-report placeholder. It is absent from the firmware's 64-byte USB command payload. For WebHID the corresponding normal construction is `sendReport(0, payload64)` and `inputreport` with `reportId=0`, whose `data[0]` is the command echo. A `00` byte must not also be inserted into `payload64`. This API mapping is derived from the descriptor and vendor host convention; no operating-system/browser capture was made.

## Packet contract

All rows below describe canonical **64-byte payloads excluding the API report-ID placeholder**. Requests and ordinary short replies use zero padding. The dispatcher masks command byte zero with `7f`, then the high bit selects the read callback at command-record offset 4. Getters receive output pointer `response+1`; therefore the high-bit command echo is present at response byte zero.

| Request prefix | Response prefix | Native getter |
|---|---|---|
| `90 00` | `90` followed by six ASCII version bytes | `0x5f84` |
| `90 01` | `90` followed by ASCII version and build suffix | `0x5f84` |
| `ab` | `ab selector` | `0x5bec` |
| `ac index` | `ac enabled unitsLo unitsHi` | `0x5cc8` |
| `ad` | `ad count active u0Lo u0Hi ... u4Lo u4Hi` | `0x5cfc` |
| `ae` | `ae active` | `0x5d6c` |

Polling selectors are `1=1000`, `2=500`, `3=250`, `4=125` Hz. The native setter at `0x5c00` accepts only 1 through 4. The intervals and host rate mapping corroborate the existing analysis; actual USB cadence was not measured.

For `ad`, count is byte 1, active index byte 2, and exactly five LE16 values occupy bytes 3 through 12. Values are 50-DPI units. Count must be 1 through 5, and active index must be smaller than count. All five values exist even when count is smaller than five. The single-slot getter uses a request index 0 through 4 and reports whether that index is enabled (`index<count`), followed by its two stored bytes. An invalid single-slot index does not provide a useful initialized payload-length contract and must be rejected at the host boundary.

The vendor `read_polling_rate` incoming struct omits an explicit echoed command field. It cannot override the native dispatcher layout: firmware response begins `ab`, followed by selector. The same vendor file's sync translator also reads the selector after the command echo and report-ID placeholder.

## Version is ASCII

`0x5f84` reads request byte 1. It sets copy length 6 unless that byte equals 1, which selects length 64. It calls bounded string-copy routine `0x7ec2` on the literal at `0x816a`: `1.0.11 +b30061bc`. The copy routine decrements the length as bytes are copied, stops at NUL, and fills the remaining bounded destination with zeros. Fresh original-binary instruction bytes at `0x5f8e` independently verify the 64/6 selection.

Default request `90 00` therefore returns:

```text
90 31 2e 30 2e 31 31 00 ... 00  # opcode + ASCII "1.0.11", total 64
```

Request `90 01` returns the full meaningful 16-byte ASCII string, followed by zeros within the normal 64-byte endpoint payload. The vendor incoming `bytearray(size 15)` declaration would truncate that suffix and does not describe the native wire length. The handler's internal copy bound 64 is **not** the semantic version-string length. Parsing the first three version bytes as numeric components is incorrect. Fixtures in the JSON are **statically constructed expected responses**, not captured hardware responses.

## Preserving writes and acknowledgment limits

The following write-side behavior is established for the explicitly experimental implementation authorized in this task. The research subtask itself made no production edits; the coordinating implementation adds narrowly scoped DPI and polling edits with independent readback.

- `2d count active <five LE16 values>` (`0x5ebc`) validates count and active, then copies all ten preset bytes and reapplies active CPI. It does not check each numeric unit. A preserving edit must start from the current `ad` snapshot, retain count and active unless explicitly changed, and retain every other stored slot including disabled zeros. The vendor range for newly requested enabled CPI is 50 through 18,000 in steps of 50; missing native bounds do not establish arbitrary sensor values as safe.
- `2e index` (`0x5e94`) changes only active index when `index<count`, then reapplies CPI.
- `2b selector` (`0x5c00`) changes polling only for selectors 1 through 4.
- `11` (`0x5e64`) saves all three profile records through the previously recovered flash path. Persistence is an explicit later operation, after read-back succeeds.

The dispatcher initializes a write response to `[original-low7-command,00]`. Setters return their generic success even when rejecting an invalid value. That acknowledgment proves command handling, not value acceptance. Use matching `ad`, `ae`, or `ab` read-back to compare both requested and preserved fields before considering a change verified or saving it.

Malformed sizes, incorrect opcode echoes, invalid count/active/selector combinations, timeout, and transport failure invalidate a snapshot. Serialize exchanges. A preserving encoder may retain raw unused slots; it must not synthesize defaults, silently drop disabled slots, or reuse stale state after failure.

## Remaining boundary

This evidence covers one original wired Prime Mini 1.0.11 image. It supplies no physical capture, measured timing, operating-system transport trace, cross-firmware guarantee, disconnect behavior, or endurance evidence. The separate `a9`/`29` configuration family still does not establish unrestricted live debounce support. No firmware update, bootloader operation, hardware request, or production write enablement was performed by this research.


## Complete firmware identity refreshed around every settings observation

The session now repeats this model's own already-qualified full firmware GET before and after **each** configuration cycle. Two complete cycles must agree, including both64-byte firmware frames and all previously preserved raw settings. The redundant first-connect-only version query is removed; the first configuration cycle now performs the same exact build gate before any settings query. Initial/repeated connect, deliberate read, unchanged intent, stale-display preflight, postSET/preSAVE and postSAVE all use this route. Each public setter, including full tables and any model-qualified basic buttons, retains its existing behavior and raw-field preservation.

Every version response must pass this model's original framing, ASCII/NUL/padding decoder and equal the complete reviewed version/build constant. Firmware frames participate in snapshot equality. Another numeric version, a correct version prefix with a different final build character, version-only text, malformed/short/padded responses, cancellation or timeout terminate the session; neither cached state nor cached identity can authorize a subsequent SET/SAVE. A mismatch afterSET prevents SAVE; a mismatch afterSAVE rejects completion and publication, while retaining the fact that SET/SAVE were already sent. This is an observation boundary, not image authentication, atomic USB identity, or evidence that real devices can change firmware without disconnecting.

`tests/hid-steelseries-firmware-refresh.test.mjs` passes123 source-derived synthetic checks across the four refreshed runtimes and unchanged Prime+ negative control. Its independent per-model raw fixtures exercise the45 reproduced pre-repair phases, every public setter entry, model-specific full request selectors/echo rules, first/last firmware cancellation with late input, no-op reads, exact three write windows, opaque peers, valid-build drift, malformed/absent firmware replies and a malformed settings reply after valid firmware. The prior family suites ran338 checks:336 passed initially; two literal command offsets required the new exact cycle length and then passed their targeted rerun. Targeted TypeScript and ESLint pass. Earlier native hashes, qualification limits and historical synthetic results above retain their original meaning; no new hardware, firmware execution or original program execution occurred.

The replayable pre-repair source snapshots,45-case baseline, verification logs and source hashes are retained under `.mouselab-local/strengthen-goal-20261021/steelseries-firmware-refresh/`. The baseline script loads saved preimages so it remains reproducible after the production repair. Shared capability catalog/harness integration is maintained separately.
