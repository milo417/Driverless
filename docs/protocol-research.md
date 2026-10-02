# Protocol research pipeline

This pipeline runs independently of the web server, database and device adapters. It uses Node.js 22 built-ins only. No model provider, extra credentials, vendor software execution or device connection is required.

The [2026-09-08 second official-driver review](reverse-engineering/brand-round2-2026-09-08.md) adds separate native/web evidence and runtime changes. Its broader vendor acquisition scope does not change this pipeline's historical international-source filter or its frozen extraction snapshots.

The [component harness](reverse-engineering/component-harness.md) adds an offline continuation path for unfinished protocol families: pinned source checks, reviewed byte spans, per-family codec tests and explicit remaining evidence. Run `npm run research:harness -- --list` to see its cases. It does not promote runtime support or replace the deterministic catalog pipeline below.

## Run and verify

```sh
node --test research/tests/research-*.test.mjs
node scripts/research/run.mjs
node scripts/research/run.mjs --check
```

The committed inputs produce byte-for-byte deterministic `research/generated/candidates.json` and `research/generated/REPORT.md`. No generated timestamp is inserted. Input file hashes and a combined digest make changes auditable. Run `--check` in CI to reject stale output.

To refresh only the public OpenMouse static source list:

```sh
node scripts/research/collect.mjs --out research/collected/openmouse-supported.json
node scripts/research/run.mjs --supported research/collected/openmouse-supported.json --out research/latest
```

This explicitly separate output does not overwrite the committed snapshot. Review the source revision and diff before replacing an input. The collector only accepts two exact types of HTTPS URL: the OpenMouse `control-panel` commit endpoint and its commit-pinned `src/supported-mice.ts`. DNS results must be public, redirects are rejected, responses are limited to 1 MiB and requests expire after 15 seconds. No GitHub token, cookies or bearer headers are sent. Failures are fatal; the previous offline snapshot remains intact.

## Inputs and evidence limits

| Input | Meaning | Does not prove |
| --- | --- | --- |
| `data/upstream/openmouse-catalog.json` | Current 345-record catalog at commit `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` | Live upstream completeness after the snapshot or Driverless hardware support |
| `data/upstream/vendor-catalog.json` | Existing factual vendor identifiers and artifact hashes | Permission to copy proprietary drivers |
| `research/sources/openmouse-supported.json` | 226 static source rows at commit `02cfaebae97f42f09c201aa881e74a0965230279` | Live request counts or device-level testing |
| `research/openmouse-live-observation.json` | Public rendered table observed separately with timestamp | Current counts after observation or unique physical mouse models |
| `research/sources/references.json` | Commit verification and official pairing instructions | A local RF pairing implementation |
| Optional privacy-filtered admin queue export | Aggregate consented Driverless reports and descriptors | Exact model identity behind a shared receiver |

The application and independent protocol repositories have separate license states. This pipeline copies no driver implementation. It extracts basic model/status/PID facts and carries source URLs. Existing vendor records outside the explicit international source allowlist are excluded from the generated research output, including `.cn` and `yjx2012.com` sources. Original project inputs remain untouched. Browser discovery filters from upstream are not used as proof of a model's collection.

The current imported protocol catalog is pinned to `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`; the frozen extraction baseline under `research/protocol-extraction/openmouse/locked-catalog/` retains its older input. A current branch hash never substitutes for refreshing and validating each older record.

## Identity and confidence

The deduplication identity includes normalized brand and model, declared connection, VID/PID, HID usage page and usage, and any declared internal protocol identity. Normalization only handles Unicode, whitespace and case. It preserves `+`, model revision numbers and punctuation. Unknown connection/collection values remain unknown, and separate receiver IDs never collapse into a generic brand match.

Multiple models sharing VID/PID receive an ambiguity warning. Shared receivers require a reviewed model-identification exchange and exact descriptor matching before selecting a control adapter. A catalog row and a public request row can remain separate when one lacks USB or transport evidence. Counts therefore refer to research identities, not unique retail mice.

Every candidate has `supportStatus: research-only`, `hardwareVerified: false`, and `writeEnabled: false`. Upstream labels, source confidence and evidence-based research priority use separate fields. Neither a high score nor an upstream `supported` label authorizes a HID command.

Priority rewards exact USB declarations, known protocol families, upstream test documents and aggregate consented report counts. It penalizes receiver ambiguity and upstream bridge requirements. Static baseline votes and public OpenMouse votes have zero influence on Driverless demand or priority. Priority is an explainable heuristic, not a probability of compatibility.

## Connect your support queue

The backend's authenticated `GET /api/v1/admin/research-queue` exports privacy-filtered aggregate records. Save an export locally, then run:

```sh
node scripts/research/run.mjs --queue /private/queue.json --out /private/research-result
```

Only exports with `privacy.privateContextIncluded: false` are accepted. Input private narratives, notes and product names are never copied into artifacts. Output can include descriptor fingerprints and aggregate report counts. Treat queue-derived artifacts as internal data and do not commit them or upload them to public CI. Keep any admin token in the normal authenticated download flow, never in command-line arguments or research files.

A VID/PID queue match is intentionally marked `vid-pid-only`. Reports raise triage priority for every possibly matching model rather than picking one. New unknown descriptors appear in `unmatchedDevices`. No database mutation or automatic support promotion occurs.

## GitHub Actions

`.github/workflows/protocol-research.yml` is a separate ordinary workflow with `contents: read`, no stored secrets, no deployment step, no commits, and no pull-request writes. Pull requests run offline checks. Manual runs can opt into a static source refresh, and the weekly Monday schedule refreshes the public static list. Results are uploaded as reviewable artifacts retained for 14 days. The workflow never fetches your private support queue.

## From evidence to a working driver

1. Collect a consented descriptor through WebHID and identify exact connection and firmware.
2. Map a candidate with model, VID/PID, collection and reviewed internal identity checks.
3. Independently implement one documented read operation and add packet fixtures.
4. Test on the user's exact hardware and record observed response and outcome.
5. Add each write feature separately with input bounds, supported firmware, a state snapshot and readback verification.
6. Keep receiver pairing and firmware flashing as separate review tracks. Manufacturer pairing links are available in the reference manifest; arbitrary cross-model pairing is not supported.

Fixture tests validate parsing and packet logic. Hardware validation requires a real user-owned mouse. No software-only test can guarantee every model or firmware revision.
