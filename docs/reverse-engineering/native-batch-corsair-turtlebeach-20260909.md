# Corsair / Turtle Beach 官方原生包补充

2026-09-09 从当前官方页面实际下载两个包并静态检查。完整 URL、重定向、文件大小、SHA-256、八个提取成员和调试标记记录在 [JSON](../../research/artifacts/native-batch-corsair-turtlebeach-20260909.json)。未运行厂商程序、安装系统驱动或访问真实 HID。

| 官方来源 | 实际下载 | 静态结果 |
| --- | --- | --- |
| [Corsair 下载页](https://www.corsair.com/uk/en/s/downloads) | iCUE Windows 初始安装器，3,392,176 字节 | PE x64，文件版本 1.22.14.0。属于在线引导安装器；程序包含官方 CUE_V5 modules 根路径。本次没有取得具体鼠标插件，因此不能把下载器版本当作 iCUE 全套或鼠标固件版本。 |
| [Swarm II 下载页](https://support.turtlebeach.com/s/downloads?language=en_US#/319/Swarm-II) | Swarm II 1.0.0.54，86,550,080 字节，官网标注 2026-08-28 | ZIP 内是 NSIS 安装器，成功提取 Qt6 主程序、更新器、设备服务、Utility、插件管理器及配置。已记录当前页中的 13 个鼠标支持链接，未把其中的鼠标插件视为已取得。 |

Swarm II 同时附带 `VirtualHID.inf/sys`，INF 声明 `TurtleBeach\VirtualHID`、KMDF HID 映射、版本 1.0.0.2。它的存在只证明安装包带有一个厂商虚拟 HID 组件；尚未证明该组件能够模拟鼠标配置协议。本轮没有安装或执行它。

这一补充分支只增加下载与拆包依据，没有新增协议完成或运行时支持声明。主要的新协议发现见 [Incott / Zaopin / Darmoshark](native-batch-incott-zaopin-darmo-20260909.md) 和 [Cooler Master MM710](native-batch-hyperx-cm-steelseries-20260909.md)。
