All three nodes completed on `claude-fable-5-1` with zero errors, and my own spot-check confirms the synthesis node's headline correction. Below is a short coordinator summary, then the full Node A report, the full Node B report, and the full synthesis, reproduced verbatim as attributed outputs. Nothing was written to disk, executed, or sent to hardware or network. Everything is source-only.

## Coordinator summary

**Run facts.** One workflow, three agents, all `claude-fable-5-1` (confirmed in the run metadata). Node A and Node B ran in parallel, then synthesis. Total wall clock was about 20 minutes and 224 read-only tool calls. The earlier 429 and the failed native supplement request were not reused. No cached results.

**Most consequential finding.** The four prior reports and the native supplement's own notes disagreed on whether a Razer lift-setting GET exists. Both were right within their scope. The native Synapse 4 product-229 bundle has only the SET, with `[4,11,139]` as a discarded comma-expression at beautified line 15535, and the UI hydrates lift mode and heights from a local store. The frozen Synapse Web product-229 module in the official snapshot binds and calls a genuine GET for that header. I independently confirmed both anchors with Grep after the workflow returned:

```
official-source/official/razer/d55c374d…6ea.js  (WEB229, single-line bundle)
  getProximitySensorLiftSetting(e,t)                                  <- definition
  getProximitySensorLiftSetting(Ze.N.activeEngine.proximityClassId,…) <- live call
  liftMode:e.data[2],liftHeight:e.data[3]                             <- GET decoder
  t.liftOffDistance=a.parm1+1,t.landingDistance=a.parm2+1             <- readback
  parm0:e.data[2],parm1:e.data[3],parm2:e.data[4]                     <- config decoder
native-supplement/native/product-bundles/229/6259.…beautified.js:15535
  Uint8Array([4, 11, 139]), new Uint8Array([4, 11, 11])               <- dead literal
```

This surfaces a new unresolved item: the web readback takes lift-off and landing from reply bytes 3 and 4, while the SET writes them at payload bytes 2 and 3. Source alone cannot say whether the device reply layout is offset by one or the vendor readback is off by one.

**Prior-report corrections that hold up.** The structured.md T7 hyper-mode polling gate is in the KO-ONE UI, not LAMZU. The KO-ONE ripple frame layout depends on a catalog flag absent from the frozen inputs. The GW_056 UI reads ripple but never writes it. The Zaunkoenig gate is real but written in decimal. The Ninjutso reader has an undocumented byte-sum acceptance check. The three native-components READY items rest on research artifacts because their primary sources are not in the snapshot.

**GW_056 macros.** Host source proves the wire commands, encoders, retry helpers, three UI slots, and current-profile-only repair. Device capacity, re-allocate semantics, reply echo guarantees, and cross-profile cleanup are all host-silent. Not ready to implement.

**One editorial note.** Node B's return began with a throwaway sentence, "I have everything needed. Writing the report now." I dropped that single line below and changed nothing else in any report.

---

# Research Node A (attributed: Research Node A, claude-fable-5-1)

# Research Node A — source-only cross-check of the four prior reports (no hardware, no execution)

## (i) Method and files actually read

Method: Read/Grep/Glob only. Vendor bundles are single minified lines, so anchors below are quoted verbatim fragments (with the file's line number, which is the whole bundle line) rather than beautified line numbers; where a prior JSON supplies byte offsets I cite those. Every classification is source-only; nothing was physically verified.

Prior reports (all four read in full): `/Users/milo/Projects/Repos/Driverless/.mouselab-local/fable-continuation-20260909/prior-reports/{structured.md,model-specific.md,expanded.md,native-components.md}`.

Official snapshot root `S = /Users/milo/Projects/Repos/Driverless/.mouselab-local/audit-snapshots-20260909/official-source`:
- `S/official/gwolves/1af622fa1fb4d7efdbeb445c9f4dc247565fd8f4842c7b139679bf53065aa7f3.js` (mouse.fit SDK, line 6157), `S/official/gwolves/bc0525c09f6fd756175cfb28693f807ea79fc00aba855c418969502b0190b7e4.js` (GW_056 UI, line 1), `S/official/gwolves/b49278c4f1806ea79226188f1245a458daeac1ea86dc30a635f7d384ef8155d7.json`
- `S/official/koone/0a01ddd1…03c2db0f.js` (line 6184), `S/official/koone/f635560f…870fb831.js`
- `S/official/compx-lamzu/5d8b1b79…df3ac21.js` (line 6141), `S/official/compx-lamzu/72374ade…4b5577.js`
- `S/official/compx-wlmouse-panel/{6b1d32de…c21a315.js, 6dc1f6ef…163cd4c8a.js, ce5fec48…335400cb.js}`
- `S/official/eeprom16-vgn/{f82162de…7fdf1ec1e1.js, bad99c9a…5dff1aa.js}`
- `S/official/finalmouse/{5e9ae6ea…dc26ea6.js, e1f84f6a…5bc23977e.js, 10d1cf9c…ef88afa998668.js}`
- `S/official/ninjutso/{cd9cf8fd…7f23a74f4b2f7e296da3.js, acfebcf4…fa8321aa3f07.js, d28b9913…6c9c9a22c9483.js, 0ce0d958…b2b51b8c.js}`
- `S/official/keychron-m6-nape/1156d960…1715d8.js`
- `S/official/zaunkoenig/ca20bc2d…784fb188.html` (lines 854–903, 1120–1162, 1160–1329)
- `S/official/ksnake/a89666ee…592ffafaf1.js`, `S/official/rapoo/774ff3c9…c876481b4e.js`
- `S/official/attack-shark-qmk/e9f67d61…843eb8f.js` (byte-identical copy also at `S/official/lingbao-odm/e9f67d61….js`)
- `S/research/artifacts/steelseries-round2.json` (lines 60–130), `S/research/artifacts/keychron-atk-vgn-round2.json` (lines 100–111), `S/research/protocol-extraction/openmouse/hidpp-extended-dpi.json` (full)
- `S/lib/protocols/{koone-session.ts (10–40, 290–320), steelseries-codec.ts (full), compx-codec.ts, eeprom16-controlprofiles.ts, finalmouse-codec.ts, ninjutso-codec.ts, nape-codec.ts, attackshark-codec.ts, attackshark-pan1080-codec.ts, gwolves-session.ts, gwolves-codec.ts}` (grep-level)

Native supplement `N = /Users/milo/Projects/Repos/Driverless/.mouselab-local/audit-snapshots-20260909/native-supplement`: `N/research/protocol-extraction/gwolves/gw056-macro-source-review.json` (full). Razer product-bundle files were not needed for any actionable claim and were not opened.

Path note: all four prior reports cite `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/...`. Every `lib/protocols/*.ts` and every `official/<brand>/<sha>` file I needed exists under `S` with the same SHA name, except: SteelSeries `firmware-rival-3-0x51.bin` and `rival-3.edevice` plaintext, Attack Shark desktop bundles `24b4e84d…`, `eed1a936…`, `be46ddbe…`, and the Solaar `settings_templates.py` / OpenMouse `hidpp.ts` primaries (Glob `**/{settings_templates.py,hidpp.ts,firmware-rival-3-0x51.bin,rival-3.edevice*}` → no files). Those claims are only reachable through the research JSON artifacts.

## (ii) Per-report findings

| Report / id | Claim (attributed) | Classification | Anchor (source-only) | Note |
|---|---|---|---|---|
| structured.md T1 | LAMZU/WLMOUSE ripple GET p1 `8a`, SET `0a`, byte 7 = 0/1 | SOURCE-PROVEN (LAMZU, WLMOUSE) | `S/official/compx-lamzu/5d8b1b79….js:6141` `"getRippleControl",t=>…n[2]=2,n[3]=2,n[4]=1,n[5]=138,r.isNewProtocol?n[6]=t:n[6]=0…r.isNewProtocol?a[8-r.hidIndex]==1:a[7-r.hidIndex]==1`; `"setRippleControl",(t,r)=>…o[5]=10,n.isNewProtocol?(o[6]=t,o[7]=r):o[6]=r`; WLMOUSE `6b1d32de….js` `"getRippleControl",t=>Ue(…r[5]=138`; LU `72374ade….js` `getRippleControl(e.profileSelectValue),e.RippleControlActive=r`; WU `6dc1f6ef….js` and iem UI `ce5fec48….js` `setRippleControl(e.profileSelectValue,…)` | Frame layout is conditional on `isNewProtocol` (old protocol: value at byte 6, no profile). Same SDK also has a second EEPROM-class `getRippleControl` (`Get_Device_Eeprom_Buffer(t,Et.Ripple,n)`), routed by `IsNewProtocol`. |
| structured.md T1 (KO-ONE) | KO-ONE ripple `[0,0,2,2,1,0x8a,1]` / `[0,0,2,2,1,0x0a,1,v]`, UI unconditional | INCOMPLETE (gate) | `S/official/koone/0a01ddd1….js:6184` `"getRippleControl",t=>…n[5]=138,r.isNewProtocol?n[6]=t:n[6]=0`; `"setRippleControl",(t,r)=>…o[5]=10,n.isNewProtocol?(o[6]=t,o[7]=r):o[6]=r`; `isNewProtocol=p.IsNewProtocol=="1"`; UI `f635560f….js` `getRippleControl(e.profileSelectValue),e.RippleControlActive=f` | Opcodes proven; profile-byte layout requires `IsNewProtocol=="1"` from a KO-ONE catalog row absent from the snapshot (structured.md 3.6 concedes this). Existing `S/lib/protocols/koone-session.ts:302` `frame.set([0,0,2,length,page,command-0x80,1])` already assumes the new layout. Missing element: KO-ONE `IsNewProtocol` row value. |
| structured.md T2 | VGN jm class ripple 177 / debounce 169 via `setDeviceEepromValue`, checksum `85-n`, UI list W | SOURCE-PROVEN | `S/official/eeprom16-vgn/f82162de….js` `t[t.DebounceTime=169]="DebounceTime"`, `t[t.Ripple=177]="Ripple"`, `serveProvider:"jm"`, `async setMsRipple(e){…setDeviceEepromValue(St.Ripple`, `async setDeviceEepromValue(e,n){let i=Uint8Array.of(7,0,e>>8,e&255,2,8,77,0,0,0,0,0,0,0,0,239);i[5]=n,i[6]=85-n;let o=this.getCrc(i);i[15]=o-this.reportId`; UI `bad99c9a….js` `let W=[{value:0,title:"0ms"},…{value:20,title:"20ms"}]`, `case"rippleControlEnable":await f.value.setMsRipple(l?1:0)`, gate `…lodState\|\|s(o).wavyLineState\|\|s(o).modeState\|\|s(o).serveProvider=="jm"&&!s(o).isWired?…` then `wavyLineState?…$t("rip…` | Not implemented in snapshot: `S/lib/protocols/eeprom16-controlprofiles.ts:22` sets VGN debounce `[]`. Caveat: the same bundle has 8+ other `setMsRipple` implementations (non-EEPROM); I confirmed the St.Ripple variant is adjacent to `serveProvider:"jm"` but did not re-establish class membership byte-by-byte. |
| structured.md T3 | DPI stage colors p2 `81/01`, length 19, 6 triples | SOURCE-PROVEN | LAMZU `"GetDPIStageColors",(t,r)=>…o[2]=2,o[3]=19,o[4]=2,o[5]=129,o[6]=t…retrySetGetWithDelay(o,i,30)`, `"SetDPIStageColors",(t,r)=>…o[5]=1,o[6]=t;for(let l=0;l<r.length;l++)o[7+l]=r[l]`; KO-ONE identical with `mySleep(100)`; LU `GetDPIStageColors(e.profileSelectValue,6),u=8-e.cardData.hidHelper.hidIndex`; KO-ONE UI `GetDPIStageColors(e.profileSelectValue,6),u=8-…hidIndex` | Snapshot `compx-codec.ts:12/23` hard-codes `'dpi-colors':[2,0x81,22]` gwolves-only, so the 19-length variant is indeed unimplemented. |
| structured.md T4 | KO-ONE competitive `93/13`, notification `04 0d` | SOURCE-PROVEN | `"getFixedFPSState",t=>…n[5]=147,n[6]=t…i[8-r.hidIndex]==1`; `"setFixedFPSState",(t,r)=>…o[5]=19,o[6]=t,o[7]=r`; UI `getFixedFPSState(e.profileSelectValue)`, `l[0]==4&&l[1]==13&&(l[3]==1?e.competitionActive=!0:e.competitionActive=!1)` | These two methods have no `isNewProtocol` branch (profile byte always sent). |
| structured.md T5 | KO-ONE wheel scroll p0 `99/19` len 4, BE16 window | SOURCE-PROVEN | `"setScrollHP",(t,r,n)=>…i[2]=2,i[3]=4,i[5]=25,i[6]=t,i[7]=r,i[8]=n>>8&255,i[9]=n&255`; `"getScrollHP",t=>…n[3]=4,n[5]=153,n[6]=t…if(i[1-r.hidIndex]==161)return i`; UI `rollerSelect:[{…OFF,value:0},{…ScrollUp,value:2},{…ScrollDown,value:3},{…Both,value:1}]`, `rollerSelectValue=ne[8-…hidIndex],e.windowTimeSelectValue=(ne[9-…]<<8)+ne[10-…]` | `n[4]` is never assigned (page 0) — consistent with the report. The window-time option literal beyond `windowTimeSelectValue:g(100)` was not re-read by me. |
| structured.md T6 | DPIXY `8d/0d`, gated by `DPIXYEnable` | SOURCE-PROVEN (SDK/UI); INCOMPLETE (catalog) | `"getDPIXYOnOff",t=>…n[5]=141`, `"setDPIXYOnOff",(t,r)=>…o[5]=13`; LU `DPIXYEnable&&(r=yield e.cardData.hidHelper.getDPIXYOnOff(e.profileSelectValue),e.DPIXYActive=r)` | I did not open `env-models-4ff9fafe.json` / WLMOUSE `env-models-NW0q84IA.json`; the "all admitted rows = 1" claim is not re-verified here. |
| structured.md T7 | Hyper `8b/0b` + tracking `93/13`, coupling, hidden at 2K/4K/8K | SOURCE-PROVEN (opcodes, coupling); UNSUPPORTED as quoted (polling gate) | `"getHyperMode",t=>…n[5]=139`, `"setHyperMode",(t,r)=>…o[5]=11`, `"getTrackingMode"…n[5]=147`, `"setTrackingMode"…o[5]=19`; LU `setHyperMode(e.profileSelectValue,n),e.HighSpeedActive=n,e.cardData.vid!=13652&&(e.HighSpeedActive?e.trackingModeDisable=!1:(e.trackingModeDisable=!0,yield e.cardData.hidHelper.setTrackingMode(e.profileSelectValue,!1),e.trackingModeActive=!1))` | The quoted `yt=a=>{a==32\|\|a==64\|\|a==128?(e.HighSpeedDisable=!0…` was not found in LU `72374ade…` (greps `==32\|\|[a-z]==64\|\|[a-z]==128` and `HighSpeedDisable=!0` → no match; only the declaration `HighSpeedDisable:d(!1)`). Missing element: the polling-code gate anchor. |
| structured.md 1.5 | 5618 catalog row `IsNewProtocol:"1"`, `UIFolder:"JM_056_3950"`, `MID:"05"` | SOURCE-PROVEN | `S/official/gwolves/b49278c4….json:1569` `"MID": "05"`, `:1575` `"UIFolder": "JM_056_3950"`, `:1581` `"PIDWired": "5618"`, `:1590` `"IsNewProtocol": "1"`, `:1594` `"HyperModeEnable": "0"`, `:1596` `"DPIXYEnable": "1"` | Same row: `"PIDWireless": "3854"`, `"CompetitiveEnable": "1"`. |
| structured.md 3.4 | GW_056 UI ripple: "broad grep matched once; verify get/set" | INCOMPLETE → partially INCORRECT | GW UI `bc0525c0….js:1` `…getMotionSync(e.profileSelectValue),e.MotionSyncActive=C,C=yield e.cardData.hidHelper.getRippleControl(e.profileSelectValue),e.RippleControlActive=C,e.cardData.HyperModeEnable&&(…getHyperMode…)` | The GW_056 UI reads ripple unconditionally but contains **no** `setRippleControl(` call site (grep `setRippleControl\(` in bc0525c0 → none). A GW_056 ripple write has no official-UI precedent. |
| model-specific.md READY-1 | Finalmouse Bhop 0x17/0x18, framing `[len+2,0x80\|cmd,len,…]`, values, FW gate 8.0.3 | SOURCE-PROVEN | `S/official/finalmouse/5e9ae6ea….js` `CMD_ID_JSCROLL_MODE=23`, `CMD_ID_JSCROLL_TIMEOUT=24`, `function pr(e,t){return s(e,i,23,[t&255])}`, `function gr(e,t){return s(e,i,24,[Math.round(t/100)&255])}`, `function In(e){return s(e,i,23)}`, `function Tn(e){return s(e,i,24)}`, `function ir(e,t){const r=p(sr),n=t?t.length:0;if(r[0]=2+n,r[1]=128\|e,r[2]=n…r.set(u,3)`, `case D.CMD_ID_JSCROLL_TIMEOUT:{const n=C(r);return n==null?null:{…timeout:n*100}}`, `function C(e){return e.length>=1?e[0]:null}`; `e1f84f6a….js` `O={OFF:0,UP:1,DOWN:2,BOTH:3}`, `function K(s){return s===null\|\|r(s)}`; `10d1cf9c….js` `const G=Q(()=>i(C)\|\|V(i(_),"8.0.3")),P=[0,1,2,3].map(e=>ie[e]),D=[100,500,` | Buffer constant `sr` (63) not re-located by grep; `or(e,t){return N(e.type)?J:t}` with `J=1` seen. Snapshot `finalmouse-codec.ts:8-9` has only 0x15/0x12 (unimplemented, as claimed). |
| model-specific.md READY-2 | Ninjutso opcode 36, byte6 = 1, raw 34, labels L/M/H | SOURCE-PROVEN | `S/official/ninjutso/cd9cf8fd….js` `async function D(e,a,r){const t=new Uint8Array(31);t[0]=36,t[3]=1,t[5]=a,t[6]=1,t[8]=r,await e.sendFeatureReport(5,t)}`, `export{…D as h…}`; `acfebcf4….js` `import{…h as Me…}from"./BiYPX5p0.js"`, `async function N(l){l!==I.value&&(await Me(c.value,f.value,l),I.value=l)}`, `w([2,1,0],…`, `w([0,1,2],…`; `0ce0d958….js` `d.value=a[25]`, `return p!==f?0:s.slice(9)`; i18n `btnDelay:{title:"Slam-Click",label:["L","M","H"]}`, zh `btnDelay:{title:"防误触发"…` | Snapshot `ninjutso-codec.ts:183` `buttonDelayRaw: raw[34]` matches 9+25. Extra host detail not in the report: the GET body is accepted only when `p!==f` is false (`i=r?s.slice(72,74):s.slice(702,704);const f=i[1]<<8\|i[0]`) — a 16-bit echo/PID check whose operand `p` I did not resolve. |
| model-specific.md READY-3 | Nape SET_LAYER_ORI 0x39 `[0xa7,0x39,layer,deg/45]`, GET 0x38 → `45*fn[2]` | SOURCE-PROVEN | `S/official/keychron-m6-nape/1156d960….js` `KC_USER_CMD_NAPE_GET_ORI=32`, `…SET_ORI=52`, `…GET_LAYER_ORI=56`, `…SET_LAYER_ORI=57`, `setLayerAngle(nt,Tt){…fn[0]=167,fn[1]=y.D_.KC_USER_CMD_NAPE_SET_LAYER_ORI,fn[2]=Tt,fn[3]=nt/45,this.action.write(0,fn)`, `getLayerAngle(nt){…Tt.next(45*fn[2])`; artifact `keychron-atk-vgn-round2.json:104-106` span 1899001..1900625 | Snapshot `nape-codec.ts:19-20` already has `layerOrientationGet:0x38, layerOrientationSet:0x39` constants. |
| expanded.md T1 | Zaunkoenig feature 2/3, LE16 config, `[lo,hi,0,0]`, bitfield, readback policy | SOURCE-PROVEN (wire); INCOMPLETE (descriptor gate) | `S/official/zaunkoenig/ca20bc2d….html:854-863` `supported_devices` 0x0483/0xa462 (M3K), 0xa3cf (M2K); `:1045` `version.indexOf("parawizard new v0.8") == -1`; `:1129-1141` report 2 ASCII from byte 1, split at NUL; `:1154-1159` report 3 `buffer.slice(1)` → `Uint16Array`; `:1186-1206` `Uint16Array(2)`, `newConfig[1] = 0`, read→compare→`sendFeatureReport(3,newConfig)`→re-read→equal; `:1220` `newConfig[1] = 0xffff` (factory reset); `:1237-1253` bit positions 15/14/13/11/9/0; `:1096-1103` LOD labels (M2K 2→"2 mm",3→"3 mm"; M3K 0/1/2→1/2/3 mm) | The quoted gate `device.collections.some(col => col.usagePage === 0xFF00)` was not found by grep `usagePage === 0xFF00` in the HTML; missing element: the exact descriptor-gate line. Also `:1295-1298` M3K builder accepts LOD 0..3 (UI offers 0..2). |
| expanded.md T2 | K-snake GET `[0x55,0x0E,0xA5,0x0B,0x2F,1,1]`, SET `[0x55,0x0F,0xAE,0x0A,0x2F,1,1]`, reply map, filters | SOURCE-PROVEN (frames); INCOMPLETE (correlation, rate table) | `S/official/ksnake/a89666ee….js` `async getMouseConfigInfo(){…e[1]=85,e[2]=14,e[3]=165,e[4]=11,e[5]=47,e[6]=1,e[7]=1…0==t[13]&&0==t[14]&&0==t[15]\|\|255==t[13]…`, `light_mode:t[9],report_rate:t[10]-1,dpi_index:t[12]-1,dpi_flag:t[11]…dpi1_value:x([t[13],t[14]])`, `async setMouseConfigData(e){…t[1]=85,t[2]=15,t[3]=174,t[4]=10,t[5]=47,t[6]=1,t[7]=1…t[10]=e.light_mode,t[11]=e.report_rate+1,t[12]=e.dpi_count,t[13]=e.dpi_index+1`, `vendorId:43172,productId:8789,usagePage:65281,usage:16`, reply plumbing `addEventListener("inputreport",e=>{0!==s[this.address].length?s[this.address].shift()(new Uint8Array(e.data.buffer)):…` | Confirms the report's own caveat: replies are matched FIFO, no header correlation. |
| expanded.md T3 | RAPOO VT `executeSendCMD`, cmd table, bases, address map, read/write helpers, ack poll | SOURCE-PROVEN (host code); INCOMPLETE (framing/table) | `S/official/rapoo/774ff3c9….js` `async executeSendCMD(r,n){…let a=[255];this.connectType===Y3.WirelessReceiver&&(a=[165],this.productInfo.protocol===Uh.Telink&&(r=r.map(p=>p+32)));let o=[…a,…r,…n];this.productInfo.type===C0.Base&&(o=[…r,…n]);let s=6;this.productInfo.reportId&&(s=this.productInfo.reportId)`, `hh={get_work_mode:[162],get_firmware:[163],read_eeprom:[164],write_eeprom:[165],…}`, `xh=[1536,2560,…,8704]`, `MOUSE_DPI_X_LIST:_3(648)`, `MOUSE_LINEAR_RIPPLE:_3(707)`, `const nr=async(e,t,r,n)=>{…if(r>24)throw…sendCMD(a,[r,…t])`, `sa=async(e,t,r,n=w0)=>{…o=4…if(r.length>24)throw…sendCMD(a,[r.length,…s,…r])`, `w0=e=>{const t=e.getUint8(0);if(t!==1)…ackError`, poll `const l=5,c=3e3…await ar(10);const p=this.productInfo.featureReportId,g=await…getFeatureReport(p)…if(g.getUint8(0)===2){await ar(100),u++` | Feature report ID comes from `productInfo.featureReportId` (declarations JSON), not a literal 8 in this function. Report's unknowns stand. |
| native-components.md READY-1 | Rival 3 `0B count active code1..5`, offsets 0x1108/0x1230 | INCOMPLETE (primary absent) | `S/research/artifacts/steelseries-round2.json:72` plaintext SHA `1057127f…`, `:91` `"dpiSetAll": "0b 00 enabledCount activeOneBased code1 code2 code3 code4 code5"`, `:112-113` `"getter1b": "0x1230", "setter0b": "0x1108"`; snapshot `steelseries-codec.ts:30-35` already builds `frame.set(table); frame[0] = 0x0b` | Firmware `.bin` and `.edevice` plaintext are not in the snapshot; the claim is consistent with the artifact and with the already-shipped 0x0b encoder, but cannot be re-derived from primary bytes here. |
| native-components.md READY-2 | CH585/Pan1080 SET bodies; qmk.top corroboration | SOURCE-PROVEN (qmk needles); INCOMPLETE (SET layout) | `S/official/attack-shark-qmk/e9f67d61….js` `"Get_获取SENSORDPI参数",144`, `"Set_设置SENSORDPI参数",16`, `"Set_设置回报率",8`, `"FEA_CMD_MOUSE_GET_OPTIONPARAM1",212`, `"FEA_CMD_MOUSE_SET_OPTIONPARAM1",84`, `"FEA_CMD_SET_REPORT",4`, `[143,0,0,0,0,0,0,112]`, `vendorId:12625,productId:16426,usage:2,usagePage:65535,interfaceNumber:2` | The desktop bundles holding `setDPI=async(t,e,i)` / `setMouseOption1=async(t,e,n)` (SHAs 24b4e84d, eed1a936, be46ddbe) are absent from the snapshot, so the 64-byte SET body layout `[0x10,profile,active,count,0,0,0,chk7,X…,Y…,RGB…]` is not re-verifiable here. Snapshot `attackshark-codec.ts` exposes decode/patch only (lines 65/88/125/163). |
| native-components.md READY-3 | HID++ 0x2202 read decoder; offsets 48706/936, 133849/305, 45824/1099 | SOURCE-PROVEN (artifact-consistent); INCOMPLETE (primary absent) | `S/research/protocol-extraction/openmouse/hidpp-extended-dpi.json:193-194` `"byteOffset": 48706, "byteLength": 936`, `:202-203` `133849 / 305`, `:168-169` `45824 / 1099`, `:454-495` read layout, `:497-516` write layout, `:525` `"readCodecCandidateSufficient": true` | Solaar/OpenMouse primaries not in snapshot. Artifact's "default-sentinel-implementation-defect" (`:218-220`) supports the report's "retain raw zero currents". |

## (iii) GW_056 macro determination (source-only)

Map used: `N/research/protocol-extraction/gwolves/gw056-macro-source-review.json` (SDK anchors 1409383–1414423; UI anchors 69151, 133548, 137551, 141864, 143173). All SDK quotes are from `S/official/gwolves/1af622fa….js:6157`; UI quotes from `S/official/gwolves/bc0525c0….js:1`.

Host wire facts I confirmed verbatim:
- Allocate (cmd 1): `"AllocateMacroDataSize",(t,r)=>…o[2]=2,o[3]=6,o[4]=4,o[5]=1;let i=this.uint16ToByteArray(t);o[6]=i[0],o[7]=i[1];let l=this.intToByteArray(r);o[8]=l[0],o[9]=l[1],o[10]=l[2],o[11]=l[3],yield n.mySleep(30),yield n.setReport(o),yield n.mySleep(30);…retrySetGetWithDelay(o,s,30),s[1-n.hidIndex]==161`
- Chunk SET (cmd 3): `"SetMacroData",(t,r,n,o)=>…i[2]=2,i[3]=0,i[4]=4,i[5]=3;…i[6]=s[0],i[7]=s[1];…i[8]=c[0],i[9]=c[1],i[10]=c[2],i[11]=c[3],i[12]=n;for(let u=0;u<o.length;u++)i[13+u]=o[u];i[3]=7+n,…retrySetGetWithCmdHeader(i,d),d[1-a.hidIndex]==161`
- Size GET (cmd 129): `"GetMacroDataSize",t=>…n[3]=6,n[4]=4,n[5]=129;…n[6]=a[0],n[7]=a[1],yield r.setReport(n),yield r.mySleep(50);…i=yield r.retrySetGetCheckMacroHeader(n,i),i[1-r.hidIndex]==161,i` (status test result discarded; whole reply returned)
- Chunk GET (cmd 131): `"GetMacroData",(t,r,n)=>…a[3]=0,a[4]=4,a[5]=131;…a[6]=l[0],a[7]=l[1],a[8]=r[2],a[9]=r[3],a[10]=r[4],a[11]=r[5],a[12]=r[6],a[3]=r[6]+7,…mySleep(50)…retrySetGetWithCmdHeader(a,s),s[1-o.hidIndex]==161,s`
- DELETE (cmd 2): `"DeleteMacro",t=>…n[3]=2,n[4]=4,n[5]=2;…n[6]=a[0],n[7]=a[1],yield r.setReport(n),yield r.mySleep(r.commonDelay),yield r.mySleep(r.commonDelay);…retrySetGetWithDelay(n,i,30),i[1-r.hidIndex]==161,i` — no profile field anywhere in the frame.
- Encoders: `intToByteArray(t){t=t>>>0;let r=[];for(let n=0;n<4;n++){let o=t&255;r.push(o),t>>>=8}return r.reverse()}` (BE32) and `uint16ToByteArray(t){const r=new Uint8Array(2);return r[0]=(t&65280)>>8,r[…` (BE16). Confirms the JSON's "IDs BE16, offsets/sizes BE32".
- `"GetMacroByButtonID",t=>re(this,null,function*(){return void 0}` — a stub.

(a) Capacity / slot count / max bytes — HOST-SILENT on capacity; KNOWN FROM HOST SOURCE that the UI models exactly three slots: `macroList:h([{key:"macro1",value:"macro1",num:1,selected:!1,empty:!0},{key:"macro2",value:"macro2",…`, with `macroDataList1/2/3` and `macroSelect.push({label:"macro1",value:"1"})…"macro2"…"macro3"`; `Ft=()=>{let a=0;for(a=0;a<e.macroList.length&&!e.macroList[a].empty;a++);return a+1}`. No byte cap appears in SDK or UI other than the UI truncation `let t=Pn();A=A.slice(0,t)` whose `Pn()` value I did not resolve. The size GET returns a uint32 the UI trusts (`let D=l[2]*256*256*256+l[3]*256*256+l[4]*256+l[5]`). Device capacity: HOST-SILENT.

(b) Allocation semantics — KNOWN FROM HOST SOURCE: the UI retries the allocate up to five times on a falsy ACK (`for(let v=0;v<5&&(r=yield e.cardData.hidHelper.AllocateMacroDataSize(a,A.length),!r);v++);`), then writes 51-byte chunks (`let D=51;…v=Tn(A,D)…yield e.cardData.hidHelper.SetMacroData(a,(g-1)*D,v[s].length,v[s])`). The chunk loop is `do $++,yield …SetMacroData(…);while(b!=2&&$!=n&&b!=3)` with `b` pre-set to 2 on successful allocate, so each chunk is sent exactly once and the SetMacroData boolean is never inspected. There is no zero-fill, no relocation, no re-read after write, no size-shrink handling. Zeroing/relocation/resize behavior in the device: HOST-SILENT (the JSON's `"destructiveSemantics": "not established by host code"` is correct).

(c) Chunk GET correlation — KNOWN FROM HOST SOURCE: correlation is only status byte plus command echo. `"retrySetGetWithCmdHeader",(t,r)=>…for(var n=this;r[6-n.hidIndex]!=t[5]||r[1-n.hidIndex]!=161;)r[1-n.hidIndex]==161&&(r[1-n.hidIndex]=160),r=yield n.retrySetGetCheckHeader(t,r),yield n.mySleep(n.commonDelay);return r` and `"retrySetGetCheckHeader",(t,r)=>…if((r[1-n.hidIndex]==161||r[1-n.hidIndex]==2)&&r[6-n.hidIndex]==t[5])return r;for(let o=0;o<5;o++)if(r[1-n.hidIndex]>161){…setReport(t)…getReport(r)…}else if(r[1-n.hidIndex]<161){for(let a=0;a<30;a++)…getReport(r)…`. The size GET uses `retrySetGetCheckMacroHeader`, which additionally accepts status 162: `if((r[1-n.hidIndex]==161||r[1-n.hidIndex]==2||r[1-n.hidIndex]==162)&&r[6-n.hidIndex]==t[5])return r;`. Neither helper compares the reply's macro ID (bytes 6..7), offset (8..11) or count (12) against the request; the UI copies `ce[n*v+V]=C[14+V-e.cardData.hidHelper.hidIndex]` for a fixed `V<v` (50) even on the shorter last chunk. Note the outer `while` in `retrySetGetWithCmdHeader` has no iteration bound in source. Device-side echo guarantees: HOST-SILENT.

(d) Cross-profile DELETE repair — KNOWN FROM HOST SOURCE that the UI repairs only the currently selected profile: `Rn=()=>…e.showSPinDetail=!0,yield e.cardData.hidHelper.DeleteMacro(a),yield dt("Left","leftButtonToolStripMenuItem","btnLeft",a),yield dt("Right",…),yield dt("Middle",…),yield dt("Backward",…),yield dt("Forward",…)` where `dt=(a,t,l,r)=>…s=yield e.cardData.hidHelper.GetButton(e.profileSelectValue,D,v,g,n);let c=s[10-e.cardData.hidHelper.hidIndex];(c==ie.MacroI||c==ie.MacroII||c==ie.MacroIII)&&(s[12-…hidIndex]<<8)+s[13-…hidIndex]==r&&(b=!1),b||(yield un(e.profileSelectValue,l,t))` and `un=(a,t,l)=>…b!=255&&(yield e.cardData.hidHelper.SetButton(a,r,b,D,v),yield st())`. Every GetButton/SetButton uses `e.profileSelectValue`; no loop over other profiles exists. Whether firmware clears stale bindings in other profiles: HOST-SILENT. Nothing CONTRADICTED the review JSON.

Snapshot implementation check: `S/lib/protocols/gwolves-session.ts` and `gwolves-codec.ts` contain no occurrence of `macro`/`Macro`; `compx-codec.ts:289` only comments that macros are excluded. No macro read/allocate/set/delete is implemented in the snapshot.

Unresolved by me: which of the two UI write paths (`An=()=>…e.cardData.nXVI==1?yield Bn():yield Wn()`) contains the allocate/chunk block — the block's function name was cut in my window; the review JSON asserts the nXVI=1 (cm) path.

## (iv) Corrections to prior reports

1. structured.md 3.4 — the GW_056 UI `bc0525c0…` calls `getRippleControl(e.profileSelectValue)` unconditionally but has no `setRippleControl(` call; "verify get/set" resolves to read-only precedent.
2. structured.md T7 — the polling-code gate `yt=a=>{a==32||a==64||a==128?(e.HighSpeedDisable=!0…` is not present in LU `72374ade…` under that literal; only `HighSpeedDisable:d(!1)` exists. Treat the 2K/4K/8K hide rule as unanchored until re-located.
3. structured.md T1 (KO-ONE) — the SDK frames branch on `isNewProtocol` (`n.isNewProtocol?(o[6]=t,o[7]=r):o[6]=r`); the report's fixed `[…,1,v]` layout is only correct if the KO-ONE catalog row has `IsNewProtocol=="1"`, which is outside the snapshot.
4. expanded.md T1 — the descriptor gate `usagePage === 0xFF00` could not be found in the Zaunkoenig HTML by literal grep; also the M3K builder accepts LOD codes 0..3 (`:1295-1298`), wider than the UI's 0..2.
5. native-components.md READY-1/2/3 — the load-bearing primaries (Rival 3 firmware/edevice, Attack Shark desktop bundles, Solaar/OpenMouse sources) are not in the snapshot; those READY items rest on `research/artifacts/*.json` secondary anchors plus the qmk bundle.
6. model-specific.md READY-2 — additional host fact omitted: the Ninjutso configuration GET body is gated by `return p!==f?0:s.slice(9)` (a 16-bit field at 72..74 or 702..704 must match `p`), i.e. the official reader has an echo check the report does not mention.
7. gw056-macro-source-review.json (supplement) — corroborated in every checked field (commands 1/3/129/131/2, BE encoders, reply indices 9..12 and 14, three slots, current-profile-only repair, floor(size/50)+1 read loop). Additional host facts: the UI discards SetMacroData's boolean; `GetMacroByButtonID` is a stub; the SDK `retrySetGetWithCmdHeader` loop has no iteration bound.

## (v) What remains INCOMPLETE (single missing piece each)

- structured.md T1 KO-ONE: the KO-ONE `env-models.json` row value of `IsNewProtocol` (decides profile-byte layout).
- structured.md T6: the LAMZU/WLMOUSE `env-models` rows' `DPIXYEnable` values (not re-read here).
- structured.md T7: the LU anchor for the 2K/4K/8K hyper-mode disable rule.
- structured.md 3.4 GW_056 ripple write: any official call to `setRippleControl` on the GW_056 UI path (none found).
- GW_056 macros (a): device per-slot/total macro byte capacity (no host statement; `Pn()` value unread).
- GW_056 macros (b): device behavior on re-allocate with a different size (zero/relocate/preserve) — no host evidence exists.
- GW_056 macros (c): whether the device echoes macro ID/offset/count in cmd 131/3 replies — host never checks.
- GW_056 macros (d): firmware treatment of macro bindings in non-selected profiles after cmd 2 — host never touches them.
- model-specific.md READY-1: the `sr` buffer-length constant in `5e9ae6ea…` (expected 63) — not re-located by grep.
- model-specific.md READY-2: the operand `p` in the Ninjutso reader's `p!==f?0:s.slice(9)` acceptance test.
- expanded.md T1: the exact Zaunkoenig descriptor-gate statement (`0xFF00` usage page).
- expanded.md T2: K-snake `report_rate` index→Hz table and any reply-header correlation (host uses FIFO).
- expanded.md T3: RAPOO WebHID `receiveFeatureReport` DataView framing (report-ID prefix) and `MOUSE_REPORT` code table.
- native-components.md READY-1: the Rival 3 firmware `.bin`/`.edevice` plaintext in the frozen inputs.
- native-components.md READY-2: the desktop bundle containing `setDPI=async(t,e,i)` (SHA 24b4e84d…) to re-verify the 64-byte SET body layout.
- native-components.md READY-3: the pinned Solaar `settings_templates.py` and OpenMouse `hidpp.ts` files to re-verify byte offsets 48706/133849/45824.

---

# Research Node B (attributed: Research Node B, claude-fable-5-1)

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

---

# Synthesis (attributed: Synthesis Node, claude-fable-5-1)

# Synthesis — Driverless source-verification study (Synthesis Node, claude-fable-5-1)

Everything below is **source-only**. No hardware, no execution, no network. Path abbreviations: `S` = `/Users/milo/Projects/Repos/Driverless/.mouselab-local/audit-snapshots-20260909/official-source`, `N` = `/Users/milo/Projects/Repos/Driverless/.mouselab-local/audit-snapshots-20260909/native-supplement/native`, `P` = `/Users/milo/Projects/Repos/Driverless/.mouselab-local/fable-continuation-20260909/prior-reports`. `B6259` = `N/product-bundles/229/6259.141ba832625a163d2a51.beautified.js`, `B9318` = `N/product-bundles/229/9318.b9cd11bc9a92d890ce50.beautified.js`, `MW229` = `N/product-bundles/229/middleware.beautified.js`, `WEB229` = `S/official/razer/d55c374d7798686faa23823b75a7236cc386acb0810b67afec90216ae8f2a6ea.js` (Synapse Web product-229 module; `WEB229:2` `productId:229,dongleId:230,vendorId:5426,deviceName:"Razer Viper V4 Pro"`).

## Resolutions

**R1 — Razer Smart Tracking readback: Node B vs native-components.md T-5 vs `N/reports/README.md`. RESOLVED (both partly right; scope-dependent).**
- Node B (native supplement only): `[4,11,139]` is a discarded comma-expression, no getter, no caller. Confirmed in primary: `B6259:15535` `Uint8Array([4, 11, 139]), new Uint8Array([4, 11, 11])), ji = "Set Proximity Sensor Lift Setting"`; grep `\.getProximitySensor\w+\(` over all `N/product-bundles/**/*.beautified.js` → 0 hits. `N/reports/README.md:74` (`| Proximity lift setting | — | [4,11,11] |`) agrees for the native module.
- native-components.md T-5 (web bundle): "Lift Setting GET `[4,11,139]`" is **also correct for WEB229**, which Node B did not open. Primary: `WEB229:2` `K=new Uint8Array([4,11,139]),W=new Uint8Array([4,11,11]),Y="Get Proximity Sensor Lift Setting"`; definition `async getProximitySensorLiftSetting(e,t){…a[0]=t,a[1]=n;const r=await e.sendCommand(w.lv,w.Lk,a);return W(r),r}`; decoder `…liftMode:e.data[2],liftHeight:e.data[3]})`; **and it is called**: `const n=await Promise.all([e.getProximitySensorLiftSetting(Ze.N.activeEngine.proximityClassId,Ze.N.activeEngine.pixartSensorId),e.getProximitySensorConfiguration(…)]);…t.isAsymmetric=4===e.liftMode,t.trackingDistance=e.liftHeight+1,0===a.parm1&&0===a.parm2){const e=13,n=12;t.liftOffDistance=e,t.landingDistance=n}else t.liftOffDistance=a.parm1+1,t.landingDistance=a.parm2+1` with fallback defaults `{isAsymmetric:!1,trackingDistance:2,liftOffDistance:13,landingDistance:12}` when `!Ze.N||!Ze.N.activeEngine`, and `console.error("RzDevice: failed to get smart tracking calibration")` on failure.
- Corrected statement: a genuine, called GET for lift setting exists in the **Synapse Web** 229 module; the **Synapse 4 native** 229 module (frozen supplement) has only the SET and hydrates from local store (Node B's `MW229:2566` / `B6259:48291-48293` chain stands). Neither is invented.
- **New UNRESOLVED item surfaced by this cross-check:** the web readback maps liftOff/landing from `parm1`/`parm2` (class-11 decoder `parm0:e.data[2],parm1:e.data[3],parm2:e.data[4]` at `WEB229:2`), i.e. data[3]/data[4], whereas the SET writes liftOff-1/landing-1 at data[2]/data[3] (`B6259:16861-16872` per Node B; `B9318:97-98` confirmed). Either the device GET reply layout differs from the SET layout by one byte, or the vendor readback is off by one. Cannot be settled from source.

**R2 — structured.md T7 hyper-mode polling gate (Node A: "not found in LU"). RESOLVED: anchor misattributed, not fabricated.** Grep across `S/official` finds it only in the **KO-ONE UI**: `S/official/koone/f635560f…870fb831.js:1` `yt=a=>{a==32||a==64||a==128?(e.HighSpeedDisable=!0,e.HighSpeedActive=!1):e.HighSpeedDisable=!1}`. LU `72374ade…` contains only the declaration `HighSpeedDisable:d(!1),trackingModeVisable:d(!1)`. structured.md:183 attributes the fragment to "LU"; that is wrong. Whether LAMZU's UI applies the same rule is UNSUPPORTED (no assignment found).

**R3 — expanded.md T1 Zaunkoenig descriptor gate (Node A: "`usagePage === 0xFF00` not found"). RESOLVED: exists in decimal.** `S/official/zaunkoenig/ca20bc2d…784fb188.html:1030` `if (!device.collections.some((col) => col.usagePage === 65280)) {` followed by `:1032` `"Device firmware too old. parawizard new v0.8.0 or newer is required"`. expanded.md's hex quote is not verbatim; the claim is substantively proven. Node A's "INCOMPLETE" label is withdrawn.

**R4 — structured.md T1 KO-ONE ripple layout. RESOLVED as Node A stated (gate is real, catalog row absent).** `S/official/koone/0a01ddd1…03c2db0f.js:6184` `"setRippleControl",(t,r)=>…o[5]=10,n.isNewProtocol?(o[6]=t,o[7]=r):o[6]=r`; `:6210` `isNewProtocol=p.IsNewProtocol=="1"`. Glob `S/official/koone/*.json` → none, so the KO-ONE `IsNewProtocol` row is not in the frozen inputs. UNRESOLVED for the layout choice; the snapshot's `koone-session.ts:302` new-layout assumption is unanchored by a catalog row.

**R5 — native-components.md T-5 "class 0x0f variant" of the proximity commands.** In the native 229 bundle, class 15 is Chroma (`B6259:14323` `"Get Chroma Region ID List"`, `[80,15,128]`…), no proximity use. In WEB229 the variant exists: `WEB229:2` `he=(new Uint8Array([0,15,139]),new Uint8Array([2,15,11])),De="Set Proximity Sensor Lift Setting"`. Which device class uses it remains UNRESOLVED (as T-5 already said); it is not used by the 229 native module.

**R6 — Node B's "229 takes the high-speed polling branch".** Confirmed by primary: `MW229:2687` `useFeature("isObm", "yes")` (no params) and `MW229:2338` default `isObm = { yes: { macros: true, brightness: true, dpi: true } }` (no `pollingRate`), so in `B6259:47467` `(0, m.g2)() ? getUSBHighSpeedPollingRate(e2) : i2 && i2.yes.pollingRate ? getProfilePollingRate(e2) : getPollingRate()` the second branch is false; `Ze` (`B6259:46358-46364`) returns true for 229 when `isHyperpollingDevice` and `rzDevice.productId === DeviceInfo.productId`, or via dongle with `isHyperpollingWireless`. The `[2,0,142]/[2,0,14]` pair is therefore not the operative pair for 229 through the settings selector. Node B's packet choice is downgraded accordingly (see packets).

## Spot-check results

Node A (6 checked, all pass; one label withdrawn):
1. GW_056 UI has no `setRippleControl(` — grep in `S/official/gwolves/bc0525c0…b7e4.js` → 0; `getRippleControl(e.profileSelectValue),e.RippleControlActive=C,e.cardData.HyperModeEnable&&(` present. PASS.
2. GW macro allocate retry/chunk loop — `bc0525c0…:1` `for(let v=0;v<5&&(r=yield e.cardData.hidHelper.AllocateMacroDataSize(a,A.length),!r);v++);let b=0;r&&(b=2);let D=51;` PASS.
3. `retrySetGetCheckMacroHeader` accepts 161/2/162 — `S/official/gwolves/1af622fa…7ab3.js:6157` `(r[1-n.hidIndex]==161||r[1-n.hidIndex]==2||r[1-n.hidIndex]==162)&&r[6-n.hidIndex]==t[5]` PASS.
4. VGN EEPROM checksum `85-n` — `S/official/eeprom16-vgn/f82162de…1e1.js:106` `i[5]=n,i[6]=85-n;let o=this.getCrc(i);i[15]=o-this.reportId` PASS.
5. Ninjutso reader echo gate — `S/official/ninjutso/0ce0d958…b8c.js:1` `p=r?s.slice(0,71).reduce((l,o)=>l+o):s.slice(0,701).reduce((l,o)=>l+o),i=r?s.slice(72,74):s.slice(702,704);const f=i[1]<<8|i[0];return p!==f?0:s.slice(9)`. PASS, and it resolves Node A's open operand: `p` is the **byte sum of the leading 71 (or 701) bytes** compared to a LE16 trailer — a checksum, not a PID echo.
6. KO-ONE wheel-scroll window options — `f635560f…:1` `windowTimeSelect:[{label:"100ms",value:100},…{label:"1000ms",value:1e3}]` PASS (fills Node A's "not re-read" gap).
Anchor failures: none. Label change: T1-Zaunkoenig "INCOMPLETE" → proven (R3).

Node B (7 checked, all pass; one scope caveat):
1. `Fi` comma-expression at `B6259:15535` — PASS (quoted in R1).
2. No `.getProximitySensor*(` callers in native bundles — PASS for `N/product-bundles`; **does not hold for WEB229** (R1).
3. Transaction ID wrap — `B6259:15895` `31 === this.transactionId && (this.transactionId = 0), this.transactionId++;` PASS; second variant `B6259:20167` `128 | this.transactionId++` PASS; checksum loop `B6259:15891` `n2 = 2; n2 < 88` PASS.
4. `claimInterface: 3` (`MW229:2563`) / `claimInterface: 0` (`MW190:2464`) PASS.
5. Engine chain `B9318:70-98` (`isAsymmetric ? "PresetTrackingEngine" : "SmartTrackingEngine"`, `trackingDistance - 1`, `Preset_Calibration_Hysteresis, 0`, `new Uint8Array([i4, e2])`) PASS; `setProximitySensorLiftSetting` payload `l2[0] = t3, l2[1] = n3, l2[2] = o3, l2[3] = s2` (`B6259:16979`) PASS; enum `B6259:10931` `Universal_Lift_Cut_off: 1, … Preset_Calibration_Hysteresis: 4` PASS.
6. Reset event forces trackingDistance 3 — `B6259:48293` `e4.smartTracking.trackingDistance = 3, it(e4)` PASS.
7. Class-11 state/hardware naming — `B6259:15535` `vi = [3,11,131]` "Get Proximity Sensor State", `mi = [6,11,132]` "Get Proximity Sensor Hardware" PASS (used in C4 below).

## Corrections to prior reports

| Report / id | What was wrong or incomplete | Corrected statement | Anchor |
|---|---|---|---|
| structured.md T7 (line 183) | Hyper-mode disable rule anchored to "LU" | The 32/64/128 polling-code gate is in the **KO-ONE UI** only; LAMZU UI declares `HighSpeedDisable` but never sets it | `S/official/koone/f635560f…:1` `yt=a=>{a==32\|\|a==64\|\|a==128?(e.HighSpeedDisable=!0…`; `S/official/compx-lamzu/72374ade…:1` `HighSpeedDisable:d(!1)` |
| structured.md T1 (KO-ONE) | Fixed `[…,1,v]` layout stated unconditionally | Layout depends on `IsNewProtocol=="1"`; KO-ONE catalog row absent from frozen inputs → layout UNRESOLVED | `S/official/koone/0a01ddd1…:6184` `n.isNewProtocol?(o[6]=t,o[7]=r):o[6]=r`; `:6210` `isNewProtocol=p.IsNewProtocol=="1"` |
| structured.md 3.4 (GW_056 ripple) | "verify get/set" left open | GW_056 UI reads ripple unconditionally; **no** official write precedent | `bc0525c0…:1` `getRippleControl(e.profileSelectValue),e.RippleControlActive=C`; grep `setRippleControl\(` → 0 |
| expanded.md T1 (Zaunkoenig) | Gate quoted as `0xFF00` | Gate is `usagePage === 65280` at HTML line 1030 (same value); also M3K builder accepts LOD 0..3 (Node A `:1295-1298`) | `…784fb188.html:1030` |
| model-specific.md READY-2 (Ninjutso) | Omitted reader acceptance test | Config GET body is accepted only if LE16 trailer at 72..74 (or 702..704) equals the byte-sum of bytes 0..70 (0..700); implement this checksum check before decoding `raw[34]` | `0ce0d958…:1` `p=r?s.slice(0,71).reduce(…)…f=i[1]<<8\|i[0];return p!==f?0:s.slice(9)` |
| native-components.md T-5 (Razer) | Did not distinguish web vs native modules; listed State as `[6,11,132]/[6,11,4]` | `[6,11,132]/[6,11,4]` is "Hardware"; State is `[3,11,131]/[3,11,3]`. GET lift setting `[4,11,139]` exists and is called in WEB229 but is a dead literal in the native 229 module. `proximityClassId=0`, `pixartSensorId=4` now located for the native engine (T-5 listed as unknown) | `B6259:15535`; `B9318:79` `this.pixartSensorId = a.CALIBRATION_SENSOR_ID.Avago_Proximity_sensor, this.proximityClassId = a.SURFACE_CALIBRATION_CLASS_ID`; `B6259:10923` `o = 0`, `Avago_Proximity_sensor: 4` |
| native-components.md READY-1/2/3 | Presented as READY on primaries not in the frozen set | Rival 3 firmware/edevice, Attack Shark desktop bundles, Solaar/OpenMouse sources are absent; these rest on `S/research/artifacts/*.json` (Node A, uncontested) | Node A glob results; `steelseries-round2.json:91,112-113`; `hidpp-extended-dpi.json:193-203` |
| `N/reports/README.md:74` (derived note) | GET column "—" for lift setting | Correct for the native module; incomplete as a protocol statement because WEB229 binds and calls `[4,11,139]` | `WEB229:2` (R1) |

## Prioritized implementation packets

All packets: source-only; no physical verification. "Store-only" means the value may be persisted by Driverless but must not be displayed as device state.

**P1 — Finalmouse Bhop scroll mode/timeout (model-specific.md READY-1; Node A proven).** Scope: Finalmouse devices already in `finalmouse-codec.ts`, FW ≥ 8.0.3 (`10d1cf9c…` `V(i(_),"8.0.3")`). READ: cmd 0x17 (`In`) → byte0 = mode {OFF:0,UP:1,DOWN:2,BOTH:3}; cmd 0x18 (`Tn`) → byte0×100 = timeout ms. WRITE: `[len+2, 0x80|cmd, len, payload]` (`ir`), 0x17 `[mode&255]`, 0x18 `[round(ms/100)&255]`. PRESERVATION: single-field commands; none. UNKNOWN-STATE: n/a (GET exists). Gating: identity per existing codec; FW gate 8.0.3. Missing: `sr` buffer length constant (expected 63) not re-located.

**P2 — Keychron/Nape layer orientation (READY-3).** Scope: `nape-codec.ts` devices. READ: `[0xa7,0x38,layer]` → degrees = 45×reply[2]. WRITE: `[0xa7,0x39,layer,deg/45]`. PRESERVATION: none. UNKNOWN-STATE: n/a. Gating: existing identity; layer index range UNSUPPORTED beyond UI usage. Missing: none blocking.

**P3 — Ninjutso Slam-Click / button delay (READY-2).** Scope: `ninjutso-codec.ts` devices. READ: existing config GET, `raw[34]` (= 9+25), **after** verifying the byte-sum trailer (`p!==f?0`). WRITE: feature report 5, `t[0]=36,t[3]=1,t[5]=a,t[6]=1,t[8]=r` (`D`), UI order `[2,1,0]`/`[0,1,2]` labels L/M/H. PRESERVATION: none in that frame. UNKNOWN-STATE: n/a. Gating: existing identity. Missing: which of the two slice offsets (72 vs 702) applies per device (`r` flag).

**P4 — LAMZU/WLMOUSE ripple control (structured.md T1).** Scope: CompX devices with `IsNewProtocol=="1"`. READ: `[0,0,2,2,1,0x8a,profile]` → value at index 8-hidIndex (new) / 7-hidIndex (old). WRITE: `[0,0,2,2,1,0x0a,profile,v]` (new) / `[…,0x0a,v]` (old). PRESERVATION: none. UNKNOWN-STATE: n/a. Gating: `isNewProtocol` per catalog row; **KO-ONE excluded** until its row is found (R4); **GW_056 read-only** (no write precedent). Missing: KO-ONE `IsNewProtocol`; EEPROM-class second `getRippleControl` routing not implemented.

**P5 — CompX 19-length DPI stage colors (T3), competitive/FixedFPS (T4), wheel scroll (T5), DPIXY (T6), Hyper+Tracking (T7).** All GET/SET pairs proven in SDK (Node A table). Coupling rule for T7 from LU: disabling hyper writes tracking=0 and disables the tracking toggle when `vid!=13652`. UI hide at 2K/4K/8K is **KO-ONE-only** (R2); do not apply to LAMZU without a new anchor. T6 gating requires `DPIXYEnable` rows (not re-read). UNKNOWN-STATE: n/a (all have GETs).

**P6 — VGN "jm" class ripple/debounce via EEPROM (T2).** Scope: VGN devices with `serveProvider:"jm"`, wired-only gate per UI. WRITE: `setDeviceEepromValue(addr,n)` frame `[7,0,addr>>8,addr&255,2,n,85-n,…,239]` with CRC at [15]; Ripple=177, Debounce=169 (0..20 ms). READ: `getDeviceEepromValue` counterpart — not re-verified by either node → until anchored, treat as **store-only** and refuse to display as device state. Missing: the GET helper anchor and class membership byte-by-byte.

**P7 — Razer Viper V4 Pro (Synapse app-id 229; NOT a USB PID) polling rate.** Scope: physical IDs only from INF `HID\VID_1532&PID_00BE/00BF` (`N/reports/razer-filter-driver-pid00be.md:15-21`); interface index 3 (`MW229:2563`); report ID 0, 90-byte body, XOR bytes 2..87 at [88], txn 0..31, reply match on bytes 1/6/7, status 2 = success. Operative pair for 229 via selector: **high-speed `[2,0,192]` GET / `[2,0,64]` SET**, payload `[profileId, enum]` with `1=8000,2=4000,4=2000,8=1000,16=500,32=250,64=125` (`CMN229:26`; R6). Fallback pair `[2,0,142]/[2,0,14]` enum `1,2,3,4,5,8,10` (`B6259:13492-13523`) only if `isObm.yes.pollingRate` is set — not the case for 229. PRESERVATION: none (full 2-byte write). UNKNOWN-STATE: n/a. Gating: wired vs dongle by `productId !== DeviceInfo.dongleId`; no firmware gate found. Missing: browser reachability of interface 3 feature reports (explicitly not inferred); `options.pollingRate` for profile-apply path.

**P8 — Razer 229 Smart Tracking (lowest confidence; write chain proven, read chain web-only, one layout conflict).** WRITE: `[3,11,3]` `[0,4,1]` → `[4,11,11]` `[0,4,1,trackingDistance-1]` (smart) or `[4,11,11]` `[0,4,4,0]` then `[10,11,5]` `[0,4,liftOff-1,landing-1,0…]` (asymmetric) (`B9318:81-105`). READ (from WEB229 only): `[4,11,139]` `[0,4]` → `isAsymmetric = liftMode==4`, `trackingDistance = liftHeight+1`; `[10,11,133]` → liftOff/landing from `parm1+1`/`parm2+1` with 0/0 → defaults 13/12. PRESERVATION: none. UNKNOWN-STATE: if the `[4,11,139]` GET is not issued or fails, treat as **store-only** (mirrors native module behavior, defaults 2/13/12, 3 after reset event). Gating: as P7; `proximityClassId=0`, `pixartSensorId=4`. Missing: resolution of the parm index conflict (R1); web engine's classId/sensorId values (grep `pixartSensorId=` in WEB229 → none).

**P9 — GW_056 macros (supplement JSON; Node A corroborated).** Not ready for implementation: capacity, re-allocate semantics, reply echo guarantees and cross-profile cleanup are all HOST-SILENT. If pursued: allocate cmd 1 (BE16 id, BE32 size), chunk cmd 3 (51-byte chunks), size GET 129, chunk GET 131, delete cmd 2; correlation is status byte + command echo only; UI repairs only the selected profile.

## Unsupported / unresolved

- UNRESOLVED: KO-ONE `IsNewProtocol` value (R4); Razer web readback parm1/parm2 vs SET data[2]/data[3] (R1); which device class uses `[2,15,11]` (R5); LAMZU 2K/4K/8K hyper hide rule (R2); Node B's `128 | txn` framing owner and batch path; action-type names `i.Td1/i.ncf/i.tVX`; `g=[0,128,129,130]` semantics; Node A's GW UI write-path (`Bn` vs `Wn`) hosting the allocate block.
- UNSUPPORTED: browser (WebHID) access to Razer interface 3 / report ID 0; any Razer USB PID beyond INF strings; device-side macro capacity/relocation/echo behaviour; VGN EEPROM GET readback; Attack Shark 64-byte SET body layout, Rival 3 firmware offsets, HID++ 0x2202 byte offsets (primaries absent from the frozen set; artifact-only); `sr`=63 constant; meaning of Razer indicator-LED enum values.
- SOURCE-ONLY: every statement in this synthesis and in both node reports. No physical verification occurred anywhere in this study.

## Status statement

Both node reports are retained in full and attributed. No anchor from either node failed a primary-source check; two of Node A's "not found" labels (T7 gate, Zaunkoenig gate) are resolved as misattributed/decimal rather than missing, and Node B's "no lift-setting GET anywhere" is narrowed to the native supplement because the frozen Synapse Web 229 module (`WEB229`) binds and calls `[4,11,139]`. Highest-confidence packets are P1-P5 (official SDK/UI GET+SET pairs with verbatim anchors); P6-P9 carry explicit store-only or unresolved conditions. Read-only study; no files written, no code executed, no hardware or network touched.
