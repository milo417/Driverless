# Sony INZONE / be quiet read-only admission, 2026-10-21

Sony's wired Mouse-A is the stronger bounded candidate. A new `sony-inzone-info` factory reads actual identity, three raw firmware fields and the active profile, using two independent device-information GETs. It is registered as a wired information-only runtime. Existing INZONE and be quiet research sessions are unchanged. There was no hardware I/O, vendor code execution, firmware execution, browser use or network fetch.

## Original evidence recovered

The retained Sony web source is `.mouselab-local/brand-acquisition-20260912/two-hour-195816/inzone/raw/dda8d2e74411-main.b792e1a8.js`, SHA256 `08a7f4f6e49b3cc3179ad3d096ae51b4c01c134d5aaa14836ca3197ef8116e86`. Its source constants identify Sony `054c:0fae` wired and `054c:0faf` receiver. `Hr.open()` installs the input listener and opens the HID handle; `Kc.getDeviceInfo()` directly enqueues ordinary GET command `a0`, index `00`. This bounded read path does not call a mode command, settings command, keepalive, session negotiation or save. The original queue paces mouse sends by 40ms. Its retry behavior is deliberately not copied.

`eo.toUint8Array()` creates a 64-byte output body and `Kr.sendReally()` calls `sendReport(0, body)`. `zo.verificationReport()` checks exactly 64 input bytes. Input/output headers contain command, index, profile/part and declared length. `Al` accepts device information with declared length18: PID u16le, VID u16le, mouse firmware bytes4..7, USB-dongle firmware8..11, RF-dongle firmware12..15, current profile16, SKU17. Profiles1..4 and SKU0/1 have explicit source enums. SKU1 selects the FNATIC/GM1.1 family label; GM1.1 is not the firmware version.

A new static IL analysis of retained original `inzonehub.dll`, SHA256 `77082a578f25b2ef6722e256fd7f53de0d69678a8c852a7aaf4e8f569c542a5f`, resolves values that the prior audit left unresolved. No assembly was loaded or executed:

- `UsbCommunication::.cctor`, method row4466, RVA `0x49620`, file `0x47820`: `USAGE_PAGE_MOUSE_WIRED_EVT=0xff00`, `USAGE_PAGE_MOUSE_DONGLE_EVT=0xff90`, `REPORT_LENGTH_KEYBOARD_MOUSE=65`, `REPORT_ID_KEYBOARD_MOUSE=0`, `SEND_INTERVAL_MOUSE=40`.
- `MouseCommunication::get_UsagePage`, row4307, RVA `0x45d4f`, file `0x43f4f`: protocol256 selects the dongle usage-page field; the other branch selects the wired field.
- `KeyboardMouseCommunicationBase` report-length and report-ID getters, rows3958..3961, read those shared native fields. Native buffer sizing is corroborating evidence; the WebHID body size64 comes directly from the web serializer and input validator.
- `UsbCommunication::OpenPort`, row4452, applies the virtual usage page, input/output report lengths and IDs to its serial transport. This is a real routing predicate, not an unused constant.

The JSON artifact retains all original source hashes, exact UTF-8 excerpt intervals/hashes, raw native method bytes/hashes and parsed IL. `.mouselab-local/strengthen-goal-20261021/inzone-info/build_evidence.py` rechecks three original hashes and the five independently asserted static constants with dnfile/dncil, without invoking vendor functions.

## Admission policy and actual reads

There is **no retained raw HID descriptor capture**. The gate is a conservative policy derived from the original web enumerator and native routing, not a claim to have reconstructed the complete descriptor. It requires exact wired USB identity `054c:0fae`, exactly one top-level collection on usage page `ff00`, exactly one Input0 and Output0 each totaling64 bytes, no child collection and no feature report. Every item count/size is checked. The collection usage must be a legal integer0..65535; neither original implementation establishes a fixed usage number, so none is invented. This may reject real descriptor variants pending further evidence.

Only the wired candidate is admitted. Receiver `0faf` is excluded: the native usage-page proof does not establish whether the live device-info PID reflects the receiver or its paired mouse, and receiver connection/liveness semantics deserve a separate admission contract.

`createInzoneInfoSession` requires actual `open`, `close`, `sendReport` and event APIs, explicit `confirmRead`, and takes ownership only immediately before opening. Its only transmitted frame is Output0 with64 bytes `a0 00 00 00`, followed by60 zero bytes. A 40ms delay precedes each request. Header command/index/profile/part, declared18-byte length, device-error envelope, actual returned PID/VID and profile/SKU are validated. Two complete18-byte payloads must match before publication. All-zero firmware identity is conservatively rejected. Firmware is published as three explicitly named raw hex fields, avoiding an unproved semantic-version transformation. Profile is published as the observed value, not a guessed default. No DPI, polling, bindings or sensor capability is projected.

The original battery GET reports categorical values0..3, not a demonstrated percentage. This runtime does not query battery or charging and does not invent a percentage. Firmware data for the dongle fields is retained in the combined device-information result; it does not prove a connected receiver or turn this into a receiver adapter.

Operations serialize; send completion and response completion are both required. Timeout, malformed relevant input, device rejection, profile notification, descriptor drift, cancellation and actual unplug invalidate the session and reject queued work. Shared `createHidCloser` handles delayed open, failed close and pending-close reservations without letting a losing session close another handle. Unrelated report IDs/devices are ignored. Valid battery notifications cannot satisfy a GET. No automatic retry, keepalive, settings write, save or rollback exists.

The source protocol has no proven transaction sequence number. Header correlation and repeated independent GETs do not prove physical freshness against duplicate same-header reports. This remains a hardware-capture limitation. `hardwareVerified` stays false and `writeMode` stays `read-only`; static and synthetic results are documented separately from actual-device acceptance.

## Why be quiet remains unregistered

Retained original `927fe739f427ef7c.js`, SHA256 `927fe739f427ef7cec854a402a421738c765c421cd8c227fa450fae317d0812a`, provides meaningful QLink source evidence but is the weaker read-only candidate:

- The HID validator checks only first-collection usage page `ff00` and the presence of output/feature reports. It supplies no full descriptor, exact usage or fixed per-model report binding. Direct Ergo/Sym USB candidates `373f:0003/0005` are distinct from HUB receiver `0007` and updater IDs.
- `OpenSession` sends ROOT/OpenSession with client type Web and consumes connection ID, assigned session ID, state and timeout. It changes protocol session ownership/state; it is not a plain information GET. `CloseSession` releases that state.
- `KeepAlive` sends ROOT/KeepAlive with the assigned session. `startKeepAlivePing` schedules it at timeout/2; the packet decoder returns response data[1]. This proves a protocol command, not whether firmware also changes any user-visible setting or how competing owners/interruption are recovered. No “keepalive is side-effect-free” claim is made.
- `GetDeviceInfo` decodes model ID, revision and variable MCU version fields. Completing exact Ergo/Sym model ID toUSB verification, negotiated feature versions, session/state notification handling, bounded keepalive shutdown and interrupted-open cleanup is still required before an owned runtime can safely replace caller-supplied `protocolSessionId`.

A safe future be quiet implementation should establish the direct descriptor and exact model mapping first, then implement/test the complete original QLink lifecycle with independently correlated session/request/feature/command/CRC replies. It must never use cached `getConfig()` as an independent read or reuse the HUB route as direct USB evidence.

## Validation

`node --test tests/hid-inzone-info.test.mjs`: **32/32 passed**. The independent helper asserts literal request bytes; it does not use the production codec or execute vendor code. Cases cover original layout and FNATIC SKU, malformed descriptors, exact wired scope, identity/version/profile drift, error ACKs, wrong headers, timeouts, synchronous replies followed by send failures, pending cancellation, ownership, failed/late opens, failed/hanging closes and unplug. Every fixture forbids settings/mode/keepalive/save/update output.

Targeted ESLint with zero warnings and `npx tsc --noEmit --pretty false` both passed. Evidence builder passed original hashes,13 exact web excerpts,9 native IL method ranges and5 constants. These are static and synthetic results; actual-device acceptance and real descriptors remain unverified.

## Later bounded admission

The later [be quiet native qualification](bequiet-info-admission-20261021.md) closes the original embedded descriptor and both firmware mode branches for exactly one empty anonymous `session0 / DEVICE_INFO3 / command1` query. The registered `bequiet-info` adapter accepts only direct Ergo/Sym original1.34 identities twice and rejects the alternate branch's empty echo. It allocates no QLink session and therefore does not depend on the still-unqualified negotiated-session lifecycle discussed above. This does not qualify settings GETs, mode switching, HUB forwarding or firmware operations.

Sony's subsequent [current-profile read-only implementation](inzone-profile-readonly-20261021.md) also adds independently repeated enable-mask/profile settings reads. The earlier32-test result above remains a historical admission check.
