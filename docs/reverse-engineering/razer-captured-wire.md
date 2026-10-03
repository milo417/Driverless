# Basilisk V3 captured SET and acknowledgement frames

[OpenRazer PR 1703](https://github.com/openrazer/openrazer/pull/1703) publishes a [Basilisk V3 capture archive](https://github.com/openrazer/openrazer/files/7697919/basilisk-v3-pcaps.zip). The compact [fixture](../../tests/fixtures/razer-basilisk-v3-captured-wire.json) retains three annotated SET requests and their actual 90-byte acknowledgements from `tweaking-in-synapse.pcapng`, captured on 64-bit Windows 10 (21H1), build 19043, in 2021.

- Archive SHA-256: `96c472e36f8a18c844b694585a8c55c49c8eeee7c3490206e84136ff175d66f6`.
- Capture member SHA-256: `8c9ad2e08a267ea4532c6e7262118e7ce7afe343bf83c99175530a46b463954c`.

Identity request/completion packets 1/2 establish `1532:0099`, `bcdDevice=0200`; the latter is the USB device revision, not a vendor firmware version. Configuration packets 3/4 contain 109 bytes and identify interface 3 as HID class 3, subclass 0, protocol 0, with a 22-byte report descriptor. All selected transfers belong to that same captured device and interface.

| Capture annotation                   | SET request/completion | ACK GET_REPORT request/completion | Observed SET arguments                                                             |
| ------------------------------------ | ---------------------- | --------------------------------- | ---------------------------------------------------------------------------------- |
| `changing Y sensitivity to 1000 DPI` | 53933/53934            | 53957/53960                       | `04/06`: active stage 1; stages 350/1000, 800/800, 1600/1600, 3200/3200, 6400/6400 |
| `polling rate to 500Hz`              | 71319/71320            | 71321/71322                       | `00/05`: legacy rate code `02` (500 Hz)                                            |
| `brightness to 63/100`               | 81647/81648            | 81649/81650                       | `0f/04`: storage selector `01`, LED selector `00`, raw level `a0` (160)            |

The annotation is attached to each SET request packet. Extraction pairs each request with its completion using USBPcap transfer identity and endpoint, checks successful USB status and lengths, and finds no intervening Feature command before its associated ACK. The fixture copies only the six report bodies and public provenance, identity/interface facts, packet references and annotations. It excludes input events, serials, OS paths, transfer pointers and the full capture.

SET uses USB `bmRequestType=21`, `bRequest=09`; ACK retrieval uses `a1/01`. Both use `wValue=0300` (Feature type 3, report ID 0), `wIndex=3`, and length 90. The captured data stage is the Razer 90-byte body; it does not include HIDAPI's additional leading report-ID byte. Interface 3 does not mean report ID 3.

The production codec tests construct requests independently from the annotated values using the existing `0099` candidate profile, compare every byte, and decode each unchanged captured status-2 ACK as ready for its matching SET. All three captured transactions use `1f`. The existing candidate's DPI transaction remains `ff`; passing explicit `1f` to the generic codec establishes this captured layout without changing session routing. SET table records have zero-based identifiers and do not establish the GET table format.

These ACKs retain the SET opcode and echoed arguments. Each is rejected as a response to the corresponding semantic GET with the same transaction: DPI `04/86`, polling `00/85`, brightness `0f/84`. The inspected capture contains no independent settings GET for these commands. A ready ACK therefore supplies no fresh settings readback, and the session's existing verification requirement remains necessary.

Storage selector `01` is a packet fact, not evidence of persistence across reconnect or power loss. The brightness annotation does not establish a percentage conversion contract; the tested value is raw 160. The approximately 11 ms SET-to-ACK interval does not qualify a shorter delay than the existing 31 ms candidate delay. This public Windows evidence supplies no macOS physical qualification, `00cb` capture, visible lighting result or verified persistence. Production codec, candidates, admission and session behavior remain unchanged.
