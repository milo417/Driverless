# RESEARCH-01：IsNewProtocol、XVI 与能力字段

2026-09-13。代码基线 `8fd06ad96419c858ae5e47b3f3f2e6a226b4dd5c`，分支独立来自 `milo417/import-driver-work`。已先读 `docs/reverse-engineering/lamzu-wlmouse-protocol-audit.md`、`compx-write-support.md`，并接续 `gwolves-htxu-5617-evidence.md` 已建立的传输证据。本轮只读本地原件与代码，没有运行厂商程序、联网或接设备。

## 结论与范围

1. **`IsNewProtocol` 不是 Feature0 / Output8 的选择字段。** 它从清单赋到 helper 的 `isNewProtocol`，在已选 helper 内控制若干参数布局；G-Wolves UI 还据此选择整套新旧 API。旧 API 可以仍然走 Feature0/64，不能将该字段简化成传输类型，也不能说它只移动一个 profile 字节。
2. **这版 G-Wolves 的 `XVI` 会选择 helper：0 → `Die`，1 → `cm`。** 普通设置的调用链分别落到 Output8/16 与 Feature0/64。UI 的 `nXVI` 还分派通知、初始化、DPI/LOD、按键/宏等流程。它并非仅选择回报率码表。
3. **原 C 层假设被完整清单反证。** 32 个 G-Wolves 型号中，18 个 `IsNewProtocol=0` 全为 `XVI=1`；10 个 `XVI=0` 却全为 `IsNewProtocol=1`。因此按该布尔值给型号分 Feature0 / EEPROM 层是不成立的。这里只纠正分类依据，没有重新生成候选或宣称这些型号现在可用。
4. **三个能力字段须按品牌、UI 路径分别解释。** LAMZU/WLMOUSE 的 sensor / Hyper / XY 门控都有调用证据；G-Wolves 对同名字段的消费不相同。当前 49 个经典 LAMZU/WLMOUSE 候选对应的 21 个来源行均 `DPIXYEnable=1`，静态声明层没有当前误标；不能将这个默认值推广给其它型号。

以上均限于本报告列出的固定来源和普通枚举路径。源码选择行为不等于硬件准入、实际描述符、响应可靠性或持久性验证。下文每个原件代号绑定完整 SHA256；偏移均为零起始 UTF-8 字节偏移，搜索片段是主要复核入口。

## 原件索引

目录根：`.mouselab-local/audit-snapshots-20260909/official-source/official/`。表内文件名的 64 位十六进制部分就是本轮核实的完整 SHA256。

| 代号 | 根目录下文件 |
|---|---|
| G | `gwolves/1af622fa1fb4d7efdbeb445c9f4dc247565fd8f4842c7b139679bf53065aa7f3.js` |
| GU | `gwolves/bc0525c09f6fd756175cfb28693f807ea79fc00aba855c418969502b0190b7e4.js` |
| GM | `gwolves/cf1b1d59378d4088b5328a5df7e45e33406dc9656b92619d6c0b234d82cc274b.json` |
| L | `compx-lamzu/5d8b1b793c0f734ae82a1f1d1045ec875bb11e0f4dd18353e4e501294df3ac21.js` |
| LU | `compx-lamzu/72374adedeee4f50795a59a4157540894a99f04f0c3485a1323a88fdc24b5577.js` |
| LM | `compx-lamzu/4ff9fafef545256077b21506f80f50510b48be7f237ab25b08e4410ace2f31ad.json` |
| W | `compx-wlmouse-panel/6b1d32de072bb9edd20f564330ccf501d56593379cbbf71334f111723c21a315.js` |
| WU | `compx-wlmouse-panel/6dc1f6ef35df574b23e7ce07634440419b38d75b18430d5ea7d6ffb163cd4c8a.js` |
| WM | `compx-wlmouse-panel/e2bb98a9108b0a1a2cbbb6e52a1422ef108d93f5d53fb0621937811b0a9b196f.json` |
| M | `compx-wlmouse-panel/eaba32f3a12936a638fa0e8521cee6c1d4d0eec9d6f8c9d6a166ed2cfb2c95b1.js` |
| MM | `compx-wlmouse-panel/adc06427cd79736fdcfbe6b47f20910fbe9826f4ef494cb5ab5a6790e2d830f4.json` |

GM 的首项是 `AppVer:1.0.0.46`，MM 为 MOUSE HUB 1.0.1.8；版本与品牌清单分开，不把 Vue 或另一个产品的版本串混进来。旧 GW 证据使用的 `b49278c4f1806ea79226188f1245a458daeac1ea86dc30a635f7d384ef8155d7.json` 与本轮 GM 哈希不同；本轮清单统计直接读取 GM，不借用旧偏移。

## 1. 5608 / 5618 为什么走不同传输

### 清单行与真正分派

GM 通过 `UIFolder`、`PIDWired` 可搜索以下三行：

| 型号 | UIFolder | 有线身份 | 接收器 PID | MID | XVI | IsNewProtocol | DPIMax |
|---|---|---|---|---|---:|---:|---:|
| HTXU | GW_056 | 33e4:5608 | 5617 | 未声明 | 1 | 1 | 30000 |
| HTXU | JM_056_3950 | 33e4:5618 | 3854 | 05 | 0 | 1 | 32000 |
| HTXU | JM_056_3955 | 33e4:5619 | 3854 | 07 | 0 | 1 | 40000 |

G 的普通枚举函数 `c=(x,b)=>` 遍历清单，先从行读取 `C=parseInt(h.XVI,10)`（@1646529），以完整 VID/PID 匹配有线/接收器端点，然后执行 `C==0?Fr=new Die:Fr=new cm`（@1648059），最后把 `nXVI:C` 放入 cardData（@1652688）。`IsNewProtocol` 是另外赋到 `Fr.isNewProtocol` 的字段（@1652166，搜索 `Fr.isNewProtocol=h.IsNewProtocol=="1"`）。

因此这三个具体有线行的路径是：5608 → `cm`，5618/5619 → `Die`。5617 是 5608 行的接收器。共享 3854 还需要对应 MID/型号证据，不能把接收器 PID 当作某个确定鼠标。此处只解释选择，不新增任何身份。

### 从方法追到 I/O，避免只看类名

| 路径 | 原件 G 的函数与锚点 | 结果 |
|---|---|---|
| `cm` 通道选择 | `findReadFileDeviceAndSetReportDevice` @1374665；搜索 `reportId===4`、`reportCount===64` | 厂商寻找 Input4 和 64-count Feature 报告；并未证明完整真实描述符 |
| `cm` 普通新帧 | `setDPIStageInfo` @1404012，`i[2]=2,i[3]=30,i[4]=1,i[5]=1`；调用 `setReport` | 64 字节 page 帧 |
| `cm.setReport/getReport` | @1375810 起的方法；搜索 `sendFeatureReport(0,t)` / `receiveFeatureReport(0)` | Feature0 |
| `cm` 旧帧同一传输 | `getPollRate` @1384579：`r[1]=2,r[2]=130,r[3]=0`；`setReportOld` @1376280：`r.isWired||(t[3]=1)`、`sendFeatureReport(0,t)` | 旧命令布局仍是 Feature0/64；不是 Output8 |
| `Die` 选择通道 | `findReadFileDeviceAndSetReportDevice` @1425443，搜索 `reportId===8` | 选择 input report 8 的端点 |
| `Die` 普通读取 | `Get_Device_Eeprom_Buffer` @1432355，`a[0]=8,a[1]=0,a[2]=r>>8,a[3]=r&255,a[4]=n` → `retrySetGetWithDelayCompx` | 16 字节 EEPROM 读帧 |
| `Die` 普通写入 | `Set_MS_DPIValue_XY` @1445124 → `Set_Device_Eeprom_Array` @1444646，`o[0]=7` → `Send_HID_Buffer` @1444518 → `retrySetGetWithDelayCompx` @1428611 → `writeFile` | 16 字节 EEPROM 写帧，地址/长度、最多十字节分块 |
| 最终 Output I/O | `writeFile` @1427074，`t[15]=n-r.reportID`、`sendReport(8,t)`；`setDataCallback2` @1430640 | 校验和含 Report ID；通过 inputreport 接收回复 |

G 的 `cm.setReport` 还会执行 `t[2]==2&&(t[2]=Number(r.wiredMouseDeviceID))`；上表的 target2 是方法构造值，实际发送受 `WiredDeviceID` 影响。GM 5608 行该值为2，不能向所有型号外推。

`Die` 也保留了 Feature0 的 `setReport/getReport` 方法，因此不能说“这个类的所有方法都只走 Output8”。上表证明的是普通 EEPROM 设置实际调用到 `writeFile` 的路径。厂商弱状态判断、自动重试和初始化副作用都不成为 Driverless 可直接照搬的协议保证。

### 完整 GM 的交叉统计

| XVI | IsNewProtocol | 型号行数 | 普通行分派 |
|---:|---:|---:|---|
| 1 | 1 | 4 | cm |
| 1 | 0 | 18 | cm，UI 有旧 API 分支 |
| 0 | 1 | 10 | Die |

统计按 GM 中有 `UIFolder` 的 32 行进行，不把应用元数据算型号。`XVI=0` 共 10 行、`XVI=1` 共 22 行。**原规格把 IsNewProtocol=0 一层称为 Output8 EEPROM 的前提不成立。** 以后分层要按已证实的 helper 选择、命令方言、型号能力和身份歧义分别建模；这个结论不授权本轮重跑扩容或注册。

## 2. IsNewProtocol 实际改变什么

### 赋值与传输选择分离

四个主 bundle 都加载 `./Config/env-models.json`，存入 `$fetchENV`，resolver 从中取型号行。字符串是与 `"1"` 比较，不是按 JS truthiness 判断。

| 原件 | 加载/保存入口 | 两处实例赋值的函数、偏移与搜索片段 |
|---|---|---|
| L | `Ode` @1395817；`$fetchENV=yield Ode()` @1726021 | `a` @1650512、`i` @1653461；`Er.isNewProtocol=h.IsNewProtocol=="1"` |
| W | `Lme` @1521841；`$fetchENV=yield Lme()` @1864721 | `a` @1751645 `tr.isNewProtocol=m.IsNewProtocol=="1"`；`l` @1754298 `tr.isNewProtocol=b.IsNewProtocol=="1"` |
| M | `ove` @1483751；`$fetchENV=yield ove()` @1850541 | `a` @1748032、`l` @1750647；`en.isNewProtocol=m.IsNewProtocol=="1"` |
| G | `bie` @1369431；`$fetchENV=yield bie()` @1827315 | `s` @1645921、`c` @1652166；`Fr.isNewProtocol=h.IsNewProtocol=="1"` |

此项扫描限三个 audit 品牌目录第一层54个JS：LAMZU14、WL/MOUSE HUB26、G-Wolves14。大写字段只在上述四个main各两处，小写实例字段在GU另有42处消费。不能用只搜大写的结果声称没有消费者。

L 的普通 resolver `i=(u,f)=>` 在 @1652248 先执行 `u==13652?Er=new Fde:Er=new dm`（13652 即 VID3554），@1653461 再赋 `Er.isNewProtocol=h.IsNewProtocol=="1"`。G 则先按 XVI 选择实例，再赋同名标志。清单字段和实例字段的大小写不同，不应只搜大写然后漏掉主要消费路径。

L 的 `dm`、W 的 `um`、G 的 `cm` 内，部分 page 标量由这个标志选择：新布局 profile 在请求 `[6]`、值在 `[7]`，旧 page 标量通常把值放 `[6]`；读取位置也会相应移动。例如 G `setPollingRate` @1382895：`n.isNewProtocol?(o[6]=t,o[7]=r):o[6]=r`；`getPollingRate` @1383278：新分支取 `[8-hidIndex]`、旧分支取 `[7-hidIndex]`。方法名与此片段可在 G 搜索。L/W 对应 `setPollingRate`、`getPollingRate` 也保留该布局分支（既有审计已列来源）。

同类 page flag 分支还见各 helper 的 ButtonCombine、DPIIndicator、DPIXYOnOff、AngleSnap、MotionSync、TrackingMode、HyperMode、RippleControl GET/SET；L/W 的 AngleTune、G 的 AngleTuneNew/PollingInfoLevel。搜索这些方法名加 `isNewProtocol?`；具体例 L `getMotionSync` @1413224 / `setMotionSync` @1413563、G `getPollingInfoLevel` @1393887 / `setPollingInfoLevel` @1394225。`setPollingRate/getPollingRate` 内 flag 只改变同一码的参数位置：SET 两边都使用传入的 code，GET 两边都归一16→1；高回报率码表另沿 XVI/UI 选择。

### 不能泛化成所有方法都移动 profile

- L/W/G 的 `getDebounceTime/setDebounceTime` 固定携带 profile，不读该标志；L @1407830/1408103、W @1535204/1535477、G @1386204/1386475，搜索方法名。G 的 debounce 是长度 5、多值返回，不是其它分支的两字节标量。
- `get/setDPIStageInfo`、`get/setActiveDPI`、`get/setProfileID`、固件、鼠标身份等方法亦有不读该标志的实现。G 的 DPI SET 固定请求长度 30，L/W 是 26；不能由一个布尔值推导所有请求布局。G 的对应方法见前节；L/W 来源见 `docs/reverse-engineering/compx-write-support.md` 的 Wire facts 表。
- G UI GU 的 `ft()`（@149950）会按 `hidHelper.isNewProtocol` 选择不同方法：`getBatPer/getOldBattery`、`getPollingRate/getPollRate`、`getLOD/getLiftOff` 等；设置处还有 `setDebounceTime/setDebounce`、`setAngleSnap/setAngleSnapGW`、`setMotionSync/setMotionSyncGW`。旧方法按各自格式填写 `[1..4]`，`setReportOld` 在无线情形将 `[3]` 强制设为1；这里不为尚未证实的通用字段命名，也不是新 page 帧简单删一个字节。

G 的旧 polling GET 是 `[1]=2,[2]=130,[3]=0`，SET 是 `[1]=2,[2]=2,[3]=0,[4]=value`；旧 debounce GET 在 `getDebounce` @1386805 构造 `[1]=5,[2]=133,[3]=0`，旧 LOD GET 在 `getLiftOff` @1395839 构造 `[1]=1,[2]=134,[3]=0`。这些方法都分配 64 字节并走 `setReportOld/getReportOld` 的 Feature0。由此可直接排除“IsNewProtocol=0 必为 EEPROM”。

### GU 的 API 与字段分支索引

| GU 函数和偏移 | true / false 方法对（可搜索） |
|---|---|
| `ft` @150237、`ye` @78343 | getBatPer / getOldBattery |
| `ft` @151414、`yt` @82176 | getPollingRate / getPollRate；setPollingRate / setPollRate |
| `ft` @151624、`It` @87560 | getDebounceTime / getDebounce；setDebounceTime / setDebounce |
| `ft` @152551、`Ct/Lt/Mt` @85831/86168/91555 | getScrollScanConfig / getWheelDebounce；对应 SET |
| `ft` @154273、`Yr` @95199 | getLOD / getLiftOff；setLOD / setLiftOff |
| `ft` @154528、`$r` @95746 | getAngleSnap / getAngleSnapGW；对应 SET |
| `ft` @156715、`Xr` @96473 | getMotionSync / getMotionSyncGW；对应 SET |
| `ft` @155087、`Or` @93500 | getAngleTuneNew / getAngleTune；对应 SET |
| `ft` @155694、`ca` @96177 | getSPDTStateNew / getSPDTState；对应 SET |
| `ft` @156117、`Ur` @93093 | getLiftOffDebounceNew / getLiftOffDebounce；对应 SET |
| `ft` @156368、`Zr` @97170 | getTrackingMode / getCompitiveMode；setTrackingMode / setCompitiveMode |
| `mt` @79932 | getRFAddress / getOldRFAddress |
| `st` @131808、`wn` @126466 | 新按键 Vt、Pt/cn / 旧 gn、fa |

GU 的 `ft` @154273 对 LOD 新值用 `s<128?s:(s-128)/10`，旧值用 `s>2?s/10:s`；旧7与新135可分别表达0.7。`ft` @157851 的新 forward/backward 为按钮4/5，旧为5/4且按 `BtnMaxNum==6` 加DPI键。`ft` @158382、`Ca` @166601 还按标志切键盘动作菜单或 SensorSwitchEnable 的传感器切换菜单。搜索 `btnForward`、`btnBackward`、`keyboardCodeToolStripMenuItem`、`SensorSwitchEnable` 与附近 `isNewProtocol` 可复核。这些是 UI 方言语义，不能用一次统一偏移转换覆盖。

另一个型号级反例已在 RESEARCH-04 记录：Arbiter Small 的静态清单为 1，UI 却按 `Number(version.replaceAll(".",""))>=90` 覆盖实例标志。原件 SHA256 `c031112f4d7b99b4b36bbe69e388999e6bdf05ee5fce8ea636e4dcec93794114`，函数初始化片段搜索 `c>=90`、`isNewProtocol`。因此静态字段也未必就是最终运行态。

## 3. XVI 在 G-Wolves UI 的其它影响

GU 中 `nXVI` 是从 G 的 cardData 传入。以下各行都是 GU 原件中的函数和精确搜索入口；必须保留外围 `isNewProtocol`、能力字段、有线/无线条件，不能将一个条件单独当作完整许可。

| 操作 / 函数 | 可搜索锚点（GU） | XVI=1 / XVI=0 的分流 |
|---|---|---|
| 通知绑定 `qn` | @169172，`setDataCallback(xa)`、`setDataCallback(Zn)` | xa / Zn |
| 初始化 `qn`、刷新 `Gn` | @170658、149777，`e.cardData.nXVI==1?r=yield ft():r=yield Ca()`、`e.cardData.nXVI==1?yield ft():yield Ca()` | ft / Ca |
| DPI 读取 `ct` | @129334，`if(e.cardData.nXVI==0){yield ba();return}` | 请求参数 7 / ba 参数 6；这不是硬件最大档数 |
| LOD 设置 `Yr` | @95140，`else if(e.cardData.nXVI==1)` | 新协议下传 mm / 短表 0.7→3，长表转一基索引；外层旧协议另走 setLiftOff |
| 灯效开关 `ra` | @94071，`e.cardData.hidHelper.isNewProtocol?e.cardData.nXVI==1?` | ya / setLedState；不能由此解锁其它尚缺证灯光写入 |
| 微动触发 `na` | @94484，`e.cardData.nXVI==0&&(yield e.cardData.hidHelper.setMSButtonTrigger` | 仅 0 分支在此调用，值 t−1 |
| 校准 `Gr` | @94793，`e.cardData.nXVI==0&&(e.calibrStatus=1` | 仅 0 分支走 startCalibr 流程 |
| 按键读取 `nn` | @100719，`if(Z=a,e.cardData.nXVI==1)` | 带 hidIndex 的 GetButton 原响应 / flashData 四字节记录及 contexts |
| 组合键提交 `Dn` | @124324，`e.cardData.nXVI==1?yield Pt` | Pt / We |
| 按键菜单 `_n` | @124827，`e.cardData.nXVI==1?wn(a):Sn(a)` | wn（含 receiver 特殊目标）/ Sn |
| 宏绑定 `vn` | @123241，`if(e.cardData.nXVI==1)` | Pt/fa / Set_MS_KeyFunction、Set_MS_Macro |
| 宏删除 `Hn` | @136293，`e.cardData.nXVI==1?yield Rn():yield jn()` | DeleteMacro 路径 / Restore_MS_Macro 与本地记录 |
| 宏保存 `An` | @139081，`e.cardData.nXVI==1?yield Bn():yield Wn()` | 分配并写设备宏 / 最多三条本地 CompxMacro，设备绑定另行处理 |
| 默认恢复 `yn`，两处条件 | @126625，`e.cardData.nXVI==1?yield Cn():`、`e.cardData.nXVI==0&&!e.cardData.isWired` | 分别走恢复流程；0 分支恢复后设置虚拟位置，其中无线分支另关长距离模式 |
| 长距离读取 `Ca` | @164607，`e.cardData.LongDistanceModeEnable&&e.cardData.nXVI==0&&!e.cardData.isWired` | 仅能力允许、XVI0、无线时读取 |

回报率本身的依据仍保留：GU 的 `Re` 将 2000/4000/8000 映成 32/64/128；`lt` 映成 16/32/64，搜索 `case 2e3:t={value:16`。5618 的 XVI0 使用后一表。`lib/protocols/gwolves-codec.ts` 的既有码表没有改动。

### 分派之后的返回解释

- 通知：`xa` @172023 搜索 `if(r[0]==4&&(r[1]==1||r[1]==4))`，直接消费 DPI/X/Y 等事件；`Zn` @170881 搜索 `if(r[1]!=10)return;let b=r[6]`，部分事件重新 GET，校准取 `[14]/[15]`。这是回调字符串转数组后的索引，不等于已测的原始 WebHID payload。
- 消抖/滚轮：`ft` 使用带 `hidIndex` 的原始响应（搜索 `e.debounceSelectValue=s[8-e.cardData.hidHelper.hidIndex]`）；`Ca` 使用已处理数组（`e.debounceSelectValue=b[0]`）。同名 getter 不保证同一种返回表示。
- 睡眠：两支都识别 65535/65280/0；ft 的其它值直接用于 UI，Ca 的 `g>=6?g=g/6*60:g=g*10` 等价于乘 10。该换算不能跨家族套用。
- LOD 与 DPI：ft 设置 `dpiStep=50`，新 LOD 用 `<128 ? raw : (raw-128)/10`；Ca 的长 LOD 表分支搜索 `else if(e.LODs.length>3)`、`e.cardData.hidHelper.sensorType="3955"`，会设 dpiStep=1 并按一基索引解 LOD。不是所有 XVI0 都是 3955。
- Ca 还调用 `readMouseFlash(profile)`，并在回报率无法匹配时主动调用 setter。厂商“初始化”并非纯只读，不能直接当作我们的只读发现程序。

### UI 渲染与扫描边界

GU 还有十处渲染读取：标题三处 @185984/186141/186359；普通/DIY 消抖三处 @187671/188721/190943；滚轮消抖 @193165；虚拟传感器位置 @196471；无线长距离 @197718；滚轮速率 @208595。分别搜索 `nXVI` 与紧邻的 `ButtonDebounceAllDiy`、`parameterCardOpen`、`SensorPosEnable`、`LongDistanceModeEnable`、`project.ScrollRate`。它们证明 UI 条件，不证明被隐藏家族的硬件绝对不支持该功能。

本轮在 GW 的上述 audit 目录与 `.mouselab-local/official-web-full-20260909/gwolves/` 两个目录第一层扫描全部 JS：31 个路径，按 SHA 去重 17 份、17,369,292 字节。词边界 XVI/nXVI：G 两处、GU 27 处（17 业务、10 渲染）；`bacd0ba852ef96b93894b863dbe7cbe83e49099c3c60ce8ddf0417b90d2a6987.js` 另有一处 `版权属于 XVI` 文案假阳性，其余 14 份无此字面量。此结果不覆盖未保存资源、其它目录、动态属性名或字段别名传播。

## 4. 三个能力字段：声明、UI 消费与方法

### IsSensorModelCmd

L/W 枚举以 `!= "0"` 转为布尔值：L @1651551 搜索 `Y=h.IsSensorModelCmd!="0"`；W @1752682 搜索 `H=b.IsSensorModelCmd!="0"`。这不是传输选择。

- LU `WC` @815020，搜索 `if(e.cardData.IsSensorModelCmd){let w=yield e.cardData.hidHelper.getSensorModel()`；WU `nf` @577584 对应条件读取。
- L `dm.getSensorModel` @1409048、W `um.getSensorModel` @1536468：target2/page1/GET8f/length1，无 profile，返回 `[7-hidIndex]`；搜索方法名及 `[5]=143`。这是读取型号能力，不是切换传感器。
- LU 返回1 → 3395、26000、LOD1/2；2 → 3950、30000、LOD0.7/1/2；0 保留清单。返回4的3955分支设步进1，通常40000，50000原声明保留，另有 ORCUS 分支。WU 也处理1/2，但 HUAN M 步进1由 `UIFolder=="WLX_HUANM"` 另外决定。不能把全部型号限制写成统一返回值表。
- G 虽复制同名字段，GU 没有读取它。GU `ft` @153477 的真正条件是 `if(!e.cardData.hidHelper.isNewProtocol)`；G `cm.getSensorModel` @1393627 使用旧 Feature0 帧 `r[1]=7,r[2]=129,r[3]=1` 并返回整段回复，不能套用 L/W page8f 的标量返回解释。GM 的32个型号该字段全为0。

### HyperModeEnable

L @1651526 搜索 `U=h.HyperModeEnable!="0"`；W @1752727 搜索 `U=b.HyperModeEnable!="0"`。LU `WC` @817901、`EC` @825350 和 WU `nf` @579109 以 `e.cardData.HyperModeEnable&&` 门控 `getHyperMode(profile)`，结果进入 `HighSpeedActive` 并影响 `trackingModeDisable`。

| page 方法 | L dm 偏移 | W um 偏移 | target / page / cmd / length |
|---|---:|---:|---|
| getHyperMode | 1415605 | 1541971 | 2 / 1 / 8b / 2 |
| setHyperMode | 1415943 | 1542309 | 2 / 1 / 0b / 2 |

搜索方法名和 GET `[5]=139` / SET `[5]=11`。新/旧参数位置由 `isNewProtocol` 决定。LU `yC` @751966（搜索 `yC=n=>`）、WU `Bf` @525895（`Bf=l=>`）实际调用 setter；关闭 Hyper 还会关闭 tracking，LU 中这一副作用限定非 VID3554 分支。

G 的 GU `ft/Ca` @156944/165431 也按该字段门控 GET，但 GM32行全0；GU 没有 `setHyperMode` 调用。不能由 SDK 定义推定 GUI 已启用写入。L 的 `Fde.get/setHyperMode` @1450823/1451130、G 的 `Die` @1442085/1442382 另走 EEPROM PerformanceState/Performance 字段；同名方法不等于同一 page 命令。

### DPIXYEnable

L @1651672 搜索 `W=h.DPIXYEnable!="0"`；W @1752834 搜索 `j=b.DPIXYEnable!="0"`。该字段描述是否提供独立 X/Y 功能，**不是当前是否开启独立模式**。

LU `WC/EC` @817612/825037、WU `nf` @578820 用 `e.cardData.DPIXYEnable&&` 门控 `getDPIXYOnOff(profile)`，读到的模式存入 `DPIXYActive`。WU 渲染 @655894 搜索 `display:t(e).cardData.DPIXYEnable?"inline-block":"none"`，控制 switch 是否显示，更新绑定 `Sb`。

| page 方法 | L dm 偏移 | W um 偏移 | target / page / cmd / length |
|---|---:|---:|---|
| getDPIXYOnOff | 1411321 | 1538807 | 2 / 1 / 8d / 2 |
| setDPIXYOnOff | 1411660 | 1539146 | 2 / 1 / 0d / 2 |

搜索方法名和 GET `[5]=141` / SET `[5]=13`。新布局 profile `[6]`、模式值 `[7]`。LU `lr` @751449（`lr=n=>`）、WU `Sb` @524429（`Sb=l=>`）调用模式 setter 后还会重组并调用 `setDPIStageInfo`：开启保留各档 X/Y，关闭把每档 Y 改成 X。因此不能将该开关描述成纯显示隐藏。

G 虽复制字段，GU 没有消费该属性，也没有调用 get/setDPIXYOnOff；不能将 G 主 JS 中的方法定义算作 UI 使用证据。Driverless G dialect 对该 GET/SET 也保持拒绝（`lib/protocols/compx-codec.ts:27`、140、258）。

## 5. 当前候选是否已经误标 XY

本轮运行纯数据探针，导入当前 `COMPX_CONFIG_CANDIDATES`，对每个 LAMZU/WLMOUSE 候选的 **expectedMouse VID/PID** 精确匹配其各自官方清单的有线行，不按显示名称猜配。49 个候选各恰好匹配一行，去重21行，全部 `DPIXYEnable="1"`，工厂产出全部 `dpiXyEnable:true`。这只验证静态来源对应，不是动态或硬件验证。

| 来源 | 原 JSON 索引（0为应用元数据） | 当前选择行的字段 |
|---|---|---|
| LM | 1–9、11、12，共11行 | Sensor/Hyper/XY 均1 |
| WM | 3–12，共10行 | Sensor0、Hyper1、XY1 |

MM 的 N101/Q101/V157/Bounty33/MSI VERSA500 分别位于15/33/34/35/36，XY为0，却不在当前49候选里；LM 的 Atlantis `3554:f50f`（10）和 Atlantis Mini(54H20) `37b0:003e`（20）也为0，均未纳入。可按这些 UIFolder/ModelEN、VIDWired/PIDWired 和 `DPIXYEnable` 搜索原件。

代码依据：`lib/protocols/compx-candidates.ts:9`、19、38–70；`compx-session.ts:618` 只给 LAMZU 查询 sensor-model，第632–633行给当前相关候选读取 Hyper/XY。**当前行恰好同值不证明未来永远可以共用一个属性。** 扩型号必须分别建模传感器查询、Hyper、独立XY，并保留实际模式、步进、LOD和目标身份约束。不能把未纳入型号的0拿来宣判当前工厂已错误，也不能据本次结论顺手加入它们。

## 验证与交付边界

- 构建 `npm run build` 通过；基线前后各19项，13通过、原有6失败，失败名称完全一致，无新增失败。
- 原件 SHA 校验；TypeScript AST 只解析厂商文件，未执行；按函数保存 G 的方法和 UTF-8范围；G 清单交叉统计；49候选对21官方行的精确数据探针。
- 没改产品代码、候选表、registry、台账或任何已有交接文件。本任务没有行为改动，不伪造红绿测试，也未重新运行缺口扩容脚本。
- 新交付仅本文；原始证据和验证记录在 `/Users/milo/.codex/reports/driverless-phase5-20260913-z7VbMX/research01-*`。FIX-08 的三文件及 metadata 的 HIDPP 部分均保持不动。
