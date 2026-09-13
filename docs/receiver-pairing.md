# WebHID 与接收器对码

核对日期：2026-09-07。本次只读取公开的国际厂商资料、公开上游源码和仓库内已有资料，没有连接鼠标、执行配对、刷写固件或复制第三方驱动实现。

## 可交付边界

Driverless 的浏览器连接与无线对码必须分成两个入口：

| 操作 | 实际改变的状态 | 成功依据 |
| --- | --- | --- |
| 连接 WebHID | 用户授权当前网站访问某个 HID 设备，再打开其接口 | 浏览器授权成功、接口打开成功；随后单独验证协议回复 |
| 识别已连接的鼠标 | 确认接收器后面实际连接的型号、连接方式和固件 | 明确身份回复及匹配的协议；共享接收器 VID/PID 不足以确认型号 |
| 无线接收器对码 | 建立或改变鼠标与 USB 接收器之间的射频关联 | 厂商规定的配对过程完成，重新读取接收器状态，并由用户确认鼠标正常工作 |

WebHID 定义设备授权及 input/output/feature report 通信，没有统一的无线配对命令。Chrome 会拦截受保护的通用鼠标、键盘集合；配置需要可访问的辅助集合。浏览器弹窗里的连接动作不能当作无线对码完成。一个物理设备还可能对应多个 HID 接口。[Chrome WebHID 文档](https://developer.chrome.com/docs/capabilities/hid)

本次研究没有得到可为 Driverless 全型号启用的、经过实机验证的通用对码实现。已经确认的可用路线是按设备分流到原厂网页或原厂工具，并保留清晰的返回 Driverless 后复检步骤。下文的“原厂支持”不代表 Driverless 已实现该配对协议。

## 已确认的原厂路线

| 设备范围 | 入口 | 已核实能力与限制 |
| --- | --- | --- |
| Pulsar X2F | [Bibimbap 网页](https://bbb.pulsar.gg/) | 厂商明确说明网页内 `Setting > General > Pair`，随后按住左键、右键和中键至指示灯闪烁；靠近接收器。见 [X2F 配对说明](https://support.pulsar.gg/hc/en-us/articles/58503613842713-My-X2F-can-t-be-paired-to-the-dongle)。 |
| Pulsar ZywOo Gen.2、eS FS-1、SUSANTO-X 2.0、CARPE-X、JINGGG-X、STA-X、BUZZ-X | [Bibimbap 网页](https://bbb.pulsar.gg/) | [全球下载页](https://www.pulsar.gg/pages/download) 对这些型号列出接收器配对及网页/PC 版本。网页存在与厂商声明已核实；未逐型号连接实机。 |
| Pulsar 4K、8K 及旧款 eS 接收器 | [官方型号下载页](https://www.pulsar.gg/pages/download) | 4K、8K、eS 配对工具分开。普通 4K 工具明确不适用于 eS。应先按接收器和鼠标型号选工具；不要自动下载或代替用户执行。 |
| Logitech Bolt 鼠标 | [Logi Web Connect](https://logiwebconnect.com/) | 官方说明 Add Device 后，鼠标连接键按住约 3 秒，再选择设备并完成按键验证。当前支持页同时建议迁移至 Options+，可将其作为备用入口。见 [官方 Bolt 鼠标配对说明](https://support.logi.com/hc/en-us/articles/4404723091863-How-to-pair-and-unpair-a-Logi-Bolt-mouse-using-the-Logi-Bolt-app-Logi-Web-Connect)。此路线不能套用到 LIGHTSPEED。 |
| Logitech LIGHTSPEED / POWERPLAY | [G HUB Device Pairing Tool 说明](https://support.logi.com/hc/en-us/articles/4410826049303-Using-the-Device-Pairing-Tool-in-G-HUB) | 使用原厂桌面 G HUB；所选接收器决定允许配对的型号，工具会显示兼容项。本文没有验证 LIGHTSPEED 的原厂网页对码入口。 |
| Logitech Unifying | [原厂 Unifying 配置说明](https://www.logitech.com/en-us/discover/a/setup-unifying-receiver) | 当前原厂说明使用 Options+ 的 Add Devices > Unifying Receiver。不要把 Bolt 与 Unifying 接收器混配。 |
| LAMZU Crystal / 对应旧型号 | [型号下载页](https://lamzu.com/pages/download) | [无线配对说明](https://lamzu.com/blogs/faq/mouse-wireless-mode-pairing) 使用对应原厂桌面驱动及鼠标三键配合。这份说明没有证明 Aurora 网页支持同样的配对流程。 |
| LAMZU 8K 升级及 Mini Champion / Maya Doodle 配 4K | [8K 配对说明](https://lamzu.com/blogs/faq/how-to-pair-the-8k-dongle-with-the-lamzu-mouse)、[4K 配对说明](https://lamzu.com/blogs/faq/how-to-pair-the-mini-champion-edition-with-a-4k-dongle) | 不同鼠标/接收器存在不同的固件前提。需要用户确认精确版本后按厂商工具处理，不能自动选择固件。 |
| Endgame Gear OP1w 4k | [原厂重新配对说明](https://help.endgamegear.com/hc/en-us/articles/27311807584157-How-to-re-pair-my-dongle-OP1w-4k) | 在原厂配置软件插入接收器，Alt+P 选择配对，空格确认，再依说明按三键至黄色指示灯闪烁。本文没有验证可替代它的原厂网页对码入口。 |
| Glorious 无线鼠标 | [CORE / Pairing Utility 下载页](https://www.gloriousgaming.com/pages/software) | 原厂页面提供独立 Pairing Utility，但该页面不足以确定所有型号兼容性；将用户引导至型号说明，勿按品牌直接解锁对码。 |
| Finalmouse ULX，包括用户关注的 Sakura | [Xpanel](https://xpanel.finalmouse.com/) | [ULX 官方概述](https://finalmouse.com/products/ultralightx-overview)确认 Xpanel 是网页配置工具。本次公开页面核对没有确认 ULX 无线重新配对的具体入口和步骤，因此仅作为配置/厂商支持入口。 |

LAMZU 的 [Aurora 说明](https://lamzu.com/blogs/faq/what-is-aurora)列出 Maya X、Tachi、Inca、Paro Aurora 等多款鼠标。应将它记为网页配置证据，不能仅据此提升 `pairing` 能力。原厂下载页也警告错误固件可使设备失效。[LAMZU 下载与警告](https://lamzu.com/pages/download)

Logi Web Connect 的官方浏览器说明列出当前 Chrome、Opera、Edge。仍需在用户桌面环境检查 WebHID，移动 Safari 不作为验收环境。[浏览器支持说明](https://support.logi.com/hc/en-us/articles/6957038177175-Which-browsers-support-Logi-Web-Connect)

## 可复核的身份与协议事实

以下只用于研发身份筛选，不能直接作为配对可写白名单。

| 设备/家族 | 核实到的标识 | 证据等级 |
| --- | --- | --- |
| Logitech 旧 Unifying 接收器 | `046d:c52b`、`046d:c532` | MIT libratbag 的 `lur_is_receiver()` 精确列出这两项。未在 Driverless 实机验证。 |
| Finalmouse ULX 接收器 | `361d:0100`；上游配置集合 `ff00:0001` | 上游驱动声明。该标识表示接收器，不能区分 ULX 配色、固件或具体 SKU。 |
| LAMZU Maya X | 有线 `373e:001c`；无线 `373e:001d`、`373e:001e` | 上游产品表声明，后两者档位不同。不能仅按共享厂商 ID `373e` 判断品牌。 |
| CRDRAKO KO-ONE | 有线 `373e:006a`；无线 `373e:006b` | 上游产品表声明，与当前仓库研究记录一致。没有由此推导 RF 配对命令。 |
| LAMZU INCA 8K | 有线 `37b0:0009`；8K 接收器 `37b0:0010`；1K 接收器 `37b0:000f` | 前两者有上游只读实机采集文档；1K 仅有厂商表声明。Driverless 未复现实机。 |
| LAMZU INCA 配置接口 | `ffff:0000`，feature report `0`，64 字节 payload | 上游采集文档明确区分其它无 feature report 的集合。`37b0:000a`、`37b0:0002` 是上游列出的 bootloader 标识，应排除普通设置与配对流程。 |
| Pulsar X2F | 本次没有独立核实精确 VID/PID 与接收器固件 | 已确认原厂网页配对流程。不得给它套上其它 Pulsar 型号的 PID。 |

固定源码证据：

- [libratbag MIT 许可证](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/COPYING)、[接收器白名单](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/liblur.c)。
- [Finalmouse 身份声明](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/drivers/finalmouse/hid.ts)。
- [LAMZU / CRDRAKO 产品表](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/lamzu/index.ts)、[INCA 只读采集说明](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/docs/lamzu-inca-testing.md)。

### MIT HID++ 1.0 的实际可研究方向

在上述固定版本的 [hidpp10.c](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/hidpp10.c) 中：

- `0xb2` 用于接收器配对锁的打开、关闭与设备断开；这几种操作必须分开设计，不能向用户提供一个混合的“重连”操作。
- `0xb5` 用于配对信息，包括无线产品标识及设备名。可以作为未来“共享接收器身份消歧”的研究入口。
- [hidpp10.h](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/hidpp10.h) 明确配对锁超时单位为秒，零值使用设备默认值。
- 源码是 Linux hidraw 实现。移植到 WebHID 仍需核实报告描述符、浏览器允许的集合、报告 ID 与 payload 分界、异步通知、超时和错误码。成功提交 USB 报文不能直接显示“配对成功”。

以上是旧 Unifying 路线的源码证据，不构成 Bolt、LIGHTSPEED、HyperPolling 或其它品牌的协议证明。本次未移植这些函数。未来如使用 MIT 实现片段，应保留上游要求的版权和许可声明。

## OpenMouse 表单与目录状态的正确解释

本项目本次保存的 [OpenMouse 静态快照](../research/sources/openmouse-supported.json) 固定于提交 `02cfaebae97f42f09c201aa881e74a0965230279`。该快照来自公开 `src/supported-mice.ts`，包含 226 条静态记录；动态页面还会合并其它来源，静态数字不代表实时总数。[固定源码](https://github.com/OpenMouse-Project/openmouse/blob/02cfaebae97f42f09c201aa881e74a0965230279/src/supported-mice.ts)

`supported`、`likely`、`driver` 等是上游自己的适配状态。它们不能直接转换为 Driverless 已适配，更不能自动转换为 `pairing: true`。请求数量的静态基线不能当成今天的真实票数。本次未向 OpenMouse 表单提交测试数据，也未读取其私有数据或复用访问凭据。

## Driverless 原生对码的验收门槛

新适配器至少需要以下证据，才能启用原生对码按钮：

1. 精确鼠标与接收器身份、固件版本、连接方式和 HID 集合。共享接收器必须完成鼠标身份消歧。
2. 有出处的配对命令与成功/失败响应规则，包括是否覆盖原有配对、用户按键步骤、超时和取消方式。
3. 从原厂流程采集的脱敏报文。保留命令结构、时序、响应；删除序列号、可关联的地址以及用户输入。
4. 单元测试覆盖成功、错误目标、超时、取消、拔线、重新插入、误选 bootloader，以及并发请求互相串包。
5. 至少一组匹配实机的真实配对、重新连接与正常鼠标使用记录。合成测试仅证明实现按测试模型运行。
6. 用户显式确认开始；失败不得自动解除已有配对、恢复出厂设置或启动刷写。

原厂工具配对完成后，用户应关闭原厂工具或网页，回到 Driverless 重新连接。Driverless 再读取真实身份与状态，不沿用配对前缓存。没有相应实机记录时，界面保持“原厂对码入口”或“等待测试”，不声称完成本地适配。
