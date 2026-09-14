# Razer browser access: OpenMouse source check, 2026-09-09

OpenMouse has working browser paths for several of the Razer models in its catalog. A blanket statement that their Mouse collection prevents Feature-report configuration is incorrect. Our earlier `00c1` classification and Consumer-only descriptor matcher excluded the interface that OpenMouse documents using successfully.

This check fetched inert public source, with no vendor code execution or HID access. [The artifact](../../research/artifacts/razer-browser-access-upstream-20260909.json) records file SHA-256 hashes, Git blob hashes, source line references and limitations. Pinned repositories:

- `mouse-protocol`: `afe443cbdd1f85fc629b998a4b06141078b91077`.
- `openmouse`: `82b58bdceb5584c88abc8b1326359b597adc6a53`.
- `OpenMouse-Bridge`: `127f88f93dba234a20c32a6c95e5a69e847137b9`.
- Independent OpenRazer packet corroboration: `6820f9da169d354bc7e6e93a0aa8683a6bb75792`.

The app lockfile pins protocol `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`. Eight relevant Razer files were also fetched at that commit and are byte-identical to protocol HEAD, including the hardware checklist, device registry, codec, main driver and interface filters.

## Actual browser path

The app calls `navigator.hid.requestDevice`, then constructs a supported driver directly; no Bridge call occurs in this connection path. The Razer registry creates `RazerHidClient`, whose interface predicate accepts a single top-level Generic Desktop Mouse collection (`usagePage=1`, `usage=2`). Some explicitly flagged older products also accept a vendor collection. The driver sends and receives Feature report ID `0`, using 90-byte protocol messages. [App connection](https://github.com/OpenMouse-Project/openmouse/blob/82b58bdceb5584c88abc8b1326359b597adc6a53/src/device/controller.ts#L1826-L1844), [Razer interface predicate](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/razer/hid.ts#L97-L153), [transport](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/razer/hid.ts#L753-L778).

The upstream checklist explains that this configuration report can be absent from the descriptor: an empty `featureReports` list does not itself prevent the documented Viper V3 Pro exchange. Therefore the former local requirement for a declared 90-byte Consumer feature was unsuitable for this path. That observation must be distinguished from input-report restrictions and from OS failures opening a particular interface. [Report/interface explanation](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/docs/razer-testing.md#L49-L62).

## What the supported list establishes

These are upstream hardware claims, not hardware verification performed in this project:

| Model and endpoint | Evidence in the pinned source |
| --- | --- |
| Viper V2 Pro `00a5` cable / `00a6` receiver | Both explicitly hardware verified; direct WebHID driver. |
| Viper V3 Pro `00c0` cable / `00c1` receiver | Both explicitly hardware verified; direct WebHID driver. |
| Viper Mini `008a` | Hardware verified, dedicated driver. |
| Cobra `00a3` | Hardware verified, dedicated driver. |
| DeathAdder V3 `00b2` | Registry flag remains unverified; a hardware report establishes extended polling replies. |
| DeathAdder V2 `0084` | Registry remains unverified; a macOS report identifies an opening-permission issue. |
| DeathAdder V2 Pro `007c` / `007d` | Registry entries inherit unverified status. |

[Verified identifiers](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/docs/razer-testing.md#L14-L25), [DeathAdder entries](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/razer/devices.ts#L461-L512), [macOS observation](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/docs/razer-testing.md#L555-L565).

Only Viper Ultimate receiver `007b` remains `nativeOnly` in this pinned table. This records an upstream browser failure; its comment attributing the failure to protected collections is not independent proof of Chromium's policy. Viper V3 Pro `00c1` has no such flag. The upstream troubleshooting sequence distinguishes Synapse contention, the wrong receiver interface, macOS Input Monitoring permission, and unresolved platform failures. [Native-only entry](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/razer/devices.ts#L504-L512), [V3 troubleshooting](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/docs/razer-testing.md#L452-L474).

## Packet differences that matter for implementation

OpenMouse reads current DPI with `04/85`, seven argument bytes, and writes it with `04/05`, seven argument bytes. Its main status path does not require a DPI stage table. Viper V2/V3 Pro endpoints use transaction `1f`, GET/SET storage `1`; Mini/Cobra use transaction `ff`, GET storage `0`, SET storage `1`. The payload is storage, big-endian X, big-endian Y, then two zero bytes in SET. [Current-DPI driver](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/razer/hid.ts#L415-L428), [Mini facts](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/razer/viper-mini-hid.ts#L24-L39), [Cobra facts](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/razer/cobra-hid.ts#L25-L40).

OpenRazer independently confirms those command IDs, sizes and axes encoding. Its SET helper always uses storage `1`, while its modern GET branch uses storage `0`. OpenMouse's firmware 1.12 notes say either store returned the same DPI. Thus neither response storage equality nor a universal read-storage assumption is justified. [OpenRazer framing](https://github.com/openrazer/openrazer/blob/6820f9da169d354bc7e6e93a0aa8683a6bb75792/driver/razerchromacommon.c#L1211-L1240), [GET branch](https://github.com/openrazer/openrazer/blob/6820f9da169d354bc7e6e93a0aa8683a6bb75792/driver/razermouse_driver.c#L2684-L2722).

The V3 stage GET in OpenMouse is `04/86`, size `38`, selector `0`; its reply fixture begins with selector `0`. Our former mandatory table path sent selector `1` and required `1` in the reply. OpenMouse intentionally omits stage SET `04/06`, so its working DPI UI cannot establish that our stage-table write was hardware tested. Existing independent stage evidence must be assessed separately. [Stage GET and deliberate SET omission](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/razer/codec.ts#L94-L118), [stage reply fixture](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/razer/protocol.test.ts#L277-L308).

Viper V2 Pro receiver `00a6` is configured for extended polling in OpenMouse despite its 1 kHz ceiling. The checklist expressly says there is no physical polling measurement for it; the measured 499 Hz result belongs to V3 `00c1`. Do not change per-endpoint command selection solely because an upstream getter echoes a setter. [Polling limitation](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/docs/razer-testing.md#L198-L208).

## Implementation supplied by this check

`lib/protocols/razer-current-dpi.ts` independently encodes current-DPI GET and SET, validates 90-byte framing, checksum and transaction/command correlation, handles busy/unsupported states, and returns axes only for a successful GET. A SET acknowledgement never supplies inferred settings; callers must issue a separate GET. Unknown GET tail bytes remain available in the raw payload, while SET follows the source-defined zero tail.

The exported functions are `encodeRazerCurrentDpiRead(transaction, storage=1)`, `encodeRazerCurrentDpiWrite(transaction, {x,y}, storage=1)`, and `decodeRazerCurrentDpiReply(view, queryFrame, dpiMax)`. The decoder returns `{status, payload, x?, y?}`. Five focused tests pass, including independent byte fixtures, a non-echoing SET acknowledgement, a separate GET exposing an unapplied write, malformed/cross-command replies and DataView offsets. This is synthetic verification; device behavior remains to be checked on hardware.

Bridge is not the explanation for these verified browser paths. It registers Razer native classes, but its current adapter asks `node-hid` for a fixed 64-byte Feature report while the Razer decoder requires 90 bytes. The registration alone is insufficient evidence of functioning Razer support through that wrapper. [Bridge buffer](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/native-hid/src/hid-device-adapter.mjs#L117-L136).
