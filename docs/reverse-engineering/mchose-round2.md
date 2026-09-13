# MCHOSE M HUB: A7 V2 Pro source review

The current official M HUB bundle establishes a wired A7 V2 Pro USB candidate and hardware configuration commands, but does not establish enough of the notification descriptor and model identity contract to enable a strict runtime. This branch remains research-only: no adapter, encoder, session or device write was added.

Source: [official purify.es-DfJclCKp.js](https://www.mchose.com.cn/assets/purify.es-DfJclCKp.js), 7,739,072 bytes, SHA-256 `ec61056f775349abd7e650466836c714d026d36ef314ef6b70b0de5d563e70b7`, independently hash-checked. Raw and formatted copies are under `.mouselab-local/pipelines/brand-round2-20260908/root/`. Line references below refer to `mchose-purify.pretty.js`; the hash identifies the original bundle, not the formatting.

## USB identity correction

The explicit USB picker entries at lines **102912–102919** name VID decimal `14391` (`3837`), PID decimal `16408` (`4018`), and usage pages `65281` / `65291` (`FF01` / `FF0B`). The `getDevices()` filter also explicitly names that USB identity at lines **57535** and **57610**. This is independent of the internal model table.

The model table `km["MCHOSE A7 V2 Pro"]`, lines **68056–68062**, gives `pids: [16408, 4106, 4107, 4128]`, wired maximum 26,000 DPI, and wired polling options `125, 500, 1000, 2000, 4000, 8000`. The receiver links `100A`, `100B` and `1020` must remain separate from a future wired-only `3837:4018` adapter.

The existing warning in `docs/upstream-data.md` remains appropriate for protocol-model data: a protocol PID is not automatically a USB PID. For this exact current candidate, however, there is now separate official evidence that `4018` is also a USB picker PID. Do not infer every other `km.pids` entry or model identity this way.

## Transport and E5 notification

GET definitions are at **57701–57735**, entrance reader `xE` starts at **57813**, queued reader `Hr` is at **57882–57918**, and writer `Wo` is at **58619–58641**.

- `sendFeatureReport(0x11, payload)` sends 20 payload bytes; report `0x12` sends 64. The command and payload are XORed with `FF`; zero padding becomes `FF` on the wire.
- Official feature readers use `receiveFeatureReport(RID)`, expect an artificial leading report-ID byte, XOR-decode the command at byte 1, and parse data from byte 2. They do not check total length or honor a nonzero `DataView.byteOffset`. Their permissiveness is not a strict framing specification.
- E5 is a **decoded data prefix**, not an established HID report ID. The decoded prefix is `E5 command`, corresponding to wire data bytes `1A (command XOR FF)`.
- `bbe`, **57921–57964**, excludes report IDs `44` and `45` (decimal; firmware-updater traffic) and accepts every other input report ID and payload length. It uses the command byte to advance a software queue. The initial listener at **104930–104936** similarly looks for decoded `E506`, `E567`, or `E568`.
- There is no exact E5 input report ID, input report byte count, top-level usage value, or binding of that report to `FF01` versus `FF0B` in the inspected path. No E5 status-field validation is established. An E5 alone is not independent settings readback.

Consequently, a matcher checking merely `FF01/FF0B` and feature reports of the lengths used by the sender would still invent the notification collection contract. Polling a feature repeatedly without E5 would also need a freshness proof, because repeated same-command replies can match stale data.

## Hardware queries and bit order

Identity GET is feature `11`, command `06` (`Uat` / `Fat`, **57709–57710**). Its parsed body is:

| Offset | Field |
|---:|---|
| 0–1 | protocol VID, little-endian |
| 2–3 | protocol PID, little-endian |
| 4–7 | firmware version word, little-endian |
| 8 bits 0–2 | connection mode; UI treats 0 as wired, 1 as wireless |
| 8 bit 3 | connection status |
| 8 bits 4–7 | reserved |
| 9 | battery level |
| 10 | charging status |

Initialization **104974–104984** stores an identity if `pid !== 0`. It does not check an exact A7 V2 Pro VID/PID tuple or assert equality with the USB descriptor. An exact returned identity and connection-status expectation remain to be verified before promoting the candidate.

Full settings GET is feature `12`, command `67` (`Rat` / `Zat`, **57711–57735**). The parsed body is 63 bytes:

| Offset | Field |
|---:|---|
| 0 | profile index |
| 1 low / high nibble | wireless DPI index / wireless rate index |
| 2 low / high nibble | USB DPI index / USB rate index |
| 3 | reserved |
| 4–15 | six X DPI values, little-endian 16-bit |
| 16 | enabled DPI count |
| 17 | sensor flags |
| 18 | debounce |
| 19 | sleep |
| 20–43 | six four-byte button records |
| 44–48 | five reserved bytes |
| 49 | rotation value |
| 50 | `val` |
| 51–62 | six Y DPI values, little-endian 16-bit |

The **low-nibble-first** ordering is verified from the embedded binary parser's `generateBit`, **24388–24419**. Because the parser is configured little-endian, the first declared bitfield starts at bit 0; declaration order must not be mistaken for high-nibble-first order. The writer for a complete profile reverses the declared nibble order before its own high-bit-first bit serialization.

## Preservation risks in the UI setters

DPI uses feature `12`, command `40`. The `Bat` serializer begins at **58011**. Its decoded body is `command, usbDpiIndex, gDpiIndex, reserved, X[6], count, diff, Y[6]`; X and Y values are 16-bit little-endian. The UI writer at **99121–99136** sets `diff=255`, sets both active indices to the same UI selection, and copies X into Y unless a local preference says separate-axis editing is enabled. The local `axisY` state is restored from storage at **59741–59742**; it is not a hardware measurement.

A preserving implementation would retain both independent active indices, enabled count, all six X values and all six Y values from hardware, changing only the requested entry or coordinate. The semantic relationship between outgoing `diff=255`, incoming `val` at byte 50, and firmware-dependent separate-axis behavior remains unverified. The UI checks `val` to enable axis controls at **99232–99244**. A full readback can detect an unexpected effect after a mutation, but cannot make an unproved setter safe beforehand.

Polling uses feature `11`, command `41`; serializer `Jat` starts at **58126** and the UI writer is at **102397–102429**. Its fields are `command, usbRate, freeRate`. Rate values are **zero-based indices** into the model/connection list, proven by the render callback at **102602–102605** and the GET index lookup at **102230–102235**. The official UI writes **zero to the inactive connection's rate**. For wired-only preservation, a future adapter must retain the current wireless rate index instead of copying this behavior. It must also avoid the UI's automatic clamping write when a returned index exceeds its rate list.

Profile selection, unused slots, button mappings, sensor flags, rotation, reserved bytes and the inactive connection fields all belong in the preflight snapshot and post-write comparison. There is an actual hardware `67` query; local storage or E5 acknowledgements must never substitute for it.

## Concrete remaining evidence

Before a runtime can be added, obtain the exact wired A7 V2 Pro USB report descriptor and an identity/GET67/E5 trace, or equivalent official firmware analysis establishing:

1. The unique vendor collection, usage, E5 input report ID and exact length, and feature report framing.
2. Exact protocol VID/PID, firmware and connected/wired state expectations for USB `3837:4018`.
3. `diff=255` / `val` behavior and a DPI edit that preserves both independent tables and active indices.
4. A polling edit retaining the other connection's rate, followed by a fresh causally associated `67` reply.

This is an evidence gap, not evidence that M HUB lacks WebHID support or that a native bridge is required. No protected collection has been identified for this candidate. No device was opened or modified, and no vendor JavaScript ran.

The structured [research artifact](../../research/artifacts/mchose-round2.json) records the source, field offsets, exact locators and unresolved gates. Own review verified the raw hash, independent USB picker evidence, bit order, transport lengths and the 63-byte field sum. Runtime tests are not applicable because no runtime was created.
