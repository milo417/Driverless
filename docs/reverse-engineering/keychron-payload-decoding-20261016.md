# Keychron M6 inner payload investigation — 2026-10-16

The selected M6 1K inner payload remains undecoded. This pass checked a concrete primary Telink image generator, its boot header source, retained Keychron updater/application binaries, and a distinct original raw mouse image as a format control. It establishes why the public Telink example cannot directly decode the selected M6 body; it does not recover a cipher, key, or native M6 instruction stream.

Evidence and exact source hashes are in [keychron-payload-decoding-20261016.json](../../research/artifacts/keychron-payload-decoding-20261016.json). Local source material and checks are under `.mouselab-local/firmware-mining-round4-20261016/keychron/`. This pass created no REA native session. Its four command sessions exited normally. No vendor program, firmware, HID operation, flashing, production code, or tests were executed or changed.

## Selected original and prior boundary

The selected source remains `keychron_m6_fw0.1.7_2504021714.kfw`, SHA-256 `b954a8333b36fbb6e8c2ea2dd3d58c08919995d4fdac8abb6ce650609549c74d`. Its original body is 107,632 bytes, SHA-256 `259c3094d016adcb5bffd017fff40fc721303d11640b5ebe4edcbf1571635e5e`. The [Oct 15 native updater analysis](keychron-firmware-mining-20261015.md) already proved the KFW header/CRC handling and transmission of that unchanged body. This pass does not count that prior work as a new decoding result.

## Primary Telink image format checked

The Telink-authored Android TV RCU source drop supplies an actual [image-signing/encryption script](https://android.googlesource.com/platform/hardware/telink/atv/refDesignRcu/+/da69913e46140d5b7439b326024b7b735a1f474c/ref_sign_fw.py) at immutable commit `da69913e46140d5b7439b326024b7b735a1f474c`. Static inspection shows that its AES-ECB stage preserves the first 32 header bytes and the final 64 signature bytes. It puts encryption/signature flags `5a 01 5b 01` at header offset `0x1c`. The matching [boot source](https://android.googlesource.com/platform/hardware/telink/atv/refDesignRcu/+/da69913e46140d5b7439b326024b7b735a1f474c/boot/8271/cstartup_8271_RET_32K.S) places `KNLT` at offset `0x08` and image length at `0x18`. It explicitly contains TC32 assembly, which does not justify importing an opaque Telink image as Cortex-M firmware.

The M6 body contains neither that clear boot marker nor those clear flags at their required positions. Its word at `0x18` is `0xa98caece`, inconsistent with its 107,632-byte length. Thus this exact public format does not directly describe the selected body. A separate outer transform could exist; its implementation and parameters have not been established.

The reference [README](https://android.googlesource.com/platform/hardware/telink/atv/refDesignRcu/+/da69913e46140d5b7439b326024b7b735a1f474c/readme) distinguishes its example key from production vendor material. No sample key was assumed to be Keychron's or tried against the body. The script was read as text and never executed.

## Positive control from another original mouse image

The retained original `keychron_m2_mini_fw0.1.4r_2505091656.bin` is a useful format control. A fresh [official Shopify retrieval](https://cdn.shopify.com/s/files/1/0059/0630/1017/files/keychron_m2_mini_fw0.1.4r_2505091656.bin?v=1750646619) returned HTTP 200 and the identical 104,420 bytes, SHA-256 `53deb341c6a1b76257e42fef6034b8789cf62a1b0a06022b845fe0d72651af72`.

Its bytes `6..7` are `5d 02`, its marker at `0x08` is `KNLT`, and its declared length at `0x18` is exactly 104,420. Its final little-endian word `0x5b100b2b` equals the independently calculated reflected CRC32 accumulator over all preceding bytes, with initial `0xffffffff` and no final XOR. These observations match the public reference's raw-image header and CRC convention. The selected M6 body fails those same header and terminal-CRC checks. This is another model, not an M6 plaintext/ciphertext pair, and it supplies no M6 decryption key.

## Additional leads and limits

The applicable [TC BLE SDK guide](https://doc.telink-semi.cn/doc/en/software/res/sdk/ble/tc_ble_en/tc_ble_single_connection_en/) includes TLSR8273 in its B87 family and describes firmware encryption as a linked library. The retained public `firmware_encrypt.h` exposes a UID-related function, not an image decoder. Separately, the [Secure Boot application note](https://doc.telink-semi.cn/doc/en/application_note/res/others/secure_boot/secure_boot_application_note_en/) explicitly targets TLSR952x/922x; its flash-encryption description does not establish the M6/8273 update format.

Literal scans covered 13 retained updater/package/application candidates, including the M6 4K updater and both retained Keychron Mouse `DeviceDriver.exe`/`DUI.dll` pairs. The artifact preserves each file's hash and marker hits. This bounded scan produced no linked M6 body decoder; absent strings do not prove absent functionality. The different M6 4K updater was not treated as the M6 1K implementation. A current public Keychron organization repository listing also did not surface a named M6 bootloader project; that is a listing observation, not a global source-availability claim.

All 19 previously verified KFW bodies have lengths divisible by 16 and no repeated aligned 16-byte block within an individual body. This structural check does not establish AES, a mode, a key, compression, or acceptance rules.

The next useful evidence is a specifically linked M6 1K bootloader/image-generation implementation and its parameters, or a vendor-proven same-image plaintext/ciphertext pair. Until then, native M6 dispatch, sensor code, and storage behavior remain unverified. `build_findings.py` checks retained/fresh control identity, source hashes, header/CRC conclusions, candidate hashes, and block-statistics assertions without executing downloaded source.
