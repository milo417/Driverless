# OpenMouse 九行 Logitech 报告核对

核对日期：2026-09-08。范围是用户截图中的九行 Logitech 报告，以及当日联网可读的 OpenMouse、Logitech、Solaar 和 libratbag 资料。本次仅做来源核对，没有打开 HID、运行厂商程序、发送上报或验证实体鼠标；没有修改原始来源快照、冻结基线或运行时代码。

这些行可在 [OpenMouse 支持页](https://openmouse.app/supported)找到，但状态标签和旁边的协议解释要分开看。“Driver Needed”可以表示该项目尚缺实现或验证；其理由仍可能写错。公开表格、代码中出现某个接口、第三方设备记录和 Driverless 本地实机通过是四种不同证据。

## 逐行结论

| 截图型号 / 状态 | 截图给出的原因 | 核对判断与适合显示的说明 |
| --- | --- | --- |
| MX Master 4S / Test Needed | Bolt 接收器已在驱动中，待硬件测试 | **型号证据不足。** 本次找到的 Logitech 官方型号是 MX Master 4，支持 Bolt 和 Bluetooth；没有找到足以确认“MX Master 4S”这个精确型号的官方资料。保留上报原名，另标“型号名称待核对”；不要自动合并为 Master 4。Bolt 通用代码存在只能证明传输实现存在，不能证明此上报型号兼容。[官方发布](https://news.logitech.com/press-releases/news-details/2025/Remastering-an-Icon-Introducing-Logitech-MX-Master-4/default.aspx)、[官方连接说明](https://hub.sync.logitech.com/mx-master-4/post/getting-started---mx-master-4-LSEt5tZXsbeMP3c) |
| MX Vertical / Driver Needed | Unifying（HID++ 1.0）/ Bluetooth 未实现 | **协议归类需纠正。** Solaar 当前描述符列为 HID++ 4.5，WPID `407B`，BT PID `B020`、USB PID `C08A`；不是 HID++ 1.0。适合标“具体连接路径待验证”，不要把 Unifying 等同 1.0，也不要将此行概括为当前 OpenMouse 没有任何 Bluetooth 实现。[Solaar 描述符](https://github.com/pwr-Solaar/Solaar/blob/master/lib/logitech_receiver/descriptors.py#L387) |
| G300s / Driver Needed | 旧 HID++ 1.0 变体未实现 | **应按专用协议处理。** libratbag 的 `046d:c246` G300 家族定义选择 `logitech_g300`，其驱动使用 `F0/F1/F3/F4/F5` 配置报告，而非通用 `hidpp10` 路径。适合标“G300 家族专用配置协议待实现/验证”，保留对具体 G300s 硬件版本的核对。[设备定义](https://github.com/libratbag/libratbag/blob/master/data/devices/logitech-g300.device)、[专用驱动](https://github.com/libratbag/libratbag/blob/master/src/driver-logitech-g300.c) |
| G600 / Driver Needed | HID++ 1.0 变体未实现 | **协议归类需纠正。** Solaar 明确将 G600 注为非 HID++ 设备；libratbag 对 `046d:c24a` 使用独立 `logitech_g600`。适合标“G600 专用配置协议待实现/验证”。[Solaar 注释](https://github.com/pwr-Solaar/Solaar/blob/master/lib/logitech_receiver/descriptors.py#L407)、[设备定义](https://github.com/libratbag/libratbag/blob/master/data/devices/logitech-g600.device) |
| MX Master 2S / Driver Needed | Unifying 接收器（HID++ 1.0）未实现 | **协议归类需纠正。** Solaar 当前列 HID++ 4.5、WPID `4069`、BT PID `B019`。适合标“Unifying/Bluetooth 路径及具体功能待验证”，不能从接收器名称推断鼠标为 1.0。[描述符](https://github.com/pwr-Solaar/Solaar/blob/master/lib/logitech_receiver/descriptors.py#L379) |
| MX Anywhere 2 / Driver Needed | Unifying 接收器（HID++ 1.0）未实现 | **协议归类需纠正。** Solaar 当前列 HID++ 4.5、WPID `404A`。不要与较早的 Anywhere MX（WPID `1017`、HID++ 1.0）混为一行。[描述符](https://github.com/pwr-Solaar/Solaar/blob/master/lib/logitech_receiver/descriptors.py#L375) |
| G700s / Driver Needed | 旧 HID++ 1.0 未实现 | **协议判断有直接依据。** libratbag 对 USB `046d:c07c` 明确选择 `hidpp10`、G700 配置格式；Solaar 也列 HID++ 1.0、WPID `102A`。这支持按 HID++ 1.0 另做适配，不能据此声称已经在 Driverless 工作。[libratbag 定义](https://github.com/libratbag/libratbag/blob/master/data/devices/logitech-g700s.device)、[Solaar 描述符](https://github.com/pwr-Solaar/Solaar/blob/master/lib/logitech_receiver/descriptors.py#L353) |
| M171 Wireless / Driver Needed | 基础光学鼠标，没有 HID++ 控制通道 | **限定硬件组合后有依据。** 官方原始规格列鼠标 `M-R0060`、接收器 `C-U0010`、1000 DPI；munifying 作者的直接研究将 M171 使用的 C-U0010 列为无 HID++ 能力。适合标“已知 C-U0010 组合缺少 HID++；其他修订待核对”。“基础光学”本身不是协议证据；Logitech Options 软件支持也不单独证明可改硬件 DPI。[官方规格](https://support.logi.com/hc/en-001/articles/360023301754-Wireless-Mouse-M171-Technical-Specifications)、[接收器研究记录](https://github.com/mame82/munifying_pre_release#unsupported-receivers-no-hid-capabilities) |
| Compact Wireless / Unknown | 协议未知，需要识别接收器 | **证据不足，保留 Unknown 合理。** 泛称没有唯一型号、VID/PID 或描述符，无法判断它属于哪一种接收器及鼠标协议。适合标“等待准确型号与接口身份”，不能把 Unknown 改成“不支持 HID++”。[原报告入口](https://openmouse.app/supported) |

表中的 Solaar 4.5 是当前静态描述符事实，不是本次测得的所有固件版本。[Solaar 设备说明](https://github.com/pwr-Solaar/Solaar/blob/master/docs/devices.md)部分表格仍按 HID++ 2.0 家族归类。二者都足以否定这三款 MX 鼠标被一概归为 HID++ 1.0；具体运行版本仍应通过设备握手观察。

## 接收器协议、鼠标协议与浏览器路径

Unifying/Bolt 是连接体系，HID++ 版本与功能则要针对实际被寻址的设备判断。发给接收器自身或空配对槽的回复，不能代替鼠标回复。

当前 [OpenMouse HID++ 驱动](https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/drivers/logitech/hidpp.ts)在 `resolveDeviceIndex` 附近明确记录：Bolt 空槽和 `0xff` 可返回 HID++ 1.0 错误；将这种回复误当作鼠标已响应会选错目标。因此，看到 `0x8f` 错误或知道设备经 Unifying 连接，都不足以断言鼠标只支持 1.0。

截至本次核对，OpenMouse 的相关实现已经迁到 `mouse-protocol` 仓库：

- [`src/logitech/index.ts`](https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/logitech/index.ts)包含 Bolt PID `c548`、配对槽 1–6、直连目标 `0xff` 和目标发现规则。
- [`src/drivers/logitech/hidpp.ts`](https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/drivers/logitech/hidpp.ts)的 `isSupported` 接受 Logitech HID++ 短、长或 Bluetooth 集合；请求与连接显示也有独立 Bluetooth 分支。
- [当前驱动目录](https://github.com/OpenMouse-Project/mouse-protocol/tree/main/src/drivers/logitech)包含 `bolt.ts` 和测试。搜索结果中的旧 `openmouse/src/logitech-hidpp.ts` 不是判断当前实现范围的可靠入口。

这些代码事实说明“Bluetooth 未实现”不适合作为整个当前驱动的描述，也说明“Bolt 已在驱动中”并非凭空而来。但通用匹配器与源码存在不证明任一具体鼠标已成功读写，更不证明线上部署恰好包含所读 `main` 分支版本。本次没有取得这九行各自对应的原始设备成功记录。

## 本地来源对应与建议呈现

两份现存研究数据都包含这九个型号：

- [`research/openmouse-live-observation.json`](../../research/openmouse-live-observation.json)：观察时间 `2026-09-07T18:52:09.025Z`，保存上游状态和当时显示票数，不保存截图中的全部原因文本。
- [`research/sources/openmouse-supported.json`](../../research/sources/openmouse-supported.json)：来源提交 `02cfaebae97f42f09c201aa881e74a0965230279`，原路径 `src/supported-mice.ts`；这九行的 `pids` 均为空。其状态使用 `driver/likely/unknown` 等历史分类，不能直接当作当前运行时能力。

不同时间的票数已有差异：例如本地页面观察中的 MX Vertical、G600、G300s 票数分别为 12、8、6，而截图为 9、4、4。它们是各自时间点的上游观察，不是 Driverless 用户需求或成功次数。本审计不回写这些原始数据。

如后续在研究界面展示纠错，建议同时显示三列：**上游原状态/原名、审计说明、Driverless 本地实现与验证状态**。用独立审计链接附加纠正，不覆盖原始文本；不把名称待核实自动合并，不把协议纠正自动升级为 Supported。

Driverless 当前 [HID++ 发现限制](../../lib/protocols/hidpp-discovery.ts)仍排除已知接收器 PID 区间、已知 Bluetooth PID 区间及 `ff43` 集合；[会话](../../lib/protocols/runtime.ts)还要求限定描述符与动态 DPI 能力。因此，本审计并没有为这些接收器或 Bluetooth 鼠标开启本地支持。其他有线接口是否符合发现条件，也需要实际描述符和协议回复，不能仅靠表中型号推断。

## 可复核性与限度

上述网络链接于 2026-09-08 核对；`main` / `master` 链接可继续变化，行号只是阅读定位，不是冻结版本。本次没有新增厂商二进制、上游源码副本或硬件抓包。被冻结的本地上游提交和观察时间在原研究文件中保留。后续实现应另行固定所采用的协议来源版本、编写适配器测试，并按设备和功能记录实际回读证据。


## 附录：668 行观察快照的总体状态与调查排序

本节只分析 [`research/openmouse-live-observation.json`](../../research/openmouse-live-observation.json) 中 **2026-09-07T18:52:09.025Z** 保存的 668 行。它不是当前实时票数，也不是成功次数、已适配型号数或唯一型号计数。不同状态下可能重复出现同一型号或不同写法，例如 Requested 与 Supported 条目；本节不做名称归并、不累加疑似重复行的票数。

### 按原始行计数

| 上游状态原文 | 行数 |
| --- | ---: |
| Requested | 405 |
| Supported | 128 |
| Driver Needed | 47 |
| Test Needed | 36 |
| Unknown | 34 |
| Needs Bridge | 15 |
| Quick Win | 2 |
| PR pending | 1 |
| 合计 | 668 |

其中未标 Supported 的是 540 行，不代表 540 款鼠标适配失败。117 行的 `displayedVotes` 为 `null`，意为这份观察未记录票数，不能解释为零票。

### 未标 Supported 且记录了数字票数的前十行

排序方法：保留每个原始行，排除 `upstreamStatus === "Supported"` 和无数字票数的条目，按 `displayedVotes` 降序；同票沿用快照行序。以下“行号”为 `rows` 数组从 1 开始的位置。

| 顺序 | 快照行号 | 品牌 | 原始型号名 | 上游状态 | 当时显示票数 |
| --- | ---: | --- | --- | --- | ---: |
| 1 | 206 | Roccat | Kone Pro Air | Driver Needed | 89 |
| 2 | 219 | Mchose | L7 Ultra+ | Unknown | 81 |
| 3 | 36 | Logitech | G502 | Requested | 77 |
| 4 | 107 | Razer | BASILISK V3 | Requested | 77 |
| 5 | 86 | Razer | Naga Trinity | Test Needed | 70 |
| 6 | 126 | Attack Shark | X3 | Needs Bridge | 56 |
| 7 | 127 | Attack Shark | X11 | Needs Bridge | 53 |
| 8 | 87 | Razer | Basilisk V3 Pro | Test Needed | 42 |
| 9 | 37 | Logitech | G502 x | Requested | 39 |
| 10 | 149 | Redragon | M725 Honeycomb | Driver Needed | 37 |

这十行都只能用于安排调查顺序，不能据高票判断协议可行性或直接开启写入：

- Kone Pro Air、L7 Ultra+、M725 Honeycomb：先核对准确型号、接口与可用协议证据。Driver Needed/Unknown 是该快照的分类，不能代替调查结论。
- G502、G502 x、BASILISK V3：先核对型号后缀、连接方式、USB 身份以及是否已有另一条覆盖记录；泛名、大小写或 Requested 标签不能证明缺少所有相关实现。
- Naga Trinity、Basilisk V3 Pro：Test Needed 表示上游认为需要验证，不是本地验证结果；应找到具体代码路径和硬件记录。
- Attack Shark X3、X11：Needs Bridge 是上游对访问路径的分类。先核对为何受 WebHID 限制；票数再高也不能绕过浏览器接口限制或自动证明 Bridge 可用。

### 两个反例：状态标签不能代替逐功能证据

**Keychron M6：低票 Quick Win 不等于没有真实协议代码。** 该快照第 493 行为 Quick Win、显示 1 票；另有 [mouse-protocol PR #33 的作者实测报告](https://github.com/OpenMouse-Project/mouse-protocol/pull/33)。固定提交 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` 的 [M6 会话源码](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/keychron/m6-hid.ts#L96)中，`readStatus` 调用 `queryStatus`；`setDpi`（第 142 行附近）和 `setPollingRate`（第 169 行附近）写入后重新查询并比较值。这是可进一步调查的实际 I/O 与回读路径，不是从 Quick Win 标签推测出来的。PR 作者测试属于第三方观察，不应写成 Driverless 的本地实机通过，也不应外推到所有 M6 修订。

**Glorious：Supported 不保证独立读取硬件 DPI/回报率。** 该快照有 15 行 Glorious 标为 Supported，但同一固定提交中的 [Glorious `hid.ts`](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/glorious/hid.ts#L89)在 `readStatus` 中直接用 `loadState()` 生成状态；DPI setter 发送设置后返回请求值。另一条 [classic-hid.ts 路径](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/glorious/classic-hid.ts#L144)的 DPI/回报率也来自缓存状态，`loadState` 从 `localStorage` 读取；其无线电池读取才在 [第 248 行附近](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/glorious/classic-hid.ts#L248)执行独立 Feature GET。因此，必须按型号所走的驱动和具体字段区分“发送了设置”“显示本地缓存”“设备独立回读”。这项静态发现不等于证明所有 Glorious 型号不能配置。

本节核对了上述固定提交的本地公开源码副本，文档引用使用永久 GitHub 提交链接，不依赖临时下载目录。统计、第三方测试陈述与源码控制流分别呈现；没有据此改写原观察、提升本地硬件验证状态或授权任何硬件操作。
