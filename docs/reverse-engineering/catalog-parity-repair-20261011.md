# Catalog/runtime parity repair — 2026-10-11

The runtime registry already contained five driver families missing from catalog metadata. This repair restores their navigation entries and bilingual function descriptions without changing runtime matching or session behavior.

| Adapter ID | Restored USB endpoints | Capability boundary |
| --- | ---: | --- |
| `incott-gseries-config` | 2 | DPI/polling reads and potential edits; actual model, sensor, profile and receiver online state are negotiated. Ordinary receivers remain limited to 1000 Hz unless the identity establishes an 8K receiver. No battery or firmware feature is advertised. |
| `pwnage-stormbreaker-v2` | 8 | Four exact wired/receiver model pairs from `PWNAGE_MODELS`. DPI values require maximum readback; sensor, button and sleep controls depend on actual replies and model. No battery or firmware feature is advertised. |
| `aula-native-eeprom` | 4 | USB transport remains `unknown` until actual CID/MID/type replies identify the mouse. Only polling appears in the six catalog feature flags; sensor/sleep controls are described with their readback/profile prerequisites. DPI reads/edits, firmware and battery are not implemented. |
| `gwolves-htm-readback` | 3 | Read-only DPI/polling telemetry, conditional on valid sensor/layout replies; active profile is read repeatedly. All writes remain unavailable. |
| `steelseries-aerox3` | 1 | Wired `1038:1836`, firmware `1.0.22 +1922679c` only. DPI/polling and firmware reads, potential DPI/polling edits, supported button/lighting controls. Reactive RGB component order and nonvolatile persistence remain unverified. |

All candidates retain `hardwareVerified:false`. Catalog write modes describe the reviewed driver's potential after successful reads; Incott and AULA descriptor-only matches remain read-only until the session establishes its prerequisites. Existing runtime code continues to require consent, preserve surrounding settings and independently read back edits.

## Actual validation results

1. Before production changes, `node --test tests/adapter-coverage-parity.test.mjs tests/catalog-*.test.mjs`: **39 passed, 6 failed** (45 total). The original six parity tests failed because Incott/Pwnage/AULA metadata was absent; catalog tests passed against the smaller candidate list.
2. Before production changes, `npm run driver:coverage:check`: **passed**, with 410 local USB identities and 132 exact source rows. The old ledger was internally current but shared the omission.
3. After expanding the existing parity checks, before production changes, `node --test tests/adapter-coverage-parity.test.mjs`: **1 passed, 7 failed** (8 total). The registered-driver assertion reported all five missing families: `incott`, `pwnage`, `aula`, `gwolves-htm`, `steelseries-aerox3`.
4. After metadata/descriptor-scope changes, before regenerating the ledger, `node --test tests/adapter-coverage-parity.test.mjs tests/catalog-*.test.mjs tests/driver-coverage.test.mjs`: **59 passed, 1 failed** (60 total). All 47 parity/catalog tests passed; only the committed-ledger equality test failed. `npm run driver:coverage:check` failed with `Coverage output is stale: research/generated/driver-coverage.json`.
5. `npm run driver:coverage`: **passed**, regenerating both JSON and Markdown through the actual generator.
6. `node --test --test-reporter=dot tests/adapter-coverage-parity.test.mjs tests/catalog-*.test.mjs tests/driver-coverage.test.mjs`: **60 passed**, exit 0.
7. `npm run driver:coverage:check`: **passed**, exit 0. Counts: 428 local USB identities, 133 exact source rows, 1,239 preserved source rows, zero hardware-verified rows and zero directly usable guarantees.
8. Scoped `git diff --check`: **passed**, exit 0.

The test fixture descriptors now include the five restored families. Added assertions check exact populations, HTM read-only features, Aerox firmware/lighting scope, bilingual descriptions and continued rejection of missing descriptors and protocol-reply identities. Existing catalog tests verify all candidates use their registered factories without hardware I/O.

## Generated diff review and limits

The manifest adds exactly 18 endpoints: 2 Incott, 8 Pwnage, 4 AULA, 3 HTM and 1 Aerox; it removes none. Only source row 286, Aerox 3, gains an exact adapter match. Only `localAdapterUsbIdentities` (410 → 428) and `localExactUsbCandidateRows` (132 → 133) change among global count fields. Metadata dependency hashes/input paths and the SteelSeries brand subtotal update accordingly. Source row IDs, review evidence and hardware verification remain unchanged.

This is a local metadata and catalog consistency repair. No external source inspection, native application execution, physical hardware verification, E2E suite, full build or TypeScript check was performed in this bounded work item. Full repository verification belongs to the parent work item. Concurrent Vite tests printed a port-24678 warning; the final targeted test command exited successfully with all 60 tests passing.
