# 鼠标能力与控制模型

研究日期：2026-09-06。当前没有连接实机；首批计划核对 CRDRAKO KO-ONE 与 Finalmouse ULX Sakura。本文的厂商声明、已有项目行为、上游代码声明和 Driverless 硬件验证相互独立。Driverless 当前没有已验证的硬件写入适配器。

## 结论

DPI、回报率、按键映射等**功能概念可以共享控件**，具体能力必须按鼠标版本、传感器、鼠标固件、接收器及其固件、连接方式和协议实现决定。一个高 DPI 传感器、一组 VID/PID、甚至相同 MCU，都不足以证明所有功能可用。实际允许的参数应是这些条件确认范围的交集；这是一条 Driverless 的设计规则，不是某个厂商的统一规格。

在界面里把低、中、高 LOD，Motion Sync，0–20 ms 去抖和完整 RGB 全部固定给所有鼠标，会产生错误：有的设备提供毫米数，有的仅提供级别；有的只有固定去抖算法；有的根本没有 RGB 灯。使用同一个控件不等于使用同一条硬件命令。

## 各层分别影响什么

| 层 | 确定或限制的内容 | 不能据此推导的内容 |
| --- | --- | --- |
| 光学传感器、镜头及安装高度 | CPI/DPI 上限与步进、追踪/抬升相关能力、部分同步功能、功耗模式 | 宏、按键数量、无线回报率、灯区、固件是否开放某个开关 |
| MCU / 无线 SoC | 处理器、RAM/Flash、USB 和无线外设、调度与存储资源 | 某款鼠标允许保存几个宏、厂商的功能白名单或控制协议 |
| 开关、编码器与 PCB | 物理按键、滚轮、灯区、机械或光学开关；去抖算法适用条件 | 可调去抖范围、滚轮过滤选项、任意键是否可重映射 |
| 鼠标固件 | DPI 档位、采样调度、信号处理、按键/宏执行、休眠、参数持久化 | 接收器固件与链路也必须支持的最高回报率 |
| 接收器与固件 | 无线链路、USB 上报、配对、可能独立存在的灯与按键 | 同系列不同接收器具有相同档位；灯光一定属于鼠标本体 |
| 有线 / 2.4 GHz / 蓝牙及主机接口 | 当前控制端点与可用参数；WebHID 能否访问厂商接口 | 光标能移动就能配置；蓝牙模式一定能复用 USB 接收器协议 |
| 网页适配器 | 身份消歧、能力查询、读写命令、验证回读与错误处理 | 只匹配 VID/PID 就等于成功适配 |

原相的公开比较表将 PAW3395DM-T6QU 列为 26,000 CPI、650 IPS、50 g，并列出高性能/低功耗电流；表中没有给鼠标的宏槽或 USB 配置协议。Nordic 的 nRF52840 文档描述了 CPU、内存、USB 和多种无线协议，说明 MCU 提供的是开发资源与外设。不能从这些芯片规格生成某品牌鼠标的可调菜单。[PixArt 传感器表](https://www.pixart.com/products-comparison/cn/7/Optical_Mouse_Sensor)、[Nordic nRF52840](https://www.nordicsemi.com/Products/nRF52840)。

## 已核对的产品差异

### CRDRAKO KO-ONE：用户已有项目是优先核对来源

已只读检查用户的 [CRDRAKO panel](https://preludia.net/panel/) 对应本地仓库。网页研究抓取器未能读取该动态入口，因此以下精确参数来自本地文件，未声称已重新连接在线面板或实测设备。

本地目录：`/Users/milo/Projects/Repos/crdrako-panel`。检查时工作树干净，提交为 `682af3da8e2dadd4b232e087009ee8979a687409`。

| 现有资料 | 能确认的声明 | Driverless 的处理 |
| --- | --- | --- |
| `panel/public/Config/env-models.json` | 型号 KO-ONE；有线 `373E:006A`，无线接收器 `373E:006B` | 身份候选，连接后仍需核对接口和设备回复 |
| 同一配置文件 | 最高 5 档 DPI、静态上限 30000、独立 X/Y 开关 | 这是配置声明；当前不作为真实读数显示 |
| `adapter.ts` 中 `resolveDpiModel` | sensor model 1 使用 26000 与 LOD 1/2；model 2 使用 30000 与 LOD 0.7/1/2 | 实机读取传感器型号后确定范围；不能仅按 KO-ONE 名称给 30000 |
| 配置的有线/无线列表 | 都列出 125、250、500、1000、2000、4000、8000 Hz | 还需核对连接和接收器；文件另列 1K/4K/8K 接收器档位 |
| `types.ts`、配置与已有功能入口 | 宏、按键映射、休眠、去抖、Motion Sync、角度/直线修正、竞技相关选项有实现或声明 | 这是已有项目支持的功能方向，不是 Driverless 的实机验证 |
| `LightEnablePID` 与 `LightDeviceID` | 灯效关联 `006B` 接收器，效果表仅列 4/5；`DeviceLightingOnOff` 为 0 | 不将接收器灯推导成鼠标本体全 RGB，更不推导为所有效果都支持 |

现有项目自身也明确区分静态/模拟验证与整套硬件刷写验收。本文不读取、复制或运行固件镜像，不导入旧 UI，不执行任何硬件报文。既有 `sensorModel` 数值 1/2 是协议内标记，本文没有把它们擅自命名为某个 PixArt SKU。

本地证据 SHA-256：

- `panel/public/Config/env-models.json`：`9387f53f637d5dc9b7302feb9c1cac53be9fa11537ec2f13a9d135b9cfb298ef`
- `panel/src/device/td013/adapter.ts`：`0816a212545eaa32f7ade7be0e45e5f8cbba78055e05a6dd62c655a3ce8b12a7`
- `panel/src/device/td013/types.ts`：`2963b7f9ef21d44fd4a4d21d557e9ef99f7594a67fa80b2423a7280bbba26aa0`

### Finalmouse ULX Sakura：先确认固件和接收器

Sakura 产品页明确声明 8000 Hz 无线。该页共用的 ULX 技术概述描述双 MCU 接收器、板载 Flash、Xpanel 配置与 Tournament Scroll；后者可针对上滚、下滚或双向过滤。它还描述按下后处理抖动的算法，因此不能把宣传的零按下延迟转换成一个通用的“去抖 0 ms”滑杆。技术概述同时出现其他 ULX 配色名称，不能当作用户这只 Sakura 的逐固件能力查询结果。[Finalmouse ULX Sakura 官方页](https://finalmouse.com/products/ulx-sakura)、[官方 Xpanel](https://xpanel.finalmouse.com/)。

OpenMouse 固定快照的 Finalmouse 测试文档要求核对 DPI、回报率、电池、LOD、Motion Sync、固件与信号质量，并单独核对接收器 LED 和 Tournament Scroll。这个来源给出下一步应验证的功能，不能替代对用户设备的读取。[上游 Finalmouse 测试说明](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/docs/finalmouse-testing.md)。

目前不能确认 Sakura 在用户固件上的按键/宏写入、通用 RGB、可调休眠及 DPI 档位结构。产品 profile 只保留身份与来源，所有控制能力仍为 `unverified`。不把完整功能演示绑定到 Finalmouse 品牌。

### Logitech 与 Razer：两个能直接说明差异的例子

Logitech PRO X SUPERLIGHT 2 DEX 官方规格列出 HERO 2、100–44,000 DPI、5 个按键和板载内存；有线最高回报率列为 1000 Hz，无线宣传上限为 8 kHz。传感器相同的一只鼠标，也需要按连接方式显示回报率。其高级功能附带 G HUB 条件，不能把软件功能全部当作裸 WebHID 写入能力。[Logitech 官方规格](https://www.logitechg.com/en-gb/products/gaming-mice/pro-x-superlight-2-dex.910-007358.html?intsrc=CATF_7085)。

Razer Viper V3 Pro 的支持页明确有线不支持 8000 Hz，并限定其兼容接收器。Razer 产品资料列出的光学开关无去抖延迟、单个板载 profile、无 RGB，进一步说明通用界面不能固定显示 RGB 与机械开关式去抖设置。8K 档的续航宣传与 1K 档不同，界面应解释功耗影响，但不能凭回报率自行推算剩余小时。[Razer 支持页](https://mysupport.razer.com/app/answers/detail/a_id/14044)、[Razer Viper V3 Pro 官方规格](https://www.razer.com/gaming-mice/razer-viper-v3-pro-faker-edition?page=tech-specs)。

Razer 的传感器比较页还直接列出差异：Focus Pro 35K Gen-2 的 DPI 步进为 1，Focus Pro 30K 与 Focus X 26K 为 50；Focus X 无 Motion Sync 或非对称抬升/落地调整；另有软件能力仅限某款整机。LOD 可是“低/中/高”，也可是 1/2 mm。按能力提供不同输入方式比按品牌名写分支更可靠。[Razer 官方传感器比较](https://www.razer.com/technology/razer-focus-x-sensor)。

## 每个功能应怎样拆

| 可复用模块 | 需要能力对象提供的内容 | 当前演示范围与后续设备扩展 |
| --- | --- | --- |
| DPI | 最小/最大值、步进、档位上限、当前档；未来可加 X/Y 轴结构 | 演示 1–5 档；KO-ONE 独立 X/Y 应作为能力扩展，不能悄悄丢弃 Y 轴读数 |
| 回报率 | 当前连接确认的离散 Hz 列表 | 不直接展示 125–8000 的连续滑杆；断连或换接收器后重算 |
| 传感器 | LOD 类型/选项，Motion Sync、直线修正各自的状态 | 每个开关独立标记，不以一个“高级模式”一并解锁 |
| 去抖 | 明确的可调范围、单位与算法含义 | 演示为普通毫秒窗口；厂商的智能去抖或按下/释放分离要另建模型 |
| 按键映射 | 可编程物理键列表、允许的操作类型 | 保留一个主点击操作；区分鼠标、键盘、媒体、DPI 与宏引用 |
| 宏 | 事件类型、事件/槽数量、延迟与循环限制、存储位置 | 本地序列编辑，不执行键盘输入；设备容量不能使用演示上限 |
| 灯光 | 真实灯区、效果列表、颜色/亮度/速度支持、读回能力 | 完整演示包含 RGB；接收器状态灯应独立，不冒充鼠标 RGB |
| 电源 | 休眠单位与选项、低电量功能是否开放 | 演示可调；实际未声明的阈值不显示成设备值 |
| 厂商扩展 | 有来源、有语义的独立能力 | KO-ONE 竞技/直线旋转、ULX Tournament Scroll、接收器专属功能等按需添加 |

按键和宏还要区分“网页草稿”“保存在电脑的软件 profile”“写入鼠标板载 Flash”。鼠标有板载内存不自动证明任意宏都可以离开桌面程序执行；必须有该型号、该操作的依据。普通的恢复草稿也不能叫恢复鼠标出厂设置。

## 浏览器连接的限制

WebHID 暴露设备的 HID 集合和报告，不给出统一的 DPI/宏命令。规范涵盖 USB 与蓝牙 HID，但厂商配置接口是否在某种连接下暴露仍需确认。Chrome 会限制通用鼠标/键盘等受保护集合，能移动光标和能访问厂商设置端点是两回事。所以使用 USB 数据线或接收器是当前排查入口；不能写“所有蓝牙鼠标都不支持”，也不能保证蓝牙可配置。[WebHID 规范](https://wicg.github.io/webhid/)、[Chrome WebHID 文档](https://developer.chrome.com/docs/capabilities/hid)。

## 本次实现

`lib/mouse-config.ts` 是独立的纯 TypeScript 模型，没有浏览器 HID、网络请求、硬件命令或第三方驱动导入。

- `MouseConfig`：DPI 多档、回报率、LOD、Motion Sync、直线修正、去抖、按键绑定、宏事件、灯光、休眠和低电量阈值。
- `MouseCapabilities`：每组分别为 `unsupported`、`unverified`、`read-only` 或 `editable`，并提供范围/选项。未知设备的范围为空，不复用演示范围。
- `DEMO_CAPABILITIES` / `createDemoConfig()`：刻意构造的完整示例集合，不是某只鼠标的能力或读回。每份草稿相互独立，所有变化只作用于本地预览。
- `MOUSE_PROFILES` / `getProfileCapabilities()`：识别 KO-ONE 与 ULX Sakura 的研究对象、附上来源；它们没有参数默认值，也没有解锁适配器。
- `validateMouseConfig()`：检查范围与步进、离散档位、宏完整按下/释放、事件容量、引用完整性、主点击保留，并拒绝对未开放能力的编辑。只读基线保持原样时不会根据虚构的范围判错。
- `diffMouseConfig()`：按实际值变化输出字段路径；对象字段顺序不造成假修改，恢复原值后不再有差异。
- `canWriteToDevice()`：必须同时处于设备模式、存在已验证适配器并启用设备写入。所有随本次发布的 profile 都不具备该权限；验证通过也不代表可以发报文。

OpenMouse 只用于功能/设备资料研究。本次没有移植其驱动、编码器或 UI。既有目录快照仍固定在 `eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf`；公开可读不能自动当作已获代码再分发授权，已有来源记录见 [upstream-data.md](upstream-data.md)。

## 拿到两只实机后的核对顺序

1. 分别记录型号、鼠标/接收器固件、连接方式、USB 标识与厂商 HID 接口；对比原厂工具显示值。
2. 实现单独的只读适配器，把成功读回、未知、不可用分开；先核对 DPI、回报率、LOD、电池与固件，不填充演示默认值。
3. 将 KO-ONE 的 sensor model、DPI X/Y、接收器灯区与 ULX 的 Tournament Scroll 分别映射到独立能力。
4. 只有明确了范围、目标设备与协议后，逐项修改并回读确认，再断连/重连确认持久化；失败保持原基线，不显示“已保存到鼠标”。
5. 硬件写入和固件升级分开评估。本轮不包含固件升级器，也不运行模拟验证之外的报文。

模型检查使用 `node --test tests/mouse-config.test.mjs`，覆盖错误步进、连接受限回报率、只读编辑拒绝、差异恢复、主点击保留、宏引用/成对事件与坏 JSON。它们是配置模型测试，不是硬件适配证明。
