# Contract: 本地交付台账 v1

## 状态与边界

这是 Phase 1 的拟实施 CLI 契约，命令尚未创建。当前可使用的是规划目录中的交付索引与基线 JSON。`delivery-baseline.schema.json` 约束规划快照的最小结构；实施时的完整 manifest 还须补齐 data-model 中的文件核验策略、输入版本与复核引用，不把本快照直接冒充已完整核验的运行输入。

## CLI

```sh
node scripts/delivery-ledger.mjs --manifest <path> --out <directory>
node scripts/delivery-ledger.mjs --manifest <path> --out <directory> --check
node scripts/delivery-ledger.mjs --manifest <path> --out <directory> --check --verify-inputs
node scripts/delivery-ledger.mjs --manifest <path> --out <directory> --shareable
```

默认 manifest 为 `.mouselab-local/delivery-ledger/manifest.json`，out 为同目录的 `generated/`；显式 out 必须在本项目 `.mouselab-local/delivery-ledger/` 内且不是输入目录。共享输出默认使用 `generated-shareable/`。不接受隐式新批次、网络 URL、通配符或未知参数；同一单值参数重复传入报错。

| 参数 | 语义 |
|---|---|
| --manifest | 明确 JSON 输入，只读；初始不自动发现其他批次 |
| --out | 限定本项目本地输出目录；不能覆盖原交付、源码、规格或输入 |
| --check | 构造预期内容后比较既有输出；缺失或不符失败；不 mkdir、不写入、不修复 |
| --verify-inputs | 仅核验 access=verify-bytes 的显式文件与记录 SHA；reference-only 永不读取；遇变化/缺失/越界失败 |
| --shareable | 输出白名单聚合投影；可与 --check 组合，不带内部路径与身份 |

默认生成只整理元数据，报告 `verificationMode=recorded-evidence`，不会声称本次检查了协议源码。显式核验也不执行测试。`--verify-inputs` 的当前字节核验结果只向 stdout 输出一个 JSON 对象 `{ verificationMode: "verify-inputs", files: [{ artifactId, status }], success }`，status 为 matched / missing / changed / inaccessible；按 artifactId 排序，不包含文件正文。不新增核验文件、不修改 ledger.json/REPORT.md 的历史快照内容；`--check --verify-inputs` 仍只比较历史快照并报告核验结果，零写入。错误诊断走 stderr。

## 输入规范化

1. 先验证字段、ID、有限大小与引用关系；构建临时模型，验证通过后才允许输出。
2. 根据显式 lane/currentAttempt 选择 receipt 引用；旧 finalResponse 字符串/对象由独立输入准备阶段映射并核对身份。完整 manifest 保存 Attempt.identityCheck（结论、证据引用、receipt 记录 SHA、核对时点）；生成器只验证其明确关系及 verified 状态，不解引用正文。无法映射、当前身份歧义或同 ID 内容冲突均报错，不猜最新 mtime。
3. 缺 DELIVERY/HANDOFF 记录为缺件；不得从实际 final 自动补建这些文件，也不得要求再次分析原厂文件。
4. 按 `(batchId, laneId, moduleId, recordedSha256)` 建版本；测试组身份为 `(batchId, laneId, groupId)`，运行再附加 runId。不同品牌的同名模块或组不合并；不同模块共享 SHA 不合并能力；辅助文件排除在模块计数外。
5. 测试按 groupId/currentRunId 选择。禁止替代关系循环、未知 run ID，以及同一组多个当前记录；重复相同引用去重，冲突重复失败。
6. 只有有限复核接受的模块及其当前通过测试组进入接受计数。没有逐用例身份时保留 suite-summary 和范围，不生成全局唯一模型/测试统计。

## 文件与输出约束

- 输入至多 5 MiB、1,000 lanes；核验单文件最多 10 MiB、总计 100 MiB、并发最多 4。超限返回明确错误，不截断后继续计数。
- 拒绝绝对路径、NUL、`..`、空路径段、驱动器/URL 前缀；realpath 及符号链接检查不得越出项目或转向 reference-only/厂商/停止范围。允许核验的最终目标必须同时匹配具体文件清单和角色。
- 默认不解引用 receipt 正文或其嵌套链接；只读取明确输入元数据。停止项、原厂目录及安装器始终 reference-only。
- 标准输出固定为 ledger.json / REPORT.md；共享输出为 SUMMARY.json / SUMMARY.md。每个文件先写同目录临时文件再原子替换，禁止部分 JSON。检查模式完全零写入。
- 对象用 stableJson，lane/module/group/run 按稳定 ID 排序；不加入生成时刻。记录时点来自输入。Markdown 文本转义表格分隔符和 HTML，不渲染输入中的命令或脚本。
- 共享投影只含批次范围、品牌概述、受限实现等级、聚合数字和筛选后的简短缺口。生成共享文件不是发布动作。

## 退出码与诊断

| 退出码 | 含义 |
|---:|---|
| 0 | 结构/语义有效，生成成功或检查一致 |
| 1 | 既有输出不符/缺失，或显式核验文件变化/缺失 |
| 2 | 参数、输入结构、引用/计数冲突、路径/读取规则或资源上限错误 |

stderr 提供错误代码、lane/group ID 和 JSON pointer/字段位置；不回显文件正文、密钥、会话身份或原厂字节。失败不能提升接受状态；--check 失败不能改变任何输入或输出。

## 计数示例与契约验收

- SPEEDLINK：DECUS 01/18 已被 02/24 替代，VELOX 01/25 未变 → 49；不是 67。
- Hama：历史 19/20，测试修订后无成功验证 → 当前接受 0，历史记录保留。
- Ozone：工具加载初次失败与后续 35 项交付属于同一品牌，只选后一次。
- 全批：NACON 14 + KROM 15 + SPEEDLINK 49 + Ozone 35 → 113；5 模块，新增生产注册/实机确认均 0。

契约用例见 quickstart。未来接入设备数据库、runtime 或公开网站须独立设计；本命令没有这些写入接口。
