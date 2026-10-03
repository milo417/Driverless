# Incott Motion Sync

Driverless exposes an experimental Motion Sync toggle on its existing WebHID
093A:522C receiver when independently sampled GET8F identity has guard 1, model
0x0e, receiver flag 2 and body slot bytes F0/F1. The extra flag/slot checks bound
initial coverage to the published capture tuple; they are not established
firmware necessities or a new sensor-selection rule. Admission, model names,
link-indexed DPI conversion and DPI ceilings retain their existing behavior.
`hardwareVerified` remains false. This work adds no native Bridge support.

## Sources and framing

The [official Incott bundle](https://incott.net/mouse/js/chunk-v1013.js), SHA-256
`80acfa3e286b69b414d42721d39fd67713a83b2be0dc9aab32bc4afb69db478d`, contains
literal `setMt` at bytes 670236..670626 (end exclusive). Text-only Unicode
literal decoding and integer-XOR folding establish an eight-byte SET body with
command 04, selector 04 and Boolean value at body[2]. `fromData` separately
establishes eight-byte query construction. The official `onMotion` caller and
English `msg28` label connect this setter to Motion Sync; cached vendor profile
state is not a GET proof. No downloaded vendor JavaScript was executed.

The independent [off/on/off capture](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/captures/incott-8k-wireless/write-roundtrip.hex)
records SET04/04, new GET84/04, then corroborating packed GET84/00. Its literal
records are abbreviated prefixes: for example `TX 09 84 04` and
`RX 09 84 04 01 00 00 00 00`. They establish independent GET value position and
0 → 1 → 0 behavior, not complete frame tails or other-setting preservation.
The introductory TX report-ID description differs from the literal TX lines;
we retain the literal prefixes without padding them into hardware fixtures.
Complete frames in tests are synthetic software fixtures.

The [identity sweep](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/captures/incott-8k-wireless/query-sweep-0x80-0x8f.hex)
and [receiver enumeration](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/captures/incott-8k-wireless/device-enumeration.txt)
associate this tuple with 093A:522C, interface 3 / FF05:1. The
[upstream setter](https://github.com/OpenMouse-Project/mouse-protocol/blob/ed8f64c66cac4b7666727db4fd20f8f4c981dbab/src/drivers/incott/hid.ts)
corroborates a GET84/04 after SET. Original-source hashes and exact literal span
records are in
[motion-sync-source-review.json](../../research/protocol-extraction/incott/motion-sync-source-review.json).

| Operation | Eight-byte body; report ID 9 is separate |
| --- | --- |
| GET | `84 04 00 00 00 00 00 00` |
| SET off | `04 04 00 00 00 00 00 00` |
| SET on | `04 04 01 00 00 00 00 00` |

## Runtime and write preservation

Every qualified snapshot issues the Motion query inside the existing
identity/profile/online brackets, even after a prior optional feature issue.
Exact eight-byte bodies or nine-byte ID-9 frames are accepted; command and
selector must correlate. The existing pre-send latch drain, one send and up to
three reads remain unchanged. A legitimate all-zero off GET can equal its
request and is accepted. There is no nonce or response-only discriminator:
a delayed identical same-selector reply remains a freshness ambiguity.

Each coherent reply retains all eight bytes. Only stable 0/1 publish a Boolean;
unknown 2..255 retain their raw state and withhold the toggle. Missing or
unstable Motion readback records only a sensor feature issue and does not hide
DPI or polling rate. Transport errors, timeout and cancellation remain terminal.
Motion consistency is graded separately from the direct DPI/stage comparison.
An explicit unstable flag prevents changing observations from becoming equal
absence or passing because their last bytes happen to match display.

The existing consent/write gate and queue capture the displayed snapshot and
requested change. Fresh full stable preflight precedes even a semantic no-op.
All write owners compare Motion presence symmetrically and preserve its complete
raw body, including unknown values/tails. Motion writes require a known stable
Boolean and change only expected body[2]. A real edit sends one SET followed by
complete independent stable GET readback. Unexpected value, presence, tail,
other setting or target drift fails verification, requires refresh and reports
that a change may have applied. No retry, rollback or requested-value publication
is introduced. Full-body preservation is a conservative software requirement;
complete physical tail behavior, firmware coverage and power-cycle persistence
have not been established.

## Validation and structure

Targeted fake codec/session tests and one generic SSR toggle test exercise this
behavior. Exact out-of-scope GET traces are compared before/after; they are
software I/O records, not hardware captures. No browser, HID device, native
controller/worker/library, vendor JavaScript or firmware was run for this change.
Physical acceptance remains unverified.

Delete the replaced projected whole-snapshot DPI grading expression. Refactor
only existing Incott codec, snapshot equality/stability and change-plan owners.
Retain descriptor/admission, query/transport/lifecycle, sensor interpretation,
write gate and generic UI. No adapter, registry or forwarding layer is needed.
