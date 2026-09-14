# HyperX Universal DPI and NGENUITY 3.0 boundary

## A separate command family in the 2.38 Helper

`NGenuity2.Devices.Universals.Commands.MouseDpiCMD.CreateBuffers` emits a 64-byte command. `RequestReports.MouseDPI` is `0x32`. The source byte offsets are:

| Offset | Meaning in the serialized outbound command |
| --- | --- |
| 0 | `0x32` |
| 1 | Set subcommand `1`, later ORed with the caller's device-routing code shifted left by 6 |
| 2..3 | Little-endian mask of affected preset profiles |
| 4 | Polling enum byte |
| 5 | Enabled DPI-stage mask, generated from sequential list positions |
| 6 | Current DPI index copied from the payload |
| 7 + 5i | Little-endian uint16 `(resolution / 50) - 1` |
| 9 + 5i | RGB triple for that DPI stage |

`UniversalCommon.ConvertToHigtLowByte` uses one-based preset positions to build the profile mask. `GetMouseDpiCMD.CreateBuffers` emits `32 02` before routing bits are applied. The current source search found no constructor call to that GET class. The inspected `ResponseReports` enum does not define a DPI response member. `UniversalCMDBase.SendCMDToDevice` consumes an ACK channel, which cannot establish configuration persistence.

Exact class ranges are retained in `HELPER_IK.il`: MouseDpiCMD 539275..539505, GetMouseDpiCMD 539986..540025, UniversalCommon 532408..532513, UniversalCMDBase 542512..543274. These are from Helper SHA-256 `2d6bc3c58a37afc0b0fb537dd3b8eb9cd7d493b5c850de36b56bd580fad711b8`.

The added candidate module inspects an existing outbound command and patches only the requested DPI word. Unknown header fields, other stages, colors, polling, routing and tail bytes remain unchanged. It exposes no transport or successful-write receipt. The accepted numeric range describes uint16 serialization capacity, not any model's allowed DPI range. Eight mask bits describe serializer capacity, not eight verified hardware stages. Every physical-use constraint remains unproven here.

## NGENUITY 3.0 messages

The saved 3.0 package contains the native communication-hub executable and a managed Common assembly. Common SHA-256 is `01c978e73a68354dfdc4db31c1d5cbb7273f10290714455731df3d0fb6607d5a`.

`CommunicationHub.DpiLevel` implements `Google.FlatBuffers.IFlatbufferObject` and has four fields: Enable, Index, one uint16 Resolution, and Color. `DPISettings` separately holds a uint32 Profile, PollingRate, a vector of DpiLevel records, and CurrentDpiIndex. `DPISettingsInformationResponse` has its own returned DpiIndex. This establishes distinct preset and stage concepts in the message schema; it does not establish a direct mapping to the first-generation wireless `53` reply or any physical model's HID packet.

`DeviceInformation` has separate primary/secondary firmware, bootloader firmware and product IDs, HID working state, product, category, wireless/dongle flags and feature fields. Their presence is evidence against broad VID-only admission. No concrete device's values or report descriptors were captured in this batch.

The new candidate code uses only the 2.38 Universal command serializer. No 3.0 FlatBuffers message is sent directly to HID. No dependency, transport, adapter or registry entry is added.
