# Pulsar cMouse LOD and ripple controls — 2026-10-14

The existing `pulsar-cmouse-config` adapter now exposes lift-off distance and ripple correction for runtime sensors `pulsar x1` and `3950`. This remains source-reviewed and synthetic-tested, with no physical-device validation. USB candidates, identity admission, report transport and firmware policy are unchanged. PAW3955 remains excluded from these two controls under the pinned sensor configuration.

## Vendor evidence and mixed acquisition dates

The pinned official cMouse application, originally acquired on 2026-09-09, is `https://bbb.pulsar.gg/cMouse/js/app.7df3eacb.js`, SHA-256 `bcd4de344d48a5d6358fcfe05b2533d8a926c9f7ff5ee01b72c267d9042a4c94`. Its `lt`, `zs`, `oi`, `Bi`, `Ui`, `Do` and `Eo` declarations establish EEPROM addresses, checked scalar writes, decoding, the mouse UI callers and LOD table selection. Exact Acorn AST spans, UTF-8 byte offsets and hashes are retained in the evidence index.

The pinned `https://bbb.pulsar.gg/cMouse/sensor.json`, SHA-256 `72c4b019ad255c2ca0f5b66599e43df1798b9299d380dc108eff81245185cdb6`, includes `pulsar x1` and `3950` in both `LOD` and `Ripple` lists, and excludes `3955`. The application explicitly selects the `3950` LOD table for both admitted sensors.

The exact official `https://bbb.pulsar.gg/cMouse/lang/en.json` bytes were fetched on 2026-10-14 UTC, SHA-256 `b1c52f28dab83222fde25e64bfa778f0d0a7acc4eef6fe81a9d10d5e5e5077aa`, 21,095 bytes. Its `LOD` label states millimeters; its `3950` table provides the values below. This freshly fetched language file is not claimed to be the September application's original language release. The separate dates and hashes are recorded explicitly. Its additional 3955 table does not override the pinned sensor gate.

Original vendor copies, the fresh language bytes, a reproducible extraction script and exact inert excerpts are saved under `.mouselab-local/feature-expansion-20261014/pulsar-cmouse/`. No vendor JavaScript was imported or executed.

## Wire and runtime behavior

| Control | Retained EEPROM pair | Accepted values |
| --- | --- | --- |
| Lift-off distance | 10–11 | 0.7 mm → 3; 1 mm → 1; 2 mm → 2 |
| Ripple correction | 177–178 | Disabled → 0; enabled → 1 |

Both records contain the value and `(0x55-value)&255`. Their two bytes must sum to `0x55` modulo 256. Reads use existing command 8 snapshots: LOD is already inside the 0–75 core region and ripple inside the optional 169–178 control region. Writes use command 7 with a big-endian address, count 2 and the checked pair. Report 8 and the existing outer checksum remain unchanged. There is no new GET or borrowed vMouse/ATK command.

LOD appears through the shared `liftOffDistance` interface; ripple appears through the `rippleControl` setting group with an `enabled` boolean field. Unsupported sensors, unknown codes, invalid pairs and an unavailable optional control row withhold the corresponding control. Raw pairs stay in the complete retained snapshot, including when unrelated settings are edited. Unknown values are never converted to defaults.

The existing transaction captures the displayed snapshot at invocation, reads two complete consistent snapshots before SET, sends one pair, and independently reads two complete snapshots afterwards. Identity, active profile, receiver target, DPI axes, disabled stages and all retained raw bytes must match the requested result. No-op edits still check freshness. Queued edits cannot adopt a prior write's new state. An ignored SET, unrelated drift or changed identity cannot publish success, and writes are not retried.

## Direct REA and validation

Direct REA analyzed the exact provenance-bound excerpts as inert text and exported its evidence to the local evidence directory. The final 6,676-byte excerpt contains seven declarations, parses without failure and has complete application inventory coverage. Semantic coverage remains **unknown**, with **376 semantic graph unknowns**; external references and dynamic objects remain unresolved. This limited static result does not prove complete vendor-app semantics or runtime behavior. The full export also preserves the earlier six-declaration analysis; the final analysis ID is identified separately in the machine-readable index.

`node --test tests/hid-pulsar-cmouse.test.mjs` passes **86/86**, including 36 added assertions for exact wire/table values, both admitted sensors on wired/receiver transports, 3955 exclusion, unknown/checksum preservation, optional availability, input capture and validation, no-op freshness, stale and queued edits, ignored writes, identity changes and unrelated readback drift. Scoped ESLint for the two protocol files and this test file passes with zero findings. Scoped `git diff --check` passes. The parent task owns broader type, metadata and integration validation.

The first synthetic run passed 85/86 because a newly written independent LOD vector contained a hand-calculated outer checksum error (226 instead of 229). Correcting that test vector produced 86/86 without changing production encoding. The first lint invocation could not resolve `eslint` outside npm's executable path; calling the installed CLI through Node passed.

No physical HID was opened, and no settings were written to hardware. Actual LOD and ripple effects, firmware compatibility, persistence after power cycling, and corresponding browser/device acceptance remain unverified. No complete or broad test suite was run for this bounded change.

The [machine-readable evidence index](../../research/artifacts/pulsar-cmouse-controls-20261014.json) records source provenance, REA IDs and coverage, protocol facts, final code hashes and validation results.
