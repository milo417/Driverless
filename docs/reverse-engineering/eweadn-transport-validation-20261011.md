# EWEADN 四套鼠标 SDK：传输与复用边界（2026-10-11）

结论：存在可复用的编码研究材料，尚不足以增加 EWEADN 驱动或扩大现有匹配。Freq A 与当前 K-snake 的配置字段有明确亲缘；Jiangmeng 与当前 report-8 EEPROM 家族有明确封装亲缘；Zhanli 是另一套含鉴权的命令协议；Beiying 的两层实际依赖也已恢复，但混淆后的线缆协议尚未完整还原。相同品牌、VID/PID 或方法名称均不足以复用写命令。

## 证据来源与实际检查

输入为 `.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/index.json` 绑定的厂商 source-map `sourcesContent`。本次重新核验 **95/95 文件**的字节数和 SHA-256，核验 **18 个 source map** 的原始哈希，并逐项比较 sourceIndex、sourceName 和 sourcesContent 哈希，均 **0 不一致**。源码注释中的“抓包实际格式”“demo 对齐”仅是厂商源码声明，本次没有取得对应硬件捕获，不提升为实机证据。

本次直接调用 REA `analyze_javascript_application`，新增三组未修改字节的输入：Beiying 五个 TS 文件、`@bytech/mouse-pix@1.11.1` 一个 JS 文件、`@bytech/bull@1.4.0` 一个 JS 文件。原 SDK 全量及其他三组摘要沿用父任务保存的 REA Evidence。未执行厂商代码、切换 active target、导出/关闭共享 session，未新增驱动或修改目录。

| REA 输入 | 解析文件 / 失败 | application coverage | semantic coverage / unknowns |
| --- | --- | --- | --- |
| 原 95 TS SDK | 95 / 0 | partial | partial / 9,268 |
| Zhanli 小组 | 3 / 0 | complete | unknown / 1,868 |
| Freq 小组 | 2 / 0 | complete | unknown / 166 |
| Jiangmeng 小组 | 2 / 0 | complete | unknown / 3,291 |
| Beiying wrapper 新组 | 5 / 0 | complete | unknown / 2,259 |
| mouse-pix 新组 | 1 / 0 | complete | unknown / 6,633 |
| bull 新组 | 1 / 0 | complete | unknown / 4,900 |

`complete` 只表示对应静态输入的 application 解析覆盖，并不证明语义等价、运行路径、成功通信或硬件验证。摘要、原始文件哈希、厂商定位和结论索引见 [machine index](/Users/milo/Projects/Repos/Driverless/research/artifacts/eweadn-transport-validation-20261011.json)。

## 1. Freq：先建立 A/C 分离的只读 oracle，再考虑 K-snake 的字段复用

方案 A 从 HID descriptor 取 Report ID，将报告 ID 与协议负载分离；方案 C 使用 64 字节数组，首字节 `F0` 被 `hid_write` 作为 Report ID，实际 data 是剩余 63 字节。两者不能以同一“64 字节包”概念混用。当前 descriptor 解析器取第一个长度至少 8 字节的 output report，未核验 vendor usage、唯一通道或 input/output 对应关系。[freqHidTransport.ts，L10–41、L55–92](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/freq/freqHidTransport.ts)，[deviceProtocol.ts，L214–219](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/freq/deviceProtocol.ts)。

A 方案的 DPI、stage count、active stage 和 sensor/debounce/sleep 偏移，与当前 K-snake 有可比较材料；但配置 GET 头为 `55 0E 01 0B 30`，当前 K-snake 为 `55 0E A5 0B 2F 01 01`。A 的写入尾字段位于索引 54，现有 K-snake 读尾字段使用索引 55；因此“字段相近”不能推成包相同。C 又将配置体提前到索引 8，并采用单字节回复命令。应分别生成固定字节 oracle，保留实际 variant 和原包。[方案 A，L30、L91–133](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/freq/freqProtocolSchemeA.ts)，[方案 C，L22–34、L105–135](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/freq/freqProtocolSchemeC.ts)，[现有 K-snake，L26–56](/Users/milo/Projects/Repos/Driverless/lib/protocols/ksnake-codec.ts:26)。

真实缺证：精确型号对应的 descriptor、A/C 锁定依据、回复关联及独立完整回读。当前 Freq input listener 忽略 DataView 的 byteOffset/byteLength；低层队列取下一条输入，没有命令关联，send 异常被吞掉，`readP` 本身无超时。上层部分配置调用会筛命令头，但这不能证明全部调用安全。配置解析还将空白/FF 数据转换成默认值，必须与真实设备设置分开。[deviceProtocol.ts，L170–206、L351–371](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/freq/deviceProtocol.ts)，[fallback，L26–70、L85–91](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/freq/freqProtocolShared.ts)。

## 2. Jiangmeng：可比较 EEPROM framing，但成功判定和宏读取需要独立重建

Report ID `08`、16 字节 payload、命令 `07/08`、大端地址、长度字节及末字节 `0x55 - ReportId - sum(payload[0..14])`，与现有 EEPROM 编码器明确一致。标量另存 `value` 和 `0x55-value`。这支持复用纯编码的测试思路，不能证明任何 Jiangmeng 型号可使用现有 ATK/VGN/AULA session。[Jiangmeng，L111–121、L1387–1417、L2252–2258、L2409–2432](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/jiangmeng/JiangmengHIDDevice.ts)，[现有 EEPROM，L4–35、L63–70](/Users/milo/Projects/Repos/Driverless/lib/protocols/eeprom16-codec.ts:4)。

需要优先修正研究 oracle 的两处真实缺口：`_sendHIDBufferInternal` 最多重发五次，并在比较循环中遇到 `receivedData[1]===1` 直接返回成功；而 `_handleInputReport` 将同位置的 0 作为成功分支。输入解析支持可选前导 Report ID，但底层比较没有一致归一化，也未见该函数核验回复校验和。不能把其布尔结果当作已确认写入。[Jiangmeng，L886–916、L1420–1483](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/jiangmeng/JiangmengHIDDevice.ts)。

宏确有设备读取路线：按键类型为 macro 时读取槽内容；并非全部来自本地缓存。但 `_getMacroContext` 将超过 10 字节的 remaining 一次传入 `_getEepromBuffer`，后者只发单个 16 字节包、从回复最多复制可用字节；`_getMacroData` 忽略 name/context 返回值而总是返回 true。长宏完整性及失败传播未建立。源码中的 `_loadDeviceConfig` 有禁用注释，但另有正常分块 `_readDeviceFlash`，不能把旧注释误读为“全部 EEPROM 读未实现”。[L1509–1544、L1614–1650、L1984–2029、L2117–2163](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/jiangmeng/JiangmengHIDDevice.ts)。

真实缺证：精确 CID/MID/传感器/firmware 与 USB 型号绑定；合法 status=1 的命令例外；全部响应校验与迟到帧排除；长宏分块、字节总数、名称/动作校验和，以及不依赖 ACK 的完整写后回读。下一步应先构建正常/错误 status、可选报告头、迟到帧和最大宏长度的离线 oracle。

## 3. Zhanli：独立只读 session 候选，不能复用 Freq/EEPROM 写路径

低层分别支持含 Report ID 的 33/65 字节数组，发送 32/64 字节 payload。33 字节路径对索引 5–31 累加校验；65 字节路径带 command/status/package/data-length，源码明确不添加 CRC8，status=5 时自动重登并重发。通知 D1/D2/D3/D4/D9 与普通回复分流；64 字节路径预先注册 expected command，32 字节路径没有 expected command。[deviceProtocol.ts，L137–144、L210–245、L467–490、L668–708](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/zhanli/deviceProtocol.ts)。

真实缺证：2.4G fallback 接受首字节为 0 的非通知输入，未同时绑定该输入的命令、槽位、请求序列；不能保证它对应当前 GET。登录重试不可照搬到通用写路径。宏列表把 localStorage 动作/名称作为真相源，仅合并设备按键的循环模式，未证明设备宏内容读回。应先以精确 USB/usage 和身份 GET 建只读候选，分别验证通知、配置、配置名/槽位及鉴权过期行为。[回复 fallback，L225–235](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/zhanli/deviceProtocol.ts)，[宏来源，L182–196、L310–318](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/zhanli/macro.ts)。

## 4. Beiying：依赖已在原捕获中找回，下一步应解开 Bull 插件而非猜命令

wrapper 创建 `MousePix(device,{reportId,protocolVersion:V2_1})`，默认 Report ID 为 3；初始化通过 `base.getUUID()` 和 `base.getBasics()`，并串行化操作。它不直接提供 wire framing。[basic.ts，L13–26、L48–49、L564–579、L895–920](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/beiying/basic.ts)。

这不是缺失原字节：外围 manifest 中已有 `@bytech/mouse-pix@1.11.1/dist/index.esm.js`（SHA-256 `af55ccb3507a13093f4d2a6e2fb1fca285b136066f1ca9ccdb6b6e5befc6c533`）及 `@bytech/bull@1.4.0/dist/index.esm.js`（`d6cd8ecfb3b1842b97d43500c43e80703142049ef80a8f14c7f2aed4a94d323f`）。本次原样复制各一文件后做直接 REA 解析，均 0 parse failure。mouse-pix 的可见 getUUID/getBasics 分别请求 `(79,128)`、`(79,129)`，实际通过 Bull 插件；另有 report9 图表/OTA相关实例，不能都当成配置通道。两个文件为一行混淆源码，machine index 保留来源、哈希与精确 UTF-16 偏移。[mouse-pix 原文，L1](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/sources/af55ccb3507a13093f4d2a6e2fb1fca285b136066f1ca9ccdb6b6e5befc6c533.js)，[Bull 原文，L1](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/sources/d6cd8ecfb3b1842b97d43500c43e80703142049ef80a8f14c7f2aed4a94d323f.js)。

真实缺证：插件的正常配置包长度/校验、response validation、ACK/status 和分包规则仍受混淆与 semantic unknown 限制；不能仅根据 Report ID=3 接入。宏 wrapper 的 `getMacroList` 读取本地存储，setMacro 先更新本地列表再调用 SDK；成功 UI 列表不等于设备内容确认。[macro.ts，L485–489、L535–580](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/beiying/macro.ts)。下一步只处理已捕获的 Bull MousePix 插件和一个正常只读 request/response，先与 graph/OTA 分开。

## 5. 目录与能力宣传：先解开共享身份，再谈接入

厂商表本身展示共享 USB 身份：`A8A4/A8A5:2255` 同时有 GS02 Pro、E7 V2 的 `freqC` 及 G5 的 `freq` 声明；这又与当前 K-snake 候选相同。Beiying 的 S7Max/S7Ultra 也共享多组 `372E` PID。该表提供调查候选，不能按品牌或 USB 号推导单一型号、同协议写入或宏能力。Freq 的目录 scheme resolver 还默认 A，且筛选 `solutionRovider==='freq'`；不能把外部 `freqC` 标签自动等同于该 resolver 已确认的 C。[厂商表，L2335–2428、L2546–2630](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/sources/38ecda31b002d7e2336d64b98562337c1842b8c869c9dfb05878d1125de186f5.ts)，[resolver，L15–79](/Users/milo/Projects/Repos/Driverless/.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/freq/freqLinkScheme.ts)。

真实缺证：每个目标的 consented descriptor、实际型号/配对鼠标身份、firmware 和传输 variant 证据，以及冷启动后独立宏内容读取。下一步应建立“原始厂商目录行 → 描述符 → 实际身份 → 协议 variant”的证据链；宏名称、绑定、内容和持久化分别标注。现阶段不新增 runtime 候选，不复用任何写命令，也不声称实机支持。
