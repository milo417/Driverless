# Direct C092 firmware observation

The existing direct wired `046d:c092` HID++ session optionally reads the active
main application's firmware. Existing Firmware readers display a fresh canonical
value such as `ABC 12.34.B5678` or `aBc 34.56.B0000`. This is diagnostic metadata;
it does not establish an available update, physical hardware verification, or
persistence. No descriptor admission, setting, native controller, UI, or routed
identity contract changes.

## Source and scope

The packet layout comes from Logitech's vendor-linked
[`x0003_device_information_v4.pdf`](https://drive.google.com/file/d/15-QuLJmICowrO4GjP70ekuh7boqBR1uH/view)
(SHA-256 `5497e483049193bfed5042350f80cadbd45cd118f370e4c7e94c1a2e6eb5b741`),
Fn0/Fn1 and Table 3. Logitech's
[Root specification](https://github.com/Logitech/cpg-docs/blob/f9107a4e3190d798f9be8c5d596f255f5e5741d2/hidpp20/features/0x0000-IRoot.rst)
provides index/type/version discovery and backward-compatible feature versions.
The PDF's version history supports the common Fn1 layout for versions 1–4;
version 0 and versions above 4 are excluded. This is not four independently
acquired historical specifications. Solaar's
[pinned getter](https://github.com/pwr-Solaar/Solaar/blob/e7304c4c451cc9bb4f206a914844525e67856a28/lib/logitech_receiver/hidpp20.py#L1771)
corroborates entity enumeration and packed digit rendering. R54's frozen source
review records the acquisition and supporting sources.

The gate is exact vendor/product, direct/non-routed, target `0xff`. Root Fn0
parameters `00 03` discover a nonzero index below `FE`. A valid raw index that
collides with any negotiated owner is terminal, including when its version is
excluded. Missing/invalid indexes, excluded versions, and correlated discovery
rejections omit quietly. This session negotiation caches only the supported
index, never an observed firmware string or issue.

## Observation and failure policy

Every `readState`, including the unpublished reads used by setting setters,
removes the previous firmware and its specifically owned sensor/read issue. A
supported feature performs Fn0 count, then Fn1 once for every index `0..count-1`
in order. Counts 1–16 are accepted; 16 is an application workload cap, not a
vendor maximum or a measured C092 count. Counts zero or above 16 produce one
sensor/read issue with no entity queries. Complete accepted lists are read
before selection; a correlated rejection invalidates an incomplete observation.

Fn1 requires the complete 16-byte parameter payload. A valid short HID++ frame
with incomplete firmware parameters is unusable metadata; malformed correlated
report framing remains terminal. Offsets are relative to the reply parameter payload:

| Byte | Field |
| --- | --- |
| 0 | Entity type |
| 1–3 | Main-application ASCII prefix |
| 4–5 | Packed-BCD firmware number and revision |
| 6–7 | Packed-BCD build |
| 8 | Active flag |
| 9–10 | Transport PID |

Exactly one entity must be active. Its type must be exactly 0 and its PID exactly
`C092`. Types 0–9 are the reviewed known layout; unknown types make the
observation unusable. Byte 8 must be exactly 0 or 1. Rejecting reserved bits is a
conservative application policy, stricter than extracting the vendor's bit 0.
Every Fn1 entity reply needs all 16 parameters. Known inactive entities require
semantic validation only of selection fields; inactive hardware and Softdevice
bytes are not interpreted as main-application ASCII/BCD. The selected
main application needs three ASCII letters, with observed case preserved, and
BCD nibbles 0–9. The fixed 15-character format retains a zero build `.B0000`;
space and `.B` are display conventions, not a claim of G HUB version equivalence.
Extra version and serial Fn2 are outside scope.

Once supported, unusable metadata and correlated firmware-read rejection omit
the value with exactly one fresh `feature:'sensor', kind:'read'` issue. Only that
reader's prior issue is replaced; DPI axes and polling issues survive. A lifecycle
check precedes optional failure conversion and publication. Firmware commands use
`optionalReply:true` without pairing's recoverable-timeout policy. Wrong
correlation remains ignored by the existing matcher; missing reply/deadline,
send failure, malformed correlated framing, cancellation, identity/ownership
change and closed transport remain terminal. Post-SET terminal failures retain
existing `mayHaveChanged` reporting.

The HID++ native schema owns its exact local firmware grammar and at most two
unique issues: existing polling-rate and sensor/read. Razer's telemetry validator
and grammar are unchanged. Firmware never becomes expected write intent or a
replacement for full independent setting preflight/postread comparisons, including
extended DPI Fn5 and retained configuration parameters. Reads are sequential
samples, not atomic snapshots or physical qualification.

## Evidence and limits

`output/hidpp-firmware-r54` retains the original three owners/four test sources,
old native literal baseline, original root probe/bundle/manifests, raw initial
failures, scoped test logs, source receipts, and complete trace comparisons.
The original baseline passed 212 tests. The initial owner change intentionally
failed seven old C092 native literals; separate R54 literal vectors add discovery
and show every ensuing software-ID shift, plus supported native firmware GETs.
Old baseline literals remain unchanged. Target traces intentionally gain GETs and
use the existing continuous software-ID sequence; no allocator/reset or
normalized-byte equality claim is introduced. Two non-target direct/routed probe
cases retain exact complete JSON, wire bytes, ordering and lifecycle.

Synthetic protocol/schema/UI tests and the existing actual compiled C mock,
runtime and local HTTP controller establish software behavior. They do not prove
physical C092 feature availability, version, prefix, macOS HID behavior or
persistence. No real HIDAPI/device, release/package build, browser or E2E run is
part of this evidence.

Delete no obsolete production path; remove stale firmware observation reuse.
Refactor only the codec, session and native HID++ state validator's direct
responsibilities. Retain admission, correlation, lifecycle, full setting reads,
other families and both existing UI readers.
