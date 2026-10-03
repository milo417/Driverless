# Experimental macOS native Razer access

The native Bridge targets only wired Basilisk V3 `1532:0099` and Basilisk V3 35K `1532:00cb`. It reuses the existing Razer session through a real HIDAPI transport. A published Windows capture of `1532:0099` now supplies a complete interface-3 report descriptor that passes the unchanged parser offline. This does not establish that either retail mouse passes native admission or operates correctly on macOS. Physical compatibility, visible lighting behavior and persistence remain unverified.

## Pinned transport facts

[OpenRazer mouse routing](https://github.com/openrazer/openrazer/blob/eea6927e6620a402b3120097baba5077826f8144/driver/razermouse_driver.c#L101) selects USB interface **3** for these models. Its [common transfer implementation](https://github.com/openrazer/openrazer/blob/eea6927e6620a402b3120097baba5077826f8144/driver/razercommon.c#L20) uses Feature SET_REPORT/GET_REPORT, report ID 0 and a 90-byte body. Interface number 3 is not report ID 3. Linux USB control transfers do not prove that macOS exposes or accepts the same report on an IOHIDDevice.

[HIDAPI 0.15's public interface](https://github.com/libusb/hidapi/blob/hidapi-0.15.0/hidapi/hidapi.h#L419) requires a leading report-ID slot, including for unnumbered reports. The worker passes exactly 91 bytes: zero followed by the 90-byte Razer body. Both native calls must return 91; receive must retain zero in the report-ID slot. Negative, zero, short, long or mismatched-ID responses fail. No padding, byte-shifting heuristic or native resend recovers them.

The [macOS backend](https://github.com/libusb/hidapi/blob/hidapi-0.15.0/mac/hid.c#L1101) strips the leading zero before the OS SET call and restores the API count for an unnumbered GET. The returned SET count establishes API completion, not a vendor acknowledgement or accepted setting. Existing Razer command/transaction checks and independent GET readback remain necessary. These synchronous Feature calls have no timeout argument; the child process supplies the cancellation boundary.

HIDAPI 0.15 reads the macOS interface number from IOHID metadata or a bounded parent search. Missing interface metadata is rejected. [OpenRazer issue 2919](https://github.com/openrazer/openrazer/issues/2919) includes an interface-3 Linux path for V3 35K, but does not provide the missing usable raw descriptor or qualified macOS exchanges. It is supporting context, not proof of native compatibility.

## Captured Basilisk V3 descriptor evidence

[OpenRazer PR 1703](https://github.com/openrazer/openrazer/pull/1703) includes the public [Basilisk V3 USB capture archive](https://github.com/openrazer/openrazer/files/7697919/basilisk-v3-pcaps.zip). The `plugged-in.pcapng` member records Windows 10 (21H1), build 19043, in 2021. Device descriptor packets 25/26 identify `1532:0099` with USB `bcdDevice=0x0200`; this release field is **not a vendor firmware version**. Configuration packets 29/30 return 109 bytes and declare the report descriptor lengths below.

| USB interface | Report request/response packets | Requested bytes | Returned / configuration-declared bytes |
| ------------- | ------------------------------- | --------------- | --------------------------------------- |
| 0             | 55 / 56                         | 143             | 79                                      |
| 1             | 61 / 62                         | 223             | 159                                     |
| 2             | 67 / 68                         | 125             | 61                                      |
| 3             | 73 / 74                         | 86              | 22                                      |

Interface 3's GET_DESCRIPTOR request has `wValue=0x2200`, `wIndex=3` and `wLength=86`. Its 22 returned bytes exactly match the HID descriptor's `wDescriptorLength=22`; the larger requested length does not make this captured descriptor incomplete. Those bytes declare one Consumer `0x0c:0x01` Application collection, with an unnumbered Feature report of 8 bits × 90 fields (720 bits). The Feature's constant flag is preserved in the captured bytes and counted by the existing parser. Offline production admission accepts this interface and refuses the captured descriptors for interfaces 0, 1 and 2 without changing the gate.

The [compact regression fixture](../../tests/fixtures/razer-basilisk-v3-captured-descriptors.json) contains all four exact descriptor payloads, their SHA-256 hashes, packet references and length provenance. Archive SHA-256 is `96c472e36f8a18c844b694585a8c55c49c8eeee7c3490206e84136ff175d66f6`; `plugged-in.pcapng` SHA-256 is `f34ba8a59b47b2b8cb3235798096d253504916c23ddec694b25b683954c1f7d7`. Extraction matches the report GET_DESCRIPTOR requests to their USBPcap responses and checks each actual payload against its configuration-declared length. The fixture excludes the full archive/capture, device paths, serials and captured input events.

This establishes a real captured `0099` descriptor regression, not macOS HIDAPI behavior, current retail firmware coverage, settings read/write success or physical qualification. No complete `1532:00cb` descriptor is supplied by this capture. Both exact models still require the native metadata, descriptor and protocol checks on the selected macOS handle.

## Native admission

`RazerCandidate.nativeAccess` owns the explicit native model/transport facts. The build derives the C allowlist from that owner. Browser-access classification and optional brightness or Smart Reel availability do not infer native eligibility.

The selected native record must have the allowed vendor/product, USB bus and interface 3. Inventory IDs map to exact native paths inside the worker. Inspection and retained opening re-enumerate and compare metadata before opening that path, then compare the opened handle's metadata. Duplicate or changed paths fail; there is no grouping by serial or fallback to another same-model interface.

The parser consumes the actual raw descriptor. Its deliberately narrow gate requires a complete descriptor shorter than the 4096-byte read capacity; bounded, balanced short items and collections; inherited global state with checked PUSH/POP; and exactly 720 Feature0 bits across the entire descriptor. Constant bits count. Input/Output fields do not contribute to that Feature total. Explicit report IDs, unsupported constructs and protected keyboard/system/security ancestry are refused. The returned collection tree represents actual parsed items and must pass the existing Razer admission as `declared-feature`. The browser's descriptor-free mouse probe is unavailable to native access.

Inspection closes its handle. The existing Razer factory receives that genuine metadata with an unopened native transport. Its normal connect opens the selected path again and compares the full descriptor against inspected evidence before any Feature command. A changed or malformed descriptor retires the handle. This ordering preserves the existing session's open ownership without inventing an already-open WebHID device.

## Semantic settings boundary

The browser sends explicit settings operations to the companion. Raw HID buffers never form an HTTP API. The companion invokes existing Razer methods for DPI, stages/table, active stage, polling rate and the reviewed overall-brightness and [Smart Reel preference](razer-smart-reel.md) groups. Current Razer states use the existing legacy setters; the Bridge adds no unused DPI operation registry.

An authenticated owner has one admitted selection, opened generation and accepted observation revision. Writes require that revision, explicit confirmation and a unique operation ID. Consumed write IDs remain consumed for the opened generation; bounded ledger exhaustion refuses further operations. State changes inside the protocol do not advance the external revision until a complete operation's readback is accepted.

Actual write-phase events cross the HTTP stream, followed by one terminal `WriteResult` or structured device error. The client accepts a successful result only after a complete, bounded, correctly correlated stream ends. Truncation, trailing frames, wrong ownership or lost write responses invalidate usability and preserve uncertainty. No retry replays a settings SET. The existing full readback determines success; desired values and SET acknowledgements never substitute for it.

Revocation invalidates ownership and pending native work synchronously, then stops and reaps the child. A blocked open or Feature call cannot delay revocation behind a queued close. Terminal write errors preserve the core's `mayHaveChanged` result and any actual sending phase even when a disconnect event arrived before the writer settled. A process-local owner does not exclude another native application.

## Physical evidence still missing

For each exact mouse model, qualification requires actual macOS enumeration and interface metadata, the complete raw descriptor, exact native return counts, required GET replies with OS/library/device-version context, and an explicitly consented changed-value SET followed by distinct GETs. Visible brightness and Smart Reel wheel behavior, disconnect during operations, reconnect and another application's interference also need physical observation. Persistence needs its own test before being promised. A descriptor refusal is evidence to inspect, not authorization to bypass admission.

The narrower raw-descriptor policy may refuse an otherwise usable retail device. No accepted descriptor exception is assumed in advance. Windows and Linux native settings support require separate backend and descriptor review. Hosted HTTPS-to-loopback browser permissions remain a separate unverified integration boundary.

## Structural decision

Refactor exact-path opening into one C owner, semantic operation lifetime into the existing controller, browser connection/authentication into one connection object, and session construction into an explicit HardwareSession selection. Delete superseded inspector-local fetch and cleanup paths. Retain the existing Razer codec/session, write gate, independent readback, draft stores, diagnostic guards, Rapoo descriptor-only inspection and Bridge-only connection policy. The new transport and RPC client each own a necessary external boundary; neither duplicates protocol decisions.
