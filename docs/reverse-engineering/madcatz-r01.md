# Mad Catz R01：两个独立设置家族

## 范围与状态

本轮使用冻结本地材料，依次处理 MMO 7+ H.U.D. / ALL-IN-ONE 1.0.38 与 MOJO M2 1.0.6。两者没有共用 codec，也没有注册设备或连接真实 HID。

真实工作 session：`wc_sess_8bbb58f97dc64947bc76d0b3dd6c1188`。

证据目录：`output/reviews/brand-parallel-20260912/pro/madcatz-r01/`。冻结清单 SHA256：`cdf45dd870f46f8954bcb815de99684768eafef844626c560d031cad4af26d34`。

MMO 7+ 已实现离线结构、报文构造、已采集回复解析及 profile JSON 编辑。MOJO M2 已实现原始 Cfg.ini 解析和局部文本编辑；完整 HID 报文链未完成。所有测试均未访问设备。

## MMO 7+：先解决 MSI 映射

`map_hud.py` 从 MSI 的 StringPool/StringData 和列式 File/Component/Directory 表建立 497 个文件键的映射。每个成员大小与 MSI 和封存清单一致。497 个成员的 SHA 沿用封存记录；被选中分析的 DLL 另行读取并核对 SHA。没有根据随机 CAB 成员名猜测程序用途。

主程序为 `MadCatz H.U.D..exe`，版本 1.0.38。核心托管组件为 `mcz.allinone.devices.dll`，SHA256 `10fd53f40fba134ea958de1effe6d4a3e3f33d60851f6a6dbb69ecbe777e9b88`。内部命名空间为 `MOJO7`，内部标签为 `M.O.J.O 7+`。官方采集包的型号标签是 MMO 7+，此命名差异需要保留。

`hiddriver.dll` 和 `hidDriver_dongle.dll` 的 SHA256 均为 `b7bd1c73f59f84e69f7f50539ad3910883b0e5405ff050929e1409015e8b069c`。它们合并为一个代码证据身份，没有据此推断更多型号。

托管常量提供 `0738:0c19` 与 `0738:1c02` 两个候选身份。未核对实机 HID descriptor、usage、接口或固件组合，因此这些值没有进入共享 registry。

### 48 字节 SENSOR

结构使用 Pack=1。

| 偏移 | 长度 | 字段 |
| --- | --- | --- |
| 0 | 1 | ProfileId |
| 1、2、3 | 各 1 | Lift、AngleSnap、DpiFlag |
| 4、5 | 各 1 | Reserve、CenterOffset |
| 6 | 8 | DpiX |
| 14 | 8 | DpiY |
| 22 | 1 | CurrentDpiLevel |
| 23 | 24 | DpiLevelIndication |
| 47 | 1 | DpiIndicationType |

UI 的 CIL 将每个 DPI 字节乘以 200。保存逻辑按 200 向下取整；本实现直接拒绝非整步输入，避免静默修改用户值。可编辑的 UI 槽位为四个，结构中其余四个槽位仍完整保留。51000 是单字节乘以 200 的表示上限，不能作为鼠标硬件的 DPI 能力声明。

`SendSensorSetting` 位于原生 RVA `0x4070`。Windows feature buffer 总长 56，包含 report ID。前缀为 `04 38`，随后为 48 字节结构，再写入结构偏移 1 至 47 的和，高字节在前，最后四字节为零。校验和不包含 ProfileId。

### 回报率、profile 与按键

`SendPRate` 位于 RVA `0x3e40`。完整报文为 9 字节：`06 09 profile interval ~interval 00 00 00 00`。125、250、500、1000 Hz 对应 interval 8、4、2、1。托管枚举还列出 2000 Hz，原生代码将枚举 4 同样变为 interval 1；因此本实现拒绝 2000 Hz。

`SendProfileId` 位于 RVA `0x3f60`。10 字节写报文为 `0c 0a profile ~profile count ~count 00 00 00 00`。读取布局有差异：托管代码从 GET 回复偏移 2 读取两字节 PROFILE，因此读取的 count 位于偏移 3。codec 的字节范围检查不代表 UI 支持 255 个 profile；原厂 LoadProfiles 建立五个板载槽位，后续 UI 集成必须独立限制这些槽位。

KEYS 是 91 字节，包含一个 ProfileId 与 30 个三字节记录。记录字段为功能码、修饰码和索引。解码保留未知功能码；局部编辑只接受已列明的普通动作。宏编程和 RFModeKeying 不在编辑 API 中。

`SendKeys` 与 `SendKeys_Fn` 位于 RVA `0x3510`、`0x37b0`。对 90 字节按键记录求和，附加大端校验和，然后生成两个 Windows feature buffer。两帧总长均为 95，逻辑长度字段分别是 64 和 36，chunk index 分别为 0、1，每帧复制 60 字节块。基础层 report ID 为 `08`，Fn 层为 `18`。这里没有实现发送或重试操作。

### 查询与读取

查询选择请求总长 8：`a0 reportId totalLength 00 profile 00 00 00`。原生 helper RVA `0x2b10` 随后读取 `a0` 的 8 字节 ACK，并检查偏移 1 为 1。

| 数据 | report ID | 完整 GET 长度 |
| --- | --- | --- |
| Profile | 0c | 10 |
| Rate | 06 | 9 |
| Sensor | 04 | 56 |
| Keys | 08 | 93 |
| Fn Keys | 18 | 93 |
| OneProfile | 0a | 255 |

解析函数校验传输结果、断连标记、长度、report ID 和可选预期 profile。未知回报率返回 null，并保留原始值。没有把未确定的 GET 尾部字段当作已验证校验和。

原厂 `LoadProfileData` 在固件版本小于 1.19 时走分项查询，其余路径使用聚合查询；版本解析失败也进入聚合路径。本实现不自动复制这个选择策略。

聚合解析严格使用 255 字节。整体 ProfileId 在偏移 2，rate interval 在 3。CIL 的结构指针分别为 SENSOR 4、LIGHT 54、KEYS 64、Fn KEYS 156，随后将各结构的 ProfileId 替换为整体 ProfileId。原始 255 字节始终保留。原厂托管代码分配并复制 300 字节，原生 GET 实际只填充 255；本实现不读取多出的 45 字节。

### profile JSON

`ProfileModel.SaveToFile(string)` RVA `0x121f0` 使用 System.Text.Json 生成缩进 JSON，再写 UTF-8 字节；读取方法 RVA `0x12590` 反序列化文件字节。Sensor.DpiX/DpiY 是 UInt64。

`madcatz-r01-hud-profile.ts` 使用有长度、深度和节点数限制的解析器保留数字词法值，已知 UInt64 转换为 bigint。重命名只替换 ProfileName 的原始字符串区间，未知对象、空白和超过 JavaScript 安全整数范围的数值保持不变。重复属性、非法 UTF-8、溢出或缺失必需字段均拒绝。尚无真实导出的 profile JSON 样本，相关文档测试属于合成测试。

## MOJO M2：配置文件家族

原始 Cfg.ini 为 1555 字节，SHA256 `fb4874a7964ab4872c8e4fdd8ed85ef1fbd3fb27342aa44627657cd4dfc22a77`。OemDrv.exe 为 2501120 字节，SHA256 `3a6e52d8611c0fdc3ae19db2d3a40b02163a4faa41bb162541cbd415ff718048`。Lowerdev.dll 为 57856 字节，SHA256 `f565b735a294bcf647efbb82566b8d3257c0539177495406cb2150a7295fe13f`。

配置明确给出 `MAD CATZ M.O.J.O. M2`、版本 1.0.6、VID `0738`、PID `0c17`、PID2 `bc10` 和 Sensor `3335`。这些值仅用于本配置格式的准入，不构成设备连接身份认证。PID2 的具体连接角色未确定。

六档 DPI 默认值为 400、800、1200、2400、3200、6400。DC 包含 18 个颜色字节，DM 和 MDNUM 均为 6，DPIH 为 14，DEFLEVEL 为 1。DPIH 的硬件上限含义、DEFLEVEL 的索引基数没有据名称推断。

KM 为 12，文件只提供 K1_1 至 K10_1，共十条四字节默认记录。解析器显式返回 K11_1、K12_1 缺失，不生成默认值，也不据此声明鼠标有十二个物理按键。

配置读取函数 RVA `0x7b270` 调用 GetPrivateProfileIntW，以 `0x125`、`0x250`、`0x500`、`0x1000` 作为 RATE1 至 RATE4 的默认代码。DR 默认代码为 `0x500`，本文件覆盖为 `0x1000`。这些数值保留为驱动配置代码，不能直接用作 HID 回报率字节。

`madcatz-r01-mojo2-config.ts` 提供完整原文保留的解析，以及仅替换 DPI 或 DR 值区间的编辑。它拒绝重复字段、身份不匹配、整数溢出、列表长度错误和不支持的编码。DPI 文本编辑检查配置整数表示范围，未声明硬件步进或上限。它没有读写原文件的文件系统接口，也没有设备通信接口。

Lowerdev 的 SetFeature/GetFeature 只转发句柄、buffer 和长度。OemDrv 的加载器 RVA `0x10f10` 把它们存入对象偏移 `0x0c`、`0x10`。完整 `0x3335` 分支到普通配置报文的调用链仍未闭合，不能从相同 DLL 名称或通用 OemDrv 外观套用其他型号协议。

## 验证与集成门槛

HUD：36 项测试通过，其中来源类 19、合成类 17。MOJO M2：23 项测试通过，其中来源类 11、合成类 12。总计 59 项独立测试，硬件测试为 0。HUD profile 兼容项目 ES2017 目标的调整后，定向补跑受影响的 5 项测试，因此实际执行总数为 64。两个家族最终的 ES2017 strict、isolatedModules 检查均退出 0；早先 ES2022 检查记录仍保留。命令、输入文件 SHA 和完整日志在证据目录的 validation/ 下。

来源类测试包括实际嵌入字节、实际配置文件，以及依据 CIL/x86 独立推导的预期字节。它们不等于 USB 抓包。已通过且未改动的测试没有重复运行。

集成前仍需要本型号实机 descriptor、完整配置 GET、写后独立 GET 比对及断连后的持久化证据。共享 registry、UI、runtime、types 和依赖均未修改。详细下一步见证据目录中的 `INTEGRATION_REQUESTS.md` 与 `ACQUISITION_REQUESTS.md`。
