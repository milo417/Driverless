# ZOWIE R01: source evidence and manual boundaries

Status: experimental, offline, unregistered. No physical HID identity or ordinary configuration protocol is admitted.

## Reviewed inputs

The source handoff is `output/reviews/oem-expansion-20260912/zowie/HANDOFF.md`; its `SOURCES.json` SHA-256 is `dc44b01f876639a7b5c127ff0ea85a074d8659a54310a0086141113474500b02`.

The lane delivery root is `output/reviews/oem-expansion-20260912/pro/zowie-swarm2/`. `SOURCE_VERIFICATION_BEFORE.json` and `SOURCE_VERIFICATION_AFTER.json` record all 98 exact paths across both brands, including ZOWIE component originals. Every byte count and SHA matched, and the original inputs remained unchanged.

## Three independent categories

Traditional controls are documented in the saved official FAQs ending `kn-00002`, `kn-00006` and `kn-00012`. Their explicit applicable-model lists are retained. A family resemblance or suffix similarity does not admit an unlisted identity. DPI and polling controls, LOD combinations, and vendor-described side-button behavior are manual references; there are no host GET/SET frames in these documents.

The DW firmware archive has SHA-256 `8d440c5013c854ea48643d682dfea5dc57d8b31e206248287b9280b8e553ad20`. The release note dated 2026-05-29 describes tool 1.0.21.0, firmware label v2526/v8511, and Windows 11. Its seven model names are EC1-DW, EC2-DW, EC3-DW, FK2-DW, S2-DW, U2-DW and ZA13-DW. This is updater scope only. The original archive and its previously extracted executable were hashed, never executed. Firmware operations are excluded from the lane.

The ER-2 tool is a separate original with SHA-256 `a94673665fa11a03a837012da53bf8f8fdd35caa8a5c70fb79bde04be55c6028`; its public filename contains version 1.0.13.0. The retained official BenQ Brazil product page explicitly names U2 and DW and distinguishes mouse and receiver firmware updates. See `ER2_PAGE_TEXT.txt` lines 56 through 64 and `ER2_PAGE_FINDINGS.json`. No EC-CW expansion, exact physical device identity, OS-version compatibility or normal configuration capability is inferred.

## Historical API identity

`research/tests/fixtures/zowie-support-r01.json` retains 43 successful model API bodies acquired on 2026-09-11 and one real failed refresh. The EC2-DW request on 2026-09-12 returned HTTP 401 and an HTML body. Local hash verification on September 12 does not change a historical acquisition timestamp.

`research/protocols/zowie-source-evidence.ts` decodes model identifiers without conflating a literal plus sign, a space or a suffix. It preserves the raw unknown metadata, separates firmware documents, firmware update packages and user manuals, and leaves `hostConfiguration` unproven. An empty successful API result stays an empty snapshot, with no claim about all possible support sources.

`acceptZowieMetadataRefresh` is a synchronous metadata update helper. It rejects the 401 body, malformed responses, wrong identities and older acquisitions while retaining the previous snapshot. It has no HID transport or device-write behavior. The caller must verify actual source bytes against the acquisition manifest; the TypeScript reader checks the shape of the provenance fields and does not itself calculate a cryptographic hash.

## Exact DW manual identities

The English manual V2.2 has SHA-256 `d392f95b0f4b91966276c908eb3ae5fe3543ea69f8f0b655d0461355b41cf80e`. Its nine exact names have the `-DW-D` suffix: FK1, FK2, ZA12, ZA13, S2, U2, EC1, EC2 and EC3. These names stay separate from the seven updater names and from the base-name API rows. Physical hardware aliases have not been established.

The optional `zowieDwManualReference` lookup accepts only those exact nine names and a documented connection reference. It returns DPI choices 400/800/1000/1200/1600/3200, manual LOD and click-response choices, firmware-dependent performance mode and a motion-sync reference. Pages 23 and 24 distinguish normal report rates from 2000/4000 Hz, which require the enhanced 4K receiver. The regular USB receiver is not promoted to 4K support. Current device state is always unknown.

The saved manual was read as text. Its exact-name page, DPI and polling tables, LOD/click/performance/motion-sync diagrams, and the first release-note page were also viewed through stateless PDF screenshots. No user browser or Ego space was operated.

## Verification and next boundary

The combined lane suite passed 38 tests, with an explicit two-file strict TypeScript check. `VALIDATION_01/RESULT.json` contains commands, exits, hashes and counts. ZOWIE cases cover all historical sources, the actual 401 failure, invalid models and metadata, retained unknown fields, metadata recovery and connection-limited manual lookups. These tests do not validate a mouse or a HID session.

`ZOWIE_MODEL_MATRIX.md` and `MODEL_FEATURE_MATRIX.json` enumerate every retained API identity, source hash, conditional manual relationship, connection reference and remaining gap. No shared registry, UI, types or dependencies were changed. A future ordinary configuration implementation needs independent permitted evidence for exact identity, fresh complete GET, conservative SET and post-write independent GET. Updater existence alone is insufficient.
