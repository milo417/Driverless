I have everything needed. Writing the report now.

# Task B — Deep trace of frozen Razer native sources (product 229 / Viper V4 Pro module)

**Status labels used throughout: source-only. No hardware was attached, no code was executed. Vendor files and prior notes were treated as evidence only.**

Abbreviations for paths:
- `NS` = `/Users/milo/Projects/Repos/Driverless/.mouselab-local/audit-snapshots-20260909/native-supplement/native`
- `B6259` = `NS/product-bundles/229/6259.141ba832625a163d2a51.beautified.js`
- `B9318` = `NS/product-bundles/229/9318.b9cd11bc9a92d890ce50.beautified.js`
- `MW229` = `NS/product-bundles/229/middleware.beautified.js`
- `MW190` = `NS/product-bundles/190/middleware.beautified.js`
- `CLS229` = `NS/reports/razer-protocol25-class-229.txt` (verbatim extract; its own line numbers)
- `CMN229` = `NS/reports/razer-device-common-commands-229.txt` (verbatim extract; its own line numbers)

---

## (i) Files actually read

Fully read:
- `NS/reports/README.md`, `NS/reports/razer-protocol25-core.md`, `NS/reports/razer-filter-driver-pid00be.md`, `NS/reports/razer-protocol25-framing-229.txt` (162 lines)
- `NS/reports/razer-protocol25-class-229.txt` (lines 1-901 = whole file as returned)
- `NS/reports/razer-device-common-commands-229.txt` lines 1-421 (of 782; the remainder was not read)
- `NS/product-bundles/229/manifest.json`
- `B9318` (113 lines, complete — this is the Orca 5 Plus calibration engine chunk)

Partially read (line ranges) in `B6259`: 10918-10937, 12850-12879, 13460-13560, 14540-14589, 15561-15577, 16740-17139, 26798-26813, 30100-30129, 31205-31222, 33420-33447, 38290-38319, 46352-46365, 47440-47489, 48170-48439, plus grep hits at 8324-8388, 15535, 15880-16078, 20096-20337, 20568, 20616, 23677-23711, 25411, 30081, 30448, 35351, 36841-36876, 38667-38689, 45726, 46988-47032.

Grep-only: `MW229` (lines 1015, 2317, 2329, 2338, 2561-2566, 2683, 2687), `MW190` (938, 2240, 2252, 2464-2477, 2591, 2595), `NS/product-bundles/229/onLoad.60662a764ea5eac5d330.beautified.js` (lines 12, 27), `NS/product-bundles/229/7795.*.beautified.js` (grep for transport identifiers: no hits).

Not read: prior-reports directory, official-source snapshot, listings/*, IL dumps, 190 chunk bundles (2520/2545/6120), inventory.json.

---

## (ii) Transport findings (rzDevice25) — source-only

All anchors in `B6259` class `ul extends o.A` (same text reproduced in `CLS229`).

| Fact | Anchor | Verbatim fragment |
|---|---|---|
| Class name / report length 91 / report ID default 0 | `B6259:15880` (constructor, long line); `CLS229:141` | `this.name = "rzDevice25", ... this.reportLength = 91, ... this.reportId = null !== (u2 = null == d2 ? void 0 : d2.reportId) && void 0 !== u2 ? u2 : 0` |
| HID mutex support gate (native only) | `CLS229:142-144` | `"darwin" === a.R0() ? this.supportHIDMutex = true : a.Zy(e3, "4.0.174") < 0 ? this.supportHIDMutex = false : this.supportHIDMutex = true` ; non-Electron: `this.supportHIDMutex = false` |
| XOR checksum bytes 2..87 | `CLS229:150-154`; `B6259` `_calculateChecksum` (immediately before line 15895) | `for (let n2 = 2; n2 < 88; n2++) t2 = e2[n2] ^ t2;` |
| Transaction ID wraps at 31 | `B6259:15895` `_getTransactionId` | `return 31 === this.transactionId && (this.transactionId = 0), this.transactionId++;` |
| 90-byte body layout | `CLS229:158-164` `_createDataSend` | `const o2 = new Uint8Array(90)... o2[0] = 0, o2[1] = i2, o2[2] = 0, o2[3] = 0, o2[4] = 0, o2[5] = e2[0], o2[6] = e2[1], o2[7] = e2[2]` ; payload copied to `o2[e3 + 8]` bounded by `o2[5]`; `o2[88] = r2` (checksum); byte 89 untouched (0) |
| Payload-length override | `CLS229:160` | `void 0 !== n2 && "" !== n2 && -1 !== n2 && !isNaN(n2) && n2 > 0 && (o2[5] = n2)` |
| Electron OUT | `B6259:15997` `sendCommand` | `action: this.supportHIDMutex ? "hid.sendFeatureReportMutex" : "hid.sendFeatureReport", payload: { productId, vendorId, deviceContainerId, claimInterface, dataSend, reportId, reportLength, protocol: "25", sleepTime... }` |
| OUT success test | `B6259:16002` | `r2 === this.reportLength` (native returns 91 on success) |
| Electron IN | `B6259:15936` `_getUSBTransferInResult` | `action: "hid.getFeatureReport", payload: { ... claimInterface, protocol: "25", reportId, reportLength }`; missing reply is replaced by `new Array(90).fill(0)` (`CLS229:198`) |
| WebUSB OUT fallback | `B6259:16028` | `controlTransferOut({ requestType: "class", recipient: "interface", request: 9, value: 768, index: this.claimInterface }, d2)` |
| WebUSB IN fallback | `B6259:15939` | `controlTransferIn({ requestType: "class", recipient: "interface", request: 1, value: 768, index: this.claimInterface }, 90)` |
| Reply match rules | `CLS229:207-218` | `c2[1] !== t2[1]` (transaction), `c2[6] !== t2[6]` (class), `c2[7] !== t2[7]` (command) each set `resendOutCommand = true` |
| Status codes | `CLS229:219-240` | `case 0` NEW_COMMAND (resend), `case 1` BUSY (retry), `case 2` SUCCESS, `case 3` FAILED (resend), `case 4` TIMEOUT (resend; exception `e2 === al.A && this.ignoreSetDeviceModeTimeoutError` = setDeviceMode workaround), `case 5` COMMAND_NOT_SUPPORTED (no resend) |
| Data slices | `CLS229:207` | `n2.dataHeader = c2.slice(0, 8), n2.rawData = [...c2.slice(8)], n2.data = [...c2.slice(8, 8 + c2[5])]` |
| connectDevice (Electron) | `CLS229:172-175` | `const t3 = [a.Yh() ? this.claimInterface : this.reportId, ...r2]` sent as `queryData` to `rl.A.connectHidDevice({... claimInterface ...})` where `r2 = _createDataSend(al.K_ = [2,0,129] Get Firmware Version)` (header from `CMN229:14`) |
| connectDevice (WebUSB) | `CLS229:180` | `this.device.open(), yield this.device.selectConfiguration(1), yield this.device.claimInterface(this.claimInterface)` |
| Interface number 229 | `MW229:2563` | `claimInterface: 3, latestFirmwareInfo: { version: "1.2.1.0", ...` |
| Interface number 190 | `MW190:2464` | `claimInterface: 0, latestFirmwareInfo: { version: "1.20.0.0", versionDongle: "1.20.0.0", versionDevice: "1.20.0.0"` |
| How interface reaches rzDevice25 | `B6259:46988`, `47005-47032` | `new e2(t2, u.DeviceInfo.claimInterface, ...)`; fallback `l3 = ... u.DeviceInfo.claimInterface ... ?? 2` at 47013 |
| Physical VID | `MW229:2563`, `MW229:2566` | `vendorId: 5426` (= 0x1532) |

Second framing variant observed but not attributed: `B6259:20167` `return 31 === this.transactionId && (this.transactionId = 0), 128 | this.transactionId++;` (transaction ID with bit 7 set) and a batch path `"hid.sendFeatureReportInBatch"` at `B6259:20096`. Which device class uses these (dongle-secondary / Chroma frame) is UNSUPPORTED here.

**Native-only vs plausibly plain feature report (source-only):**
- Native-only: `hid.acquireMutex` / `hid.releaseMutex` (`CLS229:116,122`), `hid.sendFeatureReportInBatch` (`B6259:20096`), `connectHidDevice` with `queryData` (`CLS229:174`), `deviceContainerId`-keyed addressing, `apiElectron.engineVersion` gating (`CLS229:142`), the Windows filter driver (`RzDev_00be.sys`) dependency named in the manifest.
- The actual wire content is a 90-byte feature-report body with report ID `0` by default on interface index 3 (for 229) — the same body the WebUSB fallback sends as a class SET_REPORT (request 9, wValue 0x0300 = feature report ID 0). Whether a browser WebHID client can reach that collection depends on OS enumeration and browser policy; **this study does not infer browser descriptor/report access** (UNSUPPORTED from these sources).

---

## (iii) Smart Tracking / proximity SET chain (product 229) — source-only

### Constants
- Sensor/class IDs: `B6259:10923` module 24671: `const o = 0` (`SURFACE_CALIBRATION_CLASS_ID`), `s = 1` (`SURFACE_CALIBRATION_NEW_CLASS_ID`), `f = { N_A: 0, Lift_Detection_Sensor: 1, ..., Avago_Proximity_sensor: 4, Philips_Proximity_sensor: 5 }`.
- Lift mode enum: `B6259:10931` `D = { Universal_Lift_Cut_off: 1, Universal_Lift_Hysteresis: 2, Preset_Calibration_Lift_Cut_off: 3, Preset_Calibration_Hysteresis: 4, Manual_Calibration_Lift_Cut_off: 5, Manual_Calibration_Hysteresis: 6 }`.
- Calibration control type: `B6259:10925` `y = { Preset: 1, Manual: 0, SmartTracking: 3, Mini_Calibration: 4 }`; events `B6259:10929` `m = { Start: 0, End: 1, Halt: 2, Reset: 3, Normal_Speed: 4, Too_Fast: 5, Cancelled: 6 }`.
- Middleware copy of IDs: `MW229:2317` `S = { proximityClassId: 0, pixartSensorId: 4 }`.
- Class-11 headers (`B6259:15535`, single long line; identifier => header):
  `ii=[2,11,128]` list, `ri=[8,11,129]`/`ai=[8,11,1]` calibration, `ci=[8,11,130]`/`di=[8,11,2]` threshold, `vi=[3,11,131]`/`fi=[3,11,3]` state, `mi=[6,11,132]`/`_i=[6,11,4]` hardware, `Ii=[10,11,133]`/`Si=[10,11,5]` configuration, `Di=[7,11,134]` manual calibration (GET only), `Ci=[3,11,135]`/`Mi=[3,11,7]` accuracy, `Ri=[50,11,136]`/`wi=[50,11,8]` calibration data, `Pi=[4,11,137]`/`Ui=[4,11,9]` control, `Ki=[3,11,138]`/`xi=[3,11,10]` lifted indicator, **`Fi = (new Uint8Array([4, 11, 139]), new Uint8Array([4, 11, 11]))`** lift setting, `zi = (new Uint8Array([18, 11, 140]), new Uint8Array([18, 11, 12]))` lift-to-track, `$i = (new Uint8Array([18, 11, 141]), new Uint8Array([18, 11, 13]))` track-to-lift, then acceleration `[2,11,144]/[2,11,16]`, `[2,11,145]/[2,11,17]`, `[3,11,146]/[3,11,18]`, `[37,11,147]/[37,11,19]`, angle tune `[3,11,148]/[3,11,20]`.
  Note the comma expressions: the literal `[4,11,139]` is emitted but discarded; `Fi` binds only to `[4,11,11]`. The description strings are `ji = "Set Proximity Sensor Lift Setting"`, `Wi = "Set Proximity Sensor Lift To Track Calibration Data"`, `Yi = "Set Proximity Sensor Track To Lift Calibration Data"` — no "Get ..." string exists for these three.

### UI state -> action -> engine -> rzDevice25
1. Store defaults (product-specific): `MW229:2566` `C = { version: 1, vendorId: 5426, productId: 229, category: "MOUSE", reportIDs: { 4: "razerKeyReportID", 5: "hardwareEventReportID" }, calibration: { smartTracking: { isAsymmetric: false, trackingDistance: 2, liftOffDistance: 13, landingDistance: 12 }, profiles: [{ type: "default" }], selectedProfile: {} }, ...`. Engine selection: `MW229:2687` `A.A.useFeature("calibrationInterfaces", "orca5PlusCalibrationEngine")`.
2. Action dispatch (middleware event handler): `B6259:30448` `e2.data.type === i.tVX ? D.setPresetTrackingValues(n2.presetTracking) : e2.data.type === i.Td1 ? D.setSmartTrackingValues(n2.smartTracking) : e2.data.type === i.ncf ? D.setSmartCalibrationDataFromUIToLocalStorage(n2)`. The action-type constants `i.Td1` / `i.ncf` / `i.tVX` are minified; their readable names were not resolved (UNSUPPORTED).
3. `setSmartTrackingValues` = `Qe` in module 19373: `B6259:48344-48381`. For Orca 5 / Orca 5 Plus: `B6259:48378-48379` `if (!we.A.getFeatureParam("calibrationInterfaces", "orca5CalibrationEngine") && !we.A.getFeatureParam("calibrationInterfaces", "orca5PlusCalibrationEngine")) throw Error("setSmartTrackingValues fail!"); Be.apply(e2);` (the smartPixart branch at 48345-48376 with `fe/ge/ye` maps and `Be.apply(s.S5E.SmartTracking, n2)` is NOT the 229 path).
4. Engine instantiation: `B6259:48261-48264` `e2 = yield (yield n.e(9318).then(n.bind(n, 69318))).default; ... Be = new e2(c.jf.rzDevice), Be.on && Be.on("calibration_events", He)`.
5. Engine (`B9318`, class `h`): `B9318:67-79` `this.calibrationData = t3; let i2 = t3.isAsymmetric ? "PresetTrackingEngine" : "SmartTrackingEngine"`; `this.pixartSensorId = a.CALIBRATION_SENSOR_ID.Avago_Proximity_sensor, this.proximityClassId = a.SURFACE_CALIBRATION_CLASS_ID` (= 4 and 0).

### SET operations actually issued (values are bytes of the 90-byte body from offset 8; header triple = [maxLen, class, id])

**A. Smart tracking (isAsymmetric = false)** — `B9318:81-89` `smartTracking()`:
1. `setProximitySensorState(0, 4, true)` -> header `fi=[3,11,3]`, payload `[classId=0, sensorId=4, state=1]` (`B6259:16817-16826`: `a2[0] = t3, a2[1] = n3, a2[2] = o2`). Body: byte5=3, byte6=11, byte7=3, byte8=0, byte9=4, byte10=1 (JS `true` coerced into Uint8Array = 1).
2. On SUCCESS: `let t3 = this.calibrationData.trackingDistance - 1` then `setProximitySensorLiftSetting(0, 4, Universal_Lift_Cut_off=1, t3)` -> header `Fi=[4,11,11]`, payload `[0, 4, 1, trackingDistance-1]` (`B6259:16974-16985`: `l2[0] = t3, l2[1] = n3, l2[2] = o3, l2[3] = s2`). With default trackingDistance 2 -> byte11 = 1. Response decode (of the SET echo): `jsonData = { classId: data[0], sensorId: data[1], liftMode: data[2], liftHeight: data[3] }` (`B6259:16982`).
   Failure path only emits `calibration-notification` (`B9318:86`).

**B. Asymmetric / "PresetTrackingEngine" (isAsymmetric = true)** — `B9318:90-105` `presetTracking()`:
1. `setProximitySensorState(0, 4, true)` -> `[3,11,3]` payload `[0,4,1]`.
2. `setProximitySensorLiftSetting(0, 4, Preset_Calibration_Hysteresis=4, 0)` -> `[4,11,11]` payload `[0,4,4,0]` (`B9318:95`).
3. If both `landingDistance` and `liftOffDistance` truthy: `i4 = liftOffDistance - 1, e2 = landingDistance - 1`; `setProximitySensorConfiguration(0, 4, new Uint8Array([i4, e2]))` -> header `Si=[10,11,5]`, payload `[0, 4, liftOff-1, landing-1, 0,0,0,0,0,0]` (`B6259:16861-16872`: `a2[0] = t3, a2[1] = n3; for (...) a2[e4 + 2] = o2[e4]`; buffer size `Si[0]`=10, so byte5 = 10 and the remaining six calibration bytes are zero). Defaults 13/12 -> bytes 12 and 11.
   Response decode `Er` (`B6259:15567-15568`): `{ classId: data[0], sensorId: data[1], parm0: data[2], parm1: data[3], ..., parm8: data[10] }`.

Not used by the 229 Orca 5 Plus engine (present in rzDevice25 only): `setProximitySensorLiftToTrackCalibrationData` `[18,11,12]` and `setProximitySensorTrackToLiftCalibrationData` `[18,11,13]` (`B6259:16987-17016`), `setProximitySensorControl` `[4,11,9]` payload `[classId, sensorId, type, stage]` (`B6259:16941-16950`). The `Ee`/`Ie`/`he` byte tables at `B6259:48182` and the `Oe`/`Ae`/`Te`/`De` builders feed the *smartPixart/Philips* engines' `Be.apply(s.S5E.Preset|Manual, ...)` paths (`B6259:48382-48400`), not the 9318 engine, whose `apply` ignores `trackToLiftData` (it only reads `isAsymmetric`, `trackingDistance`, `liftOffDistance`, `landingDistance`).

Separate direct path (not Orca engine): `B6259:36873-36874` `setProximitySensorState(l.pX.proximityClassId, l.pX.pixartSensorId, true)` then `setProximitySensorConfiguration(..., i2)` with `manualCalibrationData` — a task-runner for manual calibration data; gating not traced.

---

## (iv) GET / readback determination table — source-only

Key evidence: a search for any call site `\.getProximitySensor\w+\(` across **all** beautified bundles (229 and 190) returned **no matches**; only the method definitions at `B6259:16748-17116` exist. No middleware hydration, saga, reducer, or `onLoad` code invokes a class-11 GET.

| Value | Source of truth in product 229 | Command or store | Anchor | Status |
|---|---|---|---|---|
| Lift mode (smart vs asymmetric) | (c) UI/local store field `calibration.smartTracking.isAsymmetric` | localStorage under `DEVICE_LOCALSTORAGE_KEY`; hydrated via `case "calibration"` -> `ON_CALIBRATION_CONFIG_CHANGE` `MW_ACTION_FROM_LOCALSTORAGE`; persisted by `setSmartCalibrationDataFromUIToLocalStorage` (`it`) | `MW229:2566`; `B6259:31215-31219`; `B6259:48405-48414`; `B6259:33437` | No device readback. GET header literal `[4,11,139]` exists only as a discarded expression, no binding, no descriptor string, no method (`B6259:15535`). UNSUPPORTED as a GET. |
| Tracking distance (smart mode) | (c) store default 2; reset-event path forces 3 | `getDeviceDefaultLocalData().calibration.smartTracking.trackingDistance = 3` on device `RESET` calibration event | `MW229:2566` (`trackingDistance: 2`); `B6259:48291-48293` `e4.smartTracking.trackingDistance = 3, it(e4), ... Re.Q({ type: s.I4U, payload: {...e4.smartTracking} })` | No device readback. Written as `trackingDistance-1` via `[4,11,11]`. |
| Lift-off height (asymmetric) | (c) store default 13 | `calibration.smartTracking.liftOffDistance` | `MW229:2566`; `B9318:97` | No device readback. `[10,11,133]` GET exists in rzDevice25 (`getProximitySensorConfiguration`, decode `Er` parm0..parm8, `B6259:16850-16859`, `15567`) but has **no caller** in any bundle. Whether device `parm0/parm1` equal liftOff-1/landing-1 is UNSUPPORTED. |
| Landing height (asymmetric) | (c) store default 12 | same as above | same | same |
| Hysteresis preset selection | (c) implied by `isAsymmetric` only; engine writes constant liftMode 4 / liftHeight 0 | `B9318:95` | — | No readback; no independent store key. |
| Proximity sensor enabled | (a) GET exists: `getProximitySensorState` `[3,11,131]` payload `[classId, sensorId]`, decode `_r` -> `{classId, sensorId, state: data[2]}` | `B6259:16806-16815`, `15563-15564` | — | GET implemented in library but **never called** in 229/190 bundles; UI does not populate from it. |
| Calibration type / stage | (b) different thing: `getProximitySensorControl` `[4,11,137]` decode `Ar` -> `{classId, sensorId, type: data[2], stage: data[3]}` | `B6259:16930-16939`, `15573-15574` | — | GET exists, no caller. This is calibration control type/stage, not lift mode/height. |
| Lifted status | (b) different thing: `getProximitySensorLiftedIndicator` `[3,11,138]` decode `Tr` -> `{..., lifted: data[2]}`; also asynchronous hardware event `LIFTED_EVENT: 5` / `DOWNED_EVENT: 6` on report ID 5 | `B6259:16952-16961`, `15575-15576`; `B6259:20616` enum; `MW229:2566` `reportIDs: { 5: "hardwareEventReportID" }` | — | GET has no caller. Not a lift-height readback. |
| Calibration reset notification | (b) device -> host event, not a GET: `CALIBRATION_CHANGE_EVENT: 10` with value `Reset` re-emits `calibration-notification`, which triggers the trackingDistance=3 default rewrite | `B6259:20568` `n2.data.eventId === i.Ym.CALIBRATION_CHANGE_EVENT ? this.emit("hardwareevent_calibration_change_event", n2)`; `B9318:106-108`; `B6259:48285-48294`; `B6259:26804-26810` (BLE variant) | — | Event path only. |
| Manual calibration status | (b) `getProximitySensorManualCalibration` `[7,11,134]` -> `{manualStatus, filterMode, maxShutterHi/Lo, minSqual}` | `B6259:16874-16883` | — | GET-only command, no caller. |

Conclusion (source-only): for the four Smart Tracking values, product 229 populates the UI exclusively from the persisted/default local store (defaults 2/13/12; 3 after a device reset event). The bundle contains library GETs for sensor state `[3,11,131]`, configuration `[10,11,133]`, control `[4,11,137]`, lifted `[3,11,138]`, but **no code path calls any of them**, and there is **no getter at all** for the lift setting written by `[4,11,11]` (only the dead literal `[4,11,139]`). Do not invent a GET.

---

## (v) Implementation packet — Profile polling period (GET + SET both genuine and both called)

Chosen because both directions are implemented **and** invoked by product-229 code paths (`B6259:47467` read, `47475` write, `12861-12867` profile apply). Indicator LED (`[1,7,144]`/`[1,7,16]`, and the multi-LED `[3,7,149]`/`[3,7,21]`) also has both directions (`B6259:14544-14565`, headers `CMN229`-equivalent at `B6259:14582`), but its GET is gated to run only on the **dongle** device (`B6259:30115` `if (t3.productId !== d.DeviceInfo.dongleId) return;`) so its wired/device-side decode is less complete; it is the runner-up.

**Headers** (`CMN229:14`, module 14397): GET `R = [2, 0, 142]` desc `wg = "Get Device Profile Polling Period"`; SET `w = [2, 0, 14]` desc `cY = "Set Device Profile Polling Period"`.

**Request body (90 bytes, from `_createDataSend`)**: byte0 = 0; byte1 = txn (0..31); bytes2-4 = 0; byte5 = 2; byte6 = 0; byte7 = 142 (GET) or 14 (SET); byte8 = profileId; byte9 = polling enum (SET) or 0 (GET); bytes10-87 = 0; byte88 = XOR(bytes 2..87); byte89 = 0.

**GET** (`z`, `B6259:13487-13491`): `const n2 = new Uint8Array(i.kI[0]); n2[0] = t2; const o2 = yield e2.sendCommand(i.kI, i.wg, n2); return j(o2), o2;` -> payload `[profileId, 0]`.

**SET** (`W`, `B6259:13492-13523`): maps Hz -> enum via `r.xN` (`CMN229:18`): `{ RATE_1000Hz: 1, RATE_500Hz: 2, RATE_333Hz: 3, RATE_250Hz: 4, RATE_200Hz: 5, RATE_125Hz: 8, RATE_100Hz: 10 }`; any other Hz value throws `ERROR_INVALID_INPUT_VALUE` (`B6259:13518-13519`); then `a2[0] = t2, a2[1] = s2`.

**Response decode** (`j`, `B6259:13461-13486`): `switch (e2.data[1])` enum -> Hz (unknown/10 -> 100); `e2.jsonData = { profileId: e2.data[0], pollingRate: t2 }`. Same decoder applied to GET and SET echoes. Reply must satisfy status byte0 == 2 and matching txn/class/id (section ii).

**Product 229 gating** (source-only):
- Read selector `Ne` (`B6259:47462-47471`): `(0, m.g2)() ? getUSBHighSpeedPollingRate(e2) : i2 && i2.yes.pollingRate ? getProfilePollingRate(e2) : getPollingRate()` with `{ isObm: i2 } = (0, v.i)()`; write selector `be` (`B6259:47472-47475`) mirrors it. Default `profileId` argument = 1.
- `m.g2` = `Ze` (`B6259:46358-46364`): returns true when `highSpeedPollingRate.yes.isHyperpollingDevice` and (`(0, F.xP)()` OR `rzDevice.productId === DeviceInfo.productId`), or when connected via the dongle (`productId === DeviceInfo.dongleId`) with `isHyperpollingWireless` and not `duallinkConnected`, or dongle + duallink + hyperPollingMaster. Product 229 declares `useFeature("highSpeedPollingRate", "yes", { isHyperpollingDevice: true, isHyperpollingWireless: true })` (`MW229:2687`) and `useFeature("isObm", "yes")`; `isObm.yes` defaults are `{ macros: true, brightness: true, dpi: true }` (`MW229:2338`) — `pollingRate` is not in that default object, so **on product 229 the selector takes the high-speed branch** `[2,0,192]`/`[2,0,64]` (enum `r.Mt = { RATE_8000Hz: 1, RATE_4000Hz: 2, RATE_2000Hz: 4, RATE_1000Hz: 8, RATE_500Hz: 16, RATE_250Hz: 32, RATE_125Hz: 64 }`, `CMN229:26`; decode `$` `B6259:13524-13551`; GET `Y` 13552-13556; SET `J` 13557+). The `[2,0,142]/[2,0,14]` pair is reached by 229 only via the profile-apply path `addProfilePollingRate` (`B6259:12861-12867`) which is itself gated by `this.options.pollingRate`; that option's value for 229 was not located (UNSUPPORTED). Implementers should treat **high-speed profile polling `[2,0,192]`/`[2,0,64]`** as the operative pair for 229 and `[2,0,142]`/`[2,0,14]` as the fallback pair for non-hyperpolling OBM devices; both share the identical 2-byte layout `[profileId, enum]` and identical decode shape.
- UI choices for 229: `MW229:2563` `O = [{ content: "125" }, { content: "500" }, { content: "1000" }, { content: "2000" }, ...` (8000 per README; list truncated in the grep window). Store defaults `pollingRate: 1e3, pollingRateWireless: 1e3, inGamePollingRate: { state: 0, wired: 1e3, wireless: 1e3 }` (`MW229:2563`).
- Connection-type gating: wireless vs wired is distinguished by `rzDevice.device.productId !== DeviceInfo.productId` (dongle id 230) at `B6259:31208` and `Ze`. Firmware gate: none found for polling; `latestFirmwareInfo.version "1.2.1.0"` (`MW229:2563`) is an update-prompt value, not a command gate.
- Preservation: the SET writes both bytes fully; no read-modify-write of other fields is required. A profileId must be supplied (single OBM slot per README; `y = [0]`/`g = [0, 128, 129, 130]` at `MW229:2566` are translation/profile id lists — semantics UNSUPPORTED).

Missing element preventing "fully reconstructable" for the low-speed pair specifically: the runtime value of `this.options.pollingRate` for 229. The high-speed pair is fully reconstructable from the above.

---

## (vi) Identity / gating facts (source-only)

- Synapse app IDs (NOT USB PIDs): `MW229:2563` `f = { productId: 229, dongleId: 230, vendorId: 5426, deviceName: "Razer Viper V4 Pro", ... minDPI: 100, maxDPI: 5e4, dpiStep: 50 ... claimInterface: 3 }`; `MW190:2464` `A = { productId: 190, dongleId: 191, vendorId: 5426, deviceName: "Razer DeathAdder V4 Pro" ... claimInterface: 0 }`. `MW229:2683` memory cache `compactDeviceData: { productId: 229, dongleId: 230, ... hasBattery: true }`.
- Manifest: `NS/product-bundles/229/manifest.json:15` `"deviceName": "Razer Viper V4 Pro"`; `:17-20` translation keys `229_0`, `229_128`, `229_129`, `229_130` (also `onLoad.60662a...:12`); `:60-76` `resourceName: "NormalDriver_PID00beDrv"`, url `.../devices/190/1.0.0.0/PID00beDrv_v24.0.0.50_Beta_r20231106.exe`, `size: 1114424`, sha256 `385FE8F9...4AA1D2`, `runOnInstall: "/S /LAUNCH"`.
- Physical USB IDs appear only in the filter INFs, not in the JS: `NS/reports/razer-filter-driver-pid00be.md:15-21` `HID\VID_1532&PID_00BE/00BF&MI_00` (mouse upper filter), `MI_02` keyboard, `USB\...&MI_01` raw HID lower filter, `MI_00` MPos, `RZVIRTUAL\...&Col03` virtual consumer control; INF strings say "Razer DeathAdder V4 Pro" while the 229 manifest (Viper) links it — vendor inconsistency retained, not resolved.
- Runtime identification in JS is by `vendorId: 5426` + Synapse `productId`/`dongleId` + `deviceContainerId` + `claimInterface` (`B6259:26031`, `26095` `We({ vendorId: 5426, category: me(), productId: c2.productId, deviceContainerId: U }, f.DeviceInfo.claimInterface)`). Input report IDs declared: `reportIDs: { 4: "razerKeyReportID", 5: "hardwareEventReportID" }` (`MW229:2566`).
- Feature flags for 229 (`MW229:2687`): `calibrationInterfaces=orca5PlusCalibrationEngine`, `rzDeviceType=rzDevice25 { isDualLinkDevice: false, setDeviceMode: { ignoreCheckMode: true } }`, `highSpeedPollingRate=yes { isHyperpollingDevice: true, isHyperpollingWireless: true }`, `isObm=yes`, `inputMonitoring=yes`, `useGetDockEditionAPI=yes`, `supportIndicatorLed=config { disableInDuallinkSlave: false }`, `supportDpiMatcher=config`, `isBattery=yes`. Product 190 uses the same engine flag (`MW190:2595`).
- Rotation/angle-tune firmware gate exists: `B6259:38667` compares `runtimeData.firmwareInfo.currentFWVersion` with `config.fwVersionForRotation` before choosing `setProximitySensorAngleTune(1, ...)` vs legacy.

---

## (vii) Explicit unknowns and what would settle each

1. **Whether the device stores/returns lift mode & height** — no getter exists; `[4,11,139]` is a dead literal. Settling evidence: a USB capture or a newer Synapse bundle containing a bound `[4,11,139]` header with a "Get Proximity Sensor Lift Setting" string, or firmware documentation. (Source-only: UNSUPPORTED.)
2. **Whether `[10,11,133]` parm0/parm1 reflect the last `[10,11,5]` write** (liftOff-1 / landing-1) — GET exists but no caller; semantics of the 9 returned bytes are unlabelled (`parm0..parm8`). Settling evidence: capture after a known SET, or an engine that reads it back.
3. **Readable names of action types `i.Td1`, `i.ncf`, `i.tVX`** (UI -> middleware) — minified; would need the source map or the UI (non-middleware) bundle.
4. **Value of `options.pollingRate` for 229's profile-apply path** — needed to confirm whether `[2,0,14]` is ever sent for 229; settle by locating the `options` object passed to the profile writer (module around `B6259:12861`) or the 7795 chunk.
5. **What class uses the `128 | txn` framing (`B6259:20167`) and the batch path** — not traced; read `B6259:20090-20340`.
6. **Browser reachability of interface 3 / report ID 0 feature reports** — deliberately not inferred; only an OS-level HID enumeration on real hardware would settle it, which is out of scope for this source-only study.
7. **Meaning of `g = [0, 128, 129, 130]` / `y = [0]` lists** (`MW229:2566`) — likely profile/edition ids for translation keys `229_0..229_130`; UNSUPPORTED.
8. **Indicator LED byte semantics** (`[1,7,144]`/`[1,7,16]` decode `F`: `value: 127 & data[0], enabled: (128 & data[0]) >> 7` at `B6259:14542-14551`; multi-LED `[3,7,149]`/`[3,7,21]` list of `ledStatus` at `14552-14565` with defaults `[{ledStatus: Battery_Level, index: 1}, {ledStatus: Polling_Rate, index: 2}]` `MW229:2561-2563`) — decode is known; the enum values behind `A.Battery_Level` / `A.Polling_Rate` were not resolved.

No files were written; no code was executed; no hardware or network was accessed.
