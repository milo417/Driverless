# Razer captured SET, acknowledgement and readback evidence

## Basilisk V3 USBPcap SET and acknowledgement frames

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

## DeathAdder V3 Pro report transcript with independent GET

A pinned [OpenMouse report transcript](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/captures/razer-deathadder-v3-pro/wired-write-roundtrip-2026-09-15.hex) supplies two contiguous SET → ACK → separate semantic GET → value-reply sequences. The compact [fixture](../../tests/fixtures/razer-deathadder-v3-pro-readback.json) keeps exactly these eight original 90-byte bodies, their hashes, one-based lines/record numbers and source provenance. It does not copy the full transcript or serial-redacted reports.

- Source commit: `ed8f64c66cac4b7666727db4fd20f8f4c981dbab`.
- Transcript SHA-256: `996014784eacb079d4cf2acb2b8d2e308a41e52e9ef250457e83a970e4a44c8d`.
- [Capture README](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/captures/razer-deathadder-v3-pro/README.md) SHA-256: `71796a66d8fad1401ee8a925fc171bc48686ff018644972da7ebda04a7997d49`.
- [Wired results JSON](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/captures/razer-deathadder-v3-pro/wired-write-results-2026-09-15.json) SHA-256: `409b00fe1e8d373194e8cd62be88946ec111c8c3bf11e22ba6a6b276c706721b`.

The README/header report wired `1532:00b6`, Windows 11, firmware “Mouse 2.1”, Node/hidapi/node-hid and control interface `MI_00`. Those are upstream provenance assertions, not identity/interface fields independently extracted from USB packets. The separate receiver transcript is not part of this fixture.

| Setting               | SET / ACK / GET / reply lines                                                                                                                                                                | Observed report-body fields                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Current DPI 800       | [36–39](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/captures/razer-deathadder-v3-pro/wired-write-roundtrip-2026-09-15.hex#L36-L39)     | Transaction `1f`; SET `04/05`, GET `04/85`; seven-byte payload, storage `01`, separate GET axes 800/800 |
| Legacy polling 125 Hz | [144–147](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/captures/razer-deathadder-v3-pro/wired-write-roundtrip-2026-09-15.hex#L144-L147) | Transaction `1f`; SET `00/05`, GET `00/85`; one-byte legacy code `08`, no storage selector              |

The earlier getter pairs at lines 32/33 and 142/143 report 1600/1600 and code `01` (1000 Hz), respectively. The selected four-line sequences have no intervening report and preserve corresponding transaction/class/opcode/length. This supports ordered report-level association; it does not supply USB setup packets, URB ownership, timestamps, physical handles or reconnect markers. Report labels `set report 0` and `get report 0` describe API directions: a semantic GET query itself is sent as Feature SET, followed by Feature GET to retrieve its reply. The first Feature GET after a settings SET retrieves its ACK.

The existing `00b6` candidate's `1f` transaction and profile match these requests without overrides. Two direct production-codec tests compare every outgoing SET and GET byte, accept the original status-2 SET ACK as ready without decoded axes or polling state, and decode only the separate actual GET replies to 800/800 and 125 Hz. Cross-used ACK-as-GET and GET-reply-as-SET fail command correlation. A checksum-valid GET can still report a value different from the user's desired edit; the existing synthetic session mismatch tests retain that comparison and state-publication responsibility.

These are report bodies with report ID 0 stated separately; byte 0 is Razer status, not an added ID prefix. HIDAPI's extra leading ID byte is an API convention, not an observed 91-byte buffer here. No USB `wIndex`, transfer scheduling, complete raw descriptor or `04/86` stage-table query is provided. No fabricated whole-session replay is built from these sequences. Storage `01` and upstream reload claims do not independently prove persistence or a particular reconnect from the selected bytes. Native admission remains outside this evidence: no PID/interface gate, runtime or candidate changes follow, and no macOS physical or browser qualification is established. The earlier Basilisk capture retains its separate USBPcap association evidence and SET/ACK-only scope.
