# AJAZZ R02: response qualification and readonly YJX boundaries

## Execution status

This delivery changes only AJAZZ-owned files. All protocol work is synthetic or pure readonly observation. There is no physical HID, browser/UI validation, firmware operation, service, commit, deployment or registry addition. Current validation is ATTEMPT03: 78 tests passed, including 33 inherited AJAZZ R01 cases and 45 new R02 cases. Three explicit TypeScript entries pass with repository-relevant ES2017 / ESNext / Bundler settings and no additional import-extension flag.

Full evidence is under output/reviews/brand-parallel-20260912/pro/ajazz/. SOURCE_SELECTION02.json fixes 12 selected original paths, including the two separately published XC model archives. It does not repeat the old complete inventory verification.

## XC3950

The source framing path builds 33-element arrays, removes API report ID 0 and submits a 32-byte payload. The SET checksum covers payload bytes 4..30 and occupies byte 31. The input listener ignores the report ID and DataView window boundaries, and its FIFO can receive C0/C1/C2 status notifications. Source request/response association remains insufficient for a physical adapter.

R02 copies only the supplied DataView window, retains the observed ID without declaring correlation, and rejects known status notifications as configuration replies. Response header and trailer semantics remain opaque. The 32-byte input width is an experimental observation contract, not a recovered physical descriptor.

The synthetic session adds per-instance host tokens, lifetime-exclusive peers and a publication-time closed/context check. A timed-out peer is not reassigned because its operation can complete late. Tokens, context, revision and requestId are host metadata only. The R01 rate and four-byte sleep write allowlist is unchanged. Prewrite comparison and a separate complete GET pass remain required; neither ACK nor request refill is success. Comparison covers configuration payload bytes 4..30 and stable identity bytes 4..11, not unqualified response headers or volatile identity fields.

P630 maps only to the saved AJ159P-3950 route, and P179 only to AJ179P-3950. Each retains USB 248A:5E2E and receiver 249A:5C2F with source usage FF01/0010. Software 1.0.0.1 and web 1.0.1 do not establish mouse firmware. Browser localStorage profiles do not establish a hardware profile. xcPhysicalAdmission remains false for every firmware candidate.

## Separate YJX layouts

The table uses normalized payload indexes after removing the API report-ID prefix. Parameter byte 4 is not assigned a length or unit meaning.

| Source | GET payload[4] | Wake observation | Move-light observation | Writes |
| --- | --- | --- | --- | --- |
| l0a91 web | 48 | byte 55 low nibble | byte 55 high nibble | disabled |
| AJ139 V2 MC web | 47 | all of byte 55 | absent | disabled |
| Driver (Y) desktop, other-product-name | 46 | byte 54 high nibble | absent | disabled |
| Driver (Y) desktop, query productName=3299-3311 | 46 | byte 55 high nibble | absent | disabled |

The desktop query helper is module 5950, which reads URLSearchParams(window.location.search). It confers no hardware identity. The desktop observer requires an explicit source branch and is not accepted by the two-layout web session. Its unknown-bit mask retains the selected byte's low nibble and all uninterpreted regions. No desktop session or SET encoder was added.

Web YJX now has a configuration-only synthetic session, opaque-region copies, DataView-window observation and a separate strict ASCII version codec. Invalid version bytes cannot become a default 0.0.0. The configuration session requires matching host token, requestId, context, layout and reply kind, blocks overlapping reads, aborts/isolates timeouts and close, and detaches snapshots. These are synthetic safeguards, not recovered wire correlation fields.

All reviewed YJX bulk SET sources allocate zero-filled arrays. Web GET/SET wake positions differ and carbon nibble order differs. The desktop ordinary branch additionally destroys unknown low bits; its 3299 branch reads a different wake byte. Raw observation does not authorize a write.

## Native and model evidence

AJ139 V2 MC config.xml binds USB A8A4:2255 and 2.4G TYPE-A A8A5:2255, MI_02. The web selector corroborates those VID/PID values, with FF01/0010 usage. Configuration software version 1.2.9 and application PE version 1.0.0.0 remain separate from firmware. The saved published label says No backlight, so generic web light functions never become model lighting support.

The XC installer is complete and identifies ProductVersion 1.0.0.1, but the installed parser cannot recover its application body. Its setup-data marker is 6.7.0. The parser warning does not prove file corruption. The selected Driver (Y) package has archive version 1.0.5 and a separate internal package.json version 0.1.0. Its complete 8,454,855-byte ASAR and selected program members were read statically only.

## Review and continuation

PROTOCOL_FINDINGS.json, SOURCE_EVIDENCE.json, CALLER_EVIDENCE.json, DESKTOP_YJX_EVIDENCE.json and MODEL_ROUTE_EVIDENCE.json provide exact source hashes and offsets. UTF-16 ranges are zero-based and end-exclusive; byte offsets are recorded separately. Gzip HTML and archive members retain their own decoded hash and container provenance, with no fictional direct offset into compressed bytes.

HANDOFF.md, DELIVERY.json, SOURCE_CHANGES.json, CHANGES.diff, VERSION_MATRIX.json, PACKAGE_FAMILY_MATRIX.json, MODEL_FUNCTION_MATRIX.json and ACQUISITION_REQUESTS.md record the current result and remaining independent tasks. Earlier successful stages and native/parser failures are preserved. The old combined 62-test result is not counted as AJAZZ-only or R02 validation.
