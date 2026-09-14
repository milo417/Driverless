# ATK / VGN EEPROM configuration support

The ATK and VGN adapters read and change DPI, individual stored DPI stages, the active stage, polling rate, LOD, MotionSync, angle snapping and sleep timeout through WebHID. Both expose debounce with their own source options and a Ripple control setting group. ATK additionally exposes source-gated sensor performance modes. Each additional control appears only when its current response has a supported interpretation. These implementations use independently written codecs derived from static analysis of official JavaScript. No vendor JavaScript or Windows executable was run, and no physical ATK or VGN device was used for verification.

The handshake retains the vendor's four randomized request bytes as a protocol field. The reviewed ATK `e5t`/`getMouseInfo()` path exposes the returned `encryptedData` but does not compare it with the request; an echo rule has not been established, and this field is not device authentication. The adapter instead requires agreement between the USB candidate's wired/receiver connection and the reported transport before any receiver online/identity branch. Receiver identity and configuration are rechecked around writes.

Values outside the displayed DPI/stage/polling capabilities are rejected before enqueueing, perform no HID I/O and leave the connection reusable. Scalar DPI edits apply the entered value to both X and Y in the selected stage; the controls disclose this behavior. Other stages and unrelated configuration bytes are preserved.

## Official source evidence

The downloaded, reviewed sources are [ATK Hub 3.2.24](https://bpcdn.atkgear.com/hub-v3/production/3.2.24/static/index-DepLl9Z8.js) and [VGN Hub](https://hub.vgnlab.com/assets/index-LRMymwW9.js). Exact URLs, byte counts, SHA-256 hashes, model declarations and hashed UTF-8 byte spans are retained in [source-facts.json](../../research/protocol-extraction/eeprom16/source-facts.json). The original vendor bundles remain outside the distributed source tree.

Run `node scripts/research/extract-eeprom16-facts.mjs /path/to/reviewed/downloads` to verify the pinned bytes and regenerate the factual identity tables. The extractor parses JavaScript syntax as data; it does not import or evaluate downloaded code. A changed hash stops extraction.

The ATK source yields 85 admitted CID/MID identities and 118 USB candidates, of which 44 are receivers. These are different counts: a shared receiver is usable only after its attached mouse reports an admitted internal identity. They are not 118 tested mouse models. The selected sensor branches are PAW3395, PAW3395Ultra, PAW3950, PAW3950DM and PAW3950Ultra. VXE R1 is excluded because its persistent configuration and live settings differ. Other sensor branches and NearLink transport mode 8 remain excluded.

VGN scope is Dragonfly F2 Master, USB `3554:fb56` and `3554:fb57`. It does not establish support for every VGN/VXE mouse. USB collection, exact input/output report layout, handshake and live configuration must all match.

## Framing and configuration

Report ID 8 carries 16 payload bytes. The checksum includes the report ID and makes the low byte of the complete sum equal `0x55`. Command 8 reads EEPROM; command 7 writes. Address bytes 2–3 are big-endian, length is byte 4 and data begins at byte 5. The public codec restricts writes to the ten-byte system row at address 0, eight-byte DPI pairs at addresses 12, 20, 28 and 36, and the explicitly implemented control, button, shortcut and macro ranges listed below.

The system row holds checksum-protected polling, enabled-stage count and active-stage values. Each DPI stage has separate X/Y low bytes, packed mode/high bits and a checksum. Editing DPI changes X and Y for only the selected stage. The untouched stage in its pair, all disabled records and all other system bytes are preserved exactly.

The ordinary branches offer 50–26000 DPI in steps of 50. Higher native modes remain readable but are not writable without a model-specific bound. PAW3950Ultra uses the source's nonuniform values: 10–10000 by 10, 10050–30000 by 50 and 30100–42000 by 100. The interface validates the explicit allowed values. Polling options are 125/250/500/1000/2000/4000/8000 Hz, restricted by the transport returned by the handshake. ATK wired modes 6 and 7 add 2000 and 4000 Hz; VGN does not inherit those unconfirmed modes.

VGN's command 14 status 1 explicitly means a fixed-profile device. It is accepted only for that family and command, and the state omits a profile number. Other nonzero status replies fail. ATK uses command 16 CID/MID plus the handshake identity. Receivers additionally require command 3 to report an online mouse and a stable three-byte wireless identity.

## Write verification and limits

Before every change, including DPI/rate changes, the adapter rereads identity, profile, system row, all eight raw DPI records, LOD, the ten-byte function row and (ATK only) the six-byte performance row, and compares every byte with the state shown to the user. New scalar rows are checksum validated and read twice within each snapshot. A changed profile, active stage, table or receiver identity stops the operation before any configuration write. After each bounded write, it issues a separate EEPROM GET, checks the target bytes, then rereads identity and the full snapshot. A write acknowledgment cannot satisfy a read request. Unexpected changes to other bytes also fail verification.

The session serializes operations, validates report IDs, lengths, addresses and checksums, handles DataView offsets, and terminates on cancellation, unplug or timeout. A late device open is closed after cancellation. Unknown receivers, bootloaders, firmware updates, wireless pairing, profile switching and arbitrary EEPROM writes are not exposed. Button and macro support is scoped below.

`tests/hid-eeprom16.test.mjs` exercises independent source-derived wire vectors, exact preservation, stale displayed state, fixed-profile responses, receiver identity changes and transport lifecycle failures using synthetic devices. Passing it establishes software behavior; real-device operation and persistence across reconnect still require hardware observations.


## Additional controls

The additional source evidence is pinned in [control-facts.json](../../research/protocol-extraction/eeprom16/control-facts.json), with source hashes and UTF-8 byte spans for packet classes, setters, sensor routing and UI option tables. No new USB candidates or receiver identities are admitted by this change.

| Control | EEPROM address | Exposed values |
| --- | --- | --- |
| LOD | 10 | ATK PAW3395/3395Ultra: 1, 2 mm; PAW3950/3950DM: 0.7, 1, 2 mm; PAW3950Ultra: 0.7–1.7 mm by 0.1. VGN only exposes the source-mapped 3395/3950 CID/MID options. |
| Debounce | 169 | ATK 0, 1, 2, 4, 8, 15, 20 ms; zero omitted for CID/MID 1,6; 1,15; 1,37; 1,38; 2,132. VGN 0, 1, 2, 4, 8, 10, 15, 20 ms for the identity-gated jm provider. |
| MotionSync | 171 | Boolean 0/1. |
| Ripple control | 177 | ATK and VGN: 0/1, exposed as `rippleControl` group field `enabled`. |
| Sleep timeout | 173 | ATK 30, 60, 120, 180, 300, 1200, 1500, 1800 seconds. VGN 10, 30, 60, 120, 300, 600, 900 seconds. Runtime/API values are minutes. |
| Angle snapping | 175 | Boolean 0/1. |

Each scalar uses two bytes whose sum modulo 256 is `0x55`. ATK's `u5t` writes the entire ten-byte function row at 169; the adapter preserves the other scalars, including ripple at 177. VGN writes only the target two-byte scalar, as its `setDeviceEepromValue` does. ATK Ultra LOD codes 1–11 correspond to 0.7–1.7 mm; ordinary code 1 means 1 mm. These encodings are selected from internal identity and the source sensor table, not a display-name guess.

ATK sleep follows `setMouseSleepTime`: update the function timer at 173, then the six-byte performance row at 181, with sleep enabled at 181 and the matching timer at 183. Both timers store units of ten seconds. The adapter requires an enabled, consistent current sleep configuration before exposing this control, preserves sensor mode at 185, and checks identity plus the complete intermediate snapshot between writes. The pair is not atomic: if the second write fails, the session closes without reporting success and directs the user to reconnect and inspect settings. It does not blindly retry or roll back. VGN's source setter changes 173 only, so the ATK coupling is not applied to VGN.

All new VGN controls require handshake CID 109 or 118 and an explicitly mapped MID from the pinned source sensor table. Unknown CID/MID pairs expose none of LOD, debounce, MotionSync, angle snapping, sleep or ripple control, and their advanced setters reject before any HID I/O. Other source sensor overrides address different USB PIDs and are not borrowed for the two admitted VGN endpoints. Existing DPI/rate behavior is unchanged.

Unknown LOD codes, booleans other than 0/1, unsupported debounce/sleep values, and inconsistent ATK sleep state hide the affected control. Corrupt scalar checksums close the session. Other available controls remain usable when an unrelated scalar is checksum-valid but uninterpreted; its raw bytes are preserved. There is no firmware-version claim or physical-device verification.


The VGN additions use the same pinned SDK SHA-256 `482cbdbd6066d752b009547d0c29a7bdcc12740073f82a9c63cc20c28be2ff2d` and the [global performance UI](https://hub.vgnlab.com/assets/index-DlPRjJI1.js), SHA-256 `7a98107fb9a03672596b9c445b1e19720d37ff80cf245d078e4b074260e1bf1d`. SDK UTF-8 byte 1295628 identifies the `jm` provider; byte 1296790 enables its ripple UI. Debounce and ripple setters at bytes 1325035 and 1325570 call the two-byte scalar writer at 1299006. UI byte 34922 defines the exact debounce list (overrides apply only to other providers), and byte 39299 maps the ripple switch to 0/1. Ripple is already included in the repeated ten-byte snapshot at 169; its new SET changes only address 177 and its checksum. Both additions use invocation/preflight/independent readback comparisons and retain the existing internal-identity gate. Tests cover both USB endpoints and both mapped CIDs, all debounce options, no-op and zero-I/O validation, uninterpreted scalar preservation, ATK exclusion, stale/queued writes, identity changes and ignored SETs.


## ATK performance mode and Ripple control

The pinned ATK `q5t` (Compx) provider independently gets and sets its `d5t` six-byte row at 181. The last scalar pair, address 185, is the performance enum: 0 Basic, 1 Competitive, 2 Competitive MAX. The official UI forwards this value unchanged. It admits MAX unconditionally for internal CID 1; other CIDs require a model-specific minimum firmware entry from an external upgrade table. The adapter therefore exposes `sensorMode.mode` with options 0/1/2 for already admitted CID 1 identities and 0/1 for the other admitted ATK identities. It does not guess the external firmware gate. If the current code is outside the selected options, the whole group is hidden and the raw scalar remains preserved.

A mode change writes the complete row at 181, changing only the enum and its checksum at 185–186. It preserves the current sleep enable and timer byte pairs exactly, including checksum-valid values the adapter cannot interpret as a sleep control. The existing coupled sleep setter conversely preserves the sensor-mode bytes. No additional EEPROM read range or USB identity is introduced.

ATK's GeneralConfig UI exposes Ripple control as a strict toggle and dispatches `setMouseRippleCorrection` to the complete `u5t` function-row setter. The adapter enables the existing `rippleControl.enabled` group for ATK and writes address 169, length 10, changing only the pair at 177. VGN retains its two-byte write at 177. Current codes outside 0/1 hide the group while remaining preserved. Source hashes, enum, setter/getter, UI routing and MAX gate spans are in `atkAdditionalControls` in [control-facts.json](../../research/protocol-extraction/eeprom16/control-facts.json).

Synthetic tests cover the option gate across all 85 admitted ATK identities, representative CID 1 and CID 2 roundtrips, exact packet and memory preservation, no-op and invalid zero-I/O calls, unknown mode/ripple and sleep values, VGN exclusion for mode, stale/queued requests, changed identity/profile, ignored writes and unrelated readback changes. Hardware operation and persistence remain unverified.


## Buttons and macros

The source-confirmed button and macro paths are enabled for the same admitted identities. [button-macro-facts.json](../../research/protocol-extraction/eeprom16/button-macro-facts.json) pins the independent source review. Six four-byte button records at address 96 expose fixed mouse/DPI/scroll actions, keyboard shortcuts and macro bindings. Six 32-byte keyboard shortcut slots start at 256. A keyboard shortcut contains at most two modifiers plus one normal key, with explicit press and reverse-release records. The final left-click binding is preserved. VGN side-button labels remain “Side button 1/2” because physical rear/front placement was not independently established.

ATK has 12 macro slots; VGN has six, and VGN button N binds only macro slot N. Slots start at 768 with a 384-byte stride. The first 31 bytes hold a name, byte 31 is the native action count, and each action stores its following delay in a five-byte record. The editor exposes at most 70 native records (350 bytes) with exact action/delay pairs. ATK supports paired wheel records and delays 1–65535 ms; VGN exposes key, modifier and mouse events with delays 0–65535 ms. Binding modes are repeat 1–249, hold and toggle. Other native modes remain opaque.

Each full snapshot includes button records, shortcut storage and the macro headers plus used payload, read twice. A macro edit verifies the displayed snapshot, captures all 384 target bytes, disables every decoded binding to that slot, writes bounded chunks with the count last, and reads each chunk back independently. Every changed block is bracketed by identity/profile, reference and non-macro configuration checks. Other macro prefixes are compared at transaction boundaries and before restoring references, rather than rescanned for each block. Before each restored reference and before success, a new full 384-byte target read must match the complete plan, including preserved tail bytes. A final protected-state check confirms the reference state after that target read. Delete leaves affected buttons disabled; VGN clears its 384-byte slot, while ATK writes an empty count/checksum according to its setter. Unknown function types or malformed macro bindings prevent editing or deleting macro storage because their references are not established. Users can explicitly remap an unknown button to a supported action before editing macros.

Synthetic tests cover native wire vectors, exact timing, button-slot restrictions, vocabulary, primary-click preservation, reference handling, stale state, and partial-write failure. No physical device or firmware execution was used to verify these additions.
