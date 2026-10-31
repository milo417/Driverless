# WLmouse BEAST G main firmware mining — 2026-10-14

This bounded pass analyzes one locally retained official WLmouse BEAST G mouse-main image. It establishes the exact official source chain, explicit MotionSync command frames, an internal sensor work-queue case that writes bank `0x0d` / register `0x48`, and the default initialization value. **The wire-command-to-profile-to-queue edge remains unresolved**, so this is not an end-to-end hardware support claim. No network, HID, target execution, firmware patch or flashing occurred.

## Correct source attribution

WLmouse's historical official bundle `https://gm.wlmouse.gg/static/js/index-BhCidSvN.js` explicitly imports the selected HEX as `sW` and maps the model-config path `../public/Config/fwfiles/WL_G/WL_BEAST_G_8K_Mouse_54L15_App_v0.00.02.17_20260609.hex` to it. The captured `env-models-NW0q84IA.json` record names **BEAST G**, `FWFolder=WL_G`, `DeviceFWFile_01` equal to that filename, wired identity `36A7:A861`, and 8K receiver `36A7:A860`. Its mouse pair is 305 + 54L15; receiver pair 305 + 54L05. Source-package topology does not prove physical wiring.

The acquisition log `.mouselab-local/mainstream-drivers-20260911/gaming-brands/web-crawl.log` records the bundle, config, and HEX URLs at lines 101, 272, and 297. The exact firmware URL is `https://gm.wlmouse.gg/static/hex/WL_BEAST_G_8K_Mouse_54L15_App_v0.00.02.17_20260609-BuyB9Qag.hex`. This is a historical capture, not a fresh network verification. **WJ006/WJ007 are Chilkey Glacier LW models** and are not attributed to WLmouse by this pass.

| Source | SHA-256 | Bytes |
|---|---|---:|
| `5641e46fc396-index-BhCidSvN.js` | `6b1d32de072bb9edd20f564330ccf501d56593379cbbf71334f111723c21a315` | 1,872,171 |
| `37dba241e23b-env-models-NW0q84IA.json` | `e2bb98a9108b0a1a2cbbb6e52a1422ef108d93f5d53fb0621937811b0a9b196f` | 29,537 |
| `9056cf9d3a3d-WL_BEAST_G_8K_Mouse_54L15_App_v0.00.02.17_20260609-BuyB9Qag.hex` | `4598f4a28850e861c0dbf6e914eccc54785c21a1ca271421e6d83ec7abdf103e` | 322,779 |

## Original bytes and ARMv8-M analysis

All 7,175 HEX records validate, including 7,172 data records and exactly one final EOF. Populated data is contiguous: **114,748 bytes at `[0x00021000,0x0003d03c)`**, without overlaps or holes. The decoded payload SHA-256 is `ebca1c95fad2eee739b66135f941a62ade364e72f465bc7e2f10f270384a93a3` and is distinct from the original HEX file hash.

The first `0x800` bytes precede the actual vector table; treating file byte zero as a vector table would be wrong. The table at `0x00021800` begins with SP `0x2000ffc0` and odd reset pointer `0x0002c719`. An analyzed initialization routine at `0x0002c934` writes VTOR `0xe000ed08` to `0x00021800`, corroborating this location.

Transparent ELF wrappers preserve every source payload byte at file offset `0x1000` and runtime base `0x21000`. Analysis used REA's direct BinarySession / function-evidence path, Ghidra 12.1.2, explicit **`ARM:LE:32:v8-m`**, and the existing local Cortex-M33 `.ARM.attributes` metadata object. This is an M33-compatible analysis configuration supported by vectors/privileged stack-limit instructions and the file label; exact silicon identity was not read from a device. No guessed RAM/peripheral mappings were added.

The original-reset wrapper uses `0x2c719`. Default analysis does not define the candidate sensor worker at `0x323d4`, so a second wrapper uses **analyst-selected seed `0x323d5`** at a concrete Thumb prologue and register-write lead. That is an inspection seed, not the original reset entry. The helper's `observed_entry` name in that wrapper is therefore an analyst annotation. Neither wrapper is a vendor firmware or flashing input.

## MotionSync source frames and bounded native result

The exact original SDK methods `getMotionSync` / `setMotionSync` in the pinned bundle establish group **1**, GET **`0x89`**, SET **`0x09`**, frame bytes 2/3 equal to 2, and—because BEAST G config enables `IsNewProtocol`—profile at byte 6 and SET Boolean at byte 7. The machine artifact retains UTF-8 ranges and hashes of the untouched method slices.

Native candidate worker `0x000323d4` blocks on message retrieval via `0x000308e4(&0x20007cac, ..., -1, -1)`. Its **internal case 4** normalizes a request value, stores it at `0x2000986e`, and calls writer `0x00026724` in this sequence:

```text
nonzero: 7f=0d, 48=dd, 7f=00
zero:    7f=0d, 48=dc, 7f=00
```

This changes bit 0 of bank `0x0d` / register `0x48`. Internal queue kind **4 is not wire opcode `0x09`**; the missing receive/profile/enqueue edge prevents concluding that the official MotionSync frame reaches this case. The SDK name and register pattern provide a concrete lead, with the native write behavior itself independently observed.

The same worker's internal case 2 provides a separate concrete DPI result: two 16-bit request values are stored at `0x2000849a` / `0x20008498`, transformed as **`DPI / 50 - 1`**, and emitted to registers `0x48/0x49` for X and `0x4a/0x4b` for Y, followed by register `0x47=1`. These are internal sensor requests; their wire-command and active-profile path are not proven here.

Writer `0x00026724` gates on `0x20004f5c`, sends `register | 0x80` and the value through separate transfer calls, and toggles control lines. Sensor initialization `0x00032130` calls `0x000372b6`; the latter includes bank `0x0d`, register `0x48=0xdd`, among many initialization writes. This establishes a default value at the static call site, not execution on the user's device.

## Limits and evidence

The reset/startup pseudocode contains Ghidra bad-instruction truncation, and the worker was examined through an explicit seed. Complete startup reachability, raw report reception, profile storage, queued setting linkage, acknowledgments, persistence, actual sensor model, bootloader authentication and hardware behavior remain unknown. Other worker cases are not assigned UI labels from nearby constants. The pass did not analyze all 27 WLmouse HEX images or transfer Chilkey addresses to WLmouse.

Machine artifact: `research/artifacts/wlmouse-firmware-mining-20261014.json`. Original byte evidence and provider dossiers: `.mouselab-local/firmware-mining-20261014/wlmouse/rea-v8m/` and `rea-settings-candidate/`. Local `write_report.py` records wrapper payload equality and exact source/slice identities. Source HEX/decoded SHA matches the preceding inventory validation; no inventory source count changed.
