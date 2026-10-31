# Driverless：REA 6.4.0 整体复核与下一步研究优先级

日期：2026-10-11。用户选择的范围是“整体复核，找出最值得继续研究的缺口”。

## 结论

当前最先要做的是修复运行时注册与支持目录的集成遗漏，然后补足已有可写路径的独立证据。继续增加来源包数量不是这一轮的首要问题。

本轮确认一项集成缺陷：Incott、Pwnage、AULA 已进入运行时注册器，却没有对应候选元数据，现有一致性测试六项全部失败。协议研究优先考虑 Ninjutso 宏目录副作用、Logitech 普通按键映射闭环和 Cooler Master MM710 的独立差分；MCHOSE 与 Darmoshark 宏编辑是有明确入口的后续功能方向。

这是整体基线审查加代表性 REA 抽样，不是所有品牌、固件或生产路径的完整重新逆向。未连接硬件、执行厂商程序、发送 HID 命令或部署；未修改生产代码。没有把已有源码分析包装成 REA 二进制证据。

## 当前基线与统计边界

- 仓库真实路径：`/Users/milo/Projects/Repos/Driverless`；`MouseLab` 为链接入口。
- HEAD：`6252a56a5de7431f44e9a3ef56f5f6bea0dafff1`。
- 开始时已有未跟踪内容：`docs/reverse-engineering/razer-viper-v3-motion-sync-corded.md`、`rea/`；本轮保留。
- 实际连接的 REA：`rea-agents 6.4.0`，技能版本 37，170 个 MCP 工具；原生提供者 Ghidra 12.1.2。
- 当前注册器有 31 个 mouse driver 条目；这不是零售型号数。
- 本轮 `npm run driver:coverage:check` 通过。当前生成账本是 1,239 来源行、832 严格规范化标签、166 品牌、410 个元数据 USB 候选身份、132 个精确 USB 候选来源行。
- 该来源账本的 `protocolReviewedSourceRows`、`hardwareVerifiedSourceRows` 均为 0。它们是这一份来源行账本中的关联状态，不证明项目从未研究协议或没有其他硬件读数。
- 410 的计数来自当前元数据，受下述缺失三家族问题影响，不能视为完整运行时端点清单。
- 旧 coverage.md、早期矩阵与后续追加报告存在阶段差异；应按来源版本与证据等级关联，不能覆盖或相加成“支持鼠标总数”。

证据：[注册器](../../lib/protocols/registry.ts)、[生成计数](../../research/generated/driver-coverage.json)、[旧覆盖说明](coverage.md)、[八品牌交付索引](../../specs/002-organize-driver-deliveries/delivery-index.md)。八品牌的 5 模块/113 测试与独立旧批的 24/470 保持各自范围；本轮没有重启其已停止的深挖任务。

## 已确认问题

### F1｜优先修复：运行时与目录元数据不一致

**类型：已复现的集成缺陷，P2。**

`registry.ts:51–53` 注册了 `incott-gseries-config`、`pwnage-stormbreaker-v2`、`aula-native-eeprom`。`adapter-metadata.ts:67–103` 没有对应候选，功能说明也缺失。`catalogSupport()` 在同文件第 111 行只从这份候选表匹配，因此这些已注册驱动不会得到应有的目录支持展示。

现有 `tests/adapter-coverage-parity.test.mjs` 6/6 失败：Incott 期望 2 个端点、Pwnage 8 个、AULA 4 个，元数据实际均为 0。不是需要先破解新协议才能解决的问题。

下一步应补齐精确候选与真实能力文案，再重跑 parity/catalog 检查。AULA 当前没有 DPI 编辑，不能套用默认“可写 DPI”特性；Incott 初始身份协商与 receiver 限制也须保留。本轮为审查，没有修复。

来源：[registry.ts](../../lib/protocols/registry.ts)、[adapter-metadata.ts](../../lib/protocols/adapter-metadata.ts)、[现有断言](../../tests/adapter-coverage-parity.test.mjs)、[AULA 会话](../../lib/protocols/aula-session.ts)。

### F2｜最高证据优先级：Ninjutso 宏目录存在循环验证

**类型：独立证据缺口，尚不能判定为已发生的固件错误。**

`ninjutso-macros.ts:96` 按首次按钮引用顺序去重并补零；模拟设备也实现了同一目录副作用。合成测试只能验证双方约定一致，不能独立证明固件更新时机、排序、尾零以及仅写按钮是否足够。3950 分支因目录与第七按钮重叠，当前禁止修改绑定；不能拿这一保护当作 3395 分支已被验证。

下一轮用 REA 从精确原厂包追踪目录更新/按钮写入路径，随后用独立原厂捕获或固件执行证据检查“绑定→目录变化→独立读取”。完成前保留实验性边界。

来源：[宏编码](../../lib/protocols/ninjutso-macros.ts)、[会话限制](../../lib/protocols/ninjutso-session.ts)、[明确记录的证据限制](ninjutso-buttons-macros-20260910.md)、[模拟测试](../../tests/hid-ninjutso.test.mjs)。

### F3｜最值得继续的原生链：Logitech 普通按键映射

**类型：高价值协议闭环缺口。**

后续报告已经完成 2202 v0 的生产接入，不能再以早期“2202 未接入”启动研究。SUPERLIGHT 2 现有证据已到五槽、两层默认绑定、普通鼠标动作 UUID 解码、8110 Fn3/Fn4 的 16 字节表，以及主机宏请求。

仍缺 unified-assignment handler 到实际原生配置实例的连接、真实型号 feature 发现、单项修改后独立 Fn3 回读、按下/释放行为。Fn4 ACK 不比较完整表；它不能替代读回。宏执行器和断电保存是独立问题。

下一轮从已记录原生地址与调用切片接续，先闭合普通鼠标动作；不要从整个 G HUB 安装包重新扫描，也不要先做任意宏。

来源：[最终追加报告第 249–265 行](ghub-followup-20260909.md)、[调用链账本](../../research/artifacts/ghub-button-execution-trace-20260909.json)、[独立字节验证](../../research/artifacts/ghub-button-execution-root-verification-20260909.json)。本地原件：`.mouselab-local/native-drivers-20260909/ghub-followup/unpacked/core/LGHUB/lghub_agent.exe`；历史 SHA-256 `7a3813b91c52fffd746f98081a8dae7f230b3855342e4d11c712cc6d31768ae2`，本轮未重分析此大文件。

### F4｜最合适的原生小范围试点：Cooler Master MM710

**类型：已有原生 GET/SET，缺独立差分和设备门槛。**

已保存的 CMUOT.dll 有精确 PDB、性能块、活动档、轮询率 GET/SET 和保存序列证据。下一步应验证独立执行差分、响应关联、未知字节保留以及 fresh GET；实际 descriptor、固件身份与断电持久化仍需要对应证据。

旧资料明确指出原厂 SET 只等待匹配前缀，不自动独立 GET。不能照搬完整 setPerformance 来实现一个回报率操作：它还改其他设备字段和主机设置。

本轮已重核 SHA 并通过 REA 绑定 CMUOT.dll；原生函数抽样结果见后续“REA 实际抽样”记录。

来源：[原生批次报告](native-batch-hyperx-cm-steelseries-20260909.md)、[机器账本](../../research/artifacts/native-batch-hyperx-cm-steelseries-20260909.json)。

### F5｜功能扩展的明确缺口：MCHOSE 与 Darmoshark 宏

**类型：设计上尚未开放的功能，不能作为运行时 bug 计数。**

- MCHOSE 已有 SET55 分页上传与 SET53 名称编码，但会话没有 `setMacro` 和 `state.macros`。应先完成 GET65 全量读取、名称/内容/引用对应、分页完成与写后独立回读。来源：[宏编码器](../../lib/protocols/mchose-macro-codec.ts)、[会话](../../lib/protocols/mchose-session.ts)、[高级测试](../../tests/hid-mchose-advanced.test.mjs)。
- Darmoshark dms_v2 已能按页读取并绑定现存宏；下一步是创建/替换/删除的分块 ACK、容量和失败后的存储状态，不应重复做已完成的读取。来源：[宏编码器](../../lib/protocols/darmoshark-macro-codec.ts)、[会话](../../lib/protocols/darmoshark-session.ts)、[测试](../../tests/hid-darmoshark.test.mjs)。

### F6｜硬件证据必须按驱动绑定：GW5617 与 GW5618

**类型：精确硬件验证缺口。**

`33e4:5617` 进入 CompX；`33e4:5618` 进入独立 Output8 EEPROM 驱动。9 月 13 日的 5617 读回不能验证 5618 的 DPI 上限与标量修改 X 时保留 Y。导出的 `dpi.max` 来自候选配置，不是固件独立报告。

现有订正已经说明：X=Y 的初始状态本来可以验证保留 Y；真正不能借用的原因是驱动不同。下一轮应找精确 5618 样本或独立固件证据，避免按商品名合并。

来源：[订正说明](../../research/artifacts/gwolves-htx-ultra-8k-compx-readback-20260913.NOTE.md)、[路由测试](../../tests/catalog-support.test.mjs)、[独立驱动测试](../../tests/hid-gwolves.test.mjs)。

## REA 实际抽样与可复用证据

### Finalmouse XPanel

对象为 2026-09-07 保存的官方 JS 缓存，本轮没有重新下载官网，因此不声称这是今天的最新厂商版本。

1. 对缓存目录执行 `analyze_javascript_application(detail=summary)`：95 个 JS 全部语法解析成功，0 parse failures；目录也含 95 个 inspection sidecar，总 relevant_files=190。完整语义图因资源预算而 partial，不能称作完整特性恢复。
2. 从 retained Evidence 按 node_id 取配对/控制模块视图，未重复整目录分析。
3. 校验 manifest SHA 后，制作两个字节一致的独立模块副本，分别分析。两次输入范围内 application coverage=complete，semantic coverage 仍为 unknown/partial；未包含导入依赖，不能据此证明跨模块运行路径。
4. 对照原始代码，仍可确认配对控制含读/写/清除状态构造和 rebootRequired 解析；页面按 dongle/mouse 两个槽处理结果与重启。其实际缺口是双设备状态协调、部分完成恢复和物理验证。优先级低于现有可写路径的可靠性证据。
5. 对 literal `pair` 的一次 incoming graph trace 返回 no-match。工具明确指出这不证明功能不存在；原始字节中该字符串与调用确实存在。这也说明不能把 REA 图搜索的无结果当作否定结论。

原件：
- 控制模块 `Do-R1UTi.js`：33,830 bytes；SHA-256 `5e9ae6ea31c1a47e52ff202a1041cdfbf7a24d8a5db9239610f17b10bdc26ea6`。
- 配对页面 `15.CqNdzww1.js`：7,904 bytes；SHA-256 `a58fb6bcfafb0628abfb53e433652797e817eaaf919b47f0417a24f161fa6212`。
- 当前缓存是按哈希前缀扁平命名保存的；相对 import 路径不等于原站结构。以后需要跨模块图时，应依据 URL manifest 重建只读路径映射并标明缺失依赖，不改动原件。

REA Evidence：
- 整目录父记录：`ev_970e9fd9ebd5b186bff7a05fdd6c82c6bbf2fbeff79c7eac2cddcd7e1f02764e`。
- 控制模块独立分析父记录：`ev_82a6fa4a9107c810d6c7c557b4911c846b0e66a7e531fc3258f370b41df74054`；summary `ev_3b40a964f36682c6710d1fb4287cfad65f66ed7c3a993d590e89ddde6b06dd9c`。
- 配对模块独立分析父记录：`ev_2cd3fd57acc5f5532c48a851ab39405c567869f4f6ebe80a90fceb6dea5aa78d`；summary `ev_6ff5b8949f09a11dc1df1e83f481149ade55b2ce47ea83e2a26fddbbbe448478`。
- no-match trace：`ev_4d7fc6d839c7a09e9cc16f4ef04fec23c739083248cf4cec53f35f930badf558`。

输入映射、字节一致副本和选定完整 Evidence 视图保存在本地忽略目录 `.mouselab-local/rea-baseline-20261011/`。视图引用的完整父图只在分析期间的 REA session 内保留；本轮结束将关闭会话，释放临时原生数据库。整张大图未导出；后续可用输入重建，不能假定 retained ID 永久可查询。

### Cooler Master 原生抽样

- 原件：`.mouselab-local/native-batch-20260909/hyperx-cm-steelseries/masterplus/app/CMUOT.dll`，6,273,024 bytes，x86 PE DLL。重核 SHA-256：`64f02ab1950924c816c879a417ce2d280d128fcb0161736528e4867194f5956e`。
- REA/Ghidra 对 `0x101f4a40` 返回完整函数范围 `0x101f4a40–0x101f4e98`（1,113 bytes）。反编译与汇编确认调用 `0x102795d0` 后，以 `0x7d0=2000` 毫秒等待事件，成功后从主机队列复制回应。函数的原 MM710ReadUsb 名称沿用旧匹配 PDB 记录；本轮 Ghidra 以 `FUN_101f4a40` 显示，未声称重新导入了 PDB。
- 对 `0x103465e0` 的结果确认三组清零的 65 字节缓冲、`0x0141/0x5550/0x0041` 小端字，得到 `41 01 → 50 55 → 41 00`。汇编 `0x103467dc` 把第二次返回值保存到 EDI，`0x103467f8` 检查连接状态，`0x10346810` 才可能发送末尾命令，`0x10346815` 返回保存的 EDI。**这是对保存返回语义的新增明确复核：函数成功返回不能证明三步全部成功，更不能证明设备断电保存。**
- 未执行 DLL 或厂商客户端；只对两处函数做静态抽样，没有独立模拟器、设备 descriptor、真实 GET 或断电验证。
- 提供者为 Ghidra 12.1.2；REA 接受此版本，但其 bridge 声明的已验证构建为 12.1.4。反编译仍有调用约定/间接调用和 no-return 模型限制，涉及结论已用对应汇编核对。
- 父 Evidence：Read `ev_bf63d231b0cb56bc0f94bc662dc0e79e52dbccad8ad27d842966b784071b4f5d`；Save `ev_4bc645adf1a51cd1e8fc76c9ade799879370f88c6a64339ec490117ac4fe2422`。
- 完整伪代码视图：`ev_fb4172d4fd1b448d5735c70360f583c5be5dbbe00b0bb4649635981e9834f34d`、`ev_1c01ea9990197cc5fa9ddf41bde6375afcc73e3f4a0cc8cea7d9da7ea5e40046`。伪代码及汇编的完整视图已分别保存到本地证据目录；函数 dossier 的其余大型图未导出。

## 本轮检查

| 检查 | 结果 | 证明边界 |
| --- | --- | --- |
| `node --test tests/adapter-coverage-parity.test.mjs` | 0 通过 / 6 失败 | 复现 F1；exit 1 |
| `node --test tests/hid-finalmouse.test.mjs tests/hid-finalmouse-capability.test.mjs tests/hid-finalmouse-snapshot.test.mjs` | 114 通过 / 0 失败 | 合成设备与状态测试 |
| `node --test tests/hid-mchose-advanced.test.mjs tests/hid-darmoshark.test.mjs tests/hid-ninjutso.test.mjs tests/hid-gwolves.test.mjs` | 447 通过 / 0 失败 | 对应已有合成场景，不消除 F2 的循环证据 |
| `npm run driver:coverage:check` | 通过 | 当前输入与生成账本一致，不替代独立证据 |
| parity/catalog/GW5617 补充联合组 | 未完成，已终止本轮自建父子进程 | 不计通过数；parity 已独立复现 |

未运行全量 E2E、全仓构建或真实 HID 验收；本轮未修改运行时代码，不以部分测试声称全项目通过。

## 下一轮执行顺序与完成条件

1. **目录一致性修复**：补 F1 精确候选及文案，parity/catalog 检查通过，生成账本可重新验证。
2. **Ninjutso 独立证据**：取得不共享当前模拟器假设的目录更新证据；逐条说明 3395/3950 可确认和不可确认的操作。
3. **二选一的原生试点**：优先 MM710 的小范围差分；需要按键功能时接续 Logitech 8110。每个成果绑定 SHA、函数/资源位置、精确型号、独立读回要求。
4. **宏生命周期扩展**：MCHOSE GET65 与 Darmoshark 分块提交/存储状态先于开启编辑 UI。
5. **准确硬件矩阵**：按 VID/PID、adapterId、固件、连接方式记录，优先 GW5618 与拟推进的新协议；将重连/断电保存与一次 ACK 或 GET 分开。
6. **后续探索**：HyperX Legacy 的原生 GET/SET、SteelSeries Aerox 的 DPI GET、Finalmouse 双设备配对。现有素材很多，但需按精确组件和问题进入，不做泛化品牌扫描。

## 原始问题检查表

- 当前项目与工具身份：已回答。
- 当前实现、来源、统计关系：已回答至本轮基线；确认 F1 与历史口径漂移。
- 最值得研究的缺口：已排序，并给出每项下一步证据条件。
- 当前 REA 对实际厂商原件的可用性：已做 JS 与两处原生函数抽样，见上。
- 所有品牌协议正确性、真实设备兼容和最新厂商版本：未覆盖，未作完成声明。
