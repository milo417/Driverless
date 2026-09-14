# moddoMOUSE R02: pinned acceleration report 15

## Status

Three independent modules implement a lossless raw-image decoder, offline web-formula curves, and an injected read-only research session. Nothing is registered in the shared runtime. No browser, real HID, firmware update, pairing, reset or physical acceleration experiment was performed.

The session intentionally has no SET transport method. Every `write()` request fails. A complete report 3 identity and a correctly framed report 15 GET do not establish firmware compatibility. The R01 ordinary-config major-version gate is never consulted for acceleration permission.

Evidence and exact source ranges are in `output/reviews/brand-parallel-20260912/pro/moddomouse/SOURCE_EVIDENCE.json`. The JSON records original URL, saved path, byte length, SHA-256, fetch time, inclusive line ranges, and zero-based half-open UTF-8/UTF-16 offsets. Source files were read as data only.

## Pinned source and conflicts

Primary URL: `https://moddo.app/js/accel.js`

Original path: `.mouselab-local/oem-expansion-20260912/moddomouse/raw/b2b161b356481714-accel.js`

SHA-256: `b2b161b35648171429d4672ef9c4fdfc5365fdd4cf498fea1b6b3249eb7d738a`

The complete 82,722-byte, 1,896-line original was statically read. Related original `main.js` declares `featureAccelReportId = 15` at line 61 and supplies it to `Accel.init()` at line 1109. `accel.js` stores the injected report ID at lines 1796 to 1801. Its payload constant and encoding define 25 bytes.

The opening source comment says report 14 and 42 bytes. The executable declarations and caller disagree with that comment. Report 14 is the wireless-channel report in `main.js`. A second stale main.js reset comment also says 14 and mentions Y/X. Neither comment defines this layout.

The HTML calls mode 3 **Inverse**; JavaScript calls the same numeric mode **CLASSIC**. Both names are retained in interpretation. The HTML Off description mentions Y/X, while this encoder contains no Y/X field. Rotation is an alias of ordinary report 2's angle setting and is outside report 15.

## Wire layout

| Field | Payload offset | GET-frame offset | Width | Encoding |
| --- | ---: | ---: | ---: | --- |
| Curve ID | 0 | 1 | 1 | uint8 |
| p0 | 1 | 2 | 4 | binary32, little endian |
| p1 | 5 | 6 | 4 | binary32, little endian |
| p2 | 9 | 10 | 4 | binary32, little endian |
| p3 | 13 | 14 | 4 | binary32, little endian |
| Sensitivity | 17 | 18 | 4 | binary32, little endian |
| Smoothing alpha | 21 | 22 | 4 | binary32, little endian |

Evidence: `accel.js` lines 14 to 30 and 300 to 334. SET in the vendor source supplies 25 payload bytes, without a report-ID prefix. GET in the vendor source expects a report-ID-prefixed result, with at least 26 bytes. The new research decoder requires exactly 26 GET-frame bytes and ID 15. Extra bytes are rejected as an unknown layout, without inferring an extension from the vendor's permissive minimum-length check.

Every byte of the 25-byte encoding is assigned to one of these fields. No padding is defined. Unused parameter slots have unknown semantics for their current mode and are retained verbatim. Reserved mode 4 is described as a future LUT; no LUT layout or implementation is supplied. Unknown IDs remain unknown and never become Off.

`decodeModdoAccelPayload()` accepts only a payload; `decodeModdoAccelFeature()` accepts only an ID-prefixed GET. Both honor DataView/subarray byte offsets. Each decoded float has its numeric value and its original uint32 bit pattern. NaN payloads, infinities, negative zero and subnormal bits are retained in the raw image. Parsing them does not grant permission to send them.

## UI values, defaults and wire values

The following are **web UI limits and defaults**, not verified firmware constraints. Each range is inclusive. The UI's `step` attribute does not prove wire quantization; the numeric handlers clamp input without a step-snapping operation.

| Mode | p0: range / step / default | p1: range / step / default | p2: range / step / default | p3 |
| --- | --- | --- | --- | --- |
| 0 Off | inactive | inactive | inactive | inactive |
| 1 Linear | Acceleration: 0 to 4 / .01 / .1 | Offset: 0 to 50 / .5 / 0 | Cap: 1 to 16 / .1 / 4 | inactive |
| 2 Natural | Decay: .001 to 2 / .001 / .05 | Offset: 0 to 50 / .5 / 0 | Limit: 1 to 16 / .1 / 3 | inactive |
| 3 Inverse / CLASSIC | Acceleration: 0 to 4 / .01 / .05 | Exponent: 1 to 4 / .05 / 2 | Offset: 0 to 50 / .5 / 0 | Cap: 1 to 16 / .1 / 4 |
| 5 Boost | Smooth: 0 to 1 / .01 / .1 | Threshold: 0 to 50 / .5 / 5 | Limit: 1 to 16 / .05 / 1.5 | inactive |
| 6 Exponential | Exponent: .001 to 1 / .001 / .05 | Cap: 0 to 16 / .05 / 0 | Offset: 0 to 16 / .05 / 0 | inactive |

Evidence: `accel.js` lines 47 to 130. Sensitivity is a flat multiplier, UI range .1 to 5, step .05, default 1. Damping is UI percent 0 to 100, step 1, default 0. Fractional numeric input is not silently snapped by the new inspection helper.

For Linear/Natural/Inverse, the speed offset is in counts/ms; Boost threshold uses the same domain. Cap/limit and global sensitivity are dimensionless multipliers. The scaling dimensions of acceleration/decay follow the formula's speed domain; they are not separately proven physical firmware units. Exponential Offset has a different meaning: it is a gain floor, not a speed threshold. Exponential Cap is a gain ceiling; zero disables the corresponding bound. Boost Smooth is dimensionless and determines a transition band proportional to `(threshold + 1)`.

Source initial/reset state is Off, p0=.1, p1=0, p2=4, p3=2, sensitivity=1, damping-percent=0. A UI mode change seeds only that mode's active parameters. Those local defaults must never substitute for a failed or incomplete device GET. `moddoAccelUiDefaults()` is explicitly an offline seed, with no session use.

### Damping and precision

Source conversion:

```text
percent <= 0: alpha = 0
otherwise: alpha = 1 - .95 * percent / 100
wire alpha = float32(alpha), little endian
display percent = round((1 - alpha) / .95 * 100), for positive alpha
```

Zero is a sentinel distinct from alpha near one. 100 percent encodes approximately .05. GET alpha=.5 displays as 53 percent, whose re-encoded alpha differs from .5. The display helper reports this loss explicitly. Raw GET data never passes through this inverse rounding in the session.

`inspectModdoAccelFloat32()` reports the requested number, float32 value, exactness and four bytes. Nonfinite input and float32 overflow are rejected by this inspection operation. Underflow is observable as a non-exact conversion. These helpers have no device mutation path. The raw decoder preserves arbitrary float bits even when they have no valid UI projection.

## Offline curve family

Six curve IDs are interpreted: Off, Linear, Natural, Inverse/CLASSIC, Boost and Exponential. Formula evidence is `accel.js` lines 140 to 244 and HTML lines 1203 to 1241.

Linear has a threshold and cap. Natural approaches its limit exponentially. Inverse/CLASSIC applies an exponent to scaled speed beyond the offset. Boost integrates a hard-step or smooth sigmoid gain; applying a bare sigmoid directly as sensitivity would give a different result. Exponential integrates the clamped power-law gain, with separate floor, ceiling, unbounded and near-zero-speed branches. It is allowed to yield a multiplier below one.

The preview uses JavaScript float64 arithmetic, matching the web-formula domain, not an unobserved firmware implementation. Speed is restricted to the saved preview's 0 to 200 counts/ms domain; this is not a device speed limit. Active UI fields and sensitivity must be finite and within the saved UI ranges. Inactive fields can remain opaque. Unlike the source's blanket nonfinite fallback, nonfinite computed results are explicit errors here.

The source permits UI values with an Exponential floor greater than its nonzero cap. The preview preserves the source's branch ordering for such combinations; this establishes no firmware validity. The static plot does not apply damping or simulate mouse history. The source's movement-history panel reads browser pointer events and relies on pointer-setting assumptions, so it is not treated as raw sensor telemetry.

Tests include analytical examples and independent numerical integrals for smooth Boost and floor/cap Exponential. No vendor JavaScript is loaded or evaluated as a test oracle.

## Identity and connection boundary

The read-only research capture requires complete report 3 payload length 23, a present mouse with product category `0xa001`, and category `0xa002` whenever a receiver version is present. Board major/minor, four firmware-version bytes, minimum board-minor fields, pair ID and the raw final extra-info byte remain separate. The known sleep flag is bit 0 of that final byte. Sleeping candidates are conservatively rejected before report 15 GET; this is a research-session policy, not a claimed vendor requirement.

The injected endpoint must declare vendor `0x2fe3`, usage page `0xff`, usage 1 or legacy usage 2, matching main.js's selection filters. The supplied generation is a local lifecycle token, not a wire field. The saved udev rules mention USB PIDs 0001/0002 and a BLE access rule; these rules establish access hints only. They do not prove acceleration support over USB, receiver or BLE, and no physical transport implementation is provided.

All firmware versions, including 1.x and unknown future major versions, remain acceleration-write-disabled. No board revision range is inferred. The R01 synthetic example's mouse board 3.4, receiver board 1.2 and firmware 1.0.0.0 are test data, not supported-hardware claims.

The official saved app page advertises moddoHUB as a no-install web application. The saved product page also retains the label Web/Desktop App; no standalone native installer, main executable or native plugin was acquired from these saved links. `fwUpdate.js` is a browser firmware-transfer utility, not a mouse firmware image. Missing source requests are in `ACQUISITION_REQUESTS.md`.

The Arduino archive commit `40134ec83b689179883d841aa3f9ae38bd98d399` identifies an expansion-board I2C library, version 1.2.0. PCB commit `87b2a1c42177a9b10ad3be2929aa647f9c0b4b04` identifies hardware designs. Neither is a mouse firmware compatibility version. The saved official repository list contains no main mouse firmware repository.

## Research session lifecycle

`ModdoAccelResearchSession.read()` requests complete GET 3, GET 15, GET 3, then compares the two full identities before publishing an instance-UUID/generation-bound revision. Snapshot data is copied; caller edits cannot alter the private saved image.

`verifyUnchanged(revision)` checks age and ownership, obtains a new complete capture and compares every identity and acceleration byte. It returns a new read-only revision only when both images match. This provides read-only freshness verification. It is not a write preflight or a persistence acknowledgment.

One operation per session is allowed. A transport object can be bound to one acceleration session for its entire object lifetime. Timeout closes the session, invalidates its saved revision, and ignores late completion. Explicit close and changed generation/endpoint likewise invalidate it. The used transport object cannot initialize another acceleration session, even after timeout or close. A replacement must be a genuinely fresh endpoint adapter with no old I/O queue; wrapping the same dirty physical queue is not sufficient. Shared ownership across ordinary and acceleration sessions still belongs to a future root transport broker.

The injected adapter must return an actual independent feature read. A fabricated or cached complete frame cannot be authenticated merely by comparing equal bytes. Short ACKs, absent report IDs, wrong report IDs and request-shaped echoes are rejected; a fully fabricated device image remains outside the trust this codec can establish.

## Validation and remaining work

New output folder: `output/reviews/brand-parallel-20260912/pro/moddomouse/`.

RUN01: 113 passing brand-only tests, followed by passing explicit TypeScript checking. Subsequent review added transport single-binding enforcement and three tests.

RUN02: 116 passing brand-only tests, comprising 77 R02 tests and 39 unchanged R01 tests. Five explicit TypeScript roots passed. Both commands exited 0. Actual commands, timestamps, output logs and before/after input hashes are recorded in RUN02.json. The old merged R01 RUN05 total of 82 belongs to two brands and is not used as this round's count. Its earlier RUN03 revision failures and later repairs remain untouched.

Report 15 narrow SET, write pre-comparison and post-write GET are intentionally absent. They must not be claimed as tested acceleration capabilities. Existing ordinary-config write pre-comparison, unknown-bit preservation and independent post-write GET were exercised by the 39 inherited moddoMOUSE tests. Report 15 requires its own firmware/board/connection evidence before any write extension.
