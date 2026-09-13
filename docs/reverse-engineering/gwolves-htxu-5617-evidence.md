# G-Wolves HTXU 33e4:5617 receiver evidence

Checked 2026-09-08 against the current official configurator. This is a static source review: no vendor JavaScript was executed and no HID request was sent during this review. The receiver descriptor (Feature report 0, 64 bytes) was independently observed by the implementation task; the source findings below do not claim hardware validation of responses or writes.

## Pinned official sources

| Source | Bytes | SHA-256 |
| --- | ---: | --- |
| [Model catalog](https://www.mouse.fit/Config/env-models.json) | 64,849 | `b49278c4f1806ea79226188f1245a458daeac1ea86dc30a635f7d384ef8155d7` |
| [Application bundle](https://www.mouse.fit/static/js/index-BvT4fMO1.js) | 1,828,413 | `1af622fa1fb4d7efdbeb445c9f4dc247565fd8f4842c7b139679bf53065aa7f3` |
| [Settings UI bundle](https://www.mouse.fit/static/js/index-BM3jT5ry.js) | 220,115 | `bc0525c09f6fd756175cfb28693f807ea79fc00aba855c418969502b0190b7e4` |

All offsets below are **zero-based UTF-8 byte offsets** into these exact files, not character offsets. The files contain non-ASCII text, so those coordinate systems differ. Local inert inspection copies were `/tmp/gwolves-scope-env-models.json` and `/tmp/gwolves-scope-index-BvT4fMO1.js`; the URLs and hashes are the durable references.

## Exact model and protocol family

Catalog array entry 3 (entry 0 contains app metadata) identifies this receiver:

| Field | Value |
| --- | --- |
| ModelEN / ModelCN | HTXU |
| UIFolder | `GW_056` |
| XVI / IsNewProtocol | `1` / `1` |
| VIDWired / PIDWired | `33E4` / `5608` |
| VIDWireless / PIDWireless | `33E4` / `5617` |
| VIDWireless4K8K / PIDWireless4K8K | `33E4` / `5617` |
| _8KDongle / _8KDongleIDVD | `5617` / `3817` |
| WiredDeviceID | `2` |
| DPIMax / DPIMaxStageNum | `30000` / `7` |
| LOD | `0.7;1;2` |
| ButtonDebounceTimeMax / WheelDebounceTimeMax | `50` / `240` |
| SleepTimeEnable / SleepTimeGrade | `1` / empty |
| commonDelay | `20` ms |
| _8KDonglePollingRate | `125;250;500;1000;2000;4000;8000` |

Catalog byte offsets: `"GW_056"` at 4,237; the first `"5617"` at 4,517; `"JM_056_3950"` at 46,960. The first two anchors belong to the same HTXU entry. This entry has **no MID field**.

Catalog entry 25 is another HTXU implementation: `XVI=0`, `UIFolder=JM_056_3950`, wired PID `5618`, shared receiver PID `3854`, `MID=05`, maximum DPI `32000`. Entry 27 similarly associates `5619` / `3854` / `MID=07` with `JM_056_3955`.

At bundle byte 1,648,059, model selection uses:

```js
C==0?Fr=new Die:Fr=new cm
```

`C` is parsed from the catalog's `XVI`. Thus **5617 selects `cm`; 5618 selects `Die`**. The existing 5618 report-8 EEPROM implementation must not gain 5617 by adding its PID to that matcher. The two models' similar names and shared `IsNewProtocol=1` flag do not make their transports interchangeable.

## Feature transport and response alignment

| Method | Bundle byte offset | Source behavior |
| --- | ---: | --- |
| `findReadFileDeviceAndSetReportDevice` | 1,374,665 | Selects a device exposing a Feature report item with report count 64; separately records Input report 4 for callbacks. |
| `setReport` | 1,375,810 | Sends the supplied 64-byte array through `sendFeatureReport(0, t)`. Target byte 2, when equal to 2, is replaced by `wiredMouseDeviceID`; this model configures it as 2. |
| `getReport` | 1,376,068 | Calls `receiveFeatureReport(0)` and returns its bytes. |
| `getFirmwareVersion` | 1,377,296 | Detects whether the response retains a leading report-ID byte. |

Request arrays below are 64 bytes, zero-initialized. Array offsets refer to the supplied payload; the report ID is passed separately as 0. No checksum is added by `cm.setReport`.

The vendor supports two received-array alignments through `hidIndex`: 0 when a leading report byte is retained, 1 when it is absent. For alignment 0, observed source positions are status at 1, length at 4, command at 6, and data beginning at 7. Alignment 1 subtracts one from those positions. Firmware decoding tests command `0x81` at offset 6 or 5 and reads the following four bytes. This describes the vendor's source convention, not evidence that both lengths occur on every browser.

The application should normalize a supported alignment once, then enforce length, success status, target/page/command echoes where supported, and the expected response payload size. A stale or malformed packet must not be decoded just because one byte happens to equal a command.

## Receiver identity and mouse presence

`GetDevicePID` at byte 1,414,379 and `GetDeviceVID` at byte 1,415,019 use the **same request**, targeting the receiver and asking for attached device 2:

| Payload byte | Value |
| --- | --- |
| 2 | `01` — receiver target |
| 3 | `06` |
| 4 | `00` |
| 5 | `8b` |
| 6 | `02` — attached device selector |

For alignment 0, the returned VID is big-endian at bytes 9–10 and PID at bytes 11–12. For alignment 1, subtract one. Thus a conservative exact-model gate for 5617 is returned **VID `33e4`, PID `5608`**, matching this catalog entry's wired identity. This is an implementation inference from the catalog plus identity decoder. It is not a captured response from the user's mouse.

The official model-selection logic at byte 1,651,411 compares an attached PID against the catalog's wired PID, but also permits sentinel/ambiguous cases, including `0x8888`, zero, and cases equal to the receiver PID or VID. Those fallbacks should not authorize writes in an implementation that promises an exact known model. MID 05 must not be imposed on 5617: that belongs to the separate 3854 receiver family.

The vendor `GetDevicePID`/`GetDeviceVID` return expressions calculate `status == 0xa1` and then discard that boolean with a comma expression. Their retry helper also accepts status `0x02` in some paths. Reusing those weak checks would allow stale identity data to pass. Validate the complete identity response before using either field, and recheck it around a settings transaction.

`getBatPer` at byte 1,381,253 sends target 2, length 2, page 0, command `0x83` (payload bytes 2/3/4/5). It returns two data bytes plus a boolean that is true only when the response has success status `0xa1`, length 2 and command `0x83`; exceptions or a mismatched response produce `[0,0,false]`. The settings UI at byte 150,184 interprets these as charge state, battery percentage and validity, and aborts initialization when validity is false. A valid mouse-target response is useful evidence that the mouse is reachable. Neither this method nor the reviewed `cm` method list exposes a separately named `ReceiverStatus` query. Do not invent a dedicated online-state field, or use an arbitrary nonzero battery byte as proof of an attached model.

The corresponding mouse firmware request is target 2, length 16, page 0, command `0x81`. `getProfileID` at byte 1,382,367 is target 2, length 1, page 0, command `0x85`; the value is the first response data byte. These are settings-preserving SDK reads. However, the settings UI initializes its selected profile to string `"1"` at byte 150,184, offers profiles 1/2/3 at byte 65,310, and does not call `getProfileID`. Consequently the SDK's profile query has source evidence, but it must not be presented as a confirmed part of the current official UI initialization or as hardware-validated for 5617.

## DPI and polling operations in this family

All offsets in this table are request-payload offsets; `p` is the UI-selected settings index, initially `1`. It is not derived from the SDK profile query. Response offsets use alignment 0, subtracting one for alignment 1.

| Operation | Request | Response / source behavior | Bundle byte anchor |
| --- | --- | --- | ---: |
| Polling GET | `[2]=2, [3]=2, [4]=1, [5]=0x80, [6]=p` | Value at `[8]`; vendor additionally maps raw 16 to raw 1. | 1,383,285 |
| Polling SET | `[2]=2, [3]=2, [4]=1, [5]=0, [6]=p, [7]=rawRate` | Feature exchange followed by retry helper. | 1,382,902 |
| DPI table GET | `[2]=2, [3]=10, [4]=1, [5]=0x81, [6]=p, [7]=requestedCount` | Count `[8]`; stages begin `[9]`, each X BE16 then Y BE16, four bytes per stage. | 1,403,466 |
| DPI table SET | `[2]=2, [3]=30, [4]=1, [5]=1, [6]=p, [7]=count` | Stage bytes begin request `[8]`; preserve every untargeted X/Y pair. | 1,404,019 |
| Active stage GET | `[2]=2, [3]=2, [4]=1, [5]=0x82, [6]=p` | Stage at `[8]`; this method returns it directly. | 1,404,344 |
| Active stage SET | `[2]=2, [3]=2, [4]=1, [5]=2, [6]=p, [7]=stage` | Stage is passed directly. | 1,404,651 |

These table anchors point to the quoted method-name token; transport and identity anchors above point to the start of `J(this,...)`.

`setActiveDPIValue` at byte 1,405,221 reads the whole DPI table, copies `count * 4` bytes, changes the chosen pair at `8 + (stage - 1) * 4`, then sends a table SET with declared length **30**. This supplies direct evidence that active stages are one-based in this protocol. The fixed GET request's length 10 and that helper's requested count 6 must not be mistaken for a six-stage maximum: the model catalog explicitly permits seven, the settings UI requests seven at byte 129,444, and the decoder iterates the returned count. A bounded decoder should require 1–7 complete valid X/Y pairs and an active stage within that count.

The settings UI's `Re` mapping at byte 81,560 is 125 Hz → 8, 250 → 4, 500 → 2, 1000 → 1, **2000 → 32, 4000 → 64, 8000 → 128**. The initialization uses this function for its wired/wireless catalog polling choices at bytes 151,202 / 151,349. This differs from the report-8 EEPROM family's high-rate mapping.

Additional basic-setting source facts useful for keeping variants separate:

- LOD GET in the main bundle at byte 1,394,520 uses target 2, length 2, page 1, command `0x88`, profile in request byte 6; response value is at byte 8. LOD SET at byte 1,394,845 uses page 1/command `0x08`, encodes values below 1 as `(mm * 10) | 128`, and passes integer values directly. The settings UI decodes raw values at byte 154,321 as `raw < 128 ? raw : (raw - 128) / 10` and passes the selected millimeter value directly for `nXVI == 1` at byte 95,333. Thus catalog LOD 0.7 / 1 / 2 corresponds to raw `0x87` / `1` / `2` in this family.
- Debounce GET at main-bundle byte 1,386,204 is target 2, length **5**, page 0, command `0x88`, profile in byte 6. Its reply includes the profile and four setting bytes; treating it as another family's two-byte scalar loses settings.
- Sleep GET at main-bundle byte 1,391,215 is target 2, length 3, page 0, command `0x87`, profile in byte 6. For this new-protocol entry it reads the two bytes after the returned profile as a big-endian value. The time unit requires call-site validation before exposing a user-facing duration.

The following anchors were rechecked directly against the pinned UTF-8 buffers on 2026-09-09. Angle snapping uses `getAngleSnap` at byte **1,398,801** (page 1 / command `84`) and `setAngleSnap` at **1,399,138** (page 1 / command `04`). Motion Sync uses `getMotionSync` at **1,399,425** (page 1 / command `89`) and `setMotionSync` at **1,399,763** (page 1 / command `09`). These all use target 2, length 2, selected settings index at byte 6 and, for writes, the boolean byte at 7. For the new-protocol branch, each getter decodes response `[8 - hidIndex]`.

The settings UI calls the new-protocol angle-snapping setter near byte 95,665 and the Motion Sync setter near 96,392; their initialization calls are near 154,438 and 156,625. Rendering near 195,125 includes both controls when the parameter card is open. These call sites establish that the shared SDK methods are actually used by this UI. The subsequent [GW_056 control facts](../../research/protocol-extraction/gwolves/gw056-controls-source-facts.json) establish the four debounce timings, 30–600 second sleep range, remaining modes, lighting and finite button actions, including their exact source-slice hashes.

## Implementation boundary

Use exact `33e4:5608` wired and `33e4:5617` receiver Feature-0/64-byte candidates and a distinct protocol variant. Confirm response framing and, for the receiver, attached `33e4:5608` identity before enabling settings. Address settings index 1 without switching or claiming knowledge of the active profile. Preserve stage count, every X/Y stage, and untargeted controls during writes; verify the changed value through a fresh GET. Keep malformed replies, absent mouse replies, stale identity, unknown attached devices, and transport failures out of the writable path. The official source establishes the request layouts above; actual success still requires hardware readback validation.
