# Implementation Plan: 驱动交付文件整理

**Branch**: `main`（实际 Git 分支）  
**Feature context / setup BRANCH**: `002-organize-driver-deliveries`  
**Date**: 2026-09-12（America/Chicago）  
**Spec**: `specs/002-organize-driver-deliveries/spec.md`

**Input**: 用户本次请求、独立规格和八品牌实际结项。

## Summary

把分散的品牌交付整理为能追溯版本、验收与缺口的统一入口。原源码、日志、回复和厂商材料保持原位；显式清单关联批次、当前尝试、模块、验证组与复核结论。首批展示 5 个接受的离线模块和 113 项当前唯一测试，Hama 未验收结果单列。

Phase 0 决策与 Phase 1 设计已形成；随附 delivery-index.md 和 delivery-baseline.json 是本次实际整理的索引与记录快照。后续采用独立的本地 Node ESM 台账工具生成 JSON/Markdown 并提供只读检查模式，不改变设备支持资格。

## Technical Context

**Language/Version**: 规划资料为 Markdown/JSON；拟实现工具使用 Node >=22.13.0 ESM。被引用协议源码使用 TypeScript 5.9.3。

**Primary Dependencies**: Node 内置 fs/path/crypto；复用 scripts/research-core.mjs 的 stableJson/sha256。不新增依赖，不整体导入会在顶层加载适配器的覆盖工具。

**Storage**: 规格和规划快照在 specs/002-organize-driver-deliveries/；未来本地完整清单和输出在已忽略的 .mouselab-local/delivery-ledger/。原交付文件留原目录。

**Testing**: 本次文档/JSON/链接及计数检查；未来 node:test 纯数据和临时目录场景，不运行驱动测试验证台账。

**Target Platform**: 当前 macOS；路径数据采用项目相对 POSIX 形式，未来 Node 工具兼容 Linux 开发环境。

**Project Type**: 本地维护 CLI 与文档，不新增网站、服务或数据库。

**Performance Goals**: 默认仅处理清单元数据；本批普通开发机 2 秒内完成（实施时测量，当前未测）。无目录递归，检查模式零写入。

**Constraints**: 无联网/厂商代码执行/硬件访问；不搬移原交付。单清单最多 5 MiB、1,000 条交付；明确核验的单文件最多 10 MiB、总计 100 MiB、读取并发最多 4。超限报错，不自动扩大范围。

**Scale/Scope**: 1 批、8 品牌、5 个接受模块、5 个有效测试组（113 项）；Hama 2 份未验收源码。旧批次单列，不代表全项目覆盖。

## Constitution Check

| 原则 | Phase 0 前 | Phase 1 后与设计依据 |
|---|---|---|
| I 精确设备身份 | PASS：仅整理证据 | PASS：品牌、家族、模块、连接证据分别保存；共享 DLL 不授予适配 |
| II 明确写入与回读 | PASS：无设备写入 | PASS：CLI 无 HID/GET/SET 执行；离线编码保持来源级结论 |
| III 证据与结论一致 | PASS：113 与实机 0 分开 | PASS：尝试、接受版本、验证组与缺件独立；未知数量为 null |
| IV 本地与最少数据 | PASS：已有本地元数据 | PASS：本地完整清单与共享白名单投影分开；不打包厂商文件或会话身份 |
| V 渐进开发 | PASS：独立规格与验收条件 | PASS：止于设计和实际索引；后续仅增加台账必要测试 |
| 保留未提交工作 | PASS：保留既有源码和 001 | PASS：仅新功能目录及 Spec Kit 指针写入，无 Git 提交/切换 |

无违反项或豁免。现有硬件/协议/验证缺口作为数据保留，不因规划被绕过。

## Project Structure

### Documentation（本次交付）

```text
specs/002-organize-driver-deliveries/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/
│   ├── delivery-ledger.md
│   └── delivery-baseline.schema.json
├── quickstart.md
├── delivery-index.md
├── delivery-baseline.json
└── planning-validation.json
```

tasks.md 尚未创建；由后续 $speckit-tasks 根据本计划生成。

### Source Code（后续实施，当前未创建）

```text
scripts/delivery-ledger-core.mjs       # 解析、版本选择、计数与渲染纯函数
scripts/delivery-ledger.mjs            # CLI、精确读取和输出
research/deliveries/schema.json        # 实施时定稿的输入契约
tests/delivery-ledger.test.mjs
tests/fixtures/delivery-ledger/        # 合成数据，不拷贝真实会话/厂商原件
docs/delivery-ledger.md
.mouselab-local/delivery-ledger/
├── manifest.json
└── generated/
    ├── ledger.json
    └── REPORT.md
```

**Structure Decision**: 沿用 scripts/research/tests/docs 的仓库约定。lib/protocols、output/reviews 的现有材料只作原位引用，不把交付工具放入前端或 runtime。

## Phase 0 — 研究结果

research.md 的 R1–R9 已确定范围、证据优先级、尝试关系、计数、存储、共享摘要与核验策略。无待用户澄清的设计问题；真实协议缺口不是这项文件整理设计的未知项。

## Phase 1 — 数据与接口

1. data-model.md 定义批次、品牌、尝试、文件、模块版本、验证组、复核和缺口。
2. contracts/delivery-ledger.md 定义规范化、命令参数、退出码、稳定输出、路径和读取规则；JSON Schema 约束实际规划基线。
3. delivery-baseline.json 保存八品牌当前记录，明确是既有证据快照，未重新核验原件。
4. delivery-index.md 提供实际浏览入口；quickstart.md 区分当前可执行的规划检查与未来 CLI 验收。

## 后续实施顺序

| 工作包 | 内容 | 完成证据 | 依赖 |
|---|---|---|---|
| A 输入定稿 | 从基线形成完整本地 manifest，补齐明确允许核验的路径、记录 SHA 和版本关系 | 八品牌当前回复、缺件与 reference-only 引用明确 | 本计划 |
| B 规范化与计数 | 纯函数、当前尝试、模块版本与验证组选择 | 初始 5/113；Hama 不计；重复、歧义及旧记录用例通过 | A |
| C 输出与检查 | 稳定 JSON/Markdown、--check、--verify-inputs、共享投影 | 固定输入逐字节相同；检查零写入；白名单外零读取 | B |
| D 交接验收 | 本地输入、维护说明及必要脚本入口 | 台账定向测试及 deliveries:check 通过，保存实际结果 | C |

工作包为后续实施，当前不宣称工具或测试已存在/通过。可并行准备合成用例和维护说明，契约与计数由单一整合者合并。

## Acceptance & Risks

- **G1 完整入口**：八品牌当前实际回复和缺件可查，不以 DELIVERY 是否存在筛掉品牌。
- **G2 正确计数**：14/15/24/25/35 合计 113；旧 DECUS 18 与 Hama 历史 19 不混入。
- **G3 版本有效性**：明确核验模式下 SHA 变化失败，历史接受结论仍只属于历史版本。
- **G4 范围隔离**：停止引用和厂商原件零读取；整理不触发测试、浏览器、数据库、网络或 runtime 改动。
- **G5 可交接性**：索引、契约、模型和指南互相追溯；证据缺失显示不可验证，不补造。

风险主要是旧/新回复混淆、可变 DELIVERY、重复计数与本地信息外泄，均映射到 G1–G5。缺少跨批次逐用例身份时不输出全项目唯一总数。

## Complexity Tracking

无宪法违反项或额外复杂性豁免。采用本地索引，数据库、网页管理台和自动协议整合不在本功能内。
