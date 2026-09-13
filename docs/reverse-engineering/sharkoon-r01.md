# Sharkoon R01

Evidence and handoff root: `output/reviews/brand-parallel-20260912/pro/sharkoon/`.

The acquired manifest is pinned to SHA256 `6ed67ab656fe3c32778077b5f044214d49694bc28cac6fdf78d2923351589940`. It accounts for four ordinary Windows settings packages, three firmware packages and eighteen official HTML files. Firmware tools and HTML pages do not add ordinary-settings or browser-driver support.

## Implemented boundaries

`sharkoon-sgm30w.ts` and `sharkoon-sgm30w-session.ts` implement an experimental synthetic-only full ordinary-image reader for the `1.0.0.10_250721` managed family. Every snapshot requires two separately requested 193-byte images with identity/profile checks; receiver-mode reads also check active status. Source DPI codes and raw polling/button values remain distinct from physical compatibility. Unknown bytes and values are retained.

`sharkoon-light2-200.ts` and `sharkoon-light2-200-session.ts` implement an experimental synthetic-only reader for package `210720`. Each configuration consists of two separately identified 64-byte reports. Both full reports are preserved on two independent read passes. DPI units and the Y/color interpretation remain unresolved; returned button assignment semantics are not fabricated from SET construction.

`sharkoon-sgm25w-profile.ts` is an offline software-file decoder for the `1.01.26.06` package. It accepts bounded byte arrays, preserves the exact original source privately, reports line and byte offsets, and exposes raw PROFILE fields. Repeated keys remain ambiguous; missing values remain missing. Opaque bytes and Qt Variant text are never executed or interpreted. VID/PID and ProductName values describe a software declaration only. The eight DPI and sixteen button groups are indexed software fields, not measured hardware limits. No HID session or writer is provided.

The SGM1 `2019_03_15` installer is retained, but reliable inner ordinary-settings components are missing. It has no implementation in this delivery.

## Correlation and persistence

SGM30W source responses establish report/command association only. Light2 source responses establish opcode/subcommand/part association only. Synthetic host envelope fields do not establish an on-device transaction identifier. Repeated complete requests improve synthetic-state checking without proving arbitrary real-wire freshness or firmware compatibility.

Both synthetic sessions reject malformed identity/report/length/command, echoed requests, missing responses, concurrent endpoint use, foreign baselines and independently inconsistent reads. Timeout and close discard late completions and do not silently release an unsettled endpoint. No device write, saved-success state or runtime registry entry is exposed.

The retained SGM25W worker first persists local QSettings and sends a host configuration image, then copies a host shadow. The observed request-comparison completion and background status reports do not establish an independent complete device configuration GET after SET. The generic Feature GET routines have no established current-model binding.

## Evidence and validation

`SOURCE_INDEX.json` links exact component paths, SHA256, PE VAs/file offsets, managed tokens/RVAs and caller relationships. `FUNCTION_MATRIX.json` separates model, software version, channels and feature readiness. `SOURCE_CHANGES.json` distinguishes pre-interruption R01 code from recovery additions.

The existing SGM30W 40 and Light2 28 synthetic checks were preserved without rerun after recovery matched their recorded input hashes. The new offline profile suite passed 20 checks, including two pinned vendor files read only as data. Three scoped TypeScript commands passed across five entry files. Every validation run records actual argv, cwd, exit codes, logs and pre/post input hashes. Total: 86 synthetic checks plus 2 pinned source-data checks; physical HID tests and registered usable models: 0.

`BLOCKED_ACTIONS.json` records the exact rejected recovery query and all its stopped constituents. Those requests cannot be reworded, split, moved to another tool/session or delegated. Ordinary not-found evidence-path corrections and historical static-parser failures remain visible in `FAILURES_AND_LIMITS.json`.

No registry/runtime/UI/types/catalog/dependency/lock/global configuration change is requested. No vendor code, browser, physical HID, update/pair/reset, service, commit/push/deploy or database was used. The next independent material request is the SGM1 inner ordinary-settings application and transport components; it does not include any stopped query.
