# Darmoshark stored brightness and speed — 2026-10-14

The existing `dms_v2` lighting adapter now edits stored brightness levels 0–5 for static, color-cycle and breathing effects, and stored speed levels 0–4 for color-cycle and breathing. Each control is independent. An unknown speed byte leaves a valid brightness editor available and remains unchanged during its save; an unknown brightness byte is handled likewise. Static effects do not expose speed. Values are OEM integer levels, with no percentage or physical timing conversion.

The scope is the existing 14 wired candidates with affirmative `hasLightDefinition`, successful actual `dms_v2` identity and readable lighting records. M3 Pro and M3S Pro null-light definitions, legacy `dms`, receivers and Bluetooth do not inherit these controls. No candidate or hardware verification status changed.

## Original source and direct REA evidence

The pinned official main bundle is `.mouselab-local/eloshapes-other-brands-20260909/darmoshark-app.js`, SHA-256 `6eb9d758a036cac87f1e2f3bd8e433af828e1062d7e1dc1ace2d5125eb91ee2b`. Its mouse/light route selects chunk 411/module 8792; the saved runtime maps that chunk to `411.770ba373d5c9f121.js`. The exact [official lazy module](https://www.darmoshark.cc/411.770ba373d5c9f121.js) was fetched into `.mouselab-local/feature-expansion-20261014/darmoshark/`, 28,057 bytes, SHA-256 `4aaa09e1456fa13c07eb2653e5126587be0c05d4aef9b95333906b18199f7262`.

Half-open UTF-8 source ranges and hashes are in local `source-ui-ranges.json` and `excerpt-provenance.json`. UI byte 850 sets speed slider min0, max`speedMax`, step1; byte4484 does the equivalent for brightness. Byte6647 selects speedMax4 for dms/dms_v2 and brightnessMax5 for dms_v2. Byte3746 defines the speed exclusion list public modes0/1 (off/static). The public static/breathing/cycle modes1/2/3 map to native record indices0/2/1 in the main bundle's constructor. Byte8181 passes `l` and `s` directly into `setLight`; no conversion occurs.

Direct REA `analyze_javascript_application` parsed the complete lazy module plus an inert class containing four byte-identical, provenance-bound original methods: constructor, GET, SET and SAVE. It parsed two JavaScript files with zero failures. Parent evidence ID is `ev_9f0b9ed067bbad877918cd3dece3ea363fdc9f5f3264bf0600ec8ba1096ae070`; the canonical two-record bundle is local `rea-evidence-bundle.json`. Application coverage is complete only for those supplied files. Semantic coverage remains unknown, with 1,319 semantic unknowns; REA's static graph and parsing success are not a complete-driver or runtime proof. Vendor code was not executed.

## Wire contract and preservation

The three 28-byte effect records occupy page0 offsets7/35 and page1 offset4. Record byte2 is speed; byte3 is brightness. Existing fixed bytes0/1/4/5 must equal `00 07 00 00` before an editor is admitted. Brightness and speed each separately require their own observed byte within its source range; neither imposes the sibling's range.

The existing Output report0 SET is a 64-byte payload beginning `05 00 9D 04 nativeIndex`, with the full selected record at byte5. The planner clones the displayed two pages, changes precisely the selected level byte, copies the complete preserved record into SET and finishes the existing checksum. It does not send the separate effect-switch subcommand5. Existing color, other level, opaque tail, all other records and active effect are preserved.

The existing lighting transaction binds edits to the invocation-time display snapshot. It obtains fresh repeated full reads before a single SET and SAVE, and independently rereads afterward. Both complete lighting pages and unrelated scoped configuration must equal their expected snapshots before success is published. Stale/queued edits, ignored SET/SAVE, wrong ACK, unknown shapes and mismatching readback cannot publish success. No write retry or rollback was introduced. The source supplies no atomic configuration lock; observed repeated-read consistency does not establish atomicity or power-cycle persistence.

## Validation and limits

The three lighting test files pass 96/96. The six affected Darmoshark files pass 393/393, with zero failed, cancelled or skipped tests. Scoped ESLint passes for the two product files and new test file. Logs and exact code/test hashes are linked from [the machine-readable record](../../research/artifacts/darmoshark-light-controls-20261014.json).

The new suite checks literal source-derived packets, all five controls across all 14 model declarations and five profiles, strict source bounds/object shape, variant/effect exclusions, unknown-peer preservation, fixed-field isolation, no-op, copied queued values, stale edits, ignored writes, ACK failure, neighbor/peer/active-effect/profile/sensor drift, lost readback, cancellation and shared React UI rendering/dispatch. Fixtures use independent literal device records and never call the production encoder to construct replies. React rendering and dispatch are synthetic checks; interactive browser acceptance was not performed.

No physical HID or vendor application was opened. Hardware response compatibility, actual brightness and animation timing, firmware differences, and persistence remain pending. No whole-project or full-corpus completion is claimed.
