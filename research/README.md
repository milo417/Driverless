# Research

Protocol work that the product does not ship. Nothing here is built or deployed, and `node scripts/verify.mjs` and the CI workflow do not type-check it or run `research/tests`. One product test, `tests/hid-mchose-advanced.test.mjs`, still loads the research MCHOSE macro codec next to the shipped MCHOSE code.

## What lives here

- `protocols/`: protocol code that no product file imports: offline parsers, image and profile codecs, observation decoders and experimental sessions. Files keep the names they had under `lib/protocols/`.
- `tests/`: tests for that code and for the research tooling (research harness, driver coverage, inspection and pipeline, web and native extraction). Fixtures and helpers used only by these tests are in `tests/fixtures/` and `tests/helpers/`.
- `artifacts/`, `protocol-extraction/`, `sources/`, `generated/`: evidence records, source snapshots and generated ledgers.

Research code may import product code. Product code (`app/`, `components/`, `hooks/`, `server/`, `worker/`, `vps/`, `shared/`, `db/`, `types/`, `lib/`) must never import anything under `research/`; `tests/product-boundary.test.mjs` fails if it does.

## Running it

```sh
npm run check:types:research    # research/protocols against research/protocols/tsconfig.json
npm run test:research           # every research/tests file, one process per file
npm run research:check          # research/generated is current
npm run driver:coverage:check   # research/generated/driver-coverage.* is current
```

The root `tsconfig.json` excludes `research/`. `.github/workflows/protocol-research.yml` runs these checks on pull requests that touch `research/`, `lib/`, `data/upstream/` or the research scripts, every Monday, and on demand.

Some helpers in `tests/helpers/` are one-off validation scripts that write to `output/reviews/`. Records they wrote before this directory existed name the old `lib/protocols/` and `tests/` paths.

## Promoting a protocol family into the product

1. `git mv research/protocols/<family>-*.ts lib/protocols/` and fix their imports (`../../lib/protocols/x.ts` becomes `./x.ts`).
2. Register the driver in `lib/protocols/registry.ts` (and its candidates in `adapter-metadata.ts`) so the product reaches the files.
3. `git mv` the family's tests from `research/tests/` to `tests/`, with the fixtures and helpers only they use, and fix their relative paths.
4. Run `node scripts/verify.mjs` and `npm run test:research`. The product-boundary test must pass.
