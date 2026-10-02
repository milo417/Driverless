# 全量鼠标协议组件与研究 harness

默认入口 `npm run research:harness` 处理项目已收录的全部来源记录，按协议族复用检查组件，为每条记录保留身份、来源、实现关联和下一步。已有运行时实现与新研究解析器都在这个入口中；六个详细研究 case 是补充证据，入口范围不受这六个型号限制。

实现位于 `scripts/research/harness.mjs`；旧 `scripts/research-harness.mjs` 保留为兼容 CLI 入口。每次运行的 `implementation` 清单同时记录兼容入口与实际实现的 SHA-256。

当前固定输入共 **3,159 条原始来源记录**，另有 **124 条本地候选补充**，形成 **3,283 条研究项**。来源之间存在同名、不同连接和不同时间快照，不能把它们相加当作唯一实物型号数。

| 输入集合 | 原始记录 |
| --- | ---: |
| 当前 OpenMouse 协议目录 | 345 |
| 当前厂商目录 | 249 |
| OpenMouse 公开页面观察快照 | 668 |
| OpenMouse 历史静态列表 | 226 |
| 已取得的 EloShapes 发现目录 | 1,671 |

当前产品目录另按 UI 原有规则保留 **435 个显示型号组、743 个连接/身份选项**及其来源关系。这与历史、发现记录的全量研究清单分开统计。未知身份和非鼠标例外也保留；厂商条目不会因语言或域名被筛掉。

## 参考思路与实现范围

参考 [DeepSeek Harness 官方介绍](https://www.deepseek.com/harness/) 和[架构文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md) 中的组件组合、显式依赖与事件记录思路。在本项目中，已有 Node.js 研究脚本足以承担当前工作，因此实现了小型 runner，没有增加框架依赖。

| 过去的工作方式 | 现在的组件职责 |
| --- | --- |
| 每个品牌分别记录包路径、哈希与分析结果 | `sources` 统一核对原始文件大小和 SHA-256 |
| 人工重新寻找反编译位置 | `spans` 核对已审阅区间的 UTF-8 字节偏移与哈希；原生二进制也使用原文件偏移 |
| 字段表停留在笔记中，或者各自运行测试 | 17 个共享鼠标组件各运行一次对应测试，并记录代码与测试文件哈希 |
| 继续研究时重新回忆缺少什么 | 每条来源记录都有研究项；详细 case 额外保存精确协议分支、字节证据和剩余问题 |
| 命令输出分散 | 每次运行保存独立的事件日志、JSON 结果和可读报告 |

`harness-inventory.mjs` 复用现有目录分组逻辑并收齐全部来源；`harness-families.mjs` 注册 13 个运行时协议组件与 4 个研究解析组件；`harness-core.mjs` 负责依赖排序、结果与事件；`harness-report.mjs` 将组件结果关联到逐条研究项。底层解析器仍位于 `lib/protocols/`，可独立调用。

KO-ONE 的有线/接收器复用一个检查组件，ATK/VGN 复用 EEPROM16 检查组件。M6 与 Nape、G-Wolves HTX 与旧代/共享接收器、Attack Shark 两条同名分支仍保留独立规则。新增型号会自动进入清单；只有明确的本地 adapter 元数据或审阅后的研究关联才能引用实现组件。来源里的协议名称只算线索。

各实现的测试每轮只执行一次。四个新研究解析组件复用详细 case 中已通过来源/字节检查的测试结果，避免再次执行；其余运行时组件执行现有离线协议向量与模拟会话测试。这个检查层次不会自动声称它验证了每个型号的厂商原件或真实硬件。

研究关联保留精确来源键。MCHOSE 的内部协议 productId 不被当作 host USB PID；Attack Shark 的两个同名分支和 Glorious Eternal 以独立研究声明保存。G-Wolves 的 25 条旧代端点记录只获得对应源码证据，21 条共享 `3854` 记录只关联“旧协议不适用、身份仍未解决”的证据；它们不会引用 HTX Ultra 有线组件。

## 使用

在仓库根目录、Node.js 22.13+ 环境下执行：

```sh
npm run research:harness -- --list
npm run research:harness
npm run research:harness -- --family eeprom16
npm run research:harness -- --case mchose-a7-v2-pro
npm run research:harness -- --case attackshark-x3-pro-ch585
npm run research:harness -- --case attackshark-x3-pro-pan1080
npm run research:harness -- --case all
node --test research/tests/research-harness*.test.mjs
```

默认运行全量清单与全部 17 个鼠标组件。`--family` 保留全量清单，只执行选中协议组件；`--case` 聚焦一个详细证据分支。`--list` 列出两个层次的入口。

全量发现目录位于 `.mouselab-local/pipelines/eloshapes-20260907/discovery/catalog.json`；原始官方包及解包文件位于相应 artifact 指定的 `.mouselab-local/pipelines/brand-round2-20260908/` 路径。这些本机研究输入没有提交进仓库；文件缺失会明确失败，不会静默缩小全量范围。runner 不会自行下载文件或执行厂商程序。

默认输出在 `.mouselab-local/harness/<时间-随机标识>/`，也可传 `--out <新目录>`。如果目标目录已有 `events.jsonl`，运行会拒绝覆盖。

- `events.jsonl`：运行版本、证据清单哈希和按依赖顺序追加的组件事件；`sequence` 在每个 case 内递增。
- `report.json`：完整来源清单、当前 UI 分组与端点、17 个共享组件结果、型号标签分组、逐条研究项和剩余问题。
- `REPORT.md`：来源统计、共享组件检查与全部研究项。

来源或证据区间发生变化时，下游研究 codec 检查会被阻断，其余 case 仍可继续。各族测试串行运行，默认设置 120 秒超时；KO-ONE 既有完整测试约需 150 秒，单独设置 240 秒。超时失败注明时限。源码和测试文件在运行前后均核对哈希。测试文件是已审阅的项目代码，此机制不提供执行不可信代码的沙箱。

## 状态含义

| 状态 | 含义 |
| --- | --- |
| `passed` | 当前组件完成了声明的检查 |
| `failed` | 文件缺失、哈希变化、测试失败或其他检查错误 |
| `blocked` | 必需的前序组件未通过 |
| `not-implemented` | 该 case 还没有可执行的 codec 测试 |
| `codec-exercised` | 来源、区间和 codec 合成测试均通过 |
| `source-only` | 来源与区间检查通过，codec 尚未实现 |

详细 case 的 `checksPassed` 仅在其全部组件通过时为 true；预期的 `not-implemented` 保持 false，但不造成进程非零退出。文件缺失、哈希或测试失败会导致退出码 1。全量结果另列每条记录的 `stage` 和缺口；退出码 0 表示声明的检查通过，不能据此认定全部鼠标已经适配。

字节哈希绑定的是证据版本，无法自动证明对协议的解释正确。合成测试检查解析器是否符合已审阅字段规则，也不能证明实际鼠标会返回这些字节。全部研究项都明确本次未进行硬件验证或支持提升；既有运行时权限与此前有限实机记录仍由原协议和证据管理。

## 本轮实际推进

| 研究项 | 新增结果 | 仍缺少的关键证据 |
| --- | --- | --- |
| MCHOSE A7 V2 Pro | GET06 身份体与 GET67 设置体的纯解析器；11/63 字节边界、位域、双轴 DPI、保留字段均有合成检查 | 精确设备身份、真实 descriptor、GET/E5 响应关联与实际 body |
| Glorious Model O Eternal | 确认 Windows 原生 `GetFeatureReport` 从索引 1 复制返回数据，因此 JS offset 7 对应 native offset 8 | WebHID framing、目标 profile、两个端点的物理关联、完整响应与读回验证 |
| Attack Shark X3 Pro / CH585，3151:503A | 内部 ID 3015、GET90 双轴 DPI/RGB 和 GET88 回报率解析；复制修改只改变指定槽位字段 | 实际 report-ID framing、直连/接收器路由及真实响应验证 |
| Attack Shark X3 Pro / Pan1080，3151:402A | 内部 ID 1660、D4 对应的 DPI 响应体和 D3 对应的回报率响应体独立解析器 | 精确 descriptor、响应 framing 与关联；官方 D3/D4 读方未检查响应命令回显 |
| G-Wolves 共享接收器，33E4:3854 | 将旧官方包中已定位的 10 个原生方法接入证据校验 | 当前接收器的型号识别与路由；2024 年旧包属于不同协议族 |
| SteelSeries Aerox 3，1038:1836 | 重新核对已固定固件中的 37 字节 descriptor，纳入 `source-only` case | 完整 DPI GET、字段保留路径，以及 AB 回报率响应的固件控制流验证 |

MCHOSE 和 Attack Shark 的新文件均未接入 runtime registry。CH585 的 GET90 只解释官方读取代码实际使用的 byte 2 与八槽数组，byte 0/1/3 保持未知；六档限制来自静态型号配置。两条 Attack Shark 分支都只有身份 GET 校验命令回显，其他 GET 解析器不要求未经来源证明的回显。纯 body 修改函数并非 SET 包编码器。

交叉复核还修复了 Glorious 与两条 Attack Shark 解析器的 Node Buffer 子视图问题：统一复制为普通 `Uint8Array`，避免偏移错误以及离线修改污染原始输入；对应回归检查覆盖读取和副本隔离。

详细证据见 [MCHOSE](mchose-component.md)、[Glorious](glorious-framing-component.md)、[Attack Shark CH585](attackshark-component.md)、[Attack Shark Pan1080](attackshark-pan1080-component.md) 和[此前第二轮报告](brand-round2-2026-09-08.md)。后续优先把真实 descriptor 与一次已关联的只读响应补到这些组件，不因型号同名或 VID/PID 相同就合并协议。

## 添加一个研究项

1. 固定官方源文件、完整哈希、精确型号/连接分支，以及已审阅的字节区间。
2. 新来源记录通过 inventory 自动进入全量研究项。新增协议实现在 `harness-families.mjs` 注册一次；有额外原始字节证据的分支在 `harness-cases.mjs` 适配清单。多个型号可以复用同一组件，但身份和剩余问题必须各自明确。
3. 有完整字段依据后，新增独立的纯解析器与有区分度的测试：错误长度、不同分支、保留字段、子视图及输入隔离。
4. 用 `--case <id>` 跑通证据与解析检查。没有解析器就显式保留空 codec 声明，不把证据检查视作驱动完成。
5. 对接硬件 transport 时另外评审身份、响应关联与每项写入的验证条件；此 runner 不会自动提升支持状态。

## 本次验证

最终全量运行 `2026-09-09T00-49-54-853Z-7dd75067`（本地日期为 2026-09-08）通过。17 个协议组件共 **403 项**测试，harness 的依赖、全量保留、精确关联、状态与超时回归共 **24 项**，合计 **427 项通过、0 失败、0 跳过**。类型检查和定向 ESLint 通过。

日志确认 13 个运行时协议族各启动一次，4 个研究解析器的测试结果各复用一次；3,159 条原始记录及 124 条本地补充与逐条研究项的来源键完全一致。首次整轮因 KO-ONE 120 秒时限停止该组件，调整为该族专用的 240 秒后，最终完整整轮通过。

汇总见[验证清单](../../research/artifacts/component-harness-2026-09-08.json)，逐条进度见完整本地报告（`.mouselab-local/harness/2026-09-09T00-49-54-853Z-7dd75067/REPORT.md`，仅本地）。G-Wolves 共享接收器和 Aerox 3 的详细 case 仍明确没有 codec；全量研究入口已经覆盖它们，尚未增加实际控制能力。
