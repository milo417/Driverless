# be quiet information admission, 2026-10-21

The native mode-route blocker is now resolved for one exact operation: an empty anonymous session0 DEVICE_INFO3/GetDeviceInfo1 query. A minimal read-only `bequiet-info` codec/session and independent synthetic tests are implemented and registered, including candidate metadata and research harness inventory. No real device, vendor program or firmware was executed.

The direct scope is USB `373f:0003` Dark Perk Ergo and `373f:0005` Dark Perk Sym, with exactly one childless top-level collection `ff00:1`, exactly Input0/Output0 each64 bytes as one 8-bit/count64 item, and no features or additional reports. This gate is based on the actual29-byte descriptor embedded in both original1.34 firmware payloads, not a captured live descriptor. Updater IDs0004/0006/0008, dongle0007, other IDs and descriptor variants are rejected.

Every read sends exactly two independently numbered empty identity GETs. Both replies must have64 bytes, validCRC16, sequence0, session0, status0, matching nonzero request ID, feature3, command1, declared length14 (exactly8 identity bytes), and the complete source-reviewed identity initializer: model3/5, revision2, one MCU, raw version `00 00 34 01`. The complete replies are compared after masking only the changing request-ID and CRC bytes. Unknown padding is retained and compared. Telemetry publishes nominal firmware `1.34.0`; raw identity is retained in the technical protocol string. This is not authentication of the complete firmware image.

No OpenSession, CloseSession, KeepAlive, mode switch, settings GET, battery GET or configuration setter is exposed. The old negotiated-session cleanup blocker remains a reason not to add those operations. Request IDs are monotonic on the actual HID object across session replacements and never wrap. When fewer than two remain, reading stops before a new cycle; a fresh device connection/HID object is required. This conservative limit avoids matching a delayed response from an earlier cancelled session. Opening, cancellation, late open, timeout and close ownership use the shared owned-close lifecycle. A failed or pending HID close remains reserved and retryable; it is never described as QLink lease release, because this adapter allocates no QLink lease.

## Exact native closure of the alternate route

All41 relevant code/data spans were checked byte-for-byte in **both** independently hashed Ergo/Sym radio payloads. Their complete images differ in eleven bytes, recorded in the artifact. Correct runtime base is `0x0e07e000`. Original web framing explicitly places feature3 at request byte5 and command1 at byte6; an empty request declares length6 at byte0. USB OUT always creates internal event3, so that byte0=6 is not interpreted as internal event6.

| File offset | Source fact |
| --- | --- |
| `4d84..4db8` | Vendor HID OUT copies at most64 bytes into internal event3. |
| `5722..573e`, `4e38..4ea0` | Mode0 uses checked QLink; nonzero mode copies the raw request into event4 and the64-byte completion queue. |
| `56fc..5722`, `130ec..13108` | Event4 forwards the unchanged payload through vendor object `0e0a01c0` and its USB HID output API. |
| `221c0`, `240d0`, `12e70..12f00` | The exact object's API points to buffer/IN-endpoint submission; it does not dispatch payload opcodes. |
| `54d8..5522`, `23354`, `23a74`, `23b84` | Initialization joins this object, its original vendor descriptor, and its precise IN-completion/OUT callbacks. |
| `12d34..12db4`, `4db8..4e38`, `56f0..56fc` | IN completion consumes the queued copy and produces event5. |
| `6e84..6ea8` | Event5 tests packet byte5 for feature2; feature3 returns0 before any DFU call. |
| `1ecb8..1ecd0`, `20da4..20ddc` | BSS zero initializes both callback `23006c9c` and mode `23009376`; initialized data copying ends before them. |
| `5398..54d8`, `4f7c..4f7e` | The real mode dispatcher installs `BX LR` into the callback before command5 sets mode1. |

Thus the alternate route echoes this empty identity request rather than treating it as a configuration/DFU command. The echo has validCRC and matching header fields, so correlation alone is insufficient: its zero-length body **must be rejected**, and the new codec requires the exact8-byte identity. The normal route's native command1 copies exactly8 bytes and does not require OpenSession; session0 cannot refresh a nonzero allocated SID1..3 timer.

The mode-setting event6 transport origin, upgrade exclusivity and exit/reset lifecycle remain unknown. No inference about those operations is needed to send this narrowly checked identity GET through either reviewed branch. Callback review includes exact literal references, adjacent-global accessors, startup initialization and setter ordering; it is bounded static control-flow review, not a formal alias or arbitrary-memory-corruption proof. No configuration GET is covered by this result.

## Verification and files

`node --test tests/hid-bequiet-info.test.mjs`:44 synthetic tests pass, including registry dispatch. The fixture imports no production codec and asserts every outgoing byte belongs to the sole allowed GET. Tests include strict descriptor/model gates, all eight identity fields, validCRC empty echo, response association/status/CRC errors, unknown-padding drift, delayed duplicate replies, send completion, cancellation before final publication, unsolicited input, request-ID exhaustion, failed/late opens, failed/pending closes and ownership isolation. Targeted TypeScript and ESLint checks pass. Independent native review rechecked both original images and all41 spans, plus510 legal model/request-ID echo combinations. Its descriptor-width finding was resolved by requiring the original single8×64 item; equivalent total-bit arrangements are rejected.

Implementation: `lib/protocols/bequiet-info-codec.ts`, `lib/protocols/bequiet-info-session.ts`; independent fixture: `tests/helpers/bequiet-info-device.mjs`. Exports are `matchBequietInfoAdapter` and `createBequietInfoSession`; adapter ID is `bequiet-info`.

The current native reproduction command is:

```text
python3 .mouselab-local/strengthen-goal-20261021/bequiet-mode-followup/verify.py
```

It verifies original SUIT/radio hashes, all41 spans independently on each model, original web byte-position/builder excerpts, direct calls, callback/object/descriptor tables, BSS initialization, bounded mode/callback references and independently encoded echo-versus-identity frames. Full exact hex, hashes, offsets and the source paths are also included under `modeFollowup` in `research/artifacts/bequiet-info-admission-20261021.json`. Corrected disassembly and local reproduction sources are under `bequiet-mode-followup/`. The prior proof-folder disassembly retains historical labels that were0x2000 too high. The earlier `build_evidence.py` emits the initial historical report; use the current verifier for this follow-up rather than overwriting the current artifact with that historical generator.

## Earlier admission record, retained as history

The following records the earlier blockers and findings before the additional native closure above. Its statement that the alternate consumer remained unknown has been superseded; its negotiated-session recovery limitation remains valid for any future session-allocating implementation.

Runtime admission remains blocked. This follow-up resolves direct model/descriptor evidence and identifies a native anonymous GET path, but also finds an upstream mode-dependent forwarding path whose effects are not established. No new `bequiet-info-session` or registry entry is added. Existing research implementations, shared metadata and UI remain unchanged.

Only retained original files were read as inert data. No vendor JavaScript, firmware or installer was executed; no browser, external fetch or hardware I/O was used.

## Direct identity and embedded descriptor

The original web bundle `.mouselab-local/driver-downloads-20260910/web-round3/bequiet/927fe739f427ef7c.js` has SHA256 `927fe739f427ef7cec854a402a421738c765c421cd8c227fa450fae317d0812a`. Its model table maps model3 to Dark Perk Ergo and5 to Dark Perk Sym. The real device factory maps USB `373f:0003` to `Td` and `373f:0005` to `Q5 extends Td`; receiver `0007` uses a different HUB route, while `0004/0006/0008` are other updater-related classes. Virtual-device factory defaults are not identity observations.

The direct HID predicate checks the first collection's usage page `ff00` and output/feature availability. It does not fix a usage number. The real factory passes the first output report item's count to the packet factory;64 is a default, not proof that every descriptor variant is64. The frame source nevertheless explicitly defines default64-byte frames, report ID0 and CRC16.

New firmware inspection parses the retained `.suit` containers as bounded CBOR, extracting nested `#radio` byte strings without executing them:

| Original container | SHA256 | Extracted radio bytes |
| --- | --- | --- |
| Ergo1.34 | `d5e127b94069fc028763d15dc6441df3f289c4ac09ca7129c5946f9f8a61f865` | 170964 |
| Sym1.34 | `d995278b20903dfc1a89c2f92dcd3351d55d900db4997c1ab9ec30de8c23dfca` | 170964 |

Each radio payload contains this29-byte HID report descriptor at file offset `0x23ab8`:

```text
06 00 ff 09 01 a1 01 15 00 26 ff 00 75 08 95 40
09 01 81 02 75 08 95 40 09 01 91 02 c0
```

It defines vendor usage page `ff00`, usage1, one application collection, Input0 and Output0 each64 bytes, with no feature item. These are actual bytes embedded in original firmware, **not a captured live descriptor**. A future conservative live gate can require this exact shape on the direct USB IDs and reject additional collections/report variants. Separate keyboard/consumer descriptors follow in the image and must not be admitted as the vendor control channel.

USB device-descriptor templates at radio offsets `0x25008` and `0x2501c` contain VID373f and the appropriate PID0003/0005. These templates contain dynamically completed fields and are not claimed as complete captured USB descriptors. The exact product string is at `0x24fc0`. The8-byte device-info initializer at `0x250ec` is `03 00 02 01 00 00 34 01` for Ergo and `05 00 02 01 00 00 34 01` for Sym: model3/5, revision2, one MCU and source version fields corresponding to1.34.0. The artifact records their offsets in the original SUIT files as well as the extracted payloads.

## QLink ownership lifecycle

The original web path is explicit:

1. OpenSession sends ROOT feature1/command1 on session0, with a random10000..99999 connection token as u32le and client type Web2.
2. The reply decoder reads connection ID u32le, assigned session ID, active/inactive state and timeout. The caller stores them. The original source does not compare the returned connection ID to the sent token, so nonce correlation must be a new admission check, not an asserted original guarantee.
3. GetSupportedFeatures returns a count followed by feature/version pairs. ROOT versions1 and2 have different keepalive-start conditions. `Td.readConfig` opens the session, reads battery/serial/QLink/device info/features, then reconsiders keepalive after feature negotiation.
4. KeepAlive is ROOT1/command3 with the assigned session and no ordinary setting payload. The source schedules it at reported timeout/2. It does not establish a firmware guarantee that lease expiration or every interruption is recovered safely.
5. CloseSession is ROOT1/command2 with the assigned session ID also supplied as payload. Only after a successful reply does the web code clear the session and close the HID handle. GetActiveSessionInfo returns ID/timeout/client type, not the original connection token.

The shortest successful read could open, read identity twice and close before timeout/2, but that does not solve an OpenSession response that arrives late or is lost. The assigned ID and timeout are available only in the reply; the source accepts timeout0 and does not establish a positive lease or its start instant. With no assigned ID, a caller cannot safely target CloseSession at its own allocation. Closing WebHID cannot be reported as successful QLink release. The web queue's timeout is a `Promise.race` that does not abort the underlying command, and is not a cleanup proof.

No generic session ID is fabricated, no other active session is borrowed or closed, and no RequestStateChange/SendStateChangeDecision command is proposed to steal ownership. The retained Windows installer remains previously unexpanded Inno6.3 material; it adds no lifecycle guarantee here.

## Native anonymous GET path and its hidden precondition

Thumb disassembly of the original Ergo radio image uses the independently verified base `0x0e07e000`. Raw file offsets and bytes in the artifact are authoritative; no firmware was emulated. Corresponding Sym descriptor/model bytes were separately checked; no unexamined Sym control-flow equivalence is claimed.

The normal native path supplies useful evidence:

- `0x0e084af0` requires64 bytes and validates CRC16 initialffff/polyA001 over the first62 bytes.
- Central dispatcher `0x0e084d24` decodes session/header, invokes `0x0e085270`, and selects features. The native feature3 entry is verified by its TBB table and calls `0x0e08634c`.
- `0x0e085270` compares the incoming session ID against three session records and clears only a matching elapsed counter. The allocation paths use nonzero IDs1..3. Thus a session0 query cannot refresh an existing nonzero session's counter. It may touch an unused zero-ID slot; that is not an active owner refresh.
- DEVICE_INFO command1's verified TBB target is `0x0e086398`. It copies8 device-info bytes into the response, sets status0 and returns. There is no session/active-owner check or configuration write in that handler.
- `0x0e0848d0` serializes the incoming session plus status/request/feature/command and payload; `0x0e084b7c` creates the fixed64-byte frame and CRC. This is stronger than assuming missing web validation means session0 is allowed.

However, the upstream handler at `0x0e083722` reads **mode byte RAM `0x23009376`**. If it is zero, `0x0e083a1c` calls that checked QLink dispatcher. If nonzero, the64-byte input is passed to `0x0e082e38`, which copies it into type4 queue messages for an alternate downstream processor/path. That downstream interpretation, including whether the same byte sequence remains a harmless information read, has not been established.

A separate native first-byte command dispatcher at `0x0e083398` has a verified command5 table entry `0x0e083476`, which writes1 to the mode byte. This proves an entry trigger at the function boundary. **The caller/transport trigger, whether command5 is exclusively part of firmware updating, and its complete entry conditions remain unknown.** No exit/reset operation, proven automatic clear, read-only mode query or live descriptor difference has been established. The byte's RAM location does not by itself prove a usable cold-boot precondition. It must not be described as “upgrade mode only” or presumed zero because this adapter would not set it.

This hidden condition prevents admission even for anonymous session0 reads: exact VID/PID/descriptor does not establish the mode before the first output frame, and validating a later response cannot undo an unsafe interpretation of that first frame. Sending a mode-switch packet just to obtain information would introduce another unproven state change.

## Reproduction and next boundary

Run these local scripts; both only inspect inert bytes:

```text
python3 .mouselab-local/strengthen-goal-20261021/bequiet-proof/inspect_suit.py
python3 .mouselab-local/strengthen-goal-20261021/bequiet-proof/build_evidence.py
```

The first extracts nested CBOR members and records original/extracted hashes. Ergo/Sym consume their entire outer CBOR containers. The separately inventoried dongle has one trailing byte, retained explicitly; no dongle runtime claim follows. The second verifies12 exact original web excerpts, two original firmware hashes, both embedded vendor report descriptors, device-info initializers,11 native byte ranges, three dispatch targets and both references to the mode global. Its output is `research/artifacts/bequiet-info-admission-20261021.json`. GNU objdump output is retained locally as `ergo-radio-thumb.txt`.

The next bounded firmware task is precise: trace the command5 dispatcher caller and alternate type4 consumer, then prove either that anonymous DEVICE_INFO/1 is read-only in both routes or that a safe observable precondition excludes the alternate route. A safe QLink owner-recovery mechanism could instead reopen the negotiated-session approach. Until one is proven, retain the existing offline/injected research implementation and no information adapter.

### Address-map correction

The earlier disassembly labels used base `0x0e080000`, which was `0x2000` too high. The corrected base is `0x0e07e000`: all eleven absolute event-table pointers at file `0x5678` resolve to their actual case blocks, and reset vector `0x0e08d6a9` resolves to file `0xf6a8`, whose startup clears CONTROL and issues ISB. All addresses above are corrected. Original file offsets, bytes and hashes are unchanged; the admission blocker remains unresolved.
