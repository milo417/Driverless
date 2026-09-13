# Research: 交付文件整理

## 研究范围与结论

Phase 0 已完成。研究使用当前项目代码、宪法、八品牌结项和实际回复元数据；未重新分析原厂材料、执行驱动测试或恢复 Pro 任务。两路独立只读研究分别核对了交付证据结构和现有报告工具约定。

### R1 — 首批范围与规格归属

- **Decision**：新建 `002-organize-driver-deliveries`，以 `resume-eight-20260912` 为首批；保留原 `001-simplify-support-catalog` 内容。Git 仍在 `main`。
- **Rationale**：已有 001 规格针对用户目录和连接流程；本请求针对交付管理。当前明确基线是 8 品牌、5 个接受的离线模块、113 项唯一测试。
- **Alternatives considered**：覆盖 001 计划；将全部历史批次直接相加；按全库源文件数量统计完成度。均不满足当前范围和证据口径。
- **Evidence**：`specs/001-simplify-support-catalog/spec.md`；`output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/BATCH_CLOSEOUT.md`。

### R2 — 原文件留在原位，新增索引

- **Decision**：维护显式输入清单；生成的 JSON/Markdown 指向现有源码、回复和记录，不搬动或复制原交付树。
- **Rationale**：现有证据包含具体路径和版本。移动文件会破坏链接与历史验证，复制整树会把原厂文件、重复材料及未验收结果混进交付。
- **Alternatives considered**：把各品牌目录合并打包；递归扫描所有 `DELIVERY.json`。不采用。
- **Evidence**：当前 `CONTINUATION_COORDINATION.json` 的 `receiptDirectory`、`currentRetryReceipt`、`acceptedResult` 与各实际最终回复。

### R3 — 实际回复、产物、复核分别建模

- **Decision**：Attempt 选择当前实际回复；ArtifactRef 标注文件版本；ReviewDecision 决定有限接收范围。旧尝试通过替代关系保留。
- **Rationale**：Ozone 初次工具加载失败，当前指向重试结果；SPEEDLINK 的 DELIVERY 在修复后更新。`finalResponse` 既有路径字符串，也有嵌入对象，不能把 JSON 形状或文件修改时间当作完成证据。
- **Alternatives considered**：使用最早 FINAL、最新 mtime、`stopVisible=false` 或存在 DELIVERY 单独判定完成。均会误选或误判。
- **Evidence**：`receipts/ozone-r01/retry-tool-load-01/FINAL.json`、`receipts/speedlink-r01/review-fix-01/FINAL.json`（均在本轮目录下）。

### R4 — 测试按逻辑组选择当前记录

- **Decision**：每个逻辑测试组至多一个当前记录；重复引用去重；被替代运行保留但不计数。首批使用组级汇总，不伪造逐用例身份。
- **Rationale**：当前为 NACON 14、KROM 15、DECUS 24、VELOX 25、Ozone 35，合计 113。DECUS 01 的 18 项被 02 替代；Hama 修改后的测试没有成功验证，历史 19/20 不可转为当前通过。
- **Alternatives considered**：相加全部运行次数；把同一日志多次引用视为多个测试；跨批次直接相加。均不采用。跨批次逐用例去重在缺乏身份信息时保持未知。
- **Evidence**：当前协调的接受结论；`pro/speedlink-r01/DELIVERY.json` 的 `validation.records`、`historicalDecus01`；Hama 实际 FINAL。

### R5 — 本地 Node ESM 工具，复用纯序列化约定

- **Decision**：后续采用 Node >=22.13.0、`.mjs`、内置 `fs/path/crypto`，复用 `research-core.mjs` 的 `stableJson`/`sha256`。数组须额外按稳定 ID 排序；不加入运行时生成时间。
- **Rationale**：这符合本仓库 `package.json` 和现有报告工具模式，不需要数据库、服务或新依赖。不要整体导入 `driver-coverage.mjs`：其顶层会打包并加载适配器元数据。
- **Alternatives considered**：新增服务、数据库、管理 UI；直接扩充设备覆盖报告；独立引入另一套运行时。均增加无关修改或副作用。
- **Evidence**：`package.json`；`scripts/research-core.mjs:1`；`scripts/driver-coverage.mjs:17`；`scripts/research/protocol-research-report.mjs:46`。

### R6 — 文件核验与历史证据分开

- **Decision**：默认仅处理已整理的元数据。明确的 `--verify-inputs` 模式才哈希 `access=verify-bytes` 白名单文件；`reference-only` 永不解引用。历史 SHA、历史验收时间和本次核验结果分别记录。
- **Rationale**：计划阶段的目标是整理，不应为刷新索引启动驱动验证或碰到关闭范围。当前字节不符使“当前核验”失败，历史接受结论仍保留其原版本。
- **Alternatives considered**：每次生成时递归重哈希；把已有 SHA 当作本次核验；为了补全统计重跑已停止的验证。均不采用。
- **Evidence**：宪法 III/V；本轮结项关于 Hama、旧验证与有限复核的说明。

### R7 — 本地完整台账与可共享摘要

- **Decision**：未来实际工作台账默认位于已忽略的 `.mouselab-local/delivery-ledger/`；版本库保存工具、契约、合成样例和文档。`--shareable` 生成最小聚合摘要，不读取或复制内部回复正文。
- **Rationale**：原始协调/回复可能含本机路径和会话身份。当前交付索引只保留项目相对引用，仍属于本地工作资料；生成共享版不等于发布。
- **Alternatives considered**：直接公开协调表、将原厂目录打包、默认上传设备数据库。不采用。
- **Evidence**：`.gitignore` 的 `.mouselab-local/`；宪法 IV；当前 FINAL 的本机/session 字段。

### R8 — 验证整理逻辑，不验证鼠标

- **Decision**：本阶段检查规格链接、JSON 结构、八品牌覆盖和计数；后续实现仅增加台账自身的定向测试。实际驱动验证作为已有证据引用。
- **Rationale**：主要风险是旧尝试误选、重复计数、缺件被当成完成、路径越界和敏感内容泄漏。全量构建或 HID 测试不证明整理逻辑正确，且会扩大执行范围。
- **Alternatives considered**：运行 `npm run verify` 作为文档整理验收；对每个品牌重跑测试。均不采用。
- **Evidence**：宪法 V；`scripts/verify.mjs`；本轮接受记录。

### R9 — 不把验收自动接入设备支持

- **Decision**：交付、复核、验证时效和实现等级分轴。台账与 runtime/目录/API/数据库没有写入接口。
- **Rationale**：Ozone 的来源级报文编码和共享 Lowerdev 证据不等于其他鼠标可用；五个模块的离线测试也不证明实机、独立状态回读或持久化。
- **Alternatives considered**：单一 `complete/supported` 字段；按模块数量提升目录覆盖；共享 DLL 自动继承适配。不采用。
- **Evidence**：宪法 I–III；`research/schema.json`；Ozone 有限范围最终复核。

## 已解决的设计问题

范围、存储位置、工具运行时、来源优先级、最终尝试选择、计数、缺件处理、公开边界与验证方式均已确定，无待用户澄清的设计问题。真实硬件/协议缺口是已记录的数据状态，不是阻止这项文件整理设计完成的问题。
