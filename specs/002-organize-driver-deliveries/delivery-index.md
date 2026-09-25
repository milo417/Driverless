# 八品牌交付索引

**范围**：`resume-eight-20260912`。依据已结项记录整理，源记录更新时间为 `2026-09-13T00:08:52.938954+00:00`。本次只检查规划资料与元数据关系，未重新执行驱动测试或核验协议源码字节。

**本轮已接受：5 个离线模块、5 个选定测试组、113 项通过测试；新增生产注册 0，新增实机确认鼠标 0。** Hama 两份源码单列未验收。这里的“接受”仅限已有离线成果，不表示设备功能已可使用。

总体依据：[批次结项](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/BATCH_CLOSEOUT.md)、[协调与复核记录](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/CONTINUATION_COORDINATION.json)、[机读快照](/Users/milo/Projects/Repos/Driverless/specs/002-organize-driver-deliveries/delivery-baseline.json)。

| 品牌 / 家族 | 交付状态 | 接受模块 | 当前通过测试 | 当前最终回复 | 标准 DELIVERY |
|---|---|---:|---:|---|---|
| EVGA / X12 / X17 / X20 | 尚无实现 | 0 | 无接受记录 | [initial](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/evga-r01/FINAL.json) | 缺失，未补建 |
| Genesis / Zircon 660 / 550 / 500 / 880 系列 | 仅来源证据 | 0 | 无接受记录 | [initial](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/genesis-r01/FINAL.json) | [已记录](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/genesis-r01/DELIVERY.json) |
| Hama / uRage / Reaper 430；Reaper 10k | 部分文件，未验收 | 0 | 不计；历史 19/20 | [initial](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/hamaurage-r01/FINAL.json) | 缺失，未补建 |
| KROM / Korps；Koban | 限定离线成果已接受 | 1 | 15 | [initial](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/krom-r01/FINAL.json) | [已记录](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/krom-r01/DELIVERY.json) |
| NACON / GM420；GM300 | 限定离线成果已接受 | 1 | 14 | [initial](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/nacon-r01/FINAL.json) | 缺失，未补建 |
| Ozone / Neon X40；Exon X90 | 限定离线成果已接受 | 1 | 35 | [retry-tool-load-01](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/ozone-r01/retry-tool-load-01/FINAL.json) | [已记录](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/ozone-r01/DELIVERY.json) |
| SPEEDLINK / DECUS NX；VELOX | 限定离线成果已接受 | 2 | 49 | [review-fix-01](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/speedlink-r01/review-fix-01/FINAL.json) | [已记录](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/speedlink-r01/DELIVERY.json) |
| Thermaltake / LEVEL 20 与历史/无线分支 | 仅来源证据 | 0 | 无接受记录 | [initial](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/thermaltake-r01/FINAL.json) | [已记录](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/thermaltake-r01/DELIVERY.json) |

## 已接受源码与验证入口

| 品牌 / 模块 | 当前源码 | 选定验证记录 | 当前测试 |
|---|---|---|---:|
| KROM / Korps | [krom-r01-korps-source.ts](/Users/milo/Projects/Repos/Driverless/research/protocols/krom-r01-korps-source.ts) | [korps/validation-01](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/krom-r01/test.validation.json) | 15 |
| NACON / GM420 | [nacon-r01-gm420-resources.ts](/Users/milo/Projects/Repos/Driverless/research/protocols/nacon-r01-gm420-resources.ts) | [gm420/validation-01](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/nacon-r01/validation/gm420-test-01.json) | 14 |
| Ozone / Neon X40 / Exon X90 | [ozone-r01-offline.ts](/Users/milo/Projects/Repos/Driverless/research/protocols/ozone-r01-offline.ts) | [offline/validation-01](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/ozone-r01/VALIDATION_SUMMARY.json) | 35 |
| SPEEDLINK / DECUS NX | [speedlink-r01-decus-nx-offline.ts](/Users/milo/Projects/Repos/Driverless/research/protocols/speedlink-r01-decus-nx-offline.ts) | [decus-nx/validation-02](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/speedlink-r01/decus-validation-02.json) | 24 |
| SPEEDLINK / VELOX | [speedlink-r01-velox-offline.ts](/Users/milo/Projects/Repos/Driverless/research/protocols/speedlink-r01-velox-offline.ts) | [velox/validation-01](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/pro/speedlink-r01/velox-validation-01.json) | 25 |

源码 SHA 均为既有记录中的版本。快照的 `recordedSha256` 和 `evidenceRef` 保存对应关系；本次未将其标记为当前重新核验。

Hama 未验收文件仅保留路径引用：`research/protocols/hamaurage-r01-ini.ts`、`research/protocols/hamaurage-r01-reaper430-defaults.ts`。修改后的验证没有成功记录，不能按旧 19 项通过数提升验收状态。

## 版本与计数

- SPEEDLINK 当前采用 `review-fix-01` 回复；DECUS 24 项替代旧 18 项，VELOX 沿用 25 项，总数 49。P2 分段解析修复在既有复核中已接受。
- Ozone 当前采用 `retry-tool-load-01` 回复；首次工具加载失败的回复保留为历史，不另计品牌或测试。
- 全批仅计算 `14 + 15 + 24 + 25 + 35 = 113`。这是五组现有摘要计数，不是本次新跑了 113 项测试。
- 原厂来源文件、零售型号和连接方式数量本次均未知；未开展枚举。离线解析器数量不能换算成支持鼠标数量。

历史尝试：
- Ozone：[initial](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/ozone-r01/FINAL.json) → 当前 `retry-tool-load-01`。
- SPEEDLINK：[initial](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/receipts/speedlink-r01/FINAL.json) → 当前 `review-fix-01`。

## 缺口与后续整理

| 品牌 | 保留的缺口 |
|---|---|
| EVGA | 尚无实现；后续分析与报告写入已停止，保留现有最终回复。 标准 DELIVERY.json 缺失；当前实际最终回复已索引。 |
| Genesis | 仅来源证据，未交付可接受协议模块。 已停止的原厂分析保持为引用。 |
| Hama / uRage | 两份源码未验收；旧 19/20 不计入接受总数。 修改后验证及其他已停止动作仅保留已有最终回复引用。 标准 DELIVERY.json 缺失；当前实际最终回复已索引。 |
| KROM | Koban 内层应用来源缺失。 已停止的原生协议分析与报告写入保持关闭。 |
| NACON | GM420 仅离线 UI 资源解析；GM300 尚无接受成果。 原生交叉引用分析与报告写入已停止；接受依据为既有代码、日志及复核记录。 标准 DELIVERY.json 缺失；当前实际最终回复已索引。 |
| Ozone | 离线字节编码与配置解析已有限接受；未注册且未验证设备写入/回读。 共享 Lowerdev 来源不授予 Hama 设备或协议兼容性。 |
| SPEEDLINK | P2 分段解析问题已修复；接受范围仍为离线解析，未注册/未实机验证。 DECUS 已停止的原生分析不因文件解析修复而重开。 |
| Thermaltake | 仅来源证据，未交付可接受协议模块。 已停止的原生分析、解析器及报告动作保持为引用。 |

所有已停止项只作已有记录索引，不因列入待办而自动重试。下一阶段先实现明确输入、版本关系、计数与只读差异检查，再准备本地可分享摘要。详细步骤见 [实施计划](/Users/milo/Projects/Repos/Driverless/specs/002-organize-driver-deliveries/plan.md) 与 [验证指南](/Users/milo/Projects/Repos/Driverless/specs/002-organize-driver-deliveries/quickstart.md)。

## 独立历史批次

[旧两小时窗口结项](/Users/milo/Projects/Repos/Driverless/output/reviews/brand-parallel-20260912/two-hour-195816/WINDOW_CLOSEOUT.md) 记录了另一批 24 个离线模块 / 470 项测试，并另外保留 REALFORCE 的未解决问题。它不计入这里的 5 / 113；缺少跨批逐用例身份时不生成全项目唯一总数。

本索引为本地维护入口，含工作区链接。对外摘要应按契约生成白名单字段，不直接发布本索引或完整协调记录。
