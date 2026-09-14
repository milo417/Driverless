# Driver research: Finalmouse / Ninjutso / Pulsar / Keychron M6+Nape (snapshot 2026-09-09)

Scope note: all facts below come from files under `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/`. Fresh official sources are cited by URL + SHA-256 + unique symbol anchor; no code was executed. "Base settings present" (LOD, MotionSync, etc.) was not treated as completeness evidence.

## 0. READY tasks (return these first)

### READY-1 Finalmouse Bhop Mode + pass-through window (all 5 PIDs, ULX+SLX)

Two scalar GET/SET commands with framing identical to the already-implemented LOD (0x15) / MotionSync (0x12) path.

Wire (fresh `https://xpanel.finalmouse.com/_app/immutable/chunks/Do-R1UTi.js`, SHA `5e9ae6ea31c1a47e52ff202a1041cdfbf7a24d8a5db9239610f17b10bdc26ea6`, 33830 B):
- Enum anchors: `CMD_ID_JSCROLL_MODE=23`, `CMD_ID_JSCROLL_TIMEOUT=24`.
- SET mode: `function pr(e,t){return s(e,i,23,[t&255])}`; SET timeout: `function gr(e,t){return s(e,i,24,[Math.round(t/100)&255])}`.
- GET: `function In(e){return s(e,i,23)}`, `function Tn(e){return s(e,i,24)}` (empty payload).
- Framing: `function ir(e,t){const r=p(sr),n=t?t.length:0;if(r[0]=2+n,r[1]=128|e,r[2]=n,…r.set(u,3)` → 63-byte payload `[len+2, 0x80|cmd, len, payload…]`; output/input report IDs 4/5 (ULX) and 1/2 (SLX) as today (`function or(e,t){return N(e.type)?J:t}`).
- Decode (dispatcher): `case D.CMD_ID_JSCROLL_MODE:{const n=C(r);…mode:n}` and `case D.CMD_ID_JSCROLL_TIMEOUT:{const n=C(r);…timeout:n*100}` with `function C(e){return e.length>=1?e[0]:null}` → one value byte; timeout byte × 100 = ms.
- No SET acknowledgement (same as LOD).

Values (fresh `chunks/ZBMmZATE.js`, SHA `e1f84f6a019215e037628b13786cf64a4b28e7bab390bedd9aade5cb5b23977e`, 1989 B): `O={OFF:0,UP:1,DOWN:2,BOTH:3},Y={[O.OFF]:"OFF",[O.UP]:"SCROLL UP",[O.DOWN]:"SCROLL DOWN",[O.BOTH]:"BOTH"}`.
Page (fresh `nodes/20.3PJEcLB7.js`, SHA `10d1cf9c44c8816f744a58bb577aaef408059a1f5b4c75e1cd4ef88afa998668`, 5407 B): `P=[0,1,2,3].map(e=>ie[e]),D=[100,500,1e3,1500]`; handlers `function F(e){i(h)!==e&&re(e)}function R(e){i(f)!==e&&ae(e)}` where `re`=`ks` (setTScrollMode) and `ae`=`Bs` (setTScrollTimeout) per export map `ks as j, Bs as k`. Gate: `const G=Q(()=>i(C)||V(i(_),"8.0.3"))` with `C=oe(device)`=ZBMmZATE `function K(s){return s===null||r(s)}` (SLX or unknown always enabled; ULX needs firmware >= 8.0.3, text `Need firmware version 8.0.3 or higher`). Nav entry `{link:"/tournament-scroll",name:"Bhop Mode",icon:"tscroll"}` in `nodes/2.DoOFwEnu.js` (SHA `6b97d50e…`) has no family restriction.

Implementation:
- `lib/protocols/finalmouse-codec.ts`: extend `FinalmouseRead` with `'bhop-mode' | 'bhop-passthrough'`; `finalmouseCommand` returns 0x17 / 0x18 (both families); scalar decode path (1 value byte) for both; `encodeFinalmouseWrite`: mode integer 0..3 → `[03, 0x97, 01, mode]`; passthrough ms ∈ {100,500,1000,1500} → `[03, 0x98, 01, ms/100]` (bytes 1/5/10/15). Add `FINALMOUSE_BHOP_MODES=[0,1,2,3]`, `FINALMOUSE_BHOP_WINDOWS_MS=[100,500,1000,1500]`.
- `lib/protocols/finalmouse-session.ts`: add both keys to `Snapshot`/`sameSnapshot`/`AdvancedRead`; probe them at first connect with the existing optional-probe policy (absent/malformed reply after successful send hides only that field; failed/hanging send still terminal; later reads strict). Publish `settingGroups` (shape from `lib/protocols/settings-types.ts`): group `bhopMode` field `mode` (kind number, options [0,1,2,3], optionLabels OFF/SCROLL UP/SCROLL DOWN/BOTH) and separate group `bhopPassthrough` field `passthroughMs` (unit 'ms', options [100,500,1000,1500]); hide a group when the raw value is outside its option set but keep the raw byte in the private snapshot for preservation checks. Add `setSettingGroup(id, values, consent)` routing `bhopMode`→`setValue('bhop-mode', values.mode)` and `bhopPassthrough`→`setValue('bhop-passthrough', values.passthroughMs)` so `lib/protocols/hardware-commands.ts` (`kind:'settingGroup'`) works unchanged. Two groups keep the repo rule of exactly one SET per action. Readback unchanged: displayed snapshot match → preflight GET snapshot → SET → 30 ms local guard → target GET → full snapshot must equal expected with all other established fields preserved.
- Tests `tests/hid-finalmouse.test.mjs`: vectors `encodeFinalmouseRead('slx','bhop-mode')` = `[2,0x97,0,…]`, write mode 2 = `[3,0x97,1,2]`, write 500 ms = `[3,0x98,1,5]`; decode `[3,0x98,1,10]` → 1000; reject mode 4/-1/1.5 and ms 250/0 with zero I/O; synthetic `Device.respond` gains `bhop`/`window` fields for 0x17/0x18; update the existing exact send-order assertions (`[0x90,0x91,0x95,0x92]` sequences now add 0x97,0x98); absent/malformed optional probe hides only that group; unknown raw (mode 7, window byte 3) hidden and preserved across a DPI write; write success without SET reply; ignored SET / target drift / unrelated drift fail closed; ULX report IDs 4/5.
- Docs: `docs/reverse-engineering/finalmouse-advanced-controls.md`, `lib/protocols/README.md` row, `lib/protocols/adapter-metadata.ts` `adapterFunctions` text. Firmware gate is not verified by Driverless (no FW query); the probe policy stands in for it and this must be stated.

### READY-2 Ninjutso Sora V2 Slam-Click level (all 9 PIDs, AE11–AE16 / AE1C / AE8C / AE8A)

Wire (fresh `https://www.ninjaforce.co/_nuxt/BiYPX5p0.js`, SHA `cd9cf8fdfb6f96e62d9bef64e6bce179364fa4e0f9b37f23a74f4b2f7e296da3`, 4856 B):
- SET: `async function D(e,a,r){const t=new Uint8Array(31);t[0]=36,t[3]=1,t[5]=a,t[6]=1,t[8]=r,await e.sendFeatureReport(5,t)}` (export `D as h`). Feature report 5, 31 payload bytes `[0x24,00,00,01,00,profile,0x01,00,level]`. Note byte 6 is 1, not the 22 used by the other setters.
- GET: existing configuration read (report 4, opcode 0x26); fresh `C1GOt8qE.js` (SHA `0ce0d958…`): `d.value=a[25]` where `a=s.slice(9)` → raw offset 34 (already exposed as `buttonDelayRaw` by `inspectNinjutsoV2Configuration` in `lib/protocols/ninjutso-codec.ts`).
- Values/UI (fresh `wgi1tQam.js`, SHA `acfebcf4b26f7fe9cd00dc361d1a1554fd187d05e9614c0f1eb1fa8321aa3f07`, 12799 B): handler `async function N(l){l!==I.value&&(await Me(c.value,f.value,l),I.value=l)}` (`Me` = BiYPX5p0 `h`); buttons `w([2,1,0],…onClick:x=>N(s)` in the 3950 branch and `w([0,1,2],…onClick:x=>N(s)` in the plain branch. Labels (fresh i18n `DGvoHwBh.js`, SHA `d28b99135d0dcb6fb35090cf489abf9db69b91352e97c9cb3796c8caa22c9483`, 21556 B): en `btnDelay:{title:"Slam-Click",label:["L","M","H"]}`, zh `btnDelay:{title:"防误触发",…label:["低","中","高"]}` (default low; anti-mistrigger level, not a millisecond debounce).
- No ACK; readback = repeated full configuration GET (existing).

Implementation:
- `lib/protocols/ninjutso-codec.ts`: `encodeNinjutsoV2ButtonDelayWrite(profile:0|1|2, level:0|1|2)` → `data.set([36,0,0,1,0,profile,1,0,level])`.
- `lib/protocols/ninjutso-session.ts`: in `readSnapshot` add `settingGroups:[{id:'slamClick',label:{zh:'防误触发',en:'Slam-Click'},section:'performance',fields:[{key:'level',label:{zh:'档位',en:'Level'},kind:'number',current:values.buttonDelayRaw,min:0,max:2,step:1,options:[0,1,2],optionLabels:{0:{zh:'低',en:'L'},1:{zh:'中',en:'M'},2:{zh:'高',en:'H'}}}]}]` only when `buttonDelayRaw ∈ {0,1,2}`; add `change` kind `'button-delay'` with `expected.raw[34]=level`; add `setSettingGroup(id,values,consent)` (only `slamClick`). Preservation: `configurationSettings(raw)` already covers raw 34 (body index 25), so every other byte is verified unchanged.
- Tests `tests/hid-ninjutso.test.mjs`: vector `[36,0,0,1,0,2,1,0,2]` for profile 2 level 2 (assert byte 6 === 1); reject 3/-1/1.5/NaN with zero I/O; fixture `NinjutsoDevice.sendFeatureReport` add `if(data[0]===36){assert.equal(data[5],this.profile);assert.equal(data[6],1);this.raw[34]=data[8];}` and add 36 to the `writes()` filter; per-PID loop: 2→0→1 updates raw[34] only; no-op sends nothing; raw[34]=7 hides the group and is preserved across a MotionSync write; `ignoreWrite` → `/readback/` rejection; stale/queued/profile/paired-change faults produce no false success.
- Docs: `docs/reverse-engineering/ninjutso-advanced-controls.md` (replace "button delay excluded" paragraph), README row, adapter-metadata text.

### READY-3 Keychron Nape Pro per-layer orientation (3434:0440 wired; D026 receiver with one active 0440)

Wire (fresh `https://launcher.keychron.com/main.66f2309431d82464.js`, SHA `1156d960dc55e42b475615a0e48ab40b1f7f56b21fe06edac94140121f1715d8`, 5654315 B; evidence span "Nape orientation commands" 1899001..1900625 in `research/artifacts/keychron-atk-vgn-round2.json`):
- Enum anchors: `KC_USER_CMD_NAPE_GET_ORI=32`, `KC_USER_CMD_NAPE_SET_ORI=52`, `KC_USER_CMD_NAPE_GET_LAYER_ORI=56`, `KC_USER_CMD_NAPE_SET_LAYER_ORI=57`, `KC_USER_CMD_NAPE_SET_LAYER=45`.
- SET layer orientation: `setLayerAngle(nt,Tt){…const fn=new Uint8Array(32);fn[0]=167,fn[1]=y.D_.KC_USER_CMD_NAPE_SET_LAYER_ORI,fn[2]=Tt,fn[3]=nt/45,this.action.write(0,fn)` → report 0, 32 bytes `[0xa7,0x39,layerIndex0,degrees/45,0…]`. The official code subscribes to an echo `167===Jn[0]&&Jn[1]===…SET_LAYER_ORI`; Driverless must still verify by GET.
- GET layer orientation: `getLayerAngle(nt){…next:fn=>{Tt.next(45*fn[2])…}…St[0]=167,St[1]=…GET_LAYER_ORI,St[2]=nt` → already implemented as `NAPE_COMMAND.layerOrientationGet=0x38` in `lib/protocols/nape-codec.ts`.
- Options: 0..315 step 45 (already in `NapeDeviceState.orientation.options`).

Implementation:
- `lib/protocols/nape-codec.ts`: `encodeNapeLayerOrientation(layer0:number, degrees:number)` → `encodeNapeCommand(NAPE_COMMAND.user, NAPE_COMMAND.layerOrientationSet, [layer0, degrees/45])`; validate layer0 0..7 and degrees ∈ {0,45,…,315}.
- `lib/protocols/nape-session.ts`: add `setLayerOrientation(layer:number /*1-based*/, degrees:number, consent)` (and `setSettingGroup` with groups `orientationLayerN`, one field `degrees`, options [0..315], so the shared settingGroup UI path works). Use existing `write(shown, build)`; `expected.layerOrientations[layer0]=degrees`. Coupling to `currentOrientation` (A7/20) when `layer0===currentLayer` is NOT established: implement the post-write compare to accept `currentOrientation ∈ {old, degrees}` for that single case and record which occurred; all other layers and fields must be byte-identical. Reject `layer > layerCount` with zero I/O.
- Tests `tests/hid-nape.test.mjs`: fixture `case 0x39: if(!this.ignoreWrite)this.layerAngles[p[2]]=p[3]; this.afterWrite?.(); if(!this.ack)return; break;` and add 0x39 to `mutations()`; wired+receiver set layer 2 → 90 gives `layerAngles=[0,2]`, `orientation.layers[1].degrees===90`, stages/rates untouched; invalid degrees 30/360/-45 and layer 0/3/1.5 → zero I/O; `ignoreWrite` → `/readback mismatch/`; ack-only (`ack=true`, `ignoreWrite`) still fails; receiver slot change → `/changed since display|exactly one/`; queued edits keep their own snapshot; no-op no SET.
- Docs: `docs/reverse-engineering/keychron-atk-vgn-round2.md` (Nape section), README row, adapter-metadata text.

## 1. Feature matrix

Legend: IMPL = current implemented; SRC = current source-only (fresh official file establishes wire); HIST = historical evidence only (not in fresh graph); ABS = absent/unknown.

### Finalmouse (adapter `finalmouse-xpanel-config`; `lib/protocols/finalmouse-{codec,session}.ts`)
| Feature | ULX 361d:0100 | SLX 0300/0301/0310/0311 | Status / anchor |
|---|---|---|---|
| DPI (GET 3 / 0x10; SET 0x10), polling (GET 4 / 0x11; SET 0x11) | IMPL | IMPL | fresh Do-R1UTi `CMD_ID_DPI=16`, `CMD_ID_POLLING_RATE=17`, `CMD_ID_ULX_GET_DPI=3`, `CMD_ID_ULX_GET_POLLING_RATE=4` |
| LOD 0x15, MotionSync 0x12 | IMPL | IMPL | `CMD_ID_LOD=21`, `CMD_ID_HW_MOTION_SYNC=18` |
| Bhop mode 0x17 / pass-through 0x18 | SRC (FW>=8.0.3 gate) | SRC | READY-1 |
| Dongle LED indicator mode 0x14 / color 0x36 (receiver PIDs only, `needsDongle`) | SRC | SRC | `function Ar(e,t){return s(e,i,20,[t&255])}`, `function _n(e){return s(e,i,20)}`, `function Dn(e,t,r,n){return s(e,i,54,[t&255,r&255,n&255])}`, `function ln(e){return s(e,i,54)}`; page `nodes/8.doANAXBT.js` (SHA `1caeb921…`): modes `x.OFF/BATTERY/CUSTOM/TMR_DS` (0/1/2/4), TMR_DS `slxOnly:!0`, ULX CUSTOM labelled "Solid White" (`U={...L,[_.CUSTOM]:"Solid White"}`); handlers `ws`→`setIndicatorMode`, `ys`→`setIndicatorColor`. Missing: body of color decoder `fn(r)` (dispatcher `case D.CMD_ID_INDICATOR_COLOR:{const n=fn(r)…}`). |
| Per-profile dongle LED data 0x3d (61) | SRC | SRC | `rn(e,t){return s(e,i,61,[t.id&255,t.mode&255,t.brightness&255,t.r&255,t.g&255,t.b&255])}`, GET `tn(e,t){return s(e,i,61,[t&255])}`, decode `nn`: `{id,mode,brightness,r,g,b}`; depends on profile state → excluded for now |
| Profiles: select 0x39, enable 0x3f, name 0x3e | SRC | SRC | `Kr(e,t){return s(e,i,57,[t&255])}`, `Xr(e){…{active:e[0],count:e[1]}}`, `Jr(e,t,r){return s(e,i,63,[t&255,r?1:0])}`, `zr`→`{active,count,enabledMask}`; profile data 0x3a has no dispatcher case → still excluded (changes many settings) |
| Firmware strings 12/10/11/39 (read-only) | SRC | SRC | `case D.CMD_ID_MOUSE_FW_VERSION:{const n=W(r)…version:n}`, `function W(e){return e.length>0?Xe(e,0):null}`; `Xe` body not yet extracted → see research R-F1 |
| Click mode 0x1f (31), TMR actuation 0x35, TMR MSP 0x37 | SRC (ULX TMR only, polled when `_t(K.get())`) | ABS | `Cr(e,t,r){return s(e,i,31,[t&1,r&1])}`, decode `Pr`: `{modeR:e[0],modeL:e[1]}` |
| Sleep | ABS | ABS | no sleep command in enum; 0x18 is Bhop timeout |
| PerfectPolling | explanatory UI only (`nodes/14.Dg50nM0P.js`, SHA `028fdc0f…`) | same | not a writable feature |
| Debounce / angle / ripple | ABS | ABS | no enum entry |

### Ninjutso (adapter `ninjutso-sora-v2`; `lib/protocols/ninjutso-{codec,session}.ts`)
| Feature | AE11–AE13 / AE1C / AE8C (3395) | AE14–AE16 / AE8A (3950, "8K") | Status / anchor |
|---|---|---|---|
| DPI table (5), active stage (14), polling (6, receivers only), LOD (10), MotionSync (23) | IMPL | IMPL | fresh BiYPX5p0 `d`/`g`/`B`/`N`/`P`; all still `t[6]=22` |
| Slam-Click level (36, byte6=1) | SRC | SRC | READY-2 |
| System mode (11) | SRC, inconsistent | SRC, inconsistent | SET `M`: `t[0]=11,…t[8]=r` with UI `Se(c,f,l?2:1)` (2=Competitive/on, 1=Highspeed/off); GET `m.value=a[21]===1` (raw 30). SET 1/2 vs GET `===1` do not agree; UI enabled only on receivers `productId===44572||44684||44682` and only when rate code 0 (`disabled:t(k)>0||!t(ee)`), forced displayed ON when rate>0. i18n: `systemMode:{title:"System Mode",openInfo:"Competitive",closeInfo:"Highspeed"}`. NOT READY → R-N1 |
| Angle tune (45) | ABS (UI hidden) | SRC, sign unresolved | SET `j`: `t[0]=45,…t[8]=r`; UI slider `min:-30,max:30` → `ze(c,f,b)`; GET `r.value&&(A.value=a[26])` (raw 35, unsigned). Negative values are written via Uint8Array truncation (−10 → 246) and read back unsigned; official UI round-trip is inconsistent → R-N2 |
| Sleep | ABS | ABS | no V2 opcode; i18n `sleep:{title:"Sleep Time"}`, `hyperClick`, `optical` belong to the Sora V3 page (`aVVT3wpv.js`, SHA `a33ba433…`: `a.setMode(s?1:0)`, `a.setOptical(s?1:0)`), V3 PIDs not admitted |
| Profile select (12: `r[0]=12,r[3]=1,r[6]=22,r[8]=profile`), reset (25), pairing (41), buttons (1), macros (report 4 opcode 7/16) | SRC | SRC | excluded by policy (reset/pairing) or unestablished layout (buttons/macros) |

### Pulsar (adapter `pulsar-vmouse-config`; `lib/protocols/pulsar-vmouse-{codec,session}.ts`)
| Feature | eS Xlite 3710:9604 / 5602 (vMouse) | cMouse PIDs (60+ 3710:xxxx, 3554:F40A) | zywoo 3710:5405 / 7401 (+7402, 2e3c:af01) |
|---|---|---|---|
| Official routing today | HIST — fresh `https://bbb.pulsar.gg/cfg.json` (SHA `42fc71866ac73c11a6ce9fbe948283105cf53a62cb63c133db56299b074648a7`, 3349 B) has routers `/cMouse`, `/sKey`, `/zywoo`, `/nKey` only; no `/vMouse` entry and no 9604/5602; `https://bbb.pulsar.gg/vMouse/` returned the 612-B home shell (SHA `a03be8de…`) | current (`cMouse/js/app.7df3eacb.js`, SHA `bcd4de34…`, 299467 B) | current (`zywoo/assets/index-0625d99c.js`, SHA `35ae7ed5e1c7136c12a63d432f764eff19636930b151d832567efe0d90b5b978`, 740807 B) |
| DPI stages/active/polling/LOD/MotionSync | IMPL (from historical `index--Ohq-9Y9.js`, SHA `a27c8ce5…`, not in fresh graph) | SRC (flash read/write cmd 8/7; offsets rate 0, count 2, active 4, LOD 10, DPI 12, debounce 169, MotionSync 171, sleep 173 per `docs/reverse-engineering/pulsar.md`; checksum `function ns(e){for(var t=0,s=0;s<e.length-1;s++)t+=e[s];return t&=255,t=85-t,t}` then `s[15]=i-gt`); usage page unestablished | ABS — WebHID filter `{vendorId:14096,productId:21509,usagePage:1,usage:0}` / `29697`; transport `Z=new Uint8Array(32);Z[0]=P,Z.set(q.subarray(0,31),1);await X.sendReport(0,Z)`; enum `HCTN_Version=160,HCTN_PairingKey=161,HCTN_NoMouse=163,HCTN_GetRssi=164,HCTN_FactoryTest=165,HCTN_Timeout=166,HCTN_Pending=167`; settings command table not extracted |
| Debounce / angle / sleep | HIST source contains fields, semantics unestablished (excluded) | SRC (offsets above) | ABS |

### Keychron M6 (adapter `keychron-m6-config`; `lib/protocols/keychron-{codec,session}.ts`) — launcher protocol "8k" = `colls.mouse` (FFC1 request filter `{usage:1,usagePage:65473}`; `if(this.colls.mouse)G=(0,m.of)({protocol:"8k",…})`)
| Feature | 3434:d060 wired / d029 receiver | Status / anchor (fresh main.js) |
|---|---|---|
| DPI table 0x40, polling 0x41, receiver slots 0x03 | IMPL | `He[0]=64,He[1..3]=level,…He[14]=levelNum,write(181)`; `He[0]=65,…He[9]=levelNum,write(181)`; `Pe[0]=3,write(181)` |
| Sleep 0x0a | SRC | `class rn{…get(){…report$.pipe(filter(He=>10===He[0])).subscribe(He=>{Te.next({time:He[2]})…});const Pe=new Uint8Array(20);Pe[0]=10,Pe[1]=2,this.action.write(181,Pe)…}set(Te){…filter(qe=>228===qe[0]&&10===qe[2])…He[0]=10,He[1]=1,He[2]=Te||255,this.action.write(181,He)`; `class dr…get(){switch(protocol){case"8k":return new rn(this.action).get()…}`; range from tool schema `"Timeout range: 1-240 minutes. Only works on 8k protocol mice."` `min(1).max(240)`. Two checks outstanding → R-K1 |
| Per-button debounce-like 0x0b | SRC | GET `Pe[0]=11,Pe[1]=2` → bits `He[2]` (left/…/forward/backward), `time:He[3]`; SET `qe[0]=11,qe[1]=1,qe[2]=Te||17,qe[3]=Pe||0` (units unknown) |
| Sensor/angle 0x42 (8k variant) | SRC | `He[0]=66,He[9]=Te.enable?2:0,He[10]=Te.angle,write(181)` (angle-snapping style; GET not located) |
| 0x43, 0x45, 0x4a/0x4b (separate polling table), 0x59 Motor8K, 0x69, lighting 0x12/0x18/0x21–0x24/0x27/0x28 | SRC | command list from `new Uint8Array(20);X[0]=…;write(181)` windows; per-device feature JSON not in snapshot → gates ABS |

### Keychron Nape Pro (adapter `keychron-nape-pro`; `lib/protocols/nape-{codec,session,candidates}.ts`)
| Feature | 3434:0440 / d026 | Status |
|---|---|---|
| Firmware A1, layer count 0x11, current layer A3, receiver B2, DPI A7/21..24/3c, polling A7/0d/0e, orientation GET A7/20 and A7/38 | IMPL | fresh enum confirms 32/33/34/35/36/60 |
| Layer orientation SET A7/39 | SRC | READY-3 |
| Current orientation SET A7/34 (52) | SRC | `set(nt){…St[1]=…SET_ORI,St[2]=nt/45` — relation to per-layer value unestablished |
| Layer switch A7/2d (45) | SRC | `St[1]=…SET_LAYER,St[2]=layer` — side effects on DPI/orientation snapshot unestablished |
| Gestures 41/42, tap-holds 37/38/47, combos 39/40/46, profile 43/44, battery 48/49 | SRC | command builders present; layouts partially visible (`SET_GESTURE` four LE16 keycodes) |

## 2. Prioritised remaining tasks and research instructions

Priority after READY-1..3:

R-F1 Finalmouse firmware telemetry (read-only; unlocks the official 8 kHz and Bhop gates). Grep `official/finalmouse/5e9ae6ea…js` for `function Xe(` to get the string decoder used by `W`; commands: mouse 12 (`Mn`? no: `function Mn(e){return s(e,i,32)}` is UPTIME; firmware getters are `requestMouseFwVersion→…` — extract `function [A-Za-z]+\(e\)\{return s\(e,i,12\)\}` and 10/11/39). Then add `telemetry.firmware` and replace the "8 kHz observed in session" heuristic with the official rule (`starts with "8."`).

R-F2 Finalmouse dongle LED mode/color (receiver PIDs): extract `function fn(e)` (INDICATOR_COLOR decoder, expect 3 bytes) and confirm GET 20/54 reply lengths; then implement as two settingGroups (`indicatorMode` options [0,1,2,(4 SLX only)], `indicatorColor` r/g/b 0..255) with the LOD-style probe/readback.

R-K1 Keychron M6 sleep (1–240 min): before implementing, (a) confirm in the "8k" transceiver span 1963062..1967350 of main.js which input report ID carries a B5 `[0x0a,0x02]` reply (expected B6, as for the 03 identity query already implemented in `lib/protocols/keychron-session.ts` `receiverIdentity()`); (b) locate the "8k" B4 status parser (the class whose `get()` writes `Pe[0]=6` on report 179 and reads `127&…[19]`) and check whether any decoded field is sleep; if sleep also lives in B4 the full-status preservation compare in `keychronConfigurationKey` needs the identified offset excluded from the "unrelated change" rule. Then implement: GET B5 `[0x0a,0x02,0…]` (20 bytes) → reply byte0 0x0a, byte2 minutes; SET B5 `[0x0a,0x01,minutes]` (minutes 1..240; never send 0/255), ack first byte 0x0a or 0xE4; verify with two independent GETs plus unchanged B3/B4 status and B5/03 identity. API: `sleepTimeout:{current,min:1,max:240,step:1}` + `setSleepTimeout(minutes)` (already in `control-actions.ts`).

R-N1 Ninjutso system mode: obtain one read-only capture on AE8C/AE8A of the report-4 configuration (raw byte 30) before and after toggling System Mode in NinjaForce at 1K; establish whether GET is 0/1 and SET is 1/2. Do not implement from `===1` alone.

R-N2 Ninjutso angle (3950 only): capture raw byte 35 after setting −10 and +10 in NinjaForce; establish signed encoding. Then `angleTuning:{current,min:-30,max:30,step:1}` with SET opcode 45 `[0x2d,0,0,1,0,profile,22,0,angle&0xff]` and expected `raw[35]`.

R-P1 Pulsar: (a) update `docs/reverse-engineering/pulsar.md` / README to mark `pulsar-vmouse-config` evidence as historical (fresh cfg.json removed the vMouse route) — docs-only task, no code; (b) cMouse needs a descriptor (usage page) and one labelled capture before any session; extract `async function os(e,t)` / `rs(e)` and the flash-read paging from `bcd4de34…js`; (c) zywoo: extract the settings command table (search `HCTN_` neighbours and `sendReport(0,` callers in `35ae7ed5…js`) and the report-0 32-byte reply layout; the `usagePage:1,usage:0` filter must be checked against a real descriptor before matching.

R-K2 Nape: after READY-3 lands, evaluate A7/34 (SET_ORI) and A7/2d (SET_LAYER) only with captures showing their effect on the full snapshot; M6 per-device feature gates require the M6 device definition JSON (`launcher.keychron.com/static/device/<id>/json/v3.json`, not in snapshot).

Excluded from all tasks: pairing (Finalmouse 40–42, Ninjutso 41, Pulsar 0x1A/5/6), reset (Ninjutso 25, M6 0x0f, cMouse 9), firmware/bootloader paths.

Relevant repository files (absolute): `/private/tmp/driverless-source-fable-20260909-ec7e546f/snapshot/lib/protocols/finalmouse-codec.ts`, `…/lib/protocols/finalmouse-session.ts`, `…/lib/protocols/ninjutso-codec.ts`, `…/lib/protocols/ninjutso-session.ts`, `…/lib/protocols/nape-codec.ts`, `…/lib/protocols/nape-session.ts`, `…/lib/protocols/keychron-codec.ts`, `…/lib/protocols/keychron-session.ts`, `…/lib/protocols/pulsar-vmouse-session.ts`, `…/lib/protocols/settings-types.ts`, `…/lib/protocols/hardware-commands.ts`, `…/lib/protocols/adapter-metadata.ts`, `…/tests/hid-finalmouse.test.mjs`, `…/tests/hid-ninjutso.test.mjs`, `…/tests/hid-nape.test.mjs`, `…/tests/hid-keychron.test.mjs`; official sources: `…/official/finalmouse/5e9ae6ea31c1a47e52ff202a1041cdfbf7a24d8a5db9239610f17b10bdc26ea6.js`, `…/official/finalmouse/e1f84f6a019215e037628b13786cf64a4b28e7bab390bedd9aade5cb5b23977e.js`, `…/official/finalmouse/10d1cf9c44c8816f744a58bb577aaef408059a1f5b4c75e1cd4ef88afa998668.js`, `…/official/ninjutso/cd9cf8fdfb6f96e62d9bef64e6bce179364fa4e0f9b37f23a74f4b2f7e296da3.js`, `…/official/ninjutso/acfebcf4b26f7fe9cd00dc361d1a1554fd187d05e9614c0f1eb1fa8321aa3f07.js`, `…/official/ninjutso/d28b99135d0dcb6fb35090cf489abf9db69b91352e97c9cb3796c8caa22c9483.js`, `…/official/keychron-m6-nape/1156d960dc55e42b475615a0e48ab40b1f7f56b21fe06edac94140121f1715d8.js`, `…/official/pulsar/42fc71866ac73c11a6ce9fbe948283105cf53a62cb63c133db56299b074648a7.json`, `…/official/pulsar-zywoo/35ae7ed5e1c7136c12a63d432f764eff19636930b151d832567efe0d90b5b978.js`.