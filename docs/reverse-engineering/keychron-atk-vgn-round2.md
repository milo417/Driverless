# Keychron Nape Pro and ATK/VGN source recheck

This round adds a narrowly identified Keychron Nape Pro trackball path and rechecks the current official ATK and VGN web-driver assets. The implementation is based on offline static analysis of downloaded vendor HTML, JSON, and JavaScript. No vendor JavaScript, native program, or firmware image was executed, and no physical HID device was used.

Exact URLs, download sizes, SHA-256 hashes, and hashed UTF-8 byte spans are retained in [keychron-atk-vgn-round2.json](../../research/artifacts/keychron-atk-vgn-round2.json). Byte offsets are zero-based with an exclusive end. The independently written implementation contains protocol facts rather than copied vendor source.

## Nape Pro identity and transport

The official Launcher product API identifies Nape Pro as USB `3434:0440` and category 3, trackball. The official device definition also names it `Nape Pro` with type `trackball`. Launcher asks WebHID for a vendor-defined Raw HID collection with usage page `0xff60` and usage `0x0061`; commands use report ID 0 with a 32-byte payload. This is separate from protected ordinary mouse/keyboard collections. These facts are all required. A generic device exposing the same usage is not admitted as Nape Pro.

The only receiver admitted by this path is the official Keychron Link-KM `3434:d026`. Receiver command `b2` returns three five-byte slots. Each slot contains little-endian VID, little-endian PID, and a status byte at response offsets `2..6`, `7..11`, and `12..16`. A receiver session proceeds only when exactly one active slot reports `3434:0440`. Zero matches, multiple active matches, a different attached product, or an identity change aborts the operation. The separately catalogued Link-KM Type C `3434:d029` is not included because the reviewed evidence does not tie it to this Nape path.

Launcher command `a1` returns the device's firmware protocol string. Launcher builds the string from every nonzero response byte and accepts a returned string; the adapter conservatively requires a nonempty printable string on every full snapshot. The product API listed firmware `1.3.0` on 2026-08-31, but that release metadata is not an exact identity gate: Nape firmware revisions with another nonempty printable protocol string remain eligible after all other identity checks pass.

## Read and change operations

The Nape protocol exposes the active DPI stage, each stored DPI value, stored stage count, polling rate, current orientation, current layer, layer count, firmware string, and battery state. The implementation exposes active-stage selection, stored-stage DPI, polling-rate edits, active-layer selection, and the orientation of the active layer. The official trackball UI uses DPI `400..4000` in steps of 50 and presents five stored stages. Polling replies carry separate wired and receiver capabilities: bit masks are at bytes 5 and 10, and selected exponents at bytes 6 and 11. The bit positions map to `8000, 4000, 2000, 1000, 500, 250, 125 Hz`; the selected rate is `8000 / 2^exponent`. Only returned stages, layers, and rates reported by the connected transport are writable.

The relevant command payloads are:

| Operation | Request bytes | Reply fields |
| --- | --- | --- |
| Get active DPI stage | `a7 21` | stage at byte 2 |
| Set active DPI stage | `a7 22 stage` | no official reply subscription |
| Get stored DPI | `a7 24 stage` | little-endian DPI at bytes 2–3 |
| Set stored DPI | `a7 23 stage dpiLo dpiHi` | no official reply subscription |
| Get stage count | `a7 3c` | count at byte 2 |
| Get polling state | `a7 0d` | masks and selected exponents described above |
| Set polling state | `a7 0e usbExponent receiverExponent` | no official reply subscription |
| Get layer count | `11` | count at byte 1 |
| Get current layer | `a3` | zero-based layer at byte 1 |
| Set current layer | `a7 2d layer` | command-specific `a7 2d` reply |
| Get current orientation | `a7 20` | orientation index at byte 2, multiplied by 45° |
| Set layer-zero orientation | `a7 34 orientationIndex` | no established command-specific ACK |
| Get stored layer orientation | `a7 38 layer` | orientation index at byte 2, multiplied by 45° |
| Set stored layer orientation | `a7 39 layer orientationIndex` | no established command-specific ACK |
| Get firmware string | `a1` | nonzero bytes 1 onward form the string |
| Get receiver slots | `b2` | three VID/PID/status slots |

The official `a7 22` active-stage, `a7 23` DPI-value and `a7 0e` polling setters subscribe only to the transport write observable. The serial transport completes that observable as soon as it queues the output and advances its queue on any input report; none installs a command-specific reply subscription. Driverless therefore treats `sendReport` as delivery only and never accepts a same-command packet as an acknowledgment.

The official `switchAngle(angle)` path passes the current zero-based layer to a wrapper. Layer zero is intentionally selected by a falsy test and uses `a7 34`; layers 1–7 use `a7 39 layer orientationIndex`. The public control edits only the active layer and offers the eight source-defined 45° positions. Every snapshot requires the independent `a7 20` current value to equal the `a7 38` value for the reported active layer. A successful readback updates both values; this keeps full-snapshot comparison strict instead of discarding one view of the same active setting.

The official `switchLayer(layer)` path stores the requested zero-based layer and sends `a7 2d layer`; unlike the other currently exposed Nape setters, its source waits for a matching `a7 2d` reply. Driverless exposes one-based layers through the existing structured setting-group UI. It accepts only the count returned by command `11`. After the command-specific reply, two full snapshots must report the target from `a3`, retain the identical complete `a7 38` orientation table, and report `a7 20` equal to the selected target layer's stored orientation. This proves the linkage that the interface displays without recasting a layer as a mouse profile. The source spans and wrapper decisions are retained in [nape-orientation-source-review.json](../../research/protocol-extraction/keychron/nape-orientation-source-review.json).

Before a scalar change, the session takes two matching fresh full snapshots and compares them with the state captured at the user's invocation. It serializes ownership of the device, validates descriptor and identity again inside the queue, and performs at most one bounded settings `sendReport`. It then obtains two independent full GET snapshots. Both must contain the requested value, preserve every other observed setting, and retain the same direct or receiver identity. A no-op returns without sending a SET. Timeouts, abort, unplug, malformed replies, stale displayed state, a changed receiver slot, current/per-layer orientation disagreement, or disagreement between either readback stops the operation.

The later [fixed observed-count table](nape-fixed-table-20261021.md) is a separate multi-row operation: each changed enabled row receives one SET, a target GET and two complete snapshots before the next row. It preserves all five stored words and stops on failure without retry or rollback; an earlier row may already have changed.

### Nape response correlation and timing limits

The `a7 24` stored-DPI reply does not echo the requested stage, and the `a7 38` stored-orientation reply does not echo the requested layer. Serial requests and two matching complete snapshots reduce the chance of accepting a delayed or duplicated reply for another request; they cannot provide a transaction identifier that the wire format lacks. This remains a protocol ambiguity rather than a cryptographic or physical-device identity guarantee. Published Nape state keeps `identityVerified:false`.

The reviewed source does not establish a command-specific completion signal for DPI, polling, or orientation SET. The orientation setter creates a filtered response stream but applies an ignore-elements operator before subscribing, so the stream cannot emit a successful value; its completion still comes from the write observable. Layer SET is the documented exception and requires its matching reply. Driverless starts independent GET readback after send completion or that layer reply, and closes the session if post-write snapshots disagree with each other or with the expected result. Actual device settling time has not been measured. The absence of an established ACK on the other setters does not establish a particular sleep duration, so no guessed fixed delay is added. Protocol analysis and synthetic tests do not establish physical-device timing or persistence.

## M6 on the shared Link-KM Type C receiver

The official product API names USB `3434:d029` **Keychron Link-KM Type C** and classifies it as a receiver. Its `FFC1:0001` collection selects the mouse protocol, not a particular paired retail model. The official Launcher explicitly queries the receiver's active subdevices and loads the corresponding product definition before creating mouse controls. The previous M6 protocol candidate accepted a validated B3 status without that paired-model check; this round closes that gap while retaining the direct wired `3434:d060` path.

For `FFC1:0001`, the official receiver query is a 20-byte B5 report beginning `03`; its B6 response begins `03`, carries a slot count at byte 1, and contains three five-byte slot positions starting at bytes 2, 7 and 12. Each position stores little-endian VID, little-endian PID and an active-status byte. Driverless admits count 1–3, status 0 or 1, and exactly one active slot identifying `3434:d060`. Active slots outside the reported count, another product, multiple or no active devices, malformed replies and unsupported queries are rejected before settings writes. Receiver B6 descriptors must contain at least 17 bytes so the complete slot layout can be checked; the existing upper bound remains 63. These are conservative admission bounds, not a newly observed physical descriptor.

Each receiver B3 status read is bracketed by B5 `03` identity queries, whose entire raw payloads must agree. Both independently read status snapshots include the complete identity payload, including inactive slot information and otherwise unknown bytes. Invocation-time comparison, pre-write freshness checks and post-write readback therefore bind settings to the same identity. A valid but changed identity requires an explicit fresh read before a new edit; an invalid identity ends the session. A change after SET fails without publishing success or sending another settings write. Read-only identity commands on B5 are distinct from the B5 `40`/`41` settings mutations.

The official source also independently confirms that both DPI and polling setters create exactly 20 payload bytes and send them on B5 without padding to the descriptor's maximum report size. This change retains those 20-byte packets. Descriptor capacity alone is not evidence that a different payload length is required.

These facts were checked against the pinned `main.66f2309431d82464.js`, SHA-256 `1156d960dc55e42b475615a0e48ab40b1f7f56b21fe06edac94140121f1715d8`. Relevant zero-based UTF-8 ranges include the receiver command class at `1859625..1860310`, receiver product dispatch at `3430200..3433430`, and the direct receiver query at `3433371..3435440`. The 20-byte DPI and polling setters appear at `1831825..1832240` and `1837683..1838060`; the transport passes its payload directly to `hidRaw.sendReport` in `1603830..1604130`. The separately retained `product-875876393.json` records the receiver identity. No private code or live device data was transmitted for this review.

Synthetic tests cover active-stage selection, other paired products, multiple or absent active slots, invalid counts/status/lengths, unsupported queries, identity movement during reads, stale and queued actions, post-write swaps, cancellation and unplug. `hardwareVerified:false` and `identityVerified:false` remain unchanged: the source-backed controls and paired identity gate do not imply a local physical-device test or authenticated firmware.

## ATK and VGN recheck

The [current ATK Hub page](https://hub.atk.store/) references `/assets/index-BE5kncBT.js`, fetched from the same `hub.atk.store` host. The downloaded current asset is 3,235,097 bytes with SHA-256 `b52c43da2a40fb022c3ea39c3b0b71104538ca64668d779d09410213cadc902e`, which differs from the explicitly versioned and previously reviewed ATK Hub 3.2.24 asset. The old 3.2.24 URL still returned the pinned 16,366,976-byte source with SHA-256 `41835541a8a1ea564aedb71268746304c70aefb40cfd9eb40826f56b4230a7a4`. Its source-derived identity and EEPROM facts remain the authority in [source-facts.json](../../research/protocol-extraction/eeprom16/source-facts.json); this recheck does not claim that the changed current asset was protocol-audited. The current ATK fetch encountered an expired TLS certificate and used `curl -k`; its recorded hash identifies the received bytes but does not replace successful TLS validation. The retained headers record the fetched response.

The official VGN Hub still references `/assets/index-LRMymwW9.js`. The downloaded 3,115,240 bytes are byte-for-byte identical to the already reviewed source, SHA-256 `482cbdbd6066d752b009547d0c29a7bdcc12740073f82a9c63cc20c28be2ff2d`. Consequently the scoped ATK/VGN EEPROM protocol, model identities, preservation rules, and limits documented in [atk-vgn-write-support.md](atk-vgn-write-support.md) remain unchanged.

Software tests use synthetic HID devices and source-derived vectors. They establish codec, lifecycle, identity, preservation, and verification behavior; real-device operation and persistence across reconnect remain unverified.
