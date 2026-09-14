# Fable 5.1 独立审计 — 第一轮

审计对象与结果为当时快照；修复状态见 `protocol-audit-resolution.md`。

## 审计模式与模型

- **模型**：Claude Fable 5.1（模型 ID `claude-fable-5-1`）。
- **模式**：本会话未提供 Workflow 工具，只有 Read/Grep/Glob。因此没有启动任何 workflow，按“目标核对 → 代码追踪 → 缺陷验证 → 优化建议”手工只读审计。未编辑文件、未运行任何命令、未访问设备或网络。
- **未做的事**：没有实机 hook 样本，下面所有结论都来自静态阅读与现有测试；不能替代真实官方页面的录制验证。

目标核对结论：数据链路整体符合声明。同源校验、管理员访问、768 KiB 流式上限在 `server/api.mjs`、`server/vps.mjs` 和 worker 直通路径上一致；SQLite 与 PostgreSQL 建表语句字段一致，两个迁移执行器都按文件名记录已应用迁移，与旧迁移风格一致；生成脚本与 `lib/protocol-capture.mjs` 逐行一致；六品牌文档中的计数与矩阵 JSON 一一对上；`scripts/research/protocol-research-report.mjs:23` 会拒绝任何 `hardwareVerified !== false` 的静态事实。下面只列有证据的问题。

## 问题（按严重性）

**中 1 · 标签校验失败会留下孤儿录制器，用户无法再开始录制**
- 位置：`components/protocol-capture.tsx:28-31`，配合 `lib/protocol-capture.mjs:26`。
- 触发：在标签框粘贴含制表符等控制字符的文本（`onChange` 先写入 state 再 try/catch，非法值会留在 state），然后点“开始录制”。
- 过程：`createProtocolRecorder` 成功并已挂钩，随后 `setLabel(label)` 抛错进入 catch，`setActive(true)` 未执行。设备仍被 `owners` 占用，再次点击时抛出 “This device already has a recorder”。
- 影响：hook 在 UI 显示“开始录制”的状态下持续记录最长 5 分钟，用户既看不到录制状态也无法停止或重开，直到超时或切换设备。
- 最小修复：在创建录制器之前先校验标签（或先创建再在 catch 中 `recorder.current?.stop()`）。

**低 2 · 导入进行中未置 busy，可与开始录制交错**
- 位置：`components/protocol-capture.tsx:26-27, 34-40`。
- 触发：选择文件后在 `file.text()` 完成前点“开始录制”。`start()` 只检查 `busy`，导入不设置 busy，且 `importVersion` 未递增。
- 影响：导入结果会在录制进行中覆盖显示。上传被 `active` 守卫挡住，录制停止后快照再覆盖回来，所以不会串录制上传，但会短暂展示错误内容。
- 最小修复：`start()` 中执行 `importVersion.current++`，或导入期间设置 busy。

**低 3 · 导入的具体错误信息永远不可达**
- 位置：`components/protocol-capture.tsx:37-39`。
- 说明：抛出的 “文件不能超过 768 KB” 与 “请先在录制页面停止并导出” 被空 catch 吞掉，用户只看到通用提示。
- 最小修复：catch 中使用 `error.message`。

**低 4 · 自动停止时若快照不符合 schema，UI 静默失败**
- 位置：`components/protocol-capture.tsx:20-23`。
- 触发：设备描述超过 `shared/device-schema.mjs:6-10` 的限制（单集合 >64 个报告或单报告 >128 个 item），录制因 limit/timeout/disconnect 自动停止。
- 影响：`safeParse` 失败时没有任何提示，用户以为没有产生流量。手动 `stop()` 路径有提示，两条路径不一致。
- 最小修复：与 `stop()` 相同，在失败分支 `setMessage`。

**低 5 · 不透明来源会以无意义的 TypeError 中止启动**
- 位置：`lib/protocol-capture.mjs:28`。
- 触发：官方驱动页面运行在 `file://` 或沙箱 iframe 中，`location.origin` 为字符串 `"null"`，`new URL("null")` 抛 “Invalid URL”。
- 最小修复：显式判断并给出“仅支持 http/https 页面”的错误。

**低 6 · 控制台助手按索引二次解析设备，可能选错设备**
- 位置：`public/research/driverless-capture.js:100-101`。
- 触发：在 `devices()` 与 `start(index)` 之间有设备插拔，`getDevices()` 顺序变化。
- 影响：hook 挂到另一台已授权设备上。录制仍只包含厂商报告，但样本归属错误。
- 最小修复：`start` 接受可选 `{vendorId, productId}` 并校验，或缓存 `devices()` 返回的列表。

**低 7 · 已提交的生成脚本没有与源文件同步的测试**
- 位置：`public/research/driverless-capture.js` 由 `scripts/research/build-capture-hook.mjs` 生成，`tests/` 下没有引用。
- 说明：本次逐行核对两者一致，但今后修改 `lib/protocol-capture.mjs` 后忘记重建不会被任何测试发现。
- 最小修复：测试中按同样规则拼接字符串并与提交文件比较。

**低 8 · 证据偏移指向函数头而非命令字面量，JSON 中缺少可重查的锚点**
- 位置：`research/protocol-extraction/sources/reviewed-operation-facts.json:36,67`（profile-read 与 key-matrix-read 共用偏移 153010）；锚点字符串只存在于 `scripts/research/mainstream-source-refresh.py:234-240, 295-298`。
- 说明：命令值 5/7/8 没有各自的字节位置，重查者必须先读 Python 脚本才知道偏移处应是什么。`docs/reverse-engineering/mainstream-source-refresh.md:24` 的“精确字节偏移”表述略高于实际精度。
- 最小修复：在 evidence 中写入 `needle` 与摘录长度或摘录 SHA，并为每个命令字面量单独定位。

**低 9 · 重查链路依赖被忽略的本地目录**
- 位置：`mainstream-acquisition-matrix.json:5` 的 `queueSha256` 与所有 `localPath` 都指向 `.mouselab-local/`（`.gitignore:52`）。
- 说明：仅凭仓库无法复算这些哈希，需要重新抓取。文档第 51 行已说明源文件不随应用分发，但未说明矩阵中的队列哈希同样不可从仓库复核。

**说明（非缺陷）**：`lib/protocol-capture.mjs:73` 对驱动返回的 promise 挂载处理器，会让官方页面的未捕获拒绝不再触发 `unhandledrejection`。这是保持 promise 同一性的必然代价，文档声明准确，建议在“Scope and limits”中补一句。

## 待核验与优化建议

待核验（无证据，不计入问题）：
- Akko 回复走 `inputreport`，实机录制必须显式开启 `inputReportIds`；报告 ID 4 是否与标准集合共享，只有 `devices()` 实机输出能回答。
- Rapoo 接收器前缀与 EEPROM 写命令同为 0xa5，可能是巧合，建议按偏移复读一次。
- 内容哈希依赖 zod 按 schema 键序输出以实现键序无关，没有测试覆盖键序打乱后返回 200 的场景。
- 生成脚本在 Chromium 中对 HIDDevice 实例做 `defineProperty` 的行为未在本会话实机验证。

值得实施的优化（最多 5 条）：
1. 增加生成脚本同步测试，并把 `build-capture-hook.mjs` 纳入 `test:capture` 前置步骤。
2. 组件中把“停止 + 解析 + 提示”抽成一个函数，供手动停止与轮询共用，同时先校验标签再创建录制器。
3. 证据 JSON 加入锚点字符串与摘录哈希，命令字面量各自定位，让文档的“精确偏移”名副其实。
4. 控制台助手 `start` 校验 VID/PID，避免索引漂移。
5. 把队列品牌列表的最小快照或其哈希纳入受跟踪文件，或在文档中明确“矩阵哈希需重抓才能复核”。
