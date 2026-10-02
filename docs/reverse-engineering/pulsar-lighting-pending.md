# Pulsar eS Xlite 灯光链路与验证状态

2026-09-21 的 R01-014 定向续审已接入 cmd30/31 灯光读写。现有 `tests/hid-pulsar.test.mjs` 原样执行 95/95，通过此前缺失实现的 12 项灯光用例。新增 `tests/pro-review-01-runtime-pulsar-lighting.test.mjs` 57/57。未接触硬件，亮度范围和合成回读均不能证明实际光效或断电持久性。

当前路径说明（2026-10-02）：上述历史文件名和验证结果保持原记录；文件名整理后，`tests/pro-review-01-runtime-pulsar-lighting.test.mjs` 对应 `tests/pulsar-led-write-degradation.test.mjs`，`tests/pro-review-01-runtime-pulsar-color.test.mjs` 对应 `tests/pulsar-dpi-color-write-safety.test.mjs`。本说明仅记录路径变更，不表示重新验证了历史结果。

## 范围与来源

继续使用既有 vMouse 端点：3710:9604 有线、3710:5602 接收器，实际鼠标 PID 必须为 9604，FF05:0001、Feature14、63 字节配置通道。没有从名称、大小或其他 Pulsar 型号推导新支持范围。

独立静态核对原件 `.mouselab-local/pulsar-ninjutso-write-support/pulsar-vmouse.js`，253467 字节，SHA256 `a27c8ce5976e7a4e7b386caf9f32035f8134d3e6c7bbbca941c926c78ba190bc`。原件未执行。可复核摘录见 [来源 artifact](../../research/artifacts/pulsar-lighting-source-20260921.json)，逐片段保留原文、SHA256、UTF-8 字节范围、Unicode code point 范围及 UTF-16 code unit 范围，均从零开始且不含结束位置。

关键 code point 锚点：`buildPacket` 88527，`readCommand` 89106，`writeCommand` 90289；四个 LED helper 位于 98182、98331、98417、98577。UI dispatch 位于 125839 起。offset 与字节位置不能互换，artifact 提供分别换算后的范围。

## 确认的报文

`buildPacket` 生成 63 字节数组，帧头依次为 A5、command、operation、declared length，参数从 byte4 开始，余下为零。Feature report ID 为十进制 14。GET 使用 operation=1，SET 使用 operation=2。

`readDongleLed()` 调用 `readCommand(30,[0],1,5)`，声明长度 1，返回 byte4 的原始开关值。最后的 5 在 `readCommand` 中限制 `receiveFeatureReport` 的主机轮询次数，不传递给 `sendFeatureCommand` 或 `buildPacket`，不占任何报文字节。`writeDongleLed` 调用 `writeCommand(30,[enabled?1:0,0],1)`，第二个零与帧填充一致。Driverless 为该 GET 保留 5 次接收上限，其他 GET 继续使用项目既有 8 次上限。

`readMouseLedControl()` 调用 `readCommand(31,[0,0],2)`，byte4 为 enable，byte5 为 brightness。`writeMouseLedControl` 调用 `writeCommand(31,[enabled?1:0,255&clamp(brightness,1,10),0],2)`。两字段是同一条 SET 的完整载荷，额外零保持填充。Driverless 要求显式提供 0/1 开关与 1..10 的整数亮度，拒绝非法值，不复制厂商缺值默认或钳制逻辑。1..10 是来源软件边界，不标注为硬件测量，也不换算成百分比。

来源限定需要准确表述：初始同步的接收器识别分支内有一次 `readDongleLed`，但后段同步还有无同等接收器判断的重复调用；`DongleView` mounted 调用也只有更宽的连接判断。不能称原厂所有 cmd30 调用均为 receiver-only。Driverless 按本次明确范围仅在既有 receiver 匹配上查询及修改接收器指示灯，有线通路不发送 cmd30。

## 会话合同

鼠标灯与接收器灯均使用可选 GET，重复读取并比较原始载荷。有效长度的未知值保留到 telemetry 和配置比较，仅隐藏自己的设置组，不补默认值，也不撤销其他独立控制。未知鼠标 enable 或 brightness 会隐藏整个鼠标灯组，防止写回另一字段时规范化未知字节。

已完成且无法解释的可选回复保持该组不可用。原生 send/receive 拒绝或悬挂仍终止会话；不以可选能力为理由吞掉传输异常或重叠发请求。原厂的 Output14/Output8 后备发送没有加入本项目。

`mouseLed` 设置组要求同时提交 enabled、brightness；只切换开关时带回已显示亮度，只改亮度时带回已显示开关。`dongleLed` 仅接受 enabled。输入在入队前捕获。两组均执行已显示只读拒绝、队列内新快照只读拒绝、配置比较、单 SET、完整独立 GET 回读及成功发布前校验。已显示状态相同的 no-op 也先重新读取；取消和失败 close 沿用现有所有权清理。

## 验证与遗留夹具

本次 Mac 实际结果：完整 `hid-pulsar.test.mjs` 95/95，退出0，22.678秒，外层180秒上限；新增灯光边界57/57，退出0，5.632秒，90秒上限。覆盖字段保留、只读、新快照漂移、已完成不支持、原生错误/超时、5次轮询上限、取消、迟到open/reply和旧会话不得关闭替代会话。

原样执行旧 `pro-review-01-runtime-pulsar-color.test.mjs` 得到0/7，退出1。其合成设备在第20至22行未定义cmd30/31回复，连接时即触发`assert.ok(p)`。该测试文件未修改。新增灯光边界文件另有七个 LED-aware 颜色合同用例，验证健康写入、显示只读、新遥测降级及取消；这七个通过不能记成原文件通过。汇总需要补齐旧夹具的明确不支持回复，保留原断言与七个场景。

类型、构建、scanner baseline 和 generated coverage 由主控在源码稳定后统一处理，本次没有重跑或修改。完整命令与日志在 `output/reviews/pro-full-review-20260921/reviews/01-runtime/VALIDATION.md`。

Return06 曾保留13项灯光测试、1/13通过且实现未接入，这一历史结果仍在原证据中。它描述当时状态；本页以上为本次扩权后实际实施及验证结果。本次没有实施旧记录中提到的 Endgame 修改。
