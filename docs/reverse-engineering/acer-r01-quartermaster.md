# Acer R01：QuarterMaster 1.0.0.5.11 静态证据与离线记录

## 状态

交付为部分完成的离线研究结果。唯一实现模块是 `research/protocols/acer-r01-quartermaster-record.ts`。没有注册适配器，没有设备 session，没有 HID 报文、保存或连接入口。真实硬件验证数为 0。

本次真实 session：`wc_sess_1418e2d5fa5b4f7b80a825fb3de294b8`。证据目录为 `output/reviews/brand-parallel-20260912/pro/acer-r01/`，以下相对证据路径均以此目录为根。

## 来源边界

冻结清单 SHA256：`c9a54a23ff5275ee1f60c8cb5bade35932b000076119c755aa637a1c6c7132bb`。

只使用已展开的 Windows 1.0.0.5.11 目录。主程序为 3,869,624 字节，SHA256 `3b3539fe21759fc6123c02718714279fe396ef48829657d6e20691c36c3c223b`。已静态核对当前字节；没有执行原厂程序。安装器、ZIP、app.7z 的完整性结论继承冻结清单，没有重解包。旧 18,918,890 字节包没有读取。

版本称谓来自冻结清单与包装文件名。本轮没有取得能独立确认该发布号的主程序版本资源。精确原始下载 URL 缺口保持。没有联网，没有确认新的 Web 或 macOS 配置本体。

## 三类证据分别记录

`NATIVE_MODEL_RECORDS.json` 保存主程序初始化函数 `0x6559f0` 中的名称及数值关联：

| 本体名称 | 原始数值对，候选身份字段 | 同记录第四个数值 | 准入状态 |
| --- | --- | --- | --- |
| Cestus 320 | `0x3938 / 0x1167` | 1 | 未注册 |
| Cestus 330 | `0x3938 / 0x1184` | 6 | 未注册 |
| Cestus 350 | `0x3938 / 0x1172` | 9 | 未注册 |
| Cestus 335 | `0x3938 / 0x1251` | 7 | 未注册 |

这些字段的完整消费路径、接口筛选、连接方式与描述符仍缺证。第四个数值与默认文件索引的关联仅作为候选，不能直接建立型号到模板的确定映射。没有确认有线、接收器或蓝牙连接模式。

`PROFILE_EVIDENCE.json` 保存默认 JSON 的五个鼠标模板。每个模板有五项 `StageDPIs`，原始 `StageCount` 都为 0，不能据此删除阶段或规范化计数。

| Device 数组位置 | 默认 X DPI 序列 | 回报率原始索引 | KeyList 项数 |
| --- | --- | --- | --- |
| 1 | 1600, 3200, 5000, 6500, 400 | 3 | 10 |
| 6 | 1600, 2400, 3200, 6400, 16000 | 3 | 10 |
| 7 | 1600, 2400, 3200, 6400, 19000 | 4 | 13 |
| 9 | 800, 1600, 3200, 4200, 6400 | 4 | 11 |
| 10 | 1600, 2400, 3200, 6400, 16000 | 3 | 11 |

五个模板的 `DeviceBasicInfo` 复用 `VID=3141`、`PID=4103` 等占位信息。该身份不能用于型号准入。默认文件有 11 个混合设备条目；这里只研究其中鼠标数据。五个模板、四个本体名称、4,586 个文件都不能解释为实机可用数量。

`DefaultGame.json` 和 `Default_Game1.json` 至 `Default_Game5.json` 的 SHA256 均为 `ea9cd17aaf3d41ff7d492f51df2eb18120484fbcd526ca954eb8cfc5eba15eee`。相同 SHA 内容只解析一次，别名各自保留来源记录。测试快照保留原始全部字节，未改写非鼠标部分。

`UI_EVIDENCE.json` 将布局作为独立来源记录。AYX 的回报率控件索引 0 至 4 对应资源标签 125、250、500、1000、2000 Hz，索引 4 为可见。AZ4、AYO、AYG 的 2000 Hz 控件为隐藏。若干布局静态 DPI 标签写 200 与 16000，默认 JSON 同时出现 19000；界面标签不能替代实际型号范围。按键原始 `Assignment`、`DefaultAssignment` 及 DPI/普通鼠标键入口已记录，物理键序、完整 action 枚举和写入格式未实现。

## 已实现的 12 字节内部记录

`NATIVE_SYSTEM_RECORD.txt` 从完整函数入口 `0x4849f0` 开始。六个 JSON 字段分别写入 `[ebp-0x10]` 到 `[ebp-6]` 的 16 位位置，再在 `0x484b76` 至 `0x484bac` 复制为连续 12 字节。`INTERNAL_RECORD_EVIDENCE.json` 提供字符串地址、原文件偏移、写入指令原始字节和独立向量。

| 字节偏移 | 原字段 | 模块字段 | 表示 |
| --- | --- | --- | --- |
| 0 | SystemStages.DoubleClickTime | doubleClickTime | uint16 LE |
| 2 | SystemStages.MouseSpeed | mouseSpeed | uint16 LE |
| 4 | SystemStages.PointerPrecision | pointerPrecision | uint16 LE |
| 6 | SystemStages.ScorllPage | scrollPage | uint16 LE |
| 8 | SystemStages.WheelScorlllinse | wheelScrollLines | uint16 LE |
| 10 | ReportStages.StageActive | pollingIndexRaw | uint16 LE |

原始拼写 `ScorllPage`、`WheelScorlllinse` 保留在证据中。值的单位和枚举语义没有被规范化。例如 `PointerPrecision=6` 没有转换为布尔值，`DoubleClickTime=5` 没有解释成毫秒。

默认值 `[5,6,6,0,6,3]` 独立推导出 `05 00 06 00 06 00 00 00 06 00 03 00`。这是静态来源推导的内部内存记录，没有抓包来源，也没有证明可以直接发送。

解码要求精确 12 字节并尊重子数组偏移。编码拒绝缺失、非整数和越界字段，避免隐式截断。未知原始枚举值原样保留，UI 标签函数对未知索引返回 `undefined`。模块没有设备句柄、网络、文件保存或依赖注册入口。

## 未完成及明确关闭项

离线 profile 解析器的 `apply_patch Add File` 被工具明确拦截。目标 `lib/protocols/acer-r01-quartermaster-profile.ts` 经只读检查不存在。原动作、组成步骤与原文返回保存在 `BLOCKED_ACTIONS.json`；没有通过换工具、名称、会话或拆分补写。

DPI/阶段/按键目前只有静态来源证据；完整 profile 解析与编辑未完成。身份与连接筛选、完整 GET、错误响应、断连生命周期、写后独立读取以及保存/持久化语义均未验证。本交付没有实验连接 session，也没有把合成测试当作设备响应验证。

早期诊断 `NATIVE_RANGE_484a20.txt` 从指令中间开始，开头诊断内容不能用于推导。本次内部格式以已校正入口的 `NATIVE_SYSTEM_RECORD.txt` 与逐字段原始字节为准。

## 验证

`validation/source-vectors.json`：六处原生写入字节及原件 SHA 核对，退出码 0。

`validation/tests.json` 与相邻 stdout 日志：29 个 Node 测试通过，8 个 source、21 个 synthetic、0 个 hardware，没有跳过或失败。其中来源向量由 Python `struct.pack('<6H', ...)` 独立生成，TypeScript 测试使用明确的预期字节。

`validation/types.json`：仅对独立模块运行严格 TypeScript noEmit 检查，退出码 0。已通过且未改变的测试没有重跑。

测试名称中的 `hid-` 延续项目测试命名范围，不表示模块具备 HID 能力。root 仅应保留为未注册离线格式资料。准入前的具体缺口见 `ACQUISITION_REQUESTS.md` 和 `INTEGRATION_REQUESTS.md`。
