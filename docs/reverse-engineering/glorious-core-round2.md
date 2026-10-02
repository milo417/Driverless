# Glorious CORE: official artifact follow-up

Historical research snapshot. The later [stored-profile runtime](glorious-eternal-runtime.md) implements the Eternal path using explicit profile targeting and a same-device dual-channel requirement; the original findings below remain recorded as inspected.

On 2026-09-08, the [official software page](https://www.gloriousgaming.com/pages/software) linked Windows CORE **2.1.21**. The downloaded package identifies build **2.1.21.4**. The same page's macOS DMG contains **2.1.3**; the [legacy page](https://www.gloriousgaming.com/pages/legacy-software) links Windows **1.1.36**. These are different builds, not equivalent current releases.

All three actual packages were downloaded and statically inspected. No vendor executable, JavaScript entry point, native module or firmware was run, and no physical HID was accessed. The DMG was mounted read-only, copied and detached. Raw packages and extracted code stay under `.mouselab-local/pipelines/brand-round2-20260908/glorious` and are not redistributed. URLs, sizes, SHA256 hashes and exact bundle evidence spans are in [the evidence manifest](../../research/artifacts/glorious-core-round2.json).

## Latest installer extraction

The Windows ZIP is 391,238,695 bytes, SHA256 `70e924a2caab1885ec47649b13182a33edfc0ad31a6d821da03bf558a0b93d44`. Its installer uses Inno Setup 7.0.0.3. `innoextract` 1.9 could not parse the loader revision, so this investigation decoded the layout from the [official Inno source](https://github.com/jrsoftware/issrc/blob/main/Projects/Src/Shared.Struct.pas): revision 2 uses 64-bit offsets. The hash-gated extractor verifies the loader CRC, decompresses the raw LZMA2 solid stream, recovers the ASAR by its exact boundaries/hash, and verifies **2,898 packed entries** against their ASAR SHA256 integrity metadata. This supersedes the earlier artificial download-size blocker.

Reproduce without executing manufacturer code:

```sh
python3 scripts/research/extract-glorious-core.py \
  .mouselab-local/pipelines/brand-round2-20260908/glorious/installer/GloriousCORE_2.1.21_Setup.exe \
  .mouselab-local/pipelines/brand-round2-20260908/glorious/reproduced
```

The extractor is pinned to this exact installer. It needs roughly 1.7 GB for its decompressed stream and recovered ASAR in addition to the source installer.

## Model O Eternal: real profile configuration read

CORE's `ModelOEternal` identity is VID `3794`, PID `a000`. Its three channels are distinct:

| Role | Usage page / usage | Feature report | Native buffer length |
| --- | --- | --- | --- |
| Bulk profile data | `ff01 / 1` | `04` | 520 bytes |
| Select data to read | `ff00 / 1` | `05` | 6 bytes |
| Notifications | `ff02 / 1` | Not established here | Not established here |

`pokeMouseWithHIDProfile` sends `[05, profileSelector, 00, 00, 00, 00]`, waits 30 ms, and the caller receives Feature report 4 before constructing a settings write. The selector is `16 * (profile index + 1) + 1`. Crucially, **the profile index comes from CORE's local profile array**. This is evidence for reading a specified profile, not for discovering the active hardware profile.

The manufacturer setter copies returned bytes 7–126 to native output bytes 8–127. It then sets report ID 4, selector at native offset 1 and length value 123 at native offset 3. The one-byte offset difference suggests removal of the report ID by the native receive wrapper; it remains to be checked against the current native module and a real descriptor/capture.

Offsets below are relative to the profile block:

| Offset | Meaning established from official setter |
| --- | --- |
| 2 | Polling codes 1/2/3/4 = 125/250/500/1000 Hz |
| 3 | High nibble: selected stage, one based; low nibble: stage count |
| 4 | Disabled-stage mask |
| 5 onward | Up to six DPI codes |
| 21 onward | Stage colors, three RGB bytes per stage |
| 121 | Debounce value |

For a DPI code below 200, DPI is `(code + 1) * 50`; at 200 or above it is `(code - 200) * 100 + 10100`. The bundled Eternal capability data caps DPI at 12,000. The code therefore has a 10,000 → 10,100 transition. These are facts from the official distributed build, not defaults recovered from OpenMouse.

The official setter preserves only 120 bytes while advertising 123 and separately writing debounce at offset 121. The full extent of the returned record and its header/status rules are not sufficiently established for a runtime write. A new implementation must preserve all unrelated fields and verify an independent subsequent read; copying only the manufacturer's 120-byte range is insufficient evidence of that guarantee.

## Runtime remains blocked

There is no new Glorious runtime adapter or session. The pure research codec decodes and patches an **explicit 123-byte profile block** and preserves all other bytes. It does not parse a complete HID response, identify an active hardware profile, create a write report, access storage or perform transport. The candidate module records exact endpoint facts and always returns false for runtime eligibility, regardless of descriptor input.

Before runtime integration, establish:

1. A hardware active-profile query, or an explicitly designed profile-selection UI that makes the target profile visible.
2. Safe physical association of the two required HID endpoints, including duplicate-device cases.
3. Native/WebHID report normalization, response identity/status validation, complete record size and independent preservation readback.

The latest bundle also contains Model O3/D3 lighting GET `94` and SET `14` under report 3 / target `bb`, plus DPI and polling setters. Matching DPI/polling GET commands were not established. High-bit GET opcodes must not be inferred from those setters.

## Verification and review

`node --test tests/hid-glorious.test.mjs`: **4 passed**. The tests exercise independently specified DPI vectors, invalid boundaries and fields, byte-for-byte preservation including reserved/color/debounce bytes, source immutability and the unconditional runtime block. `npm run check:types` passed. The extractor was rerun from the pinned installer and validated all 2,898 packed ASAR entries.

Self-review kept active DPI and polling state out of the runtime path, distinguished a field inverse from a verified hardware decoder, and retained the unresolved native framing and profile-selection conditions. No shared registry, metadata or catalog was changed.
