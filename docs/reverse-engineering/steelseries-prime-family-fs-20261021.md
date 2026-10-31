# Prime / Prime+ saved filesystem boundary, 2026-10-21

The original `0201` filesystem route cannot supply current unsaved button mappings. Independent analysis of Prime `1.0.15+4244c08` and Prime+ `1.0.16+c4f2004` establishes the same limitation in each image. Button editing remains unavailable.

The original host requests a 5,572-byte saved configuration through `85` and `83`, with mapping bytes at offsets 2–41. Native `85` resolves the file offset and calls the boot-bound reader, which copies from flash at `08010c00 + file-relative offset`. Native `83` copies from a separate staging buffer. Neither reads the live mapping RAM modified by `5b`.

| Native role | Prime | Prime+ |
|---|---|---|
| `85` callback | `08008648` | `08009728` |
| Persistent reader | `08008d1c` | `0800b910` |
| `83` staging | `20000bd8` | `200012e8` |
| Live button RAM | `20001cb6` | `2000253a` |

There is an additional freshness limitation: for the nonzero `0201` resource, a mode flag can skip reading while `85` still returns success. A failed file lookup also does not prevent that success response. Repeated `83` reads can therefore repeat stale staging bytes.

The live `5b` setter copies 30 bytes without invoking persistence. The separate configuration save worker can write the full 5,572-byte image, subject to its own state gate. Saving before checking the new mapping would remove the independent pre-SAVE verification boundary; it does not qualify a preserving writer. No filesystem write, extra SAVE or button control was added.

Parent reproduction passed **67 static checks**, covering original file hashes, 24 native spans, each model's own command table, startup callback bindings, flash source derivation, staging, live mapping writes and the save path. No physical hardware, vendor application or firmware was executed. Chunk integrity, CRC and saved-profile telemetry remain separately unqualified because they cannot resolve this live-state blocker.

Full hashes and native evidence are in the [artifact](../../research/artifacts/steelseries-prime-family-fs-20261021.json). This follows the [ordinary getter and LOD study](steelseries-prime-family-buttons-lod-20261021.md).

```sh
/Users/milo/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3 .mouselab-local/strengthen-goal-20261021/prime-family-fs-native/verify.py
```
