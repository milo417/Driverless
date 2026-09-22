# OpenMouse static importer, 2026-09-22

The importer remains a data extractor. It parses a deliberately small TypeScript AST subset and never imports, installs, builds, or executes upstream packages. Commit `001ade5b7ea4ebe615bac44cc21c3ab455ba40f7` introduced a static import from `@openmouse/controller-protocol/sony`; its lockfile pins controller-protocol to `52c7a36e133aa1c5b621fed6b388205f91eeeb26`.

`scripts/lib/static-typescript-data.mjs` now resolves relative modules, package export maps, and named re-exports across explicitly supplied source roots. It accepts literal arrays, objects, maps, sets, property access, and expression-only array transforms. Statement callbacks, arbitrary calls, circular declarations, missing declarations, unpinned dependencies, mismatched Git HEADs, and tracked source modifications fail the import. The evaluator never falls back to importing JavaScript.

For a local source checkout, the dependency path and locked commit are both explicit:

```sh
node scripts/import-openmouse-catalog.mjs \
  --source /path/to/mouse-protocol \
  --commit 001ade5b7ea4ebe615bac44cc21c3ab455ba40f7 \
  --controller-source /path/to/controller-protocol \
  --controller-commit 52c7a36e133aa1c5b621fed6b388205f91eeeb26 \
  --fetched-at 2026-09-22T00:00:00.000Z \
  --out /path/to/isolated-output
```

Omitting `--source` downloads both public archives by exact SHA. That mode records `exact-commit-archive` plus each archive SHA-256. A Git checkout records `git-head-clean`. A source directory without Git metadata records `provided-commit-file-hashes`, which does not claim the caller-provided commit was independently proven; provenance still records SHA-256 for every consumed file. The dependency manifest is included because its export map participates in resolution.

The latest static coverage adds RAWM, Lamzu Atlantis, MCHOSE A5 Gen1 and V3 (including the three shared V3 receiver PIDs), Dareu, Redragon, Delux, ASUS Gladius II, Incott, HyperX, and Ryunix declarations. It retains the earlier catalogs and preserves importability of the historical `eb9de5d9` and `3e044d06` sources. The generated `coverage.uncoveredDeclarations` list is an audit inventory of catalog-like aliases, constants, and unresolved candidates. Its length is not a count of missing mouse models, and the importer makes only the narrower `bounded-static-mouse-catalog` claim.

Sony DualSense is dependency data needed to evaluate the upstream discovery array, but it is not a mouse catalog record. Registry totals keep all 61 upstream entries and classify them as 58 mouse, two keyboard, and one excluded controller. Discovery totals keep both DualSense filters and label them `excluded-controller`; the other filters use `non-controller-discovery`, since shared rules can include mice, keyboards, receivers, or accessories.

The final 2026-09-22 verification fetched exact commit archives for mouse-protocol `001ade5b` and controller-protocol `52c7a36e`. It produced 410 bounded records after adding the three MCHOSE V3 receivers. The independent dated [snapshot](../../research/protocol-extraction/openmouse/snapshots/2026-09-22/README.md) records both archive hashes and all consumed source hashes. Historical archive checks reproduced 340 records / 47 registry entries / 357 filters at `eb9de5d9`, and 345 / 49 / 363 at `3e044d06`. No production `data/upstream` or generated research artifacts were changed by this importer repair.
