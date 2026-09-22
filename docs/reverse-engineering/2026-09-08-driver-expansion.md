# 2026-09-08 多品牌配置适配

本文是 2026-09-08 的历史接入记录。当前统一 OpenMouse 版本、计数和原生通道边界见 [openmouse-current.md](openmouse-current.md)；下文的 170/118 等数字不替代当前 449 个 USB 候选、36 个 adapter ID、31 个 driver component。

本轮把下列协议接入 Driverless 的实际 WebHID 会话、配置控件和设备目录。协议依据来自官方网页驱动的静态分析，以及 Endgame Gear Windows 配置工具的反汇编；实现包含配置读取、有限设置写入及独立回读。

| 品牌 | 已接入的具体范围 | 可修改设置 |
| --- | --- | --- |
| Finalmouse | ULX / SLX 的五个控制接口身份 | 当前 DPI、回报率 |
| Razer | Viper V4 Pro，有线及接收器 | 活动档位的 DPI、回报率 |
| Pulsar | eS Xlite vMouse，有线及接收器 | 当前 DPI、回报率；独立 X/Y 模式保留 Y |
| LAMZU | Maya X、INCA 8K，共五个 USB 身份 | 当前 DPI、回报率 |
| WLMOUSE | BEAST MIAO、STRIDER、YING、SWORD X、BEAST MINI、MINI PRO、MAX、X、X PRO、G 的有线及专用接收器 | 当前 DPI、回报率 |
| ATK / VXE | 官方 ATK Hub 中五种已实现的传感器编码分支，连接后核对 CID/MID | 当前及各档 DPI、当前档位、回报率 |
| VGN | Dragonfly F2 Master，`3554:fb56/fb57` | 当前及各档 DPI、当前档位、回报率 |
| Ninjutso | Sora V2 的九个有线或接收器身份 | 当前 DPI、回报率，按连接及配置能力开放 |
| Endgame Gear | OP1 8k、XM2 8k v2，`3367:1964/1980` | 单独编辑已保存的 DPI 档位、回报率；设备未报告当前档位，不提供切换 |

运行时目前共有 **170 个 USB 候选身份**，包括既有 Logitech 和 KO-ONE 适配器。ATK 部分是 **85 个内部 CID/MID 身份、118 个 USB 候选（含 44 个接收器）**。这些数量不能换算为实机支持型号数。设备还须通过 HID 描述符、内部身份与配置回复检查；同名产品、其他 PID、不同协议分支不自动获得控制功能。

所有新增写入均经过独立配置读取确认。涉及档位或完整配置表的写入会核对页面显示后的配置变化，保持未修改字段；超时、错误身份或回读不一致不会被报告为成功。各协议的 DPI 步进和回报率按实际编码与连接类型限制，分段 DPI 使用明确的合法值集合。

Endgame 的实现保留 Windows 工具配置包中未修改的字节；OP1 的 Motion Sync 与 8K 回报率联动、XM2 v2 的 Glass Mode 限制均单独处理。其完整配置包、命令、地址和原件哈希已记录。原厂程序未被执行。

证据和精确边界：

- [Finalmouse / Razer](finalmouse-razer-write-support.md)
- [Pulsar / Ninjutso](pulsar-ninjutso-write-support.md)
- [LAMZU / WLMOUSE](compx-write-support.md)
- [ATK / VGN](atk-vgn-write-support.md)
- [Endgame Gear Windows 工具](endgame-write-support.md)

软件测试使用合成设备，新增品牌尚无本轮实机验收记录。已在本地浏览器核对目录和功能展示；代码尚未发布到线上。完整验证结果见 [验证记录](../verification.md)。
