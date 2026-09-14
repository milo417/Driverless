# Data Model: 交付台账

## 基础约定

路径为项目相对 POSIX 路径；空值须说明原因。`recordedSha256` 是既有记录中的哈希，不等于当前重新计算。接受结论注明记录时点和具体版本；本次基线的 `verificationMode=recorded-evidence`，只整理既有证据。

同名文件可有不同版本，同一 SHA 可被多个家族引用。共享内容不合并设备身份、能力或测试组。

## DeliveryBatch

| 字段 | 规则 |
|---|---|
| batchId / scope | 稳定 ID 和明确批次范围，首批 resume-eight-20260912 |
| sourceRevision | 协调文件的项目相对路径、读取时 SHA 与该记录更新时间 |
| verificationMode | recorded-evidence；显式字节核验的结果另存 |
| lanes | 按稳定 ID 排序，ID 唯一 |
| counts | 根据接受模块与当前选定测试组重算，不盲信汇总 |
| separateBatchRefs | 其他批次入口，不参加本批合计 |

批次关闭表示结果已收齐或阻塞已记录，不代表全部品牌已实现。

## BrandDelivery 与 Attempt

| 实体/字段 | 规则 |
|---|---|
| BrandDelivery id / brand / families | 品牌和软件家族分开；同一品牌在同批次只有一条当前记录 |
| currentAttemptId / attempts | 当前实际回复显式选择；重试不算新增品牌 |
| deliveryState | no-implementation / evidence-only / partial / delivered |
| reviewDisposition | not-accepted / accepted-limited，不用笼统 supported |
| standardDelivery | 路径、记录 SHA、recorded-present 或 reported-missing；缺件说明原因 |
| Attempt id / kind / supersedes / receiptPath | kind 为 initial / retry / correction；supersedes 只指本 lane，禁止循环 |

实际请求与最终回复身份核对属于独立的输入准备阶段；原始身份保留在本地 receipt，规划索引不复制会话身份。未来 manifest 的 Attempt 增加 `identityCheck`：status（verified / unresolved / mismatch）、核对依据引用、receipt 的记录 SHA 及核对时点。生成器只验证已记录关系与版本引用，不读取正文重新核对身份。当前基线沿用协调记录中已有核对结论。旧 `finalResponse` 字符串或对象均通过明确引用规范化，不扫描目录猜测。身份不一致、未核对或当前回复缺失时拒绝选择，不回退到旧回复充当新成功。

## ArtifactRef 与 ModuleRevision

| 字段 | 规则 |
|---|---|
| id / path | 稳定 ID 与精确相对路径，拒绝路径逃逸和外部符号链接 |
| role | module / test / helper / fixture / validation / receipt / review / vendor-reference |
| recordedSha256 / evidenceRef | 记录版本及其出处；无哈希为 null 并附原因 |
| access | reference-only（默认，不解引用）或 verify-bytes（仅精确允许的本项目文件） |
| existence | recorded-present / reported-missing / unknown |
| currentVerification | 默认未运行；明确核验后才记录 matched / missing / changed / inaccessible |
| disposition（模块） | accepted-offline / unaccepted |
| validationGroupIds | 模块涉及的逻辑测试组，同组被多个模块引用只计一次 |

模块身份为 `(batchId, laneId, moduleId)`，版本为 `(batchId, laneId, moduleId, recordedSha256)`；同名模块跨品牌不碰撞。测试组使用 `(batchId, laneId, groupId)`，运行再附加 runId。辅助加载器与 fixture 不计模块。品牌 accepted-limited 不表示其全部文件被接收。基线只保存 ModuleRevision 的最小字段；后续 manifest 须补齐完整 ArtifactRef 与允许读取策略。

## ValidationGroup 与 ValidationRun

每组代表范围清晰的测试集；首批五个接受组为 NACON GM420、KROM Korps、DECUS、VELOX、Ozone，另有 Hama 未接受组。

| 字段 | 规则 |
|---|---|
| Group id | 语义 ID；重复引用只计一次 |
| currentRunId / currentRunReason | 至多一个当前记录；没有有效记录时为 null 并说明原因 |
| countGranularity | 首批 suite-summary，不伪造逐用例身份 |
| Run id / supersedes | 显式替代关系，禁止循环/跨组替代 |
| recordPath | 已有运行记录引用，默认 reference-only |
| result | passed / failed / not-run；未运行时计数为 null |
| counts | total / passed / failed / skipped，非负整数，分项合计不大于 total |
| currency | recorded-current / superseded / historical；不等同本次重新核验 |
| inputRevisionRefs（后续 manifest） | 运行对应源码/测试/辅助/配置版本，缺失时不能宣称当前字节核验成功 |

### 计数规则

1. 每个 `(batchId, laneId, groupId)` 至多选择一个 currentRunId；同一记录重复引用去重。
2. 相关当前模块版本必须在接受范围；运行 passed、失败 0、currency=recorded-current，并有已记录的复核依据，才参加接受计数。
3. 五组已确认互不重叠，`14 + 15 + 24 + 25 + 35 = 113`。组被两个模块引用也不能多算。
4. DECUS 01 的 18 项为 superseded，仅选 02 的 24 项；VELOX 25 沿用原记录，不虚构新运行。
5. Hama currentRunId=null，历史 20/19/1 保留；修改后的测试未验证，历史通过数不入接受总数。
6. 跨批次或范围重叠但缺少逐用例身份时，“全局唯一数”为 null 并说明原因，不直接相加。

## ReviewDecision 与 Gap

复核关联模块版本、验证组、接受时点与证据引用，接收范围始终限定。新的版本须有适用复核依据，不能沿用同路径旧 SHA 的通过结论。

Gap 保存 kind、summary、evidenceRef、actionability。类型包括 missing-artifact、validation-unverified、source-gap、protocol-gap、explicit-stop、hardware-unverified；actionability 为 document-only / needs-separate-work。任何值都不触发自动执行。

停止项只引用现有记录和影响，生成器不读取关闭的目标、运行其脚本、重建报告或派发任务。

## 状态变化

```text
实际回复 → 记录交付/缺件 → 已有有限复核 → accepted-offline 或 unaccepted
新尝试/修复 → 新模块版本 + 新验证选择 → 新复核，旧版本保留
显式核验发现变化 → currentVerification=changed → 当前核验失败
```

历史接受结论只适用于记录版本。以上状态均不能被台账转换为生产注册、设备写入权限或实机确认。

## 共享投影

仅含批次、品牌、家族概述、限定状态、计数、经筛选的缺口摘要；去掉内部路径、receipt/session/message 身份、原厂文件和原始日志。保留“本批、离线、未注册、未实机验证”等口径。
