# Fable 5.1 driver-research return: CompX (KO-ONE / LAMZU / WLMOUSE / GW), EEPROM16 (ATK / VGN)

All findings below come from static reads of the frozen snapshot only. No code, HID, firmware or network was executed. Byte anchors from earlier reviews are quoted where they exist; new facts use verbatim unique-symbol anchors inside SHA-pinned files (the tool cannot compute byte offsets without execution).

## 0. READY tasks (best first, per group)

| # | Group | Task | Status |
|---|---|---|---|
| T1 | Shared API + CompX (LAMZU/WLMOUSE/KO-ONE wired) | `rippleControl` semantic API + page-1 `8a/0a` GET/SET | READY |
| T2 | EEPROM16 VGN | ripple (addr 177) + debounce options (addr 169) | READY |
| T3 | CompX (LAMZU/WLMOUSE/KO-ONE wired) | DPI stage colors via existing `dpiColors`/`setDpiColor`, page-2 `81/01` length 19 | READY |
| T4 | KO-ONE wired | competitive mode via existing `settingGroups` id `competitiveMode`, page-1 `93/13` | READY |
| T5 | KO-ONE wired | wheel scroll (roller/window) `settingGroups` id `wheelScroll`, page-0 `99/19` length 4 | READY |
| T6 | CompX LAMZU/WLMOUSE | independent DPI axes (`dpiAxes` group + `dpiTable`), page-1 `8d/0d` | READY |
| T7 | CompX LAMZU/WLMOUSE | hyper mode + tracking mode coupled group, page-1 `8b/0b` and `93/13` | READY (second tier, coupled write) |
| T8+ | see section 3 | lighting (WLMOUSE receivers), button actions (LAMZU/WLMOUSE), GW 5618 Output8 extras, ATK ripple, KO-ONE DPIXY/hyper/lighting, VGN angle tune | NOT READY, precise next research given |

---

## 1. Feature matrix

Legend: IMPL = implemented in current snapshot; SRC = fresh official source establishes wire details but not implemented; HIST = historical/live evidence in `research/artifacts`; ABS = absent in official UI/catalog; UNK = source exists but gate/semantics not established.

### 1.1 KO-ONE `373e:006a` wired / `006b` receiver (driver `koone`, `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/koone-session.ts`)
Gate for every write: firmware payload `01 07 01 0e 00 6a`, profile 1, target 2; advanced settings wired only.

| Control | Status | Notes |
|---|---|---|
| DPI table / stage edit / active stage / polling | IMPL (wired+receiver), HIST | `koone-wired-*-verified-20260908.json` |
| LOD, debounce 0..8, motion sync, angle snap, angle tune, sleep | IMPL wired, HIST | |
| Basic button mapping 1..5 (type 1) | IMPL wired, HIST | |
| Ripple control (p1 `8a`/`0a`) | SRC, UI unconditional | T1 |
| Competitive mode / FixedFPS (p1 `93`/`13`) | SRC, UI unconditional | T4 |
| Wheel scroll roller+window (p0 `99`/`19`, len 4) | SRC, UI unconditional | T5 |
| DPI stage colors (p2 `81`/`01`, len 19) | SRC, UI unconditional | T3 |
| DPI XY on/off (p1 `8d`/`0d`) | SRC, UI gated by `cardData.DPIXYEnable` | gate value not in snapshot (no koone env-models JSON) |
| Hyper mode (p1 `8b`/`0b`) | SRC, gated by `HyperModeEnable` | gate not in snapshot |
| Speed enable (p0 `9a`/`1a` len 3; `95` len 8 micro-switch) | SRC, semantics UNK | UI "SpeedOpen/SpeedClose" per left/right |
| Lighting (p2 `80/00`, `82/02`) | UNK | `LightEnablePID` for KO-ONE not pinned |
| Macros (p4 `81`,`83`) | SRC read layout only (koone-driver-lessons) | writes ABS |
| Receiver advanced settings | ABS in runtime | |

### 1.2 LAMZU classic (29 PIDs, `compx-page-config`, dialect `lamzu`, `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/compx-session.ts`)

| Control | Status |
|---|---|
| DPI table/stage/active, polling, LOD (sensor-gated), debounce 0..15, motion sync, angle snap, angle tune, sleep | IMPL |
| Ripple control | SRC (T1) |
| DPI stage colors, 6 triples | SRC (T3) |
| DPI XY on/off (`DPIXYEnable`="1" for all admitted rows) | SRC (T6) |
| Hyper mode + tracking mode (`HyperModeEnable`="1") | SRC (T7) |
| Button actions page 3 | SRC, action enum not yet transcribed (section 3.2) |
| Lighting | ABS (`LightEnablePID` "" for every LAMZU row) |
| DPI indicator (p2 `84/04`), button combine (p3 `81/01`) | ABS (`DPIIndicatorEnable`/`CombineKeyEnable` = "0") |
| Macros | SRC method names only |

### 1.3 WLMOUSE classic (20 PIDs, dialect `wlmouse`)
Same IMPL row as LAMZU. Additional: ripple SRC (T1); DPI colors SRC (T3); DPI XY SRC (T6); hyper/tracking SRC (T7); lighting SRC on **receiver endpoints only** (gate = `LightEnablePID` contains the connected PID; section 3.1); button combine SRC (`CombineKeyEnable`="1") semantics UNK; button actions SRC (enum unverified).

### 1.4 G-Wolves HTXU GW_056 `33e4:5608/5617` (dialect `gwolves`)
Everything in `gw056-controls-source-facts.json` is IMPL (do not touch). Ripple: SDK method exists (page version) but GW_056 UI call not verified → UNK. Hyper mode ABS (`HyperModeEnable`="0"). Independent XY already IMPL via `dpiTable`.

### 1.5 G-Wolves HTX Ultra `33e4:5618` (driver `gwolves`, Output8 EEPROM, `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/gwolves-session.ts`)
IMPL: active-stage DPI (both axes), polling. SRC (old-helper class, address map `Ge`): active stage 4, stage count 2, LOD 10, debounce 169, motion sync 171, sleep 173, angle snap 175, ripple 177, angle tune 189/state 191, wheel debounce 227, DPI colors 44, key functions 96. NOT READY: catalog row for 5618 says `IsNewProtocol:"1"` while the capture shows Output8; SDK routing to the old-helper class is unresolved (section 3.3).

### 1.6 ATK EEPROM16 (85 identities)
IMPL: DPI/stage/active/polling/LOD/debounce/motion sync/angle snap/sleep (coupled 173+181). Ripple 177: preserved raw, but pinned 3.2.24 bundle has no ripple UI (only i18n light-effect names) and the fresh `index-Hv2E8FNB.js` is a different architecture (`setMouseRippleCorrection` → `setMouseFunction({mouseConfig})`, not an EEPROM scalar) → UNK. Buttons/lighting/macros UNK.

### 1.7 VGN Dragonfly F2 Master `3554:fb56/fb57`
IMPL: DPI/stage/active/polling; LOD/motion sync/angle snap/sleep identity-gated. SRC READY: debounce 169 with pinned UI list, ripple 177 (T2). SRC only: angle tune 189/191 (UI gate `angleValueState` default false for this class), MovingOffLight 179, PerformanceState 181 / Performance 183 ("sensorPowerSavingMode"), SensorMode 185, DPI light 76/78/80/82, RGB 84/88/90/92/94/167, RF TX time 187.

---

## 2. READY tasks

### T1 — `rippleControl` reusable API + CompX page-1 ripple (LAMZU, WLMOUSE, KO-ONE wired)

**Target files**
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/runtime.ts`: add `rippleControl?:{current:boolean}` to `DeviceRuntimeState`; add `setRippleControl?(enabled:boolean, consent:{confirm:true}):Promise<DeviceRuntimeState>` to `MouseSession`.
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/control-actions.ts`: add `'rippleControl'` to `HardwareWriteKind`/`SessionWriteMethod`, definition identical to `motionSync` (0/1 payload, `typeof state.rippleControl?.current === 'boolean'`).
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/components/mouse-controls/hardware-controls.tsx`: widen `ToggleControl` kind union to `'motionSync'|'angleSnapping'|'rippleControl'`, label zh "涟漪控制" / en "Ripple control", add a `SettingRow` after angle snapping, include `actual?.rippleControl` in `hasSensor`.
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/compx-codec.ts`: `READS['ripple-control']=[1,0x8a,2]`; `CompxAdvancedRead` += `'ripple-control'`; `CompxWrite` += `{operation:'ripple-control'; value:boolean}` encoded `frame.set([0,0,2,2,1,0x0a,profile,Number(value)])`; `decodeCompxSetting` returns `payload[1]===1` and throws unless `payload[1]` is 0 or 1.
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/compx-session.ts`: `readAdvanced` reads `ripple-control` for dialects `lamzu`/`wlmouse` (and `gwolves` only after the research step in 3.4); `CompxAdvancedSettings.rippleControl:boolean|number`; `advancedCapabilities` publishes `rippleControl` only for boolean; `change('rippleControl')` mirrors `motionSync`.
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/koone-session.ts`: `SETTING_READS.rippleControl={page:1,command:0x8a,length:2}`; decode accepts 0/1; `change('rippleControl')` uses the generic branch (`command-0x80` → `0x0a`); publish `result.rippleControl` inside the existing wired/FW gate.

**Wire (64-byte feature report, report ID 0; page/cmd hex, others decimal)**
```
GET  00 00 02 02 01 8a pp 00 …zeros
RSP  a1 00 02 02 01 8a pp vv            vv ∈ {0,1}; reject others (hide control, keep raw in compxSettings)
SET  00 00 02 02 01 0a pp vv            ACK a1 opaque; no echo contract
```
`pp` = active profile (LAMZU/WLMOUSE 1..3 from `85` read); KO-ONE fixed settings index 1. No checksum. Settle: LAMZU 15 ms, WLMOUSE 30 ms, KO-ONE 20 ms (existing `commonDelay`).

**Gates**: existing `compx-page-config` candidates (all 49 endpoints); KO-ONE existing wired/FW/profile gate. UI reads ripple unconditionally in all three panels (no catalog flag).

**Readback/preservation**: same as other booleans — invocation snapshot equality, pre-write full snapshot, one SET, full snapshot + receiver identity re-check; ripple joins `sameConfiguration`/`sameSettings` comparison so any unrelated drift rejects.

**Tests**: extend `tests/hid-compx.test.mjs` synthetic `Mouse` (`'1:138'` GET payload `[profile,ripple]`, SET `q[4]===1&&q[5]===10`), assert exact frames above, 0/1 rejection hides only `rippleControl`, no-op skip, stale-invocation rejection, receiver identity change abort; `tests/hid-koone.test.mjs` add page/cmd assertions `[0,0,2,2,1,0x8a,1]` / `[0,0,2,2,1,0x0a,1,v]`; `tests/control-actions.test.mjs` add `rippleControl` kind; `tests/hardware-settings-ui.test.mjs`/`hardware-session-ui` render row only when `rippleControl` is boolean.

**Anchors**
- LAMZU L `https://www.lamzu.net/static/js/index-93e057a1.js` SHA `5d8b1b793c0f734ae82a1f1d1045ec875bb11e0f4dd18353e4e501294df3ac21`: `de(this,"getRippleControl",t=>fe(this,null,function*(){…n[2]=2,n[3]=2,n[4]=1,n[5]=138,r.isNewProtocol?n[6]=t:n[6]=0` and `de(this,"setRippleControl",(t,r)=>…o[2]=2,o[3]=2,o[4]=1,o[5]=10,n.isNewProtocol?(o[6]=t,o[7]=r)`.
- LAMZU UI LU `index-bcd8cc15.js` SHA `72374ade…4b5577`: `or=n=>y(this,null,function*(){…setRippleControl(e.profileSelectValue,n),e.RippleControlActive=n` and unconditional read `r=yield e.cardData.hidHelper.getRippleControl(e.profileSelectValue),e.RippleControlActive=r`.
- WLMOUSE W `gm.wlmouse.gg/static/js/index-BhCidSvN.js` SHA `6b1d32de…c21a315`: `Ae(this,"getRippleControl"` / `Ae(this,"setRippleControl"` same bytes; WU `index-1Ml30T8K.js` SHA `6dc1f6ef…163cd4c8a`: `fd=l=>…setRippleControl(e.profileSelectValue,l)`. iem `index-2579a4dc.js` SHA `eaba32f3…2cf2c95b1` / UI `index-77e9444d.js` SHA `ce5fec48…335400cb`: `Td=o=>…setRippleControl`.
- KO-ONE `panel.crdrako.com/static/js/index-fc0939af.js` SHA `0a01ddd1…03c2db0f`: `Ce(this,"getRippleControl"…n[5]=138`, `Ce(this,"setRippleControl"…o[5]=10`; UI `index-473cc18d.js` SHA `f635560f…870fb831`: `pi=a=>…setRippleControl(e.profileSelectValue,a)`, template `a.$t("project.RippleControl")`. Corroborating byte spans in `docs/reverse-engineering/koone-driver-lessons.md` (author bundle): getter `[1363949,1364291)`, setter `[1364291,1364584)`.

### T2 — VGN ripple (177) and debounce (169) in EEPROM16

**Target files**
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/eeprom16-controlprofiles.ts`: for `family==='vgn'` set `debounce=[0,1,2,4,8,10,15,20]` (jm provider list); add `ripple:boolean` capability flag = `advancedControlsKnown`.
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/eeprom16-codec.ts`: `encodeEepromConfigWrite` control range add `address===177 && length 2`.
- `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/eeprom16-session.ts`: decode `ripple=decodeEepromScalar(snapshot.controls,8)` (already inside the 10-byte read at 169); publish `rippleControl:{current:ripple===1}` when `[0,1].includes(ripple)` and gate true; `controlChange('rippleControl')` offset 8 → VGN writes 2 bytes at 177, ATK writes the full 10-byte row (do not enable ATK until section 3.5 resolved).
- Uses the T1 API (`rippleControl`, `setRippleControl`).

**Wire (report ID 8, 16 bytes, `(8 + sum(bytes0..14) + byte15) & 255 == 0x55`)**
```
READ  08 00 00 a9 0a 00.. crc          existing 169,10 read; ripple = bytes[8], bytes[9]=(0x55-bytes[8])&255
WRITE 07 00 00 b1 02 vv (0x55-vv) 00.. crc    vv ∈ {0,1}   (VGN scalar write at 177)
DEBOUNCE WRITE 07 00 00 a9 02 dd (0x55-dd) 00.. crc      dd ∈ {0,1,2,4,8,10,15,20}
```
**Gates**: `vgn-eeprom-config` (`3554:fb56/fb57`), handshake CID 109/118 with mapped MID (existing `advancedControlsKnown`). Note: the fresh UI shows the ripple switch whenever `deviceInfo.wavyLineState` is true, and the EEPROM16 class initialises it true with no per-identity override on that class; the stricter identity gate is retained for consistency with existing VGN policy. Debounce UI shows a confirm dialog for values `<4` ms (informational; no wire difference).

**Readback**: existing snapshot double-read, post-write GET of the written row, full snapshot equality except the changed scalar.

**Tests** (`tests/hid-eeprom16.test.mjs`): synthetic memory `[…]` at 177 checksum pair; assert write frame `[7,0,0,177,2,v,85-v]`, other 8 bytes of row 169 unchanged; debounce 10 ms accepted, 3 ms rejected without I/O; ripple hidden when byte 177 is 2; unknown-identity mouse hides ripple.

**Anchors**: fresh VGN `hub.vgnlab.com.cn/assets/index-BLslMpAb.js` SHA `f82162de…7fdf1ec1e1`: enum `t[t.DebounceTime=169]="DebounceTime",t[t.MotionSync=171]…t[t.Angle=175]="Angle",t[t.Ripple=177]="Ripple",t[t.MovingOffLight=179]…t[t.AngleTune=189]`; class with `serveProvider:"jm"`: `async setMsRipple(e){…setDeviceEepromValue(St.Ripple,e)`, `async setMsDebounceTime(e){…setDeviceEepromValue(St.DebounceTime,e)`, `async setDeviceEepromValue(e,n){let i=Uint8Array.of(7,0,e>>8,e&255,2,8,77,…);i[5]=n,i[6]=85-n`. UI `index-BjSL0a04.js` SHA `bad99c9a…5dff1aa`: `let W=[{value:0,title:"0ms"},{value:1,title:"1ms"},{value:2,title:"2ms"},{value:4,title:"4ms"},{value:8,title:"8ms"},{value:10,title:"10ms"},{value:15,title:"15ms"},{value:20,title:"20ms"}]` (overridden only for `serveProvider` ryMs/byMs/kcMs2), `case"rippleControlEnable":await f.value.setMsRipple(l?1:0)`, `s(o).wavyLineState?…$t("ripple")`. Pinned vgn-global `index-DlPRjJI1.js` SHA `7a98107f…260e1bf1d` contains the identical `W` literal; pinned bundle `index-LRMymwW9.js` SHA `482cbdbd…8be2ff2d` (byte-identical to prior review).

### T3 — CompX DPI stage colors (6 triples) for LAMZU/WLMOUSE/KO-ONE wired

**Target files**: `compx-codec.ts` (`READS['dpi-colors']` length by dialect: 22 gwolves, 19 lamzu/wlmouse/koone-r11; `encodeCompxWrite('dpi-colors')` colors length 7 for gwolves, 6 otherwise, declared length 22/19; `decodeCompxSetting` triple count 7/6), `compx-session.ts` (read `dpi-colors` for lamzu/wlmouse, publish `dpiColors`, extend `setDpiColor` stage bound to triple count, remove `dialect!=='gwolves'` guard), `koone-session.ts` (add read `[0,0,2,19,2,0x81,1]`, publish `dpiColors`, `setDpiColor` writing all 6 triples). UI: existing `DpiColorsControl`; hardware-commands.ts unchanged.

**Wire**
```
GET  00 00 02 13 02 81 pp …zeros
RSP  a1 00 02 13 02 81 pp r1 g1 b1 … r6 g6 b6          (payload 19 = profile + 18)
SET  00 00 02 13 02 01 pp r1 g1 b1 … r6 g6 b6 …zeros   ACK a1 opaque
```
Settle after GET: LAMZU `retrySetGetWithDelay(…,30)` (30 ms), KO-ONE `mySleep(100)`. **Preservation**: always write back all six triples read (official UI fills slots beyond the enabled stage count from defaults; Driverless must not).

**Gates**: all compx-page-config candidates; KO-ONE wired gate. **Tests**: `tests/hid-compx.test.mjs` add `'2:129'` payload `[profile,...18]` and SET assertion `q[3]===19`, edit stage 3 preserves the other five, stage 7 rejected for lamzu; `tests/hid-koone.test.mjs` same with target 2/index 1.

**Anchors**: L SHA `5d8b1b79…`: `de(this,"GetDPIStageColors",(t,r)=>…o[2]=2,o[3]=19,o[4]=2,o[5]=129,o[6]=t,…retrySetGetWithDelay(o,i,30)`; `de(this,"SetDPIStageColors",(t,r)=>…o[2]=2,o[3]=19,o[4]=2,o[5]=1,o[6]=t;for(let l=0;l<r.length;l++)o[7+l]=r[l]`. KO-ONE SHA `0a01ddd1…`: `Ce(this,"GetDPIStageColors",(t,r)=>…o[3]=19,o[4]=2,o[5]=129,o[6]=t,yield n.setReport(o),yield n.mySleep(100)`. LU SHA `72374ade…`: `GetDPIStageColors(e.profileSelectValue,6),u=8-e.cardData.hidHelper.hidIndex…"rgb("+p[u]+","+p[u+1]+","+p[u+2]+")"`; KO-ONE UI SHA `f635560f…` and WU SHA `6dc1f6ef…`: `for(let l=e.DPIGradeValue.length;l<Number(e.cardData.DPIMaxStageNum);l++)…SetDPIStageColors(e.profileSelectValue,t)`. GW reference layout: `gw056-controls-source-facts.json` `dpiColors` spans (length 22 variant).

### T4 — KO-ONE competitive mode (FixedFPS)

**Target**: `koone-session.ts` `SETTING_READS.competitiveMode={page:1,command:0x93,length:2}`; publish `settingGroups:[{id:'competitiveMode',label:{zh:'竞技模式',en:'Competitive mode'},section:'performance',fields:[{key:'enabled',kind:'boolean',current}]}]` (same id/shape as GW so `SettingGroupControl` renders); implement `setSettingGroup('competitiveMode',{enabled})` with frame `[0,0,2,2,1,0x13,1,enabled]`.
```
GET 00 00 02 02 01 93 01 00   → a1 00 02 02 01 93 01 vv (0/1)
SET 00 00 02 02 01 13 01 vv
```
**Gate**: existing wired/FW/profile-1 gate; UI toggle unconditional. Input-report notification `04 0d` that the UI uses to refresh the toggle is not an ACK; verify only by GET. **Tests**: `tests/hid-koone.test.mjs` frame assertions, `tests/hardware-commands.test.mjs` group validation.

**Anchors** (KO-ONE SDK SHA `0a01ddd1…`): `Ce(this,"getFixedFPSState",t=>…n[2]=2,n[3]=2,n[4]=1,n[5]=147,n[6]=t…i[8-r.hidIndex]==1`; `Ce(this,"setFixedFPSState",(t,r)=>…o[2]=2,o[3]=2,o[4]=1,o[5]=19,o[6]=t,o[7]=r`. UI SHA `f635560f…`: `e.competitionActive=yield e.cardData.hidHelper.getFixedFPSState(e.profileSelectValue)`, `li=a=>…setFixedFPSState(e.profileSelectValue,a)`, `a.$t("project.CompetitiveMode")`, notification `l[0]==4&&l[1]==13&&(l[3]==1?e.competitionActive=!0:…)`. Same command pair is LAMZU/WLMOUSE `getTrackingMode`/`setTrackingMode` (T7) and GW_056 `competitiveMode` (already IMPL).

### T5 — KO-ONE wheel scroll (roller direction + window time)

**Target**: `koone-session.ts` read `[0,0,2,4,0,0x99,1]`; group `{id:'wheelScroll',section:'buttons',label:{zh:'滚轮高精度',en:'Wheel scroll'},fields:[{key:'roller',kind:'number',options:[0,2,3,1],optionLabels:{0:Off,2:Scroll up,3:Scroll down,1:Both}},{key:'windowTime',kind:'number',options:[100,200,300,400,500,1000],unit:'ms'}]}`; write both fields together.
```
GET 00 00 02 04 00 99 01        → a1 00 02 04 00 99 01 rr wh wl   (rr byte 7; window BE16 bytes 8..9)
SET 00 00 02 04 00 19 01 rr wh wl
```
Official UI greys windowTime when `rr==0` but still submits both; Driverless writes both values always (preservation). **Gate**: KO-ONE wired gate; read unconditional. **Tests**: frame assertions; reject window 150 / roller 4 without I/O; unknown roller value hides the group only.

**Anchors** (SDK SHA `0a01ddd1…`): `Ce(this,"setScrollHP",(t,r,n)=>…i[2]=2,i[3]=4,i[5]=25,i[6]=t,i[7]=r,i[8]=n>>8&255,i[9]=n&255`; `Ce(this,"getScrollHP",t=>…n[2]=2,n[3]=4,n[5]=153,n[6]=t…if(i[1-r.hidIndex]==161)return i`. UI SHA `f635560f…`: `rollerSelect:[{label:s("project.OFF"),value:0},{label:s("project.ScrollUp"),value:2},{label:s("project.ScrollDown"),value:3},{label:s("project.Both"),value:1}]`, `windowTimeSelect:[{label:"100ms",value:100},…{label:"1000ms",value:1e3}]`, read `e.rollerSelectValue=ne[8-…hidIndex],e.windowTimeSelectValue=(ne[9-…]<<8)+ne[10-…]`, `di=(a,t)=>…setScrollHP(e.profileSelectValue,e.rollerSelectValue,e.windowTimeSelectValue)`, `disabled:!n(e).rollerSelectValue`.

### T6 — Independent DPI axes for LAMZU/WLMOUSE (`DPIXYOnOff`)

**Target**: `compx-codec.ts` `READS['dpi-xy']=[1,0x8d,2]`, write `{operation:'dpi-xy';value:boolean}` → `[0,0,2,2,1,0x0d,profile,v]`; `compx-session.ts`: read into `compxSettings.dpiXy`; publish `settingGroups` `{id:'dpiAxes',section:'performance',fields:[{key:'independent',kind:'boolean'}]}` and, when `dpiXy===1`, `dpiTable:{min:50,max:dpiMax,step:50,minStages:1,maxStages:config.maxStages,axes:'independent'}` (existing `DpiTableControl` + `setDpiTable` then work; `setDpiTable` already sends the length-26 table). When 0 keep scalar `dpi` (x=y) as today. **Gate**: candidate row `DPIXYEnable=="1"` (true for all 11 admitted LAMZU models and all 10 WLMOUSE models; store as `dpiXyEnable:true` in `compx-candidates.ts`). KO-ONE excluded until 3.6.
```
GET 00 00 02 02 01 8d pp → a1 00 02 02 01 8d pp vv ; SET 00 00 02 02 01 0d pp vv
```
**Policy**: switching independent→linked must not rewrite the table (official UI rewrites Y=X; Driverless leaves stored Y and shows it read-only, avoiding an unrequested table write). **Tests**: frames; `dpiTable` present only when flag 1; table write with x≠y accepted only when flag 1.

**Anchors**: L SHA `5d8b1b79…` `de(this,"getDPIXYOnOff",t=>…n[5]=141…a[8-r.hidIndex]==1`, `de(this,"setDPIXYOnOff",(t,r)=>…o[5]=13`; iem SHA `eaba32f3…` `J(this,"getDPIXYOnOff"…n[5]=141`; LU: `e.cardData.DPIXYEnable&&(f=yield …getDPIXYOnOff(e.profileSelectValue),e.DPIXYActive=f)`, `lr=n=>…e.DPIXYActive=n,yield …setDPIXYOnOff(e.profileSelectValue,n)…setDPIStageInfo(…)`; catalog `env-models-4ff9fafe.json` SHA `4ff9fafe…2f31ad` rows `"DPIXYEnable": "1"`; WLMOUSE `env-models-NW0q84IA.json` SHA `e2bb98a9…b9196f` rows `"DPIXYEnable": "1"`. KO-ONE doc `koone-driver-lessons.md` lists the same pair `[1361439,1361778)/[1361778,1362068)`.

### T7 — Hyper mode + tracking mode (LAMZU/WLMOUSE), coupled group

`settingGroups` id `hyperMode` fields `{enabled:boolean, trackingMode:boolean}`.
```
Hyper   GET 00 00 02 02 01 8b pp → [7] 0/1 ; SET 00 00 02 02 01 0b pp vv
Track   GET 00 00 02 02 01 93 pp → [7] 0/1 ; SET 00 00 02 02 01 13 pp vv
```
Official coupling: disabling hyper also writes tracking=0 and disables the tracking toggle; hyper toggle is disabled while the polling code is 32/64/128 (2K/4K/8K). Driverless: two-step `structuredChange` (hyper then tracking) with full readback between; reject `trackingMode=1` when `enabled=0`; hide group when rate is 2000/4000/8000. Gate `HyperModeEnable=="1"` (all admitted rows) and `vendorId!==0x3554`. Anchors: L `de(this,"getHyperMode"…n[5]=139`, `de(this,"setHyperMode"…o[5]=11`, `de(this,"getTrackingMode"…n[5]=147`, `de(this,"setTrackingMode"…o[5]=19`; LU `yC=n=>…setHyperMode(e.profileSelectValue,n),e.HighSpeedActive=n,e.cardData.vid!=13652&&(e.HighSpeedActive?e.trackingModeDisable=!1:(e.trackingModeDisable=!0,yield …setTrackingMode(e.profileSelectValue,!1)…))`, `yt=a=>{a==32||a==64||a==128?(e.HighSpeedDisable=!0,e.HighSpeedActive=!1):…}`, `IC=n=>…setTrackingMode(…,n)`. Semantics of "hyper mode" (labelled HyperMode/HighSpeed) are not described by the source beyond the toggle; surface as-is.

---

## 3. NOT READY — exact next research instructions

**3.1 WLMOUSE lighting (receiver endpoints)** — wire layout identical to GW facts (GET `[0,0,tgt,26,2,0x80,pp]`, brightness `[0,0,tgt,3,2,0x82,pp,sel]`, SET effect `[0,0,tgt,8,2,0,pp,sel,effect,mode,speed,r,g,b]`, SET brightness `[0,0,tgt,3,2,2,pp,sel,val]`), target 2 and selector 1 wired / 0 receiver (WU: `e.cardData.isWired?(l=2,i=1):(l=e.cardData.lightDeviceID,i=0)`), gate `k=b.LightEnablePID.toLocaleLowerCase().includes(g.toString(16))` (W SHA `6b1d32de…`) with `g` = connected PID → only receiver PIDs listed (`A866,A872,A874,A878,A885,A868,A880,A883,A870,A860`; HUAN excluded). Missing: WU construction of `lightSelect` from `cardData.lightEffects` and whether effect 0 (off) is written; speed encoding (`lightSpeed=7-r` and a `case 28:` branch). Instruction: in WU SHA `6dc1f6ef…` extract the block starting `Yf=()=>v(this,null,function*(){let l=0,i=0;e.cardData.isWired?(l=2,i=1)` through `Ub=l=>{…}` and the `lf=l=>` / `gW=(l,i)=>` setters; record the `switch` over speed and the `lightSelect` values; then reuse `dpi-lighting`/`light-brightness` ops with dialect `wlmouse`.

**3.2 LAMZU/WLMOUSE button actions (page 3)** — SDK frames match GW/KO-ONE (`SetButton`: `[0,0,2,5+n,3,0,pp,button,0,type,n,data…]`, `GetButton`: `[0,0,2,15,3,0x80,pp,button,0,0xff,10]`). Missing: brand action enums. Instruction: in LU SHA `72374ade…` locate `Vf=n=>{let i=0;return n.includes("Left")?i=0:…` and the default-branch helper returning `[255,[],10]`, plus the enum objects imported from L (the LAMZU equivalents of GW `actionEnums` span `1640551..1642373`); confirm type/data for mouse 1..5, DPI cycle/up/down, polling, LOD; confirm `KeyBindingSeq` order ("01;02;03;04;05" LAMZU, "01;04;05;02;03" WLMOUSE) only affects display order.

**3.3 G-Wolves 5618 Output8 extras** — old-helper class (GW SDK SHA `1af622fa…`): `J(this,"Get_Device_Eeprom_Buffer",(t,r,n)=>…a[0]=8,a[1]=0,a[2]=r>>8,a[3]=r&255,a[4]=n…flashData[r+l]=receivedData[l+5]`, `J(this,"Set_Device_Eeprom_Value",(t,r,n)=>…a[0]=7,…a[4]=n,a[5]=r,a[6]=85-r`, map `Ge={ReportRate:0,maxDpiStage:2,CurrentDPI:4,KeyOperation:8,LOD:10,DPIValue:12,DPIColor:44,DPIEffectMode:76,DPIEffectState:82,DebounceTime:169,MotionSync:171,SleepTime:173,Angle:175,Ripple:177,PerformanceState:181,Performance:183,AngleTune:189,AngleTuneState:191,SensorFPS20K:225,WheelDebounceTime:227,DebounceReleaseTime:229,LeftTrigger:239,…}`, `getAngleTuneNew`/`setAngleTuneNew` (write 191=1, 50 ms, then 189 signed). Blocker: catalog row for 5618 (`env-models.json` SHA `b49278c4…8155d7`, `UIFolder:"JM_056_3950"`, `XVI:"0"`, `MID:"05"`) declares `IsNewProtocol:"1"`, and the device list only does `Fr=new cm`. Instruction: find the constructor/branch that instantiates the second class (search for the class whose prototype holds `"Get_Device_Eeprom_Buffer"` and for `sensorType=="3955"`), the routing on `XVI`/`MID`, and the JM_056 UI page (which controls it renders); only then extend `gwolves-codec.ts` read range beyond 44 bytes and add scalar rows 10/169..177.

**3.4 GW_056 ripple** — SDK page method exists; verify UI SHA `bc0525c0…` calls `getRippleControl`/`setRippleControl` (the broad grep matched once); if yes, add to `readAdvanced` for dialect `gwolves` under T1.

**3.5 ATK ripple** — pinned 3.2.24 (`official/atk-legacy/41835541…`) has no ripple-correction UI; fresh `index-Hv2E8FNB.js` SHA `bf3f08cc…` uses `setMouseRippleCorrection(e){…setMouseFunction({mouseConfig})}` / `Msn.set(e.rippleCorrection)` (non-EEPROM architectures). Instruction: locate in the fresh bundle the class whose `setMouseFunction` writes the 169..178 row (search `u5t`-equivalent: `Uint8Array.of(7,0,0,169,10`), confirm byte 177 assignment and the UI `rippleCorrection` switch gate; until then keep 177 preserved-only.

**3.6 KO-ONE DPIXY / hyper / lighting gates** — no koone `env-models.json` in snapshot (`index-2f989748.js` loads it at runtime). Instruction: fetch `https://panel.crdrako.com/Config/env-models.json`, pin SHA, record the KO-ONE row fields `DPIXYEnable`, `HyperModeEnable`, `DPIMaxStageNum`, `LightEnablePID`, `LightDeviceID`, `LightEffects`, `PollingInfoLevel`; then apply T6/T7 to `koone-session.ts`.

**3.7 VGN angle tune (189/191)** — fresh bundle jm class: `async setSensorAngleTune(e){var n=e;e<0&&(n+=256)…setDeviceEepromValue(St.AngleTune,n)}` and `setSensorAngleTuneState(e){…St.AngleTuneState}`; UI gate `angleValueState` initialised `!1` on this class. Instruction: find identity-specific `angleValueState=!0` assignments for the jm class (only line-123 classes were found) before exposing.

**3.8 KO-ONE speed enable / micro-switch** — `getSpeedEnable` `[0,0,2,3,0,0x9a,pp]`, `setSpeedEnable` `[0,0,2,3,0,0x1a,pp,left,right]`, `getMicroSwitchEnable` `[0,0,2,8,0,0x95]` → `[left,right]` disabled flags. UI labels only "SpeedOpen/SpeedClose". Instruction: locate `project.Speed*` i18n strings in `translate-6a320316.js` (SHA `6201b58b…`) to establish semantics before exposing.

---

## 4. Snapshot files reviewed (absolute)
`/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/{runtime.ts,control-actions.ts,hardware-commands.ts,settings-types.ts,registry.ts,compx-codec.ts,compx-session.ts,compx-candidates.ts,koone-session.ts,gwolves-codec.ts,gwolves-session.ts,gwolves-candidates.ts,eeprom16-codec.ts,eeprom16-session.ts,eeprom16-controlprofiles.ts,atk-eeprom-candidates.ts,vgn-candidates.ts}`, `components/mouse-controls/{hardware-controls.tsx,hardware-settings.tsx,index.tsx}`, `research/protocol-extraction/gwolves/gw056-controls-source-facts.json`, `research/protocol-extraction/eeprom16/{control-facts.json,source-facts.json}`, `docs/reverse-engineering/{lamzu-wlmouse-protocol-audit.md,koone-protocol-audit.md,koone-driver-lessons.md,atk-vgn-write-support.md,keychron-atk-vgn-round2.md,gwolves-write-support.md,compx-write-support.md}`, `tests/{hid-gwolves-new.test.mjs,hid-eeprom16.test.mjs}`, `OFFICIAL-SOURCES.json`, `SHA256-MANIFEST.json`, and the official bundles under `official/{koone,compx-lamzu,compx-wlmouse-panel,gwolves,eeprom16-atk,eeprom16-vgn,vgn-global,atk-legacy}` cited above.