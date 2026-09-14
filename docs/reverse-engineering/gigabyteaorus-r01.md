# GIGABYTE / AORUS R01 来源驱动的纯 codec

本轮实现不注册硬件支持。详细来源、调用链、失败、型号矩阵和验证记录位于 `output/reviews/brand-parallel-20260912/pro/gigabyteaorus/`。

| 家族 | 成员 | 九字节读取解释 |
| --- | --- | --- |
| ENGINE M5 | 固定 AORUS.exe 2.3.1.0 | C5 四槽、B3 当前 DPI、C1 原始回报率；DPI UI 消费字节 3/4 后乘 50 |
| GCC 经典鼠标 | 固定 ucMouse + GvPeripheral | C5 四槽、C1；字节 3/4 为该 getter 消费的低字节，UI 仅使用 nX×50 |
| GCC M6 | 同一插件内独立 M6 派生类 | C5 的字节 3:4 为 X 大端值、5:6 为 Y 大端值；槽位匹配、两轴非零；C1 的 FF 为失败哨兵 |

`encode*ReadQuery` 仅返回 Windows Feature 缓冲区，包含零 report 前缀。它不执行 HID 调用，也不定义 WebHID 的 report-ID/payload 转换。`decode*ReadObservation` 只读取调用者提供的完整九字节缓冲区，并保留全部原始字节。`source selection` 只校验声明的来源成员和静态身份记录，不能作为硬件准入函数。

ENGINE 的 GET 低字节消费者与 C4 SET 高字节布局存在差异，未猜测补齐。GCC 的 Report 配置经实际消费者证明为 UsagePage FF01/FF03。相似命令不导致 ENGINE、GCC 经典鼠标、GCC M6 共享协议实现。

所有返回值都明确保持设备状态与保存状态未确认。原始回报率码不转换为 Hz。请求回显、厂商主机缓存、线程启动和 API 成功均不能证明设备保存成功。连接模式、固件准入范围、完整描述符、新鲜回读、事务关联及持久语义仍需证据。

验证命令与输入 SHA 见 `validation/pure-test.json` 和 `validation/types.json`。89 项纯测试通过，三个明确 TypeScript 入口检查通过，零实机验证。没有传输 session，因此不声称超时、关闭、跨实例传输并发、外部设备变化或 ACK/独立回读行为已覆盖。
