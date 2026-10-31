# Keyboard input boundaries — 2026-10-21

This bounded VIA/Vial audit found no confirmed functional defect. Seventy checks against actual parsing/layout functions and four actual keyboard-component import checks passed; the parent reproduced both groups and verified 13 current/snapshot source pins plus three official source pins.

The checks cover file-size rejection before `File.text()`, exact 256 KiB file acceptance, matrix dimensions and wire coordinates, the 64 KiB compressed definition boundary, exact 1 MiB expanded JSON acceptance and over-limit rejection, fatal UTF-8, malformed JSON, cancellation, duplicate coordinate aliases and physical-layout fallback. Invalid definition import preserves the current connected session/readback in the tested component scenarios.

## Decoder working memory

The installed `xz-decompress` 0.2.3 native implementation calls `xz_dec_init(XZ_DYNALLOC, 1 << 26)`, establishing a fixed 64 MiB dictionary ceiling. The preliminary concern about an unbounded dictionary was withdrawn. A CRC-correct 96 MiB dictionary header was rejected by the actual decoder; 1, 8, 32 and 64 MiB dictionaries were accepted for equivalent small JSON fixtures.

In an increasing-size Node sequence, shared WASM linear memory reached 110,821,376 bytes and remained there after a failed larger request and an ordinary subsequent decode. This is an observed bounded allocation/high-water tradeoff. It is not a measurement of equivalent resident memory, an OOM result, a page stall or proof of unlimited growth. The 1 MiB expanded JSON budget does not limit all decoder working memory to 1 MiB.

The pinned official Vial generator uses `lzma.compress` defaults, corresponding to an 8 MiB dictionary with preset 6; that ordinary default was accepted. An 8 MiB default is not a protocol rule forbidding larger valid dictionaries. No speculative parser, fork or dependency change was introduced.

Primary sources: [decoder v0.2.3](https://github.com/httptoolkit/xz-decompress/blob/v0.2.3/src/native/xz-decompress.c#L13), [pinned Vial generator](https://github.com/vial-kb/vial-qmk/blob/dd43959ae5c08d8a28d38a1acf7b04e86b14a344/util/vial_generate_definition.py#L17), [XZ preset table](https://github.com/tukaani-project/xz/blob/v5.8.1/src/liblzma/lzma_encoder_presets.c).

No actual HID or vendor/firmware execution was performed. This is not a browser resource-exhaustion benchmark. [Machine-readable evidence](../../research/artifacts/keyboard-input-boundaries-20261021.json) preserves source hashes and the local replay directory.
