# LAMZU 驱动与对码调查

调查日期：2026-09-07。实际下载了官方离线安装器、MAYA 工具包，以及 Aurora 网页配置程序和型号清单。原件大小、SHA256、原始地址和字节定位保存在 [证据账本](../../research/artifacts/lamzu.json)。这些步骤属于静态分析，没有运行安装器或厂商网页脚本，没有连接实机。

## 已完成

| 对象 | 实际操作 | 可确认的结果 |
| --- | --- | --- |
| LAMZU v1.4.0.4 ZIP | 下载、ZIP 完整性检查、提取安装器、计算 SHA256 | 6,470,525 字节 Windows 安装器；未完整展开内层安装负载 |
| MAYA Tools 2024.01.19 | 下载、枚举 ZIP、按具体成员名提取四个 EXE | 独立鼠标、1K/4K 接收器升级工具及 MAYA 对码工具 |
| MAYA.exe | PE/CLR 元数据、字符串和托管 IL 静态检查 | 32 位 CLR 程序，调用 32/64 位原生 USB SDK；包含 `3554:f50d`、`3554:f510` 对码配置 |
| Aurora 网页驱动 | 下载官方 HTML、JS、型号 JSON；定位协议方法 | 多协议分支，存在 16 字节旧协议和 64 字节 Feature report 0 协议 |

来源入口：[MAYA 官方下载](https://lamzu.com/pages/maya-download)、[LAMZU 官方下载](https://lamzu.com/pages/download)、[Aurora 配置工具](https://www.lamzu.net/)。

## 型号与协议边界

官方型号 JSON 的 Maya X 三种工作身份为 `373e:001c` 有线、`373e:001d` 1K 接收器、`373e:001e` 8K 接收器。Bootloader 单独列出，不进入 Driverless 可执行身份。清单中的 DPI 上限属于厂商产品声明，不作为动态读取能力或允许写入的依据。

Aurora 新协议通过目标、地址、长度和命令读取设置。设备 PID、固件、DPI、档位和回报率存在独立方法。不同分支的返回布局有差异，其中一个 `GetDevicePID` 实现返回固定常量，不能用它证明接收器后方的实际鼠标身份。Driverless 保持已有 CompX 精确匹配和只读范围，没有因新清单而批量启用其他 LAMZU 型号。

## 无线对码

旧网页协议存在命令 5 的配对请求与命令 6 的状态查询。新协议走不同的报文和设备选择路径，不能把旧报文复制到所有 LAMZU 鼠标。离线 MAYA 工具的托管层最终委托原生 SDK 的 `EnterPairByFeature`、`GetPairStatusByFeature` 等函数，完整原生 RF 负载尚未还原。

官方说明需要特定按键组合进入配对状态，并由接收器工具完成操作。浏览器 HID 授权和无线配对是两件独立的操作。本轮记录命令线索与证据，不将单次 USB 发送完成视作无线配对成功。[官方无线模式配对说明](https://lamzu.com/blogs/faq/mouse-wireless-mode-pairing)

## 验证与交付

ZIP 完整性、文件哈希、CLR 方法定位和静态检查已完成。没有实机验证，没有启用对码、固件升级或 LAMZU 设置写入。厂商程序、固件、网页 bundle 和反汇编全文保留在交付源码之外；源码只包含事实账本、来源与独立实现。
