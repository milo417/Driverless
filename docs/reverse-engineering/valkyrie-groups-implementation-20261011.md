# Valkyrie enabled-stage color and independent-axis groups

Implemented on 2026-10-11 in the existing wired VK M5 session. Enabled stages now expose RGB groups on all three existing model candidates. Independent X/Y groups appear on VK M5 runtime 2914 and VK M5 Pro runtimes 3395/3572. VK M5 Lite runtime 3090 remains excluded from independent-axis editing because its declared PAW3311 sensor is absent from the vendor availability gate. Unknown or out-of-range Y removes only that stage's axis group; color editing preserves the raw Y word.

Only `lib/protocols/valkyrie-candidates.ts` and `lib/protocols/valkyrie-session.ts` changed. The existing codec, test assertions, runtime admission, USB identities and shared settings types were retained. Existing ripple behavior remains available.

## Source and direct REA evidence

The ten previously saved vendor artifacts were SHA-256 checked against `research/artifacts/valkyrie-m5-runtime-20260909.json`, then supplied as inert local JavaScript to REA. No vendor module was executed or installed. The common protocol hash remains `75e727d663293b6f86d5dea0b47094e00d0dca2e3e9988dc1874cdb8619e8ca6`; the main bundle hash remains `8f7ce688bbc38d767608e44050ffbb25e4498dd3202318714864530b05488d8d`.

Direct `open_binary` established the common source identity. Direct `analyze_javascript_application` parsed all ten files with zero parse failures. Main-bundle semantic analysis exhausted its worker heap, so this result is explicitly partial. A second bounded application input retained the nine smaller unchanged protocol, model-loader, subclass and DPI UI files: all nine parsed, zero parse failures, complete application graph coverage. Its semantic coverage remains unknown with conservative dynamic-property/call frontiers; static analysis does not prove runtime execution or hardware behavior. Two attempted property-trace requests were rejected by REA input validation and are not claimed as evidence.

The scoped retained parent Evidence ID is `ev_a6426eb28ffa0c991a8fa62fd7a8428e93e003e653f5eb945de5c1b9be62b904`. The session Evidence bundle was exported before closing the owned REA target: four retained records, 34,813,800 bytes. Export metadata reports zero separately recorded unknown-ledger entries; the graph's semantic unknowns remain in its records and are not resolved by that count.

Local evidence is in `.mouselab-local/pending-features-20261011/valkyrie/`: `source-manifest.json`, `source-ranges.json`, `rea-evidence.json`, `implementation.diff` and `validation.json`. Range offsets below are half-open UTF-8 byte ranges in the hash-matching originals, not JavaScript string offsets.

| Original saved source | Byte range | Observed behavior |
| --- | --- | --- |
| `valkyrie-54f33508.js` | 8685–9151 | SET 0x10 uses profile byte 1, active stage byte 2, count byte 3; separate little-endian X/Y words and RGB triplets; all-zero RGB table suppresses SET. |
| `valkyrie-54f33508.js` | 9144–9481 | GET 0x90 decodes eight X/Y/RGB records, with X at 8+2i, Y at 24+2i and RGB at 40+3i. |
| `valkyrie-app.js` | 1663773–1663932 | `supportIndependentXyDpi` includes PAW3395, PAW3399, PAW3950 and PAW3955; excludes PAW3311. |
| `valkyrie-app.js` | 579331–579630 | Runtime 2914 declares PAW3395, six stages, range 50–26000, step 50. |
| `valkyrie-app.js` | 583549–583850 | Runtime 3090 declares PAW3311, six stages, range 50–24000, step 50. |
| `valkyrie-app.js` | 588695–589028 | Runtime 3395 declares PAW3950, six stages, range 50–42000, step 50. |
| `valkyrie-app.js` | 589024–589381 | Runtime 3572 declares the same PAW3950 axis gate and DPI limits. |
| `valkyrie-66507183.js` | 5611–5781 | DPI UI rejects editing disabled stages and replaces the selected `{x,y,rgb}` record. |
| `valkyrie-66507183.js` | 7560–7638 | DPI UI initializes independent-axis editing through the model-dependent sensor gate. |

## Write behavior and validation

Groups cover only enabled, valid first-six stages of a writable live table. The request must contain exactly X/Y or exactly R/G/B fields with valid integer ranges. The request is copied before queueing. Disabled stages, unknown axis values, malformed values, missing consent and a proposed all-zero visible RGB table reject before I/O. Nonzero X/Y in slots seven/eight continues to suppress DPI groups while scalar controls remain usable.

The session patches only the chosen stage's axis words or color triplet in a copied live payload and uses the existing six-stage 0x10 packet construction. All eight payload slots, other stages, disabled-stage bytes, profile and active stage are preserved. A no-op emits no SET. Existing transaction checks require a fresh complete snapshot matching the displayed configuration, one SET, and a complete independent readback equal to the requested result. Ignored writes, changes to neighboring bytes, profile or runtime identity cannot publish success or trigger retries. Queued stale drafts require refresh.

`node --test tests/hid-valkyrie.test.mjs`: **59 passed, zero failed/skipped**, including all 24 existing axes/color assertions. Targeted ESLint on candidates, session and codec passed. Scoped `git diff --check` passed. No tests were weakened or deleted. Full repository validation belongs to the coordinating run.

These results establish behavior against existing synthetic report fixtures. Physical-device compatibility, RGB appearance, shared UI rendering acceptance and persistence across power cycles remain unverified. No physical HID device was opened.
