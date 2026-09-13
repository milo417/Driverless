# Incott DPI 回读补查 — 2026-09-09

本轮批量实现同步补查 Incott。结论仍是：已有明确写入命令，但没有新增足以确认真实 DPI 数值的读取证据，因此未将其登记为可调 DPI 的运行时。

官方 `CBAccess.readDif()` 的 GET `83` 返回当前档位与档数。该网页的 DPI 表还会来自浏览器存储或初始配置；上轮未在这条设备类中找到完整 X/Y 数值 GET。具体官方协议入口见 [上轮静态分析](eloshapes-next-protocol-leads-20260909.md)。

本次进一步取得 [Incott-Manager 的固定提交](https://github.com/OmarK6/Incott-Manager/tree/2ec77a19b90ad60273c433ed2b4444335fc2d537)，检查其实际 HID 实现。`parseStatus()` 将状态的高四位解释成档位编号，再由 `presets()` 映射到固定的 400、800、1600、2400、3200、6400 DPI。`applyDPI()` 发送 `03 06 index` 切换档位，并没有写入或读取该档的真实 DPI 数值。这不能补齐自定义档位后的独立回读。例如用户把第二档改成 1200 后，固定预设映射仍可能显示 800。[设备代码](https://github.com/OmarK6/Incott-Manager/blob/2ec77a19b90ad60273c433ed2b4444335fc2d537/device.go)

新的可用线索是这个实现包含 debounce `85/01`、sensor `84`、angle snapping `84/03`、ripple `84/02`、receiver LED `88` 和 sleep `85/03` 的读取。它还区别了普通带命令回显的设置回复与 `89` 状态查询。但这些解析尚未提供本轮的新硬件帧，不能直接解决官方 `readData()` 与 `readInfo()` 对状态偏移的矛盾。[原始分析与下一步](eloshapes-next-protocol-leads-20260909.md)

下一步具体需要真实配置数值 GET、状态回复格式和型号适用范围。现有函数保留为协议线索；不使用固定预设或写入请求值冒充回读结果。此次只读源码，没有运行该项目、访问实际 HID 或新增任何写入。

[固定来源、SHA256 与结论账本](../../research/artifacts/incott-readback-recheck-20260909.json)。
