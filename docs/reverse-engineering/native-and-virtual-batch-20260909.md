# 官方原生驱动与虚拟 HID 批次总览

2026-09-09。本批核查 12 个品牌的官方桌面驱动，补充网页未暴露的读取命令、型号身份及旧设备目录，并建立独立虚拟设备与严格录制回放。最有用的新增证据是 **Incott 逐档、逐轴 DPI GET `82` / SET `02`**，以及 **Cooler Master MM710 的独立 GET/SET 和保存调用链**。

本批新增运行时适配器为 **0**。当前仍是 [25 个运行时组件、402 个目录 USB 端点候选](../shared-device-controls.md)，端点数不等于鼠标型号数或真机验证数。Incott 新代码限于纯 codec 和冻结的合成向量，尚未注册运行时。没有执行厂商原生 EXE、安装系统驱动或访问真实 HID；虚拟结果也没有增加物理设备验证声明。

## 获取数量与来源

共完成 **18 次新下载，得到 16 个不同 SHA-256 的新包；另复用 3 个已核验包，共持有 19 个不同包**。Darmoshark 的 M2 PRO、M3 PRO、M3XS PRO 三个官方链接下载结果相同，因此是三次传输、一个包。安装器内提取的 EXE、DLL、MSIX、脚本不另算下载包。

| 调查线与完整记录 | 新下载次数 | 不同新包 | 复用包 | 主要结果 |
| --- | ---: | ---: | ---: | --- |
| [Incott / Zaopin / Darmoshark](native-batch-incott-zaopin-darmo-20260909.md) | 8 | 6 | 0 | Incott 原生 DPI 读取；Zaopin EEPROM DLL 入口；Darmoshark 18 个原生目录模型 |
| [AJAZZ / Attack Shark / Delux / Redragon](native-batch-ajazz-attackshark-delux-redragon-20260909.md) | 7 | 7 | 0 | AJAZZ 实际身份事务；Attack Shark 桌面与网页版本差异；独立记录同名变体 |
| [HyperX / Cooler Master / SteelSeries](native-batch-hyperx-cm-steelseries-20260909.md) | 1 | 1 | 3 | HyperX Legacy 新包；MM710 DLL/PDB 反汇编；复核当前 SteelSeries 版本 |
| [Corsair / Turtle Beach](native-batch-corsair-turtlebeach-20260909.md) | 2 | 2 | 0 | iCUE 在线引导安装器与 Swarm II 静态展开；尚未取得具体鼠标插件 |
| 合计 | **18** | **16** | **3** | **12 个品牌、19 个不同包** |

[汇总 JSON](../../research/artifacts/native-and-virtual-batch-20260909.json) 保存逐包大小、哈希、获取方式和四条调查线的证据入口；各分报告链接当前官方页面，配套 JSON 保留精确下载 URL、重定向和提取成员。原始大包与反汇编保存在本地忽略目录 `.mouselab-local/native-batch-20260909/`，未加入仓库。

## 原生包补上的证据

- **Incott：找到网页未使用的完整 DPI 值读取入口。** 当前 1.4.0.3 原生程序逐档发送 GET `82 stage axis`，可读取六档和独立 X/Y；SET `02` 包含原始 CPI、RGB 与轴选择。已独立确认 report ID 9、8 字节正文，以及 Windows 前导报告 ID 与 WebHID 正文的边界。现有纯 codec 使用原生汇编导出的字面向量验证；回复没有已证明的 stage/axis 回显，后续会话仍需串行读取、身份检查和写后独立 GET。
- **Cooler Master：恢复 MM710 成对 GET/SET 与保存路径。** MasterPlus 1.9.6 中的 DLL 与 PDB 经 GUID/Age 匹配，确认配置、七档双轴 DPI、排列、活动档、轮询率、传感器字段和响应时间代码的读写，以及保存序列 `41 01 → 50 55 → 41 00`。SET 等待前缀匹配的 ACK，独立 GET 是另一条路径；尚缺实际 descriptor、固件身份和真机持久化依据，不能据此直接开放写入。
- **AJAZZ：共享 VID/PID 需要原生身份事务。** 双模 AJ159/AJ159P 包有八个逻辑型号、七组不同 USB 端点。反汇编证明客户端实际发送 33 字节 Feature 身份请求，并从回复提取四字符 `dev_id` 与 VID/PID 联合匹配。目录字符串已经获得调用链支撑，但设置读写布局仍不完整。
- **Attack Shark：同款的两个官方客户端也存在协议解释差异。** X11PRO V2 桌面包含 11 个模型，当前网页含 21 个；两者均以内部 ID `A9` 识别该型号，共享接收器不能仅凭 PID 匹配。桌面读取 profile 回复的完整帧索引 3，当前网页读取索引 2 并校验索引 3 的反码，必须保留分版本样本，不能构造一份声称同时代表两者的设备回复。
- **Darmoshark：原生目录补出网页之外的旧 USB 家族。** 18 个模型中，除当前网页的 `1915` 家族，还有旧 M3/N3/M3S 的 `248A` 和 N3 Pro/M3 8K 的 `0BDA` 路径。接口号与共享接收器各异，且配置中存在 PID 与接口文本不一致的行；这些是继续逆向的候选，不能套用现有网页协议扩充 chooser。

其他线索按证据程度保留：Zaopin 的具名 EEPROM API 尚未绑定完整型号、固件和回复生命周期；Delux 的 UI 分支尚未映射到确切传输；Redragon M995 有线与三模分开记录，且有线包内旧型号标签待核实。HyperX 和 SteelSeries 的包获取不代表新增配置支持；Corsair 引导安装器版本不代表完整 iCUE 版本。Swarm II 附带 VirtualHID 组件，但本轮未安装、执行或证明它能模拟鼠标配置协议。

## 虚拟验证已经做到什么

完整实现、证据与复现入口见 [虚拟 HID 一致性报告](virtual-hid-conformance-20260909.md)。本批实现两种互补的 WebHID API 层设备：Scyrox 独立状态机使用官方协议事实及明确标为模拟的初始配置；通用回放器则严格匹配既有抓包的方法、report ID、调用顺序和全部字节，拒绝轨迹之外的请求。

Scyrox 官方网页已在 Ego Lite 的隔离空间中实际操作独立虚拟设备。六个界面动作产生七个 SET，与 Driverless 从相同初始状态执行的全部 SET 字节及最终配置内存一致。故障模型覆盖不保存、断开、身份改变、非目标字段变化及损坏、延迟或丢失回复；判断依赖新的独立 GET，不把 ACK 当成应用成功。

回放校准使用之前的 KO-ONE 有线真机记录：固件 `1.7.1.14`、三份记录共 472 帧，分别包含 DPI/LOD、Motion Sync 和侧键修改与恢复。源文件哈希与 capture ID、型号、固件和操作范围通过独立 manifest 绑定。它证明这些已录制轨迹可以严格复现；未录制命令、其他固件或连接方式不在其验证范围内。本轮没有重新连接真机，也没有把这些旧记录称为官方原生客户端抓包。

这些设备没有注册操作系统 USB 设备，也没有运行 Windows 原生客户端。原生程序差分仍需在合适环境中拦截 HID 边界，取得确切 descriptor 和传输行为；新的硬件、固件、无线重连与断电持久化需要相应物理记录校准。
