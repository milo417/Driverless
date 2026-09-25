> 当前后续交付入口：[Panel / Vial 本轮交接](HANDOFF-PANEL-VIAL.md)。下面保留此前 DPI 阶段报告，不代表 2026-09-10 05:44–08:44 这轮的最终状态。

# Driverless DPI 改造交接：首轮实现与第一性原理复核已完成

更新：2026-09-10 CDT。工作目录：`/Users/milo/Projects/Repos/Driverless`。

## 当前状态

**DPI 草稿生命周期、公共操作定义、描述与执行同源、MCHOSE 指定存储档试点已实施并完成本轮验证。** 失败、stale 和普通刷新保留输入；逐档保存只确认本次提交版本；相关设备值变化触发冲突；重连或切换配置目标后，旧草稿保留供查看，不会自动应用。

**随后按用户要求让原 GPT 6 Pro 继续审查，并完成删减与修复。** 整表外部缩档后的隐藏草稿不再被其他保存误清理；零写入冲突可以在原会话刷新恢复；删除字符串验证元数据、协议草稿版本、无消费者的 live/多 bank 类型和重复派发，保留真实协议验证。产品代码净减少35行。当前结果以[第一性原理复核报告](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-simplification-20260910/report.md)、[本轮差异](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-simplification-20260910/change.diff)和[本轮验证](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-simplification-20260910/validation.json)为准。

从当前未提交工作区继续。HEAD 仍为 `f72b55fe2075144e98bc9b9aa427cc389e5c1938`，主仓原本已有大量未提交和未跟踪内容，**HEAD 不代表已评审或已验证源码**。不要用旧 HEAD、评审快照或旧交接覆盖当前实现。

- [首轮实施报告](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-implementation-20260910/implementation.md)：保留为删改前的实现、验收和命令记录。
- [首轮差异](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-implementation-20260910/implementation.diff)、[首轮修改前清单](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-implementation-20260910/before-manifest.json)、[首轮结束文件清单](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-implementation-20260910/after-manifest.json)：与首轮接手时工作区比较，不能拿 Git HEAD 代替。
- [首轮验证结果](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-implementation-20260910/validation.json)：总入口超时、分批补齐和两条旧基线修复均有记录。

本轮没有物理 HID 操作、提交或部署。实机兼容与断电持久化仍未验证。

## 原 GPT Pro 会话：本轮已完整阅读

用户要求接续的新对话查看同一个会话。新对话若继续架构工作，仍应使用 **Ego Lite + ego-browser** 阅读原始需求、完整评审和后续回复，再决定下一阶段实现：

**[原 GPT Pro 会话](https://chatgpt.com/c/6aa2184e-b114-83ea-a72f-0c0f8c800c98)**

首轮于2026-09-10 03:38 UTC在线完整读取，模型标签 **6 Pro**，原评审通过 **WebCodex Mac** 读取双方代码。[首轮在线读回](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-implementation-20260910/pro-session-readback.json)保存实际 URL、标题、时间与正文。随后按用户明确要求，在同一会话提供包含首轮实现的新快照并继续审查；[完整新回复](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-simplification-20260910/pro-review.md)和[新网页读回](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-simplification-20260910/pro-review-readback.json)已完整阅读并保存。Pro做静态复核，本轮最终删改由本地回归和浏览器验证，没有宣称Pro运行测试或实机验证。

保留用户已有浏览器会话，另用自己的 Ego 任务空间；不要假设旧空间仍存在。若在线访问失败，可先读本地报告准备，但应明确在线阅读尚未完成，不另开 Pro 会话冒充原 session。

保留的历史设计材料：

1. [完整 Pro 报告](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/chatgpt-pro-architecture.md)，保持原文；SHA-256 `ca00b4cfdec293953a4d213912f5d4001836eeef16a2aa1dc3f0e6e80bec5ffc`。
2. [本地建议与草案修正](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/recommendation.md)。
3. [设计验收场景](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/acceptance-scenarios.md)和[设计反证](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/local-design-challenge.md)。它们是设计输入，实际执行结果以上述本轮报告为准。

## 已实施的四处

| 改动 | 当前入口与行为 |
| --- | --- |
| 草稿生命周期 | [dpi-drafts.ts](/Users/milo/Projects/Repos/Driverless/lib/protocols/dpi-drafts.ts)、[hardware-session.tsx](/Users/milo/Projects/Repos/Driverless/components/hardware-session.tsx)：保留原始字符串、目标、基线、规则和版本；按设备/会话/配置隔离；冲突可采用设备值或重新确认草稿。 |
| DPI 操作定义 | [dpi-operations.ts](/Users/milo/Projects/Repos/Driverless/lib/protocols/dpi-operations.ts)、[runtime.ts](/Users/milo/Projects/Repos/Driverless/lib/protocols/runtime.ts)：收窄为单个 stored bank 的观察、目标和 `editSlot`，支持 grid 与离散值域、X-only 与 linked-XY。 |
| 描述与执行同源 | 注册工厂生成描述、校验和绑定执行入口；[control-actions.ts](/Users/milo/Projects/Repos/Driverless/lib/protocols/control-actions.ts)与[hardware-dpi.tsx](/Users/milo/Projects/Repos/Driverless/components/mouse-controls/hardware-dpi.tsx)消费原生 offer。MCHOSE 旧存储档能力从注册项派生。 |
| MCHOSE 试点 | [mchose-session.ts](/Users/milo/Projects/Repos/Driverless/lib/protocols/mchose-session.ts)：队列内重新校验目标/版本，复用原有完整预检、一次 SET 和严格独立读回。当前X=653或活动索引15不阻止其他合法存储档编辑，X-only保留Y。 |

[hardware-controls.tsx](/Users/milo/Projects/Repos/Driverless/components/mouse-controls/hardware-controls.tsx)的草稿存储位于编辑器重建边界之外，stale 不再通过分区 key 丢弃输入。[既有整表编辑器](/Users/milo/Projects/Repos/Driverless/components/mouse-controls/hardware-settings.tsx)同样接入草稿生命周期；[冲突与保留草稿界面](/Users/milo/Projects/Repos/Driverless/components/mouse-controls/dpi-draft-ui.tsx)显示目标变化后的输入。当前策略是查看后重新输入到新会话，没有自动迁移或重放。

同一目标下被外部缩档隐藏的输入也会进入归档。明确添加该档时保留原始输入并处理冲突，保存可见档位只确认实际提交字段；明确删除末档时丢弃该行草稿。当前scalar草稿键与界面统一使用公开的活动档来源，避免没有重复telemetry字段时串档。

## 当前验证结果与证据边界

本轮删减后的最终源码：6个核心测试文件112项、6个兼容适配器测试文件249项全部通过；10个新增浏览器场景通过；类型、全量lint、VPS/SSR/Cloudflare三种构建、Research与coverage检查通过。lint仍为0错误、11条既有警告。本轮没有重跑首轮全部76个应用测试文件。详见[当前验证记录](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-simplification-20260910/validation.json)。

以下是首轮历史验证，保留其适用版本和限制：

- TypeScript与修改范围 lint通过；全量 lint退出0，0错误、11条已有文件警告。最终 VPS、SSR 和 Cloudflare构建通过。
- 首轮重点回归121项通过。应用测试覆盖总入口全部76个文件；最初调用完成前26个文件，中段3个文件214项通过，后段47个文件1195项通过。数字存在重叠，不直接相加。
- 原 `npm run verify` 在应用测试阶段触发内置300000ms超时，**该总命令本身没有整体通过**。完整日志还发现两条旧基线失败：KO-ONE接收器文案断言落后于既有逐档能力、coverage源码哈希过期；已分别同步并补跑两个测试文件，33项通过。Research与coverage确定性检查通过。
- 真实PostgreSQL集成因未设置 `TEST_DATABASE_URL` 跳过1项，其余应用测试最终均通过。
- [MCHOSE浏览器记录](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-implementation-20260910/browser-native.json)与[整表浏览器记录](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-implementation-20260910/browser-table.json)覆盖空输入、多档局部保存、失败保留、冲突、重连与profile隔离、未知活动档、独立Y及增删档位。它们使用实际React控件和synthetic HID/状态替身。
- Glorious非均匀值域和拒绝当前DPI setter的场景由合同fixture验证，**真实Glorious adapter尚未迁移**。浏览器替身和静态Pro评审都不证明实机兼容或掉电持久化。

## 继续守住的语义

- 指定存储档编辑、实时DPI、切活动档、改启用数、整表保存、profile默认档是不同操作。已读值不自动授予写能力，未知活动档保持未知。
- 草稿保存原始字符串、目标、基线和提交版本；空白是编辑中间态。只提交明确的一档，不把其他未应用草稿夹进整表报文；旧完成回调不能清掉新输入。
- `confirmed`必须覆盖全部后置条件及保护字段。目标X正确但Y、回报率或不相关原始字节漂移仍失败；公共JSON状态比较不替代adapter内协议验证。
- 写入已发送、独立读回确认、断电持久化分开记录。读回失败不能证明没写入，也不能自动重发SET。
- 描述和执行继续来自同一个注册工厂，会话、报告的型号/链路、profile、bank和相关版本仍需运行时核对。MCHOSE的deviceId不是物理设备唯一序列号，不能保证识别同型号、同配置的接收器内物理交接。握手、报文、SET/SAVE、等待、重试与严格读回留在adapter。

- `conflict`表示未写入，允许原会话刷新后重新确认；`uncertain`不能当成未生效，也不能自动重发。真实独立读回留在adapter，公共层不再往返传递验证字符串。

## 下一步

下一阶段先迁移真实Glorious存储档操作，以它的profile选择、拒绝当前setter和非均匀值域检验当前小型合同，再推广KO-ONE / G-Wolves。KO-ONE接收器与G-Wolves HTX已具备逐档编辑，迁移时保留已有报文保护，不能因此增加切档或改档数能力。

Finalmouse现有严格预检、一次SET、有界目标GET与保护字段确认保持回归基线。来源导航：[我们实现](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/driverless-review-guide.md)、[OpenMouse实现](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/openmouse-review-guide.md)、[Finalmouse确认语义](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/finalmouse-confirmation-challenge.md)。历史行号需重新定位。

独立后续阶段：Logitech 0x8100板载profile/sector读取编辑、全设备pending队列、通用整表批量保存、全驱动迁移。Logitech现有live路径不代表板载sector能力。

## 若需在同一 Pro 会话继续追问

最近使用的第一性原理评审快照：`/Users/milo/Projects/Unsorted/General-PCwork/webcodex-download-20260909/reviews/driverless-dpi-first-principles-20260910T044254Z`；WebCodex项目为 `agent:device-d55e0752ba3c4726:driverless-dpi-first-principles-20260910t044254z-96a28e63`。它冻结的是本轮删改前的首轮实现；若要评审之后的修改，需要明确提供[本轮差异](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-simplification-20260910/change.diff)和当前文件清单，不能默认为同步工作区。

更早的架构评审材料继续保留：


- WebCodex 项目：`agent:device-d55e0752ba3c4726:driverless-openmouse-dpi-20260909-5ef2b049`。
- 快照根目录：`/Users/milo/Projects/Unsorted/General-PCwork/webcodex-download-20260909/reviews/driverless-openmouse-dpi-20260909`。包含 `driverless/`、`openmouse-panel/`、`mouse-protocol/`、`USER_BRIEF.md`、`MANIFEST.json` 和导航。
- Panel pin：`17ca3b66560f7561215770e47189320f78596182`；实际锁定 protocol pin：`3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`。474是材料清单文件数，不是逐行审阅或全部测试通过的声明。
- 该项目是旧的只读评审快照，不会自动跟随主仓修改。若请 Pro 复核新代码，要额外提供明确的新变更材料和版本，不能默认它已经看到当前工作区。
- 完整报告原件：`/Users/milo/Projects/Unsorted/General-PCwork/webcodex-download-20260909/reviews/driverless-openmouse-dpi-20260909/reviews/chatgpt-pro-architecture.md`。优先让 Pro 在对话正文或可直接审阅的明文中给结果。
- [review-request.json](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/review-request.json)保存实际模型、连接器、会话和快照信息；[评审后快照完整性记录](/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-architecture-20260909/source-integrity-check.json)仅证明快照源文件未被改写。

## 可粘贴给新对话的请求

> 接续 `/Users/milo/Projects/Repos/Driverless/research/notes/handoffs/HANDOFF-DPI-GPTPRO.md`。首轮实现及GPT6Pro第一性原理复核后的删减修复均已完成，先阅读 `/Users/milo/Projects/Repos/Driverless/output/reviews/dpi-simplification-20260910/report.md` 和当前验证记录，不要重复实现或恢复已删除包装。需要后续架构评审时，用Ego Lite阅读同一个GPT Pro会话 `https://chatgpt.com/c/6aa2184e-b114-83ea-a72f-0c0f8c800c98`。继续工作的候选方向是实际Glorious存储档迁移，再推广KO-ONE / G-Wolves，Logitech板载功能后置；按用户后续任务决定范围。保留严格读回、目标隔离和隐藏草稿，若请Pro复核新改动要提供当前版本，旧WebCodex快照没有自动更新。
