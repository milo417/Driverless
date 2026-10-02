# 驱动协议第二轮：实现、证据与验证

本轮接续 `eloshapes-20260907` 官方驱动采集，完成 KO-ONE、LAMZU/WLMOUSE、Ninjutso 和 Glorious 四路协议审读。已落地三项 CompX 读取修正和一个 Ninjutso 离线解析器。没有新增实机支持声明、运行时型号、设置写入或配对入口。

## 本轮行为变化

| 位置 | 结果 | 依据 |
| --- | --- | --- |
| KO-ONE 读取会话 | 发送后按查询等待 100/20 ms，部分 DPI 读取后再等 20 ms；等待可取消，取消后不再收发 | 作者原 SDK 与 R11 捕获，见 [KO-ONE 审计](koone-protocol-audit.md) |
| CompX 固件解析 | LAMZU 与 KO-ONE 均保留前四个版本字节；前四字节全零时拒绝，尾部不冒充版本 | 官方 Aurora 四字节 getter 与 KO-ONE 原捕获 |
| LAMZU 响应处理 | A2/A3 返回带原始状态码的未确认响应错误并终止；A0 最多 GET 八次，不重发 | 官方代码没有证明 A3 是忙状态，见 [LAMZU/WLMOUSE 审计](lamzu-wlmouse-protocol-audit.md) |
| Ninjutso Sora V2 | 增加固定读取向量和控制/配置离线解析，包含两种配置长度、DPI、版本和原始校验比较 | [Ninjutso 审计](ninjutso-protocol-audit.md)；无 matcher/session/registry 接入 |

Ninjutso 的每个结果均为 `offlineOnly:true`、`runtimeEligible:false`、`correlationVerified:false`。真实 collection/usage、配置长度归属和回复关联尚未证明，校验和还存在未覆盖字节与不取模问题。离线解析成功不表示硬件可用。

[Glorious 审计](glorious-protocol-audit.md)复核了 RF 读写、配对状态、30-tick 扫描和接收器身份变更。`GetPairStatus` 丢弃传输成功值后直接读取状态字节；WLMOUSE 的官方 PairOK 也缺少最终 RF 验证。这些结果用于限定后续实现所需证据，不能直接转成 Driverless 成功判定。配对仍需独立描述符、响应关联、绑定回读、取消/超时和重连证据。

## 可复核产物

| 审计 | 证据范围 | 原件校验入口 |
| --- | --- | --- |
| [KO-ONE JSON](../../research/artifacts/koone-protocol-audit.json) | 17 个来源指纹，6 条原 capture 响应及重建请求 | `scripts/research/verify-koone-audit.py` |
| [LAMZU/WLMOUSE JSON](../../research/artifacts/lamzu-wlmouse-protocol-audit.json) | 45 个官方原件；读包、两类配对与型号声明的字节定位 | `scripts/research/verify-lamzu-wlmouse-audit.py` |
| [Ninjutso JSON](../../research/artifacts/ninjutso-protocol-audit.json) | 11 个原件，27 个字节定位 | `scripts/research/verify-ninjutso-audit.py` |
| [Glorious JSON](../../research/artifacts/glorious-protocol-audit.json) | 2 个原件、7 个 IL 方法、 31 个证据片段 | `scripts/research/check-glorious-protocol-evidence.py` |

旧 `scripts/check-glorious-protocol-evidence.py`、`scripts/check-gwolves-native-evidence.py` 和 `scripts/extract-glorious-core.py` 路径仍作为 CLI 入口转交到 `scripts/research/`。Python import 或 monkeypatch 请使用新路径；旧入口只保证命令行兼容，不再暴露实现函数和常量。

原件继续保存在 `.mouselab-local/pipelines/eloshapes-20260907/`；厂商完整 JS、程序集、固件和 RF 地址不随源码分发。查验只解析文件，不导入或执行厂商代码。Glorious 使用独立 Python 分析环境中的 `dnfile`/`dncil`，具体版本见该审计文档。

## 验证

`npm run verify` 已完成：**298 项测试，297 通过，0 失败，1 项真实 PostgreSQL 集成因未配置 `TEST_DATABASE_URL` 跳过**。TypeScript、VPS 客户端、SSR 测试构建、Cloudflare 生产构建、研究快照与覆盖账本全部通过。CompX 测试 34 项，Ninjutso 测试 11 项；另外定向 ESLint 通过。

此次未进行硬件收发、配对、厂商程序执行或线上发布。运行时支持计数保持原值：19 个独立 USB 候选，硬件验证仍为 0。完整本地验证日志与文件同步收据保存在 `.mouselab-local/protocol-wave2-20260907/`，不包含生产凭据或设备序列号。

原采集 pipeline 的基线检查回答“采集阶段是否修改运行时”，已在上一轮冻结；这轮有明确的协议代码变更，不重写旧基线来掩盖差异。本轮用独立 worktree 基线、上述验证和同步收据记录变更。

## 继续工作

主仓为 `/Users/milo/Projects/Repos/Driverless`。本轮隔离分支 `codex/protocol-wave2-20260907` 位于主仓 `.mouselab-local/worktrees/protocol-wave2-20260907/`，原发布改动保留，只有本轮文件被选择性同步回主仓。没有提交、推送或部署。

下一步优先取得一个精确 Ninjutso 候选的完整无序列号描述符与官方只读初始化捕获；KO-ONE 则用已匹配接收器核验本版时序、刷新、取消和重连。其它品牌继续按采集队列处理；这一轮四路审计不代表全部 EloShapes 型号已适配。
