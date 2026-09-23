# Research

Protocol work that the product does not ship. Nothing here is built or deployed. `node scripts/verify.mjs` and the CI workflow neither type-check it nor run `research/tests`; the Protocol research workflow does. One product test, `tests/hid-mchose-advanced.test.mjs`, still loads the research MCHOSE macro codec next to the shipped MCHOSE code.

## What lives here

- `research/protocols/`: protocol code that no product file imports: offline parsers, image and profile codecs, observation decoders and experimental sessions. Files keep the names they had under `lib/protocols/`.
- `research/tests/`: tests for that code and for the research tooling (research harness, driver coverage, inspection and pipeline, web and native extraction). Fixtures and helpers used only by these tests are in `research/tests/fixtures/` and `research/tests/helpers/`, not in the root `tests/`.
- `research/artifacts/`, `research/protocol-extraction/`, `research/sources/`, `research/generated/`: evidence records, source snapshots and generated ledgers.

Research code may import product code. Product code (`app/`, `components/`, `hooks/`, `server/`, `worker/`, `vps/`, `shared/`, `db/`, `types/`, `lib/`) must never import anything under `research/`; `tests/product-boundary.test.mjs` fails if it does.

Hashed historical records keep the old `lib/protocols/` and `tests/` paths on purpose and are not rewritten: the JSON in `research/artifacts/`, `research/sources/` and `docs/audit/`, the reports in `docs/audit/`, `specs/002-organize-driver-deliveries/delivery-baseline.json`, and what the one-off helpers in `research/tests/helpers/` wrote to `output/reviews/`. Docs name the current paths, including in commands recorded before the move; those records keep the original commands.

## Running it

```sh
npm run check:types:research    # research/protocols against research/protocols/tsconfig.json
npm run test:research           # every research/tests file, one process per file
npm run research:check          # research/generated is current
npm run driver:coverage:check   # research/generated/driver-coverage.* is current
```

The root `tsconfig.json` excludes `research/`. `.github/workflows/protocol-research.yml` runs these checks every Monday, on demand, and on pull requests that touch `research/`, `lib/`, `shared/`, `data/upstream/`, the product tests the harness names, or the research scripts.

## Promoting a protocol family into the product

1. `git mv research/protocols/<family>-*.ts lib/protocols/` and fix their imports: `../../lib/protocols/x.ts` becomes `./x.ts` and `../../lib/x.ts` becomes `../x.ts`. A promoted file cannot import one left in `research/protocols/`, so promote that too. Research files that import a promoted file change `./x.ts` to `../../lib/protocols/x.ts`.
2. Register the driver in `lib/protocols/registry.ts` (and its candidates in `lib/protocols/adapter-metadata.ts`) so the product reaches the files. Then run `npm run driver:coverage` and commit the regenerated `research/generated/driver-coverage.json` and `research/generated/DRIVER-COVERAGE.md`.
3. `git mv` the family's tests from `research/tests/` to `tests/`, with the files in `research/tests/fixtures/` and `research/tests/helpers/` that only they use. Fix every path they build: relative imports, repository roots such as `new URL('../..', import.meta.url)` or `parents[3]`, and module ids such as `/research/protocols/x.ts`.
4. Replace the family's old `research/` paths in `scripts/research/harness-families.mjs`, `scripts/research/harness-cases.mjs` and the docs. `git grep -nE 'research/(protocols|tests)/[^ ]*<family>' -- scripts docs ':!docs/audit'` finds them.
5. Run `node scripts/verify.mjs`, `npm run test:research` and `npm run driver:coverage:check`. The product-boundary test must pass, and `research/tests/research-harness-inventory.test.mjs` fails while the harness still names a missing file.
