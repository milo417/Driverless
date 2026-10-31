# Prime / Prime+ button and LOD qualification, 2026-10-21

Ordinary button editing remains unavailable for both original Prime firmwares. The original host declares a `DB` getter, but each firmware's actual command table binds it to a zero-length stub. This holds for both normal Output/Input and the larger Feature route. A 40-byte mapping image cannot be fabricated from the host declaration or inferred from Prime Mini.

The independent native setters copy six five-byte physical records (`5b`) or two five-byte wheel records (`5c`). The first five mouse functions use their opcode without the four auxiliary bytes, but safe editing still requires an independently observed complete current mapping. No mapping SET was added.

An alternative original host `read_onboard_settings` path exists: filesystem object `0201`, normal `85` pull and `83` Feature chunks assemble a 5,572-byte image with mapping bytes at offsets2..41. A [separate native filesystem follow-up](steelseries-prime-family-fs-20261021.md) now proves that both images read persisted flash through separate staging. It cannot observe unsaved live mapping edits, and a success response can leave old staging bytes intact. It does not supply the missing live baseline or pre-SAVE readback.

Prime+ LOD getters `E3` and `EB` independently return a live selector and enable flag. Original UI labels establish eight ordinal levels, Low to High (`0..7`), with no millimetre calibration. Native `63` changes the stored selector but does not itself call the physical threshold application function. Menu/event/initialization paths do call it; an ordinary host-write-to-physical-application chain remains unqualified. Reading back the selector would not establish that sensor thresholds changed. Neither an LOD writer nor a millimetre control was added.

SAVE calls the original configuration worker and remains subject to its state flag. An ACK establishes neither physical application nor power-cycle persistence. These conclusions do not change existing DPI/polling support.

Parent reproduction passed **47 button** and **38 LOD** static checks against separately hashed original images and byte-exact original UI resources. No vendor program, firmware or hardware was executed. Full byte spans, source hashes, call targets and limits are in the [machine-readable evidence](../../research/artifacts/steelseries-prime-family-buttons-lod-20261021.json). Detailed local reports are under `.mouselab-local/strengthen-goal-20261021/prime-family-buttons-native/`.

```sh
/Users/milo/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3 .mouselab-local/strengthen-goal-20261021/prime-family-buttons-native/verify.py
/Users/milo/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3 .mouselab-local/strengthen-goal-20261021/prime-family-buttons-native/verify_lod.py
```
