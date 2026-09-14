# Ninjutso Sora V2 advanced controls

All nine existing candidates gain MotionSync and LOD, without adding GET commands or changing the admitted endpoint/receiver pairings. Existing configuration responses already contain LOD at normalized raw byte 31 and MotionSync at byte 32. Unsupported current codes hide only their new controls; existing DPI/stage/rate operations preserve those raw bytes.

Sources are the pinned official NinjaForce modules documented in `pulsar-ninjutso-write-support.md`: `BiYPX5p0.js` (SHA-256 `cd9cf8fdfb6f96e62d9bef64e6bce179364fa4e0f9b37f23a74f4b2f7e296da3`), `C1GOt8qE.js` (SHA-256 `0ce0d958864149cc7d77c40ba728a0d4f1d6c5d5a4bcf02dbff8edb9e2b51b8c`), and `wgi1tQam.js` (SHA-256 `acfebcf4b26f7fe9cd00dc361d1a1554fd187d05e9614c0f1eb1fa8321aa3f07`). They were inspected as text, never executed.

The control module `N`/export `k` writes LOD using opcode 10. The UI `de` handler forwards its selected code. Ordinary mouse IDs AE11–AE13 and receivers AE1C/AE8C offer 1=Low and 2=Medium. The admitted 3950 variants AE14–AE16/AE8A additionally offer 0=Ultra low.

## LOD units and evidence

The [official Sora V2 product page](https://ninjutso.com/products/ninjutso-sora-v2) now describes the replacement Sora V2 8K. Its [official specification image](https://cdn.shopify.com/s/files/1/0277/2507/0400/files/Sora_V2_8K_4c29e4a2-f7d7-45f8-a1f2-9dbba4534075_1200x.png?v=1765437016), visually inspected on 2026-09-08, explicitly lists AIMNINJA, 50–30000 DPI and **“Lift-off distance: 0.7/1/2 mm”**.

The pinned [NinjaForce performance UI](https://www.ninjaforce.co/_nuxt/wgi1tQam.js), SHA-256 `acfebcf4b26f7fe9cd00dc361d1a1554fd187d05e9614c0f1eb1fa8321aa3f07`, supplies the complementary code order. Zero-based UTF-8 byte 5647 defines 0=Ultra low/超低, 1=Low/低, 2=Medium/中. Byte 5820 defines the older two-level branch as 1=Low/低 and 2=Medium/中. Byte 5486 forwards the selected code unchanged to the setter.

The 3950 mapping below is a **cross-source inference** from the manufacturer's explicit three-distance specification and the official ordered level labels. The device returns a firmware code, not a millimeter measurement. These are manufacturer nominal settings, not measured physical lift-off heights.

| Admitted sensor branch | Device code | Public value | Public unit |
| --- | --- | --- | --- |
| 3950 / Sora V2 8K | 0 | 0.7 | nominal mm |
| 3950 / Sora V2 8K | 1 | 1 | nominal mm |
| 3950 / Sora V2 8K | 2 | 2 | nominal mm |
| Older 3395 / Sora V2 | 1 | 1, label Low | firmware level |
| Older 3395 / Sora V2 | 2 | 2, label Medium | firmware level |

For the 3950 branch, `liftOffDistance.current/options` and `setLiftOffDistance` use millimeters; the session translates 0.7/1/2 to raw 0/1/2 internally and compares raw-byte readback. The older 3395 branch retains `liftOffDistance.levels` and accepts its existing numeric levels. A focused search of the current official product page, official download page and pinned multilingual NinjaForce modules did not establish an older-Sora-V2 primary-source millimeter mapping. Third-party listings were not used to fill this gap, and the 8K replacement specification is not applied to the old model.

Synthetic tests cover all nine candidates, all supported LOD values in each branch, raw zero decoding to 0.7 mm, exact SET code conversion, no-op behavior, unchanged profile/settings bytes, unknown codes, invalid inputs with zero I/O, and rejected independent readback after an ignored write.

The control module `P`/export `l` and UI `he` establish MotionSync opcode 23, value 0/1. Both SETs use Feature report 5, 31 payload bytes, prefix `[opcode,0,0,1,0,profile,22,0,value]`. No write ACK is invented; the existing repeated full-configuration GET, profile and firmware/attachment checks verify all preserved body bytes before publishing.

Slam-Click is exposed as the `slamClick` setting group with one ordinal `level`: 0 Low, 1 Medium, 2 High. It is not millisecond debounce. The pinned control module `D` (UTF-8 byte 1374, exported as `h` at 4777) writes `[36,0,0,1,0,profile,1,0,level]` through Feature 5; byte 6 is **1**, unlike the other setters. The pinned configuration decoder reads body byte 25 / normalized raw byte 34 (C1GOt8qE byte 747). The performance UI handler `N` at byte 5144 forwards the selected level, and the pinned i18n DGvoHwBh SHA-256 `d28b99135d0dcb6fb35090cf489abf9db69b91352e97c9cb3796c8caa22c9483` labels these Low/Medium/High at byte 3522 (English) and 7908 (Chinese). Unknown levels hide this group and remain in the full raw snapshot. All nine candidates use the same source setter; no-op, invalid input, stale/queued changes, changed profile/paired identity and ignored writes are covered by synthetic tests. Angle snapping and sleep remain excluded for insufficient supported encoding/field evidence. No firmware program or physical HID was run. Hardware and persistence remain unverified. Close errors retain ownership through the shared retryable closer.


## 3950 signed angle tuning

The current [official download page](https://ninjutso.com/pages/download) links [NinjaForce 1.0.8](https://drive.google.com/file/d/1zICU2B6rccIQnEXSCI6smF2XjX-iY_t2/view?usp=sharing). Its desktop `createSoraV2-DL6g5ddD.js` provides independent evidence that resolves the web client's unsigned-angle ambiguity: line 652 explicitly converts configuration body byte 26 with `byte >= 128 ? byte - 256 : byte`. The source admits this interpretation only for USB product IDs AE14, AE15, AE16 and AE8A (lines 305 and 535). These are the adapter's existing three 3950 mouse endpoints and their existing receiver.

The desktop setter at lines 436–443 uses Feature report 5 with 31 payload bytes, prefix `[45,0,0,1,0,profile,22,0,angle]`; storing a negative degree in its Uint8Array uses the same signed-byte representation. Its performance UI passes the selected angle unchanged and bounds it to −30 through 30. Installer, ASAR and extracted-source hashes, plus exact hashed byte spans, are recorded in [desktop-angle facts](../../research/artifacts/ninjutso-desktop-angle-20260909.json). Extraction only read archive data; neither the installer nor vendor application code was executed.

`angleTuning` is now available on those four already admitted endpoints when normalized raw byte 35 decodes to an integer within that range. Zero is a valid angle. Other codes hide only this control and remain part of the preserved full raw snapshot. Older 3395 endpoints never borrow the 3950 interpretation. The setter changes only byte 35 in the expected configuration, preserves all other settings, and verifies through independent repeated configuration GETs with profile, firmware and receiver identity checks. There is no new GET opcode or device identity.

Tests cover all 61 allowed angles on each of the four endpoints, negative wire boundaries, old-model exclusion, both report lengths with/without report prefix and nonzero DataView offsets, zero-I/O input rejection, no-op, every unrelated control preserving unknown angle bytes, preflight drift, ignored writes, changed profile/paired identity/firmware, queue binding, cancellation and unrelated readback changes. Hardware operation and persistence remain unverified.

System Mode remains unavailable. The independently obtained desktop version repeats the existing conflict: its setter sends true as 2 and false as 1, while its configuration getter interprets 1 as true. The signed-angle fix supplies no evidence to resolve that separate setting.
