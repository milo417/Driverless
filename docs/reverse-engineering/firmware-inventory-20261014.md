# Local firmware payload inventory — 2026-10-14

The local extension scan found **1,875 candidate files** under `.mouselab-local`. After excluding **407** host runtimes, installer/archive containers, UI assets, configuration/web responses, captures, tests, and patched or clearly derived images, the inventory retains **1,468 payload occurrences**, deduplicated by exact file SHA-256 into **787 byte identities**. Embedded images not already extracted from their installer are outside this inventory. Genuine keyboard, audio, and other peripheral firmware retained inside vendor packages is included and identified by the original product filename.

## Format classification

| Unique SHA-256 identities | Classification | Meaning |
|---:|---|---|
| 69 | Intel HEX | All 69 source identities fully validated for record shape/checksum, EOF, overlaps, runtime spans and holes |
| 166 | ARM vector candidates | Initial 32-bit stack word in `0x20000000..0x20ffffff` and odd plausible reset pointer; exact base/architecture must be established individually |
| 54 | Firmware containers by suffix | `.kfw`, `.dfu`, `.sfs`, etc.; suffix describes packaging, not proven unpacking or encryption |
| 498 | Unknown raw/container | Format unresolved; entropy and absence of a vector do not establish encryption |

Deduplication uses source **file bytes**, so an Intel HEX file and a normalized binary can represent the same program without sharing a file hash. Historical extracted stock copies remain wherever no evidence identifies them as fabricated or patched. The misleading `Dev2FW-stock-v2.03.00.bin` is excluded as a historical derived image, consistent with the Razer source review. Every exclusion has a path and reason in the JSON; generic `download.bin` files with `xar!` magic were classified as host archives and excluded.

## Complete Intel HEX validation supplement

A bounded follow-up validated **all 69 retained Intel HEX source-file identities**, reading one representative path per identity. All **69 passed** record byte-count/checksum, record-type shape, exactly one final EOF, and non-conflicting address-map checks; their current source SHA-256 values match the inventory. There are **52 contiguous images and 17 valid sparse images**, with zero repeated data bytes and zero conflicting overlaps. Sparse gaps are recorded as address ranges; no gap filling or binary export was performed.

| Explicit representative path bucket | Source identities | Valid | Anomalous | With holes |
|---|---:|---:|---:|---:|
| `CHAOS/third-party-source-repository` | 2 | 2 | 0 | 0 |
| `G-Wolves/GW056-collection` | 2 | 2 | 0 | 0 |
| `HyperX/native-firmware` | 2 | 2 | 0 | 2 |
| `Razer/DeathAdder-local-collection` | 2 | 2 | 0 | 0 |
| `Razer/Viper-local-collection` | 6 | 6 | 0 | 0 |
| `SteelSeries/native-firmware` | 5 | 5 | 0 | 5 |
| `native-package/brand-absent-in-path` | 11 | 11 | 0 | 3 |
| `web/atk` | 3 | 3 | 0 | 3 |
| `web/attack-shark` | 9 | 9 | 0 | 0 |
| `web/wlmouse` | 27 | 27 | 0 | 4 |

The buckets reflect explicit retained paths rather than inferred OEM ownership. The 11 unbranded `native-package` entries include the eight Chilkey source identities and three KO-ONE/CRDRAKO identities identified separately by their captured manifests. All eight Chilkey images are contiguous, consistent with the deep report. The three KO-ONE original images contain respectively 17 mouse-Cpurad, 20 dongle-Cpuapp, and 8 dongle-Cpurad gap bytes; their wrappers require a declared normalization policy. Validity and holes do not establish a controller architecture or hardware compatibility.

The original inventory remains **787 source-file byte identities**. HEX source SHA-256, a canonical sparse address-map digest, and a contiguous decoded-payload digest are distinct fields. Sparse images have no invented contiguous decoded hash. No default `.bin` files were exported and no native analysis was expanded. The local complete evidence is `.mouselab-local/firmware-mining-20261014/inventory/intelhex-validation-69-20261014.json`; compact per-image results and its evidence hash are included in the inventory JSON.

## Provenance coverage and selected families

**98** unique payload identities have local manifest records containing exact URL basename matches. **2** of those have matching declared SHA-256 records in the scanned manifests. The others are explicitly marked `exact-url-basename; content association requires acquisition-manifest validation`. A candidate URL is not a claim that every native extraction has been traced to a signed installer. Paths without such records retain unknown official-URL provenance instead of inventing a source.

| Family / collection | Retained unique identities | Evidence / priority |
|---|---:|---|
| Chilkey WJ006/WJ007 | 8 | Exact historical official config-to-firmware URL chain; all eight original HEX images fully validated; strongest new deep analysis in this pass |
| WLmouse official web HEX collection | 27 | Separate `.mouselab-local/mainstream-drivers-20260911/gaming-brands/web/wlmouse/` payloads; one [BEAST G primary image](wlmouse-firmware-mining-20261014.md) now has bounded native analysis; **WJ006/WJ007 do not belong to this collection** |
| Keychron-named payloads | 23 | Official historical Keychron/Shopify URL candidates in acquisition manifests; includes `.kfw` and `.bin` containers; exact MCU decoding remains open |
| SteelSeries Prime-named images | 9 | Existing native bundle paths under `apps/engine/firmware/`; raw ARM vector candidates, with exact installer-to-payload chain not reconstructed by this scan |
| Rapoo-named payloads | 0 | No already-materialized payload filename/path explicitly naming Rapoo in this extension scan; this does not establish no embedded firmware in Rapoo installers |

The full inventory also contains older Razer, G-Wolves, and other manufacturer payloads. Family counts are based on explicit local path/name evidence, not inferred shared OEM ownership. See the dedicated parallel Razer and KO-ONE reports for their analysis.

## New result: Chilkey split MCU firmware

The deep pass selected **Glacier LW 8K (WJ007)** and **Glacier LW 8K L (WJ006)** from historical `glacierlw.chilkey.com` config. Both reference an AT405 + 840 mouse pair and an AT405 + 820 receiver pair. Each HEX has valid checksums and EOF, no conflicting overlaps, and **zero holes**, preserving the original runtime address map.

Two cross-model pairs are nearly identical: the 23,020-byte AT405 mouse programs differ in only **seven bytes** (product suffix, PID, version); the 27,208-byte 820 receiver programs differ in only **three bytes** (PID and version). The primary 840 and AT405 receiver builds differ substantially, so their routines require independent analysis.

Direct REA/Ghidra analysis of address-preserving ELF wrappers recovered a reachable 840 main-loop command dispatcher at `0x0003df24`, a group-1 Boolean setter/getter pair `0x09/0x89`, its profile field at `0x2000553e + (profile-1)*0x10a`, its deferred sensor-register callback, and profile persistence to flash `0x000ec000`. The Boolean writes bank `0x0d`, register `0x48`, toggling bit 0 via `dc/dd` or `fc/fd` according to sensor selector. Exact official UI naming, sensor identities, receive/report path, and live behavior remain unverified. No patched firmware or production changes were made.

Evidence and limitations: [Chilkey firmware mining](chilkey-firmware-mining-20261014.md). Machine-readable evidence: `research/artifacts/chilkey-firmware-mining-20261014.json`.

## Reproducibility and limitations

The inventory artifact is `research/artifacts/firmware-inventory-20261014.json`. It includes every retained identity's exact paths, byte length, prefix, entropy, format candidate, and local URL-manifest candidates, plus excluded-path reasons. Scripts and raw REA evidence are retained under `.mouselab-local/firmware-mining-20261014/inventory/`; analysis wrappers are transparent containers whose payload hashes and address maps are recorded separately.

This pass used no device communication, HID, firmware execution, flashing, or live updater. No claim about firmware authentication, exact silicon, safety of cross-model images, or hardware feature support follows from the inventory. Native REA admission does not accept bare HEX/raw MCU images; the ELF wrappers preserve addresses and payload bytes instead of pretending raw-image support. Binwalk/unblob were not claimed or run on this macOS host. Remaining unknown formats require actual container-format evidence before architecture or encryption conclusions.
