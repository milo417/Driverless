# RESEARCH-04：五组实现查重

2026-09-13。代码基线：`8fd06ad96419c858ae5e47b3f3f2e6a226b4dd5c`（`milo417/import-driver-work`）。本文只研究当前候选、解码和匹配边界，不增加注册项，不改变代码。所有代码行号指此基线。

## 结论

| 组 | 身份核对 | 结论 |
|---|---|---|
| Arbiter / CompX | 当前四个 Arbiter USB 身份均不在 CompX 表中 | 同协议家族的不同型号分支，尚未证明同设备重复实现 |
| Teevolution / EEPROM16 | Terra 四个 PID 与 ATK、VGN、Scyrox、AULA 当前表无交集 | 基础封包可复用，型号能力和输入接受条件不能直接互换 |
| Redragon / EEPROM16 | M816 的 `3554:f511/f5d5` 与 AULA 重合；CID 分别为 23、132 | 真正的共享 USB 身份问题；必须完成内部身份分流，不能靠数组顺序 |
| Glorious V2Pro / Eternal / HTM | V2Pro 当前十一项全部是 `258a`；与另两路 PID、通道均不重合 | 不是这两路的重复设备实现 |
| GearHub / AttackShark | R2 与 X3 Pro 的 PID、内部 ID 分离 | CH585 / Pan1080 各自有协议代码复用，但不是同型号撞车 |

各行证据和限制见下文。没有依据把这五组全部合并，也没有依据从这次比较宣布某一份厂商字段解释错误。唯一已证明的跨品牌 USB 表交集是本次指定范围内的 M816/AULA 两个 PID；这不等于已取得相同物理描述符。

注册器在 `lib/protocols/registry.ts:47` 声明驱动数组，第 88–94 行遇到首个匹配立即返回，不在会话身份失败后重试下一个驱动。AULA 在第 53 行、CompX 在第 57 行、EEPROM16 在第 68 行。运行现有只读 `tools/unregistered-audit.mjs` 得到 52 个 session、30 个从注册器可达、22 个不可达；该数量不包括只有 codec、没有 session 的 AttackShark 两路，不能用文件数量代替设备数量。

## 1. Arbiter Studio R01 与 CompX

### 身份与通道

`lib/protocols/arbiterstudio-r01-models.ts:31`：TD006 / Small 为 `373e:0009/000a`，Medium 3950 为 `373e:0066/0067`。当前 CompX 候选在 `lib/protocols/compx-candidates.ts:22`、第 38–70 行；其中 `373e` 只用于 LAMZU 的 `001c/001d/001e/0016`，没有这四个 Arbiter 身份。只读后备表与准入在 `lib/protocols/adapter-metadata.ts:33` 与 `lib/protocols/compx-session.ts:83`，同样没有它们。

两者确实共享 Feature Report 0、64 字节请求、target/length/page/command 位于字节 2/3/4/5、新布局 profile 位于字节 6：`lib/protocols/arbiterstudio-r01-codec.ts:7`、第 21–32、66–72、93–97、134–144 行；`lib/protocols/compx-codec.ts:40`、143、218 的请求构造。例如 polling 是 page 1、GET/SET `80/00`；DPI 是 page 1、`81/01`。高回报率码 `32/64/128` 相同，只能证明对应操作的布局复用，不能证明同一只设备。

### 字段和能力差异

- Arbiter 两行均禁止独立 XY，五档上限；Small 26000、Medium 30000；Small 有额外物理按钮 35/28，Medium 没有（`arbiterstudio-r01-models.ts:33`、第 39 行）。当前 CompX 的 LAMZU/WLMOUSE 候选是单独挑选的另一组型号，`compx-candidates.ts:19` 的工厂会设 `dpiXyEnable:true`。不能把 Arbiter 身份直接套进这个工厂。
- Small 的厂商 UI 根据 `Number(version.replaceAll(".", "")) >= 90` 覆盖 new/legacy 选择，不能只看静态清单中的 `IsNewProtocol=1`。新布局值从字节 7 开始，旧布局从 6 开始，旧 LOD 同时写 6/7（`arbiterstudio-r01-codec.ts:134`）。这是明确版本分支，不是相互矛盾的偏移表。
- Arbiter LOD 请求长度字段为 2；WLMOUSE 的 LOD 还携带 mode，因此不能仅按同 opcode 互换其整个字段结构。Arbiter 的响应 `hidIndex=0/1` 是调用方显式选择的离线 framing 假设（`arbiterstudio-r01-codec.ts:41`）；不能拿其另一种偏移假设判 CompX 解码错。

WLMOUSE LOD 的直接依据是 `.mouselab-local/protocol-extraction-20260908/compx-write-refresh/W.js`，SHA256 `6b1d32de072bb9edd20f564330ccf501d56593379cbbf71334f111723c21a315`，搜索 `"getLOD"` 和 `r[2]=2,r[3]=3,r[4]=1,r[5]=136`；`"setLOD"` 新布局的 `i[8]=r` 是 mode。

原件已核哈希：`.mouselab-local/brand-acquisition-20260912/two-hour-195816/arbiterstudio/web-assets/index-b6684ca8.js`，SHA256 `8165b52f3092e2e11f4b5f0cfba32416a5735d24eb38f04b70efbbd31228ad2d`，类 `lm`，搜索 `getPollingRate`、`setPollingRate`、`getDPIStageInfo`、`isNewProtocol`；`web-tree/static/js/index-055117d9.js`，SHA256 `c031112f4d7b99b4b36bbe69e388999e6bdf05ee5fce8ea636e4dcec93794114`，搜索 `c>=90`；`web-tree/Config/env-models.json`，SHA256 `3195a928fb2d538be1dcceea30ed846ad84e6d94658d2a4d5b1c743c4b3c58fe`，搜索 `TD006` / `Akitsu_M_3950` / `DPIXYEnable`。现有源索引与限制另见 `docs/reverse-engineering/arbiterstudio-r01.md`。

### 接入门槛

需要四个精确 USB 身份、Feature0/64 实际描述符和响应 framing、Small 的固件布局选择、对应型号的五档/LOD/XY/按钮能力。现有 `AkitsuOfflineReplaySession` 明确没有 HID transport（`arbiterstudio-r01-session.ts:17`），声明匹配不是硬件准入。当前没有同身份双重解释，不能判哪份实现错误，也不能据此直接注册。

## 2. Teevolution ControlHub 与 ATK/VGN/Scyrox/AULA

### 共同封包，不同身份

Teevolution 两份 Terra 配置共用 `3554:f5bb/f522` 有线、`3554:f520/f523` 接收器、CID 14。BK/WH 的 MID 是 2/3；GN/OR 是 2/3/5/6（`lib/protocols/teevolution-controlhub-session.ts:281`）。

逐对象核对当前表：ATK 的 `3554` PID 为 `f502/f506/f50a/f503/f505/f50b/f58a/f58d/f58e/fb12`（`atk-eeprom-candidates.ts:775`、786、803、1452、1545、1638、1731、1824、1917、2103）；补充 native 表只有 VID `373b`（`atk-native-eeprom-data.ts:7`、198）。VGN 是 `fb56/fb57`（`vgn-candidates.ts:1`）；Scyrox 是 `f5f4/f5f7/f517/f5f6/f515`（`scyrox-candidates.ts:6`）；AULA 是 `f511/f5d5/fb36/fb35`（`aula-codec.ts:3`）。四个 Terra PID 没有交集。

基础封包相同：Report 8，正文 16 字节，读/写 8/7，大端两字节地址，正文 `[4]` 长度、`[5]` 数据，最多 10 字节；请求校验含 Report ID，模 256 合计 `0x55`。依据：`teevolution-controlhub-codec.ts:2`、29、40、60；`eeprom16-codec.ts:4`、11、26、29。此处有共享封包代码的空间，但本研究不实施重构。

### 不能直接替换的字段解释

- Terra 3950 上限 42000，30000 以上采用 100 步进及倍率位（`teevolution-controlhub-codec.ts:127`）。EEPROM16 普通 PAW3950 当前开放 50–26000 的共同已证实范围，Ultra 又有独立的 10/50/100 步进（`eeprom16-codec.ts:100`、120）。这些不是同一型号的相互矛盾上限。
- Teevolution 允许两个倍率位分别翻倍（`teevolution-controlhub-codec.ts:144`）；EEPROM16 非 Ultra 拒绝第二倍率位（`eeprom16-codec.ts:139`）。因此共享封包不等于共享所有 DPI 接受条件。
- Teevolution 对输入 checksum 不作未经来源证明的要求（`teevolution-controlhub-codec.ts:77`、90），EEPROM16 会校验输入 checksum（`eeprom16-codec.ts:55`）。这是当前证据和接受范围差异，本轮不能宣判其中一个不正确。
- Terra 有八个 DPI 存储槽，但桌面 INI 的 `DPIMaxGrade=4`，不能宣传八档产品能力（`docs/reverse-engineering/expansion-teevolution-controlhub.md:21`、23）。

### 接入门槛

精确 PID 之后还要真实通道、CID 14、对应 MID、connection type、固件/profile/radio address 稳定性。实验会话的身份校验在 `teevolution-controlhub-session.ts:143`，type 2/3 对应有线 PID；其它接受类型对应接收器 PID。端口只是注入接口（第 18、76 行），没有真实 HID matcher。批次、固件、四档激活限制仍需证明；包颜色和重叠 MID 2/3 不能唯一识别批次（上述文档第 11–13 行）。

## 3. Redragon native 与 EEPROM16，重点是 AULA

### PID 确实重合，内部身份不相同

`lib/protocols/redragon-native-config.ts:4`、第 88–98 行：M814-PRO 为 `3554:f55e` / `f55d/f55f`、CID23/MID7；M816-STD 为 `3554:f511` / `f5d5`、CID23/MID26。前者与四路当前候选无交集；后者两个 PID 就是 AULA 的 62737/62933（`aula-codec.ts:3`）。AULA 却要求 CID132 及自己的 MID/type 白名单（第 9、14–17 行）。不能因此说两份代码控制同一型号。

Redragon 的 Windows 报告总长 17，首字节是 Report ID 8；去掉它就是同样的 16 字节 EEPROM 正文，读/写 8/7、最多十字节、大端地址和 `0x55` 校验（`redragon-native-config.ts:143`）。不要把 native 缓冲区与 WebHID 正文的偏移差一字节判为错误。

### 字段语义分支是真实边界

| 地址 | Redragon 当前解释 | AULA 当前解释 |
|---|---|---|
| `0xad` | `allLedOffRaw` | sleep，原始值乘 10 得秒 |
| `0xb5` | `customSleepRaw` | 未在当前 AULA 设置表中开放 |
| `0xb7` | `sleepRaw` | 未在当前 AULA 设置表中开放 |
| `0xb9` | `powerSavingRaw` | sensor-mode |

来源：`redragon-native-config.ts:104`、`aula-codec.ts:5`、27–30。Teevolution/Scyrox 的 `b5/b7/b9` 又分别是 performance/performance-time/sensor-mode（`teevolution-controlhub-codec.ts:113`、`scyrox-codec.ts:4`）。这要求型号分支，不能把不同 CID 下的地址语义统一。Redragon 的 DPI 数值表仍为 opaque，仅开放原始回报率码、当前档和 debounce（`redragon-native-config.ts:193`；`docs/reverse-engineering/redragon-native-r02.md:23`、47），不能拿其未实现部分裁判其它型号的 DPI 公式。

### 条件性路由冲突已复现

`aula-session.ts:17` 的 matcher 只看 PID 与一个唯一的 `FF02/2`、Input8/Output8、各 16 字节通道；第 99 行才查 CID。注册器第 53、88–94 行决定了先匹配 AULA 后就不再考虑后续驱动。

本轮用 M814/M816 的候选 PID 配上上述**合成**描述符，调用真实 `MOUSE_DRIVERS` 和 `resolveMouseDriver`，没有打开设备或调用任何 I/O：

- M814 的 f55e/f55d/f55f：没有匹配。
- M816 的 f511/f5d5：都只有 AULA 匹配并被选中。
- 将 CID23/MID26 交给纯 `decodeAulaIdentity`：原样错误 `Unrecognized AULA native identity.`。
- I/O 调用次数：0。

这验证“若 M816 真实描述符满足这组条件，就会先被 AULA 选中”。**未取得真实 M816 描述符，不声称已实测物理误路由。** Redragon 目前的身份还是 synthetic host witness，物理身份查询与描述符选择未实现（`redragon-native-session.ts:143`；`docs/reverse-engineering/redragon-native-r02.md:37`）。

未来必须用有来源支持的互斥描述符，或在共享候选通道完成真实身份查询后按 CID23/MID26 与 CID132/MID+type 分流。仅改变数组前后顺序会把歧义转给另一个品牌，不能解决它。本轮不改变注册器。

## 4. Glorious V2Pro 与 Eternal、HTM

当前 V2Pro 候选只有 `258a:2011/2012/2013/2015/2017/2018/2019/201a/201b/201c/201d` 十一项（`lib/protocols/glorious-v2pro-info.ts:6`）。**没有 3794 候选**。更宽源码库存中的 VID 不能代表当前 matcher 范围。共享的 2014 和 bootloader 仍排除（第 3–4 行）。

| 实现 | 当前身份 | 通道及查询 |
|---|---|---|
| V2Pro info | 上述十一项 258a PID | `FFFF/0`，唯一 Feature0，64 字节报告；firmware/battery 的发送正文分别为 `[0,0,2,3,0,129]` / `[0,0,2,2,0,131]` |
| Eternal | `3794:a000` | `FF00/1` Feature5 查询 5 字节，`FF01/1` Feature4 数据 519 字节；查询 `[profile*16+1,0,0,0,0]` |
| HTM | `258a:0027`、`33e4:6101/6102` | `FF00/1` Feature5 查询 5 字节、Feature6 数据 519 字节；活动 profile `[2,0,0,0,0]` |

依据：`glorious-v2pro-info.ts:19`、39–58；`glorious-candidates.ts:23`、42–64；`glorious-codec.ts:42`、47；`gwolves-htm-session.ts:7`、36；`gwolves-htm-codec.ts:1`、22、32。

没有同一候选和通道上的字段解释冲突。V2Pro 只查询信息；Eternal 解 123 字节 profile 区，HTM 解 500 字节区且按 sensorTag 限制解释（`glorious-codec.ts:63`；`gwolves-htm-codec.ts:37`）。不能把“都用了 Feature 报告”作为可互换依据。将来保留精确 PID 与完整双通道/单通道条件，不能只按 258a 或 Glorious 品牌匹配；本研究不扩大 V2Pro 的只读范围。

## 5. GearHub CH585/Pan1080 与 AttackShark 两个 codec

### 型号与内部 ID

| 实现 | 来源型号 | USB | `8F` 内部 ID |
|---|---|---|---|
| GearHub CH585 | R2，desktop 3.1.12 | `3151:5043` | 3016 |
| GearHub Pan1080 | R2 | `3151:4026` | 1893 / 3009 |
| AttackShark CH585 | X3 Pro | `3151:503a` | 3015 |
| AttackShark Pan1080 | X3 Pro | `3151:402a` | 1660 |

依据：`gearhub-ch585-codec.ts:65`；`gearhub-ch585-session.ts:74` 的 `productId !== 0x5043` 门禁；`gearhub-pan1080-codec.ts:8`、64；`gearhub-pan1080-session.ts:67`；`attackshark-codec.ts:8`、65；`attackshark-pan1080-codec.ts:2`、32；`docs/reverse-engineering/attackshark-component.md:3`；`attackshark-pan1080-component.md:3`。

原件重新核验：R2 `index.b078bf5f.js` SHA256 `5a0a28c49e629e8dc6e517c7c99008c88120f5cbbe9676e54074b4eb1ce3c476`，搜索 `id:3016` / `id:1893` / `id:3009`，对应 PID5043/4026、42000 DPI；X3 Pro `index.90ab6ab4.js` SHA256 `be46ddbeafb6f8d69473f20c7c8898006d0fa0da9d9f607db608aa7a344c264a`，搜索 `id:3015` / `id:1660`，对应 PID503a/402a、26000 DPI。原件路径索引分别见 `docs/reverse-engineering/gearhub-ch585-r02.md:11` 和 `attackshark-component.md:13`。

### 相同字段与不同接受策略

都是 Feature0 的 64 字节正文；CH585 的 identity/DPI/rate 命令为 `8f/90/88`，Pan1080 为 `8f/d4/d3`（`gearhub-ch585-codec.ts:39`；`gearhub-pan1080-codec.ts:47`；`attackshark-codec.ts:13`；`attackshark-pan1080-codec.ts:7`）。身份在 `[1..4]`，小端 uint32。两套 CH585 的 DPI 都在 `[2]` 读当前档，在 8/24/40 起点读 X/Y/RGB；两套 Pan1080 还读 `[3]` 的数量。回报率码均为 `08/04/02/01/84/82/81` 对应 125/250/500/1000/2000/4000/8000。

这些公共布局有证据；接受策略不同也明确存在。AttackShark 的 GET 解码保留不解释的响应头，Pan1080 允许返回数量 0..8；GearHub 要求命令/profile 回显和更严格 count/index 条件（`gearhub-ch585-codec.ts:51`；`gearhub-pan1080-codec.ts:89`；`attackshark-pan1080-codec.ts:53`；`docs/reverse-engineering/attackshark-component.md:60`）。GearHub 注释明示这是保守的合成准入条件，硬件回显未验证，不能把它写成已证明的厂商回显契约。42000 与 26000 是不同型号来源，不是同一设备上限冲突。

### 接入门槛

必须同时匹配 PID、正确命令家族以及 `8F` 内部 ID。R2 型号表的 5043 还分配给 ID3092 等，4026 也分配给 ID1643/R3；仅 PID 仍不够（上面的 R2 源 SHA，搜索这些 `id:` 行）。同一个内部 ID 与固件/transport 的实际关联、真实描述符和 native/WebHID framing 仍需证明。GearHub 只接 synthetic transport，AttackShark 只有离线 body decoder；两边当前没有生产注册。ID2285 的名称矛盾继续保留，不从 R2/X3 Pro 结论外推（`gearhub-pan1080-codec.ts:14`；`docs/reverse-engineering/gearhub-ch585-r02.md:7`）。

### 直接复核的 GET 原件锚点

| 原件 | SHA256 | 搜索锚点 |
|---|---|---|
| R2 CH585 `7af3e54f.js` | `69fe1cf109492a9c5015435b0fe1cf7502806caf688a67c0b1c64f0eb5fa5599` | `getDPI=`、`getAllParams0=`、`_decodedReportRate=` |
| X3 Pro CH585 `65d74469.js` | `24b4e84d32aa65eaf8c2674541a66967c689ceb321d831cbbc8ef78bdc86ad6c` | `getDPI=`、`_decodedReportRate=` |
| R2 Pan1080 `c5a66cc9.js` | `5c4c77a67d1ab3972104b2a303df1be94b5a7234194dd66f066727b1ce2238a3` | `getMouseOption1=`、`getMouseOption0=`、`_decodedReportRate=` |
| X3 Pro Pan1080 `e433cdfc.js` | `eed1a9361cd5e55c82028dbc7ea12f0e9a79a1a9ca982dec08a72e524d1fd39e` | `getMouseOption1=`、`getMouseOption0=`、`_decodedReportRate=` |

R2 目录为 `.mouselab-local/oem-expansion-20260912/gearhub/extracted/8d25e91c71714775/app-payload/resources/app/dist/js/`；X3 Pro 为 `.mouselab-local/pipelines/brand-round2-20260908/root/attackshark/app/resources/app/dist/js/`。上文型号表也分别在这些目录中。文件名相同不等于内容相同，本表哈希对应本轮实读原件。

Glorious CORE 原件 `.mouselab-local/pipelines/brand-round2-20260908/glorious/core-2.1.21-source/out/main/index.js`，SHA256 `9de8428785a7a0aee5aa965a782d41c891152411cb47051fa386ac802149bb75`：搜索 `const ModelOWireless =`、`const ModelOEternal =`、`MouseV2ProDeviceHandler`、`MouseOEternalDeviceHandler`、`PrepareReadFWVersionBuffer`、`PrepareBatteryStatsBuffer`，分别核实型号通道、不同 handler 和信息请求。这补充第 4 组的实现比较，未执行厂商 JS。

## 本轮验证与范围

- `npm run build` 通过；基线检查为 `node --test tests/adapter-coverage-parity.test.mjs tests/driver-coverage.test.mjs`，前后各 19 项，13 通过、原有 6 项失败，按失败名称逐项比较，无新增失败。
- 重跑现有只读可达性清单；静态核对五组候选/通道/字段；原件哈希核对；运行上述纯 matcher / decoder 合成探针。
- 没改产品源码，没有新增行为测试，也不编造“改前红、改后绿”；本任务交付是带来源的研究结论。没有联网取资源、运行厂商代码、接真实设备、读取品牌 `local/` 或改动已有交接文件。
- 新增产物仅本文。原始基线与探针输出存于 `/Users/milo/.codex/reports/driverless-phase5-20260913-z7VbMX/` 的 `research04-*` 文件。
