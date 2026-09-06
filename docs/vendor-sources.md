# 厂商公开驱动资料采集

核查日期：2026-09-06。OpenMouse 协议仓库固定版本：`eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf`。

本轮收集到 **249 条设备传输声明，涉及 205 个不同 VID:PID**。资料来自厂商公开配置 JSON、网页加载的 JavaScript，以及 OpenMouse 明确标注的协议来源。这里的“声明”包含有线和不同接收器模式，不能作为鼠标型号数量或已适配数量。

- [来源索引与快照哈希](../data/vendor-sources.json)
- [可导入的设备候选记录](../data/vendor-device-candidates.json)

所有候选均为 `status: candidate`、`hardwareVerified: false`、`driverReady: false`。没有给鼠标发送命令，也没有把厂商 JavaScript 打包进 Driverless。源文件仅用于静态分析；交付内容是字段事实、来源及校验信息。

## 本次实际取得的资料

| 来源 | 实际检查 | 产出与限制 |
| --- | --- | --- |
| [NinjaForce](https://www.ninjaforce.co/) | 当前 Nuxt 入口及页面依赖；`DnKJfvde.js` 中的 HID 过滤器 | 14 条 VID/PID。型号名来自 [OpenMouse 的 Ninjutso 目录](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/ninjutso/index.ts)，字段中单独注明。旧协议 chunk 确有 report 5 读写调用；本轮未逐一验证全部命令。 |
| [LAMZU Aurora](https://www.lamzu.net/) | [LAMZU 中国官网](https://lamzu.com.cn/h-col-102.html) 链接到该站；入口 JS 明确读取 [公开 env-models.json](https://www.lamzu.net/Config/env-models.json) | 23 条型号配置，拆成 56 条传输声明。保留原始型号标签、协议标志、DPI 和各连接模式回报率。工程代号也只作候选，上市状态未核实。 |
| CRDRAKO | [上游 Lamzu 协议目录](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/lamzu/index.ts) | 已确认上游有 KO-ONE 的 `373e:006a`、`373e:006b`。本轮未建立可靠的厂商网页入口，不把 Lamzu 站点标为 CRDRAKO 官网，也未额外生成厂商候选。 |
| [ATK / VXE](https://v3-hub.atk.store/) | [官方使用指引](https://www.atk.store/en-kr/blogs/news/atk-v-hub-web-version-instructions)、v3 页面和部分入口 bundle | 观察到 WebHID 传输调用；达到 12 MB 读取上限后停止。快照明确标为 `partial: true`，未从不完整文件生成设备目录。 |
| [VGN HUB](https://hub.vgnlab.com.cn/) | 当前公开 `index-BKhMPvyo.js` | 通过 Babel AST 提取 `customDeviceController: deviceMouse` 且有名称的静态对象，得到 81 条传输声明。排除键盘和没有名称的过滤器；原站的通用名称保留原样。 |
| [MCHOSE](https://www.mchose.com.cn/) | 当前入口仍引用 `purify.es-DfJclCKp.js`，该文件与 [上游协议说明](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/docs/mchose-protocol.md) 的来源相符 | 确认文件含 HID 调用和多产品线命令。不同 MCHOSE 系列不能仅凭品牌或 VID 使用同一协议；本轮没有将混合键盘、音频、鼠标对象批量列成鼠标型号。 |
| [G-Wolves](https://www.mouse.fit/) | 入口明确读取 [公开 env-models.json](https://www.mouse.fit/Config/env-models.json) | 32 条型号配置，94 条有效传输声明。排除 `PIDWireless4K8K: FFFF` 占位值。取得 DPI、回报率和 `IsNewProtocol` 等厂商字段。 |
| [KSnake X11](https://x1a11.yjx2012.com/) | 当前 Next.js 页面 chunk；来源归属由 [上游源码](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/ksnake/index.ts) 明确标注 | 直接确认 `a8a4/a8a5:2255` 与 `usagePage ff01 / usage 10`，输出两条候选；型号名来自上游。 |
| [Zaunkoenfigurator](https://zaunkoenig.co/zaunkoenfigurator) | 官方页面内联 JavaScript | 直接确认 M3K `0483:a462`、M2K `0483:a3cf`，以及 DPI 步长、上限和配置 report 3，输出两条候选。 |
| [GearHub / QMK ODM](https://www.qmk.top/) | 公开 bundle；[上游 Lingbao 来源说明](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/drivers/lingbao/hid.ts) | 存在多品牌、多设备类别。不能把共享 ODM VID 下的设备全部标成 Lingbao；本轮保留来源入口，未批量推广型号归属。 |
| [Razer Synapse Web](https://synapse.razer.com/dashboard/) | [2026-08-26 官方公告](https://www.razer.com/blog/razer-deathadder-v4-pro-now-supported-on-razer-synapse-web)、公开入口与加载器 | 官方已列 DeathAdder V4 Pro 和此前的 Viper V4 Pro。当前只取得入口，未解析完整设备协议或访问登录接口。 |

## 会影响适配的三个发现

**接收器 VID/PID 可能对应多个鼠标。** G-Wolves 当前配置中，`33e4:3854` 对应七种不同型号标签；LAMZU 的 `37b0:0036` 对应四种，`37b0:0048` 对应两种。候选文件已生成 `ambiguousIdentities`，相关记录的 `ambiguousIdentity` 为 `true`。不能通过数组中的第一条记录确定连接的零售型号。[G-Wolves 配置](https://www.mouse.fit/Config/env-models.json)、[LAMZU 配置](https://www.lamzu.net/Config/env-models.json)

**上游目录与当前厂商声明存在差异。** [G-Wolves 上游目录注释](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/drivers/gwolves/products.ts) 将所转录的系列描述为 `IsNewProtocol: 1`，而本次厂商 JSON 中有 18 条型号配置为 `0`，包括 VUK、HT-S2、Fenir Max。该差异不能单独证明驱动不兼容，但足以说明不能把整个品牌设为已验证。

**公开目录包含未必适合展示的条目。** 型号别名、通用接收器名称、工程代号、占位 PID 都可能出现。数据文件保留来源和原始声明，并将上市状态设为 `not-assessed`。公开产品库应经过归一化和审核；这里的采集结果适合作为适配研究队列。

## 导入约定

`candidates` 的每条记录包含 `sourceId`、`brand`、`model`、十进制 `vendorId` / `productId`、十六进制 `usbId`、`declaredConnection`、`sourceLocator` 和 `vendorDeclaration`。同一 USB 标识在 1K/8K 或多个型号配置里出现时保留关联，不覆盖用户实测记录。

来源的 `artifacts` 保存公开 URL、取得的字节长度、SHA-256，以及是否只读取了部分文件。哈希按本次本地解压后的响应字节计算。没有将文件中的认证信息、商业云端接口、固件下载或刷写逻辑作为采集对象。

厂商目录可以补充设备识别和适配优先级；可以设置 DPI 的驱动仍需独立协议实现、授权核查和对应硬件验证。OpenMouse 也将 [抓取通信、实现驱动、注册验证](https://docs.openmouse.app/add-a-device/overview/) 分为不同步骤。
