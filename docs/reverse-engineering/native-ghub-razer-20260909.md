# G HUB 与 Razer 原生驱动静态研究

日期：2026-09-09。本轮从官方入口下载 Windows 安装包，解包并检查程序集、Electron ASAR、型号模块和 Windows INF。没有运行或安装厂商程序。本页由 Codex 根据本地原始材料独立复核；原生材料补充批次的 Fable 请求在开始审查前返回 API 429，不能归为 Fable 已审计。

## 已取得材料

| 材料 | 版本 | 大小 | 得到的证据 |
| --- | --- | ---: | --- |
| [Logitech G HUB 安装器](https://download01.logi.com/web/ftp/pub/techsupport/gaming/lghub_installer.exe) | 文件 2026.4.9028；产品 2026.4.919028 | 70,346,392 字节 | 原生引导程序、更新和容器逻辑；未包含后续按需下载的鼠标模块 |
| [Razer Synapse 4 安装器](https://dl.razerzone.com/drivers/Synapse4/RazerSynapseInstaller.exe) | 2.6.0.890 | 14,923,464 字节 | 托管安装器及生产 discovery / manifest 路径 |
| [Razer App Engine](https://manifest-assets.razersynapse.com/1788162025s0iuxasSRazerAppEngineSetup-v4.0.821.exe) | 4.0.821 | 218,643,392 字节 | Electron 宿主、原生 HID 桥、共享 Protocol 25 |
| [Razer Synapse Web](https://manifest-assets.razersynapse.com/1788162159GhCWAvc3RazerSynapse4-Web-v4.0.821.exe) | 4.0.821 | 3,250,784 字节 | 当前 Web 模块安装包 |
| [Razer PID00BE filter](https://app-assets.razer.com/files/synapse/devices/190/1.0.0.0/PID00beDrv_v24.0.0.50_Beta_r20231106.exe) | URL v24.0.0.50；INF 10.0.15063.0 | 1,114,424 字节 | 内核 filter、七类 INF 及实际 USB 00BE/00BF 身份 |

五个包及生产 manifest 的字节数和 SHA-256 均已重新读取本地文件核对；App Engine 和 Synapse Web 的 manifest MD5 也匹配。完整 URL、校验值、局部目录和未取得对象在[机器清单](../../research/artifacts/native-driver-acquisition-20260909.json)。安装包、完整第三方源码及反汇编保存在忽略目录 `.mouselab-local/native-drivers-20260909/`。

## Razer 的可复用部分

Synapse 4 的产品模块负责型号选项，共享 `rzDevice25` 实现命令，再通过 App Engine 的 `node-rz-hid` 发送。Protocol 25 的 body 为 90 字节；原生 API 将报告 ID 算入 91 字节报告长度，浏览器 API 的参数方式不能直接照搬原生长度。

| body 字节 | 含义 |
| --- | --- |
| 0 | 状态，请求初始为 0 |
| 1 | transaction ID，按 31 循环 |
| 2–4 | 保留 |
| 5 | 声明 payload 长度 |
| 6 / 7 | 命令 class / ID |
| 8–87 | payload 与填充 |
| 88 | 字节 2–87 的 XOR |
| 89 | 保留 |

回复需要匹配 transaction、class、command，并检查状态；`2` 表示成功。已有 Driverless Razer 适配器继续按确切型号与浏览器集合选择报告，不因发现共享原生命令而扩大 USB 允许列表。

应用型号 229/230 对应 Viper V4 Pro/接收器模块，190/191 对应 DeathAdder V4 Pro/接收器模块。它们与物理 USB PID 是不同命名空间。当前 229 manifest 链到 PID00BE 包，而包内 INF 明确写 DeathAdder V4 Pro、物理 00BE/00BF。这是上游 manifest 的实际不一致，不能据此把物理设备改名为 Viper。190 manifest 的 PID00C0 包在官方 CDN 返回 403，未取得；manifest 声明的 SHA-256 为 `916e0bb09fce0df1b21a99153a89cd68731ac34cdef931c2a6621a1c2de8cb35`，不是已下载文件的实测值。

Smart Tracking 已追到真实 Orca 5 Plus 引擎、proximity class 0、sensor 4 以及 UI 范围。Tracking distance 为 1–3，lift-off 为 2–26，landing 为 1–25 且必须小于 lift-off；这些是厂商配置值，不能显示成毫米。当前代码没有能读回所写 lift mode / lift height 的完整路径，故尚未接入写入。具体命令和补证要求见 [229 Smart Tracking](razer-product229-smart-tracking.md)。

## G HUB 的后续提取

已从引导安装器的 URL 构造函数追到 `ghub13/win/public` 更新清单，取得 2026.5.939708 / build 824196 的八个官方 depot，包括核心代理、Electron UI、鼠标资源和 filter。完整 757 项 depot 目录已索引；八包与 manifest 大小、SHA-256 均相符。另独立重读了 865 个解包文件，并逐字节比较其父归档片段，全部匹配。校验见 [G HUB 机器记录](../../research/artifacts/ghub-followup-verification-20260909.json)。

因此，资料已越过“只有安装器”阶段。默认 DPI、鼠标目录能力和 UI 字符串仍不能替代设备报文、固件约束与读回证据；尚未扩大现有 HID++ 运行范围。具体 URL 推导、归档格式、版本和下一轮入口见 [G HUB 后续报告](ghub-followup-20260909.md)。

后续静态分析已确认 DPI/预设/板载配置的 UI→本地代理 RPC、JSON 管道封装，以及资源 `keys.json` 的读写结构和 `Key` / `AccessGroup` 字段。现有 865 个解包文件没有对应密钥缓存，65 个资源容器仍未解码；provider 绑定与逐型号 HID++ 命令仍需继续追踪。66 个 RPC 来源片段和最后 12 个密钥来源证据文件分别完成独立字节校验，见 [RPC 校验](../../research/artifacts/ghub-rpc-source-verification-20260909.json)和[密钥来源校验](../../research/artifacts/ghub-key-source-verification-20260909.json)。远端内容 URL 仅确认构造方式，未请求其内容。

## 文件整理与审查状态

可复核摘要留在本页和机器清单；完整厂商代码及可执行文件留在忽略目录。根目录本轮反汇编生成的两个 `.resources` 文件已移到 `extracted/razer-bootstrapper-resources`，移动前后 SHA-256 相同，清单保存在本地 `reports/organization.json`。没有清理用户已有的未提交文件。

Fable 的官方网页源码四组研究及后续受限情况见[执行记录](../../research/notes/audit/fable-source-instructions-20260909/README.md)。原生静态提取、Codex 源码复核、Fable 审查和实机验证分别记录；以上材料没有增加实机通过的声明。
