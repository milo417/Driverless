# Mainstream official-source refresh — 2026-09-08

This pass acquired useful official configuration sources for Akko, Rapoo and EWEADN, refreshed Razer's existing evidence, and checked VAXEE and Zowie. It did not reverse every mouse in EloShapes, enable runtime adapters, access a device, or execute a downloaded program.

The six-brand scope was chosen from missing entries in the frozen EloShapes pipeline: four high-count unacquired brands (Razer, Zowie, Rapoo, EWEADN), user-owned Akko, and VAXEE, which has an official web configurator. Catalog counts are names, not installed-base rankings or evidence of compatibility. The frozen pipeline remains unchanged.

## Acquisition matrix

| Brand | Catalog models | New saved files / web payload files | Result |
| --- | ---: | ---: | --- |
| Akko | 15 | 25 / 23 | Official entry, shared WebHID implementation and model configuration chunks acquired, including an explicit V9 Ultra declaration. |
| Rapoo | 42 | 125 / 124 | A HUB implementation, public encrypted device catalog and receiver map acquired. Decoded 58 mouse declarations from 61 total products. |
| EWEADN | 40 | 89 / 88 | Official E HUB v2 and v3 entries and JavaScript acquired. Mixed keyboard/mouse bundles require further operation attribution. |
| Razer | 63 | 61 / 60 | Refreshed official Synapse Web sources. Existing research was outside the frozen pipeline; this is not a newly discovered supported brand. |
| VAXEE | 20 | 0 / 0 | Official web configurator located and publicly indexed, but all three direct acquisition requests returned HTTP 403. No payload or protocol extraction is claimed. |
| Zowie | 43 | 2 / 0 | Official support pages acquired. Examined pages describe bottom-button settings and the OS HID driver; no configuration software acquired. This does not prove absence for every model. |

Counts include support HTML and shared static dependencies; they must not be interpreted as driver implementations or newly supported models. Twenty Akko references returned 404 (largely original source JSON paths whose compiled JS counterparts were acquired). Rapoo rejected 124 HTML fallback responses at literal-derived static candidates. EWEADN rejected 20 HTML fallbacks, recorded one 404, and deferred 18 explicitly named keyboard paths. Razer recorded one blocked referenced manifest. All are retained in the manifests instead of being counted as valid payloads. The crawler follows observed quoted static references with bounded depth and file limits; dynamic URLs are not proven exhaustive.

## Reviewed configuration facts

Akko's [V9 Ultra model chunk](https://driver.akkogear.com/assets/M54L-3950-V9Ultra-D8sDJFxE.js) declares VID `0x38ee`, wired PID `0x000d`, receiver PID `0x000f`, and CID `0`. CID is necessary because the vendor reuses VID/PID values. The model declares one 128-byte profile, a 33-byte key matrix, eight DPI stages with 50–42000 range and 50 step, and a `macroMaxLenght` value of 128; that last vendor field has not been independently established as byte capacity. The [entry script](https://driver.akkogear.com/assets/index-CIdI5K2I.js) resolves the name to Dash V9 Ultra / 灵动 V9 Ultra.

The shared [configuration implementation](https://driver.akkogear.com/assets/driveGather-C3OVzWBc.js) uses Output Report 4 with a 63-byte payload and `inputreport` replies. Its generic transfer routines carry up to 56 data bytes wired or 24 through the receiver. Reviewed mouse paths read profile command `0x05`, write profile `0x06`, read default/current key matrices `0x07`/`0x08`, write key matrix `0x09`, and upload macro data `0x15`. Each fact retains the source file hash plus a named source segment (`needle`, UTF-8 byte offset/length and segment SHA-256). Command locators point to the respective literals; routine-entry locators explicitly identify their broader scope and do not claim to locate every field of the fact. No command was sent to hardware, and the macro allocator/reply validation still needs full review before reuse.

Rapoo's [A HUB entry implementation](https://hub.rapoo.com/assets/index-BUVEkzlC.js) names five protocol families and declares VID `0x24ae`. Its public `/enc.data` and `/enc-map.data` catalogs use CryptoJS password-based AES with a literal bundled public passphrase. The research script reproduces that decoding without executing vendor code. The resulting facts retain both encrypted and decoded SHA-256 hashes. Mouse records contain model names, wired/receiver product IDs, protocol type, report IDs, DPI limits and button positions; the 58 records are declarations only.

The reviewed Rapoo sender defaults to Output Report 6 and reads the model's Feature Report ID. It prefixes wired commands with `0xff` and receiver commands with `0xa5`, with a Telink-specific command adjustment. EEPROM commands are read `0xa4` and write `0xa5`, with a maximum of 24 data bytes per operation. The `VT_nrf54L` map provides per-profile button, polling and DPI addresses. These values cannot be applied to another protocol family merely because its brand or interface resembles Rapoo.

EWEADN is deliberately left at source acquisition plus symbol indexing. Its v2/v3 bundles mix several device categories and include firmware-update code. Finding a `sendFeatureReport` call or a method called `setPollingRate` alone is insufficient to identify a safe mouse configuration operation.

## Reproduction and outputs

```sh
# Download only public official sources into the ignored local evidence directory.
python3 scripts/research/mainstream-source-refresh.py --fetch --limit 280

# Offline hash validation, symbol indexing, reviewed fact extraction and matrix.
# Rapoo catalog decoding requires PyCryptodome (Crypto.Cipher.AES).
python3 scripts/research/mainstream-source-refresh.py

# Reproduce just the matrix using tracked metadata, without local vendor files.
python3 scripts/research/mainstream-source-refresh.py --matrix-only
```

Tracked metadata lives under `research/protocol-extraction/sources/`:

- `mainstream-acquisition-matrix.json`: selected six-brand results and every other unacquired brand left unsearched in this pass.
- `brand-queue-snapshot.json`: tracked projection of the input queue containing only brand, model count, previous stage and artifact count. The matrix binds this file by SHA-256 and can reproduce its brand selection/counts from this projection.
- `<brand>-manifest.json`: URL, parent URL, acquisition timestamp, response status, byte count, SHA-256 and ignored local path for each attempt.
- `<brand>-symbol-index.json`: literal identity fields and operation/HID symbol candidates with UTF-8 byte offsets. Symbol matches are not executable protocol definitions.
- `akko-device-declarations.json`, `rapoo-device-declarations.json`: data-only device declarations, separated from hardware validation.
- `reviewed-operation-facts.json`: nine reviewed operation/transport/address facts with pinned source pointers and `hardwareVerified: false`. Each locator records its exact `needle`, `byteLength`, `segmentSha256` and `locatorKind`; command values with multiple literals have separate `relatedLocators`. Context and routine anchors also carry segment hashes. Offsets are UTF-8 bytes, not JavaScript character indices.

Vendor source and decoded full catalogs remain in `.mouselab-local/protocol-extraction-20260908/sources/`; they are not shipped with the application. **The matrix's original `queueSha256` also refers to an ignored local file**, `.mouselab-local/pipelines/eloshapes-20260907/brand-queue.json`. A repository checkout alone cannot independently recompute that original hash or the vendor-file hashes: it requires the retained original artifacts (a later fetch can differ). The tracked queue projection has its own independently reproducible hash; it is sufficient for matrix selection/counts but does not reconstruct or authenticate the omitted full queue bytes. No server, runtime, UI or database support state was changed in this pass.

Official discovery routes: [Akko downloads](https://en.akkogear.com/download/), [Rapoo software](https://shop.rapoo.com/pages/software-download), [EWEADN drivers](https://www.eweadn.com/pages/eweadn-drivers), [Razer Synapse Web FAQ](https://mysupport.razer.com/app/answers/detail/a_id/20619/~/razer-synapse-web-support-%26-faqs), [VAXEE download center](https://www.vaxee.co/en/feature.php?c=usermanual), [VAXEE Control Center](https://vcc.vaxee.co/), [Zowie support](https://zowie.benq.com/en-ca/support/products/mouse/fk2-b-blue.html).
