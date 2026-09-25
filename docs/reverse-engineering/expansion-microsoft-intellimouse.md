# Microsoft Classic / Pro IntelliMouse 14.41 实验模块

## 当前交付

已实现独立 codec 与合成 session，未注册 Driverless 生产入口。验证范围是原始安装器静态证据与有状态模拟；没有执行 Microsoft 程序、加载厂商托管程序集、访问 HID、运行固件或操作浏览器。

代码：`research/protocols/microsoft-intellimouse-codec.ts`、`research/protocols/microsoft-intellimouse-session.ts`。本路证据目录：`output/reviews/oem-expansion-20260912/pro/microsoft-orbital/`。

## 原件与组件对应

原始 x64 安装器：`.mouselab-local/oem-expansion-20260912/microsoft/reused/e6bae979e665-MouseKeyboardCenter_64bit_ENG_14.41.exe`。

SHA-256：`b847e5f5a2aa770572009a0b0dd15d8d811226843a0b3b9a4216c3d05d432ad2`。以 `7z l -slt` 静态列目录，再以精确 archive member 和 `7z x -so -spd` 取得本路组件副本；原件提取前后 SHA 相同。命令和组件字节证据在 `MICROSOFT_NATIVE_MEMBERS.json`、`MICROSOFT_COMPONENT_PROOF_01.json`。

| 精确成员，前缀 `mousekeyboardcenter/setup64/files/` | SHA-256 | 实际用途 |
| --- | --- | --- |
| `microsoft.mousekeyboardcenter.interop.dll` | `62f70e97b7cdb91c2dd8d3f757f39b5320e555774e6198f38f166db657345d21` | 14.41.137.0 x64 混合 CLI/native 配置读写核心 |
| `ipoint.exe` | `1c72e616a0b83f1aad52cf8c42b7cea887cc3cb48fc26f50429cde9ab504186c` | 14.41.137.0 本机鼠标组件，PE/字符串核对 |
| `mousekeyboardcenter.exe` | `48ec1dfb98a7ad277690d75fc0f8b1d644d909f9d0916b8384d3a314adc7bc54` | 14.41.137.0 托管 UI，组件身份核对；未执行 |
| `dpgcmd.dll` | `0d49caa4b8f7ccdab583b855e9cf58ec30f65fef116f2226a5561c117822b3f9` | 14.41.137.0 命令组件，静态识别；未据此开放额外指令 |

`microsoft-static-cli.py` 直接解析 PE/CLI 元数据表与 IL 字节，未调用程序集加载器。2267 个方法中按 Intelli 名称定位相关 wrapper，再追到本体 native reader/writer 的构造函数和虚表。方法数、提取文件数和安装器数均不代表支持型号数量。

x86、ARM64、13.250 安装包已按来源 manifest 校验字节，本轮未分析其本机命令实现。历史 `IntelliPoint2.32_JPN_.sit` 属于旧 Mac 来源，不能作为现代 macOS 或 Classic/Pro 设备兼容证据。包装安装器版本、Mouse and Keyboard Center 版本及鼠标 filter driver 的版本须分别记录。

## XML、INF 与本体身份

以下文件位于 `.mouselab-local/oem-expansion-20260912/microsoft/extracted/b847e5f5a2aa7705/mousekeyboardcenter/setup64/files/`。

| 资料 | SHA-256 | 相关范围 |
| --- | --- | --- |
| `ipointdevices.xml` | `d59bdf36a8684752b38f0332396932a3aafccc26eb2f7db030267ce5329c8adc` | Classic 2526 至 2585；Pro 2681 至 2739 |
| `receivers.xml` | `feb5684451eaf29293b978b9ef4bbc8ecaf53a3955a0f06db24bcdb99e82e9a5` | 实际读取全部 102 行；无 Classic/Pro PID 接收器归属 |
| `firmwareversiondevice.xml` | `e9bd647e7fa035ba11a13fe74bd7ef0fa3ec3244c35076ac00dc3218ccada261` | Classic PID 0823 的 mi_01 记录仅作接口线索 |
| `driver/point64/point64.inf` | `88000d95c5ff63e058fb92467ce2077b8d80e21eef9442bfc7584aa577c32f4a` | Classic/Pro 鼠标 filter 匹配，DriverVer 14.23.137.0 |
| `models/classicintellimouse/classicintellimouse.xml` | `e38533d8b59980bd6effa0edc15c387988966f1eb43e1d8694fe631da4e3029b` | DPI 控件、BUTTON4/5 on-device UI 范围 |
| `models/classicintellipromouse/classicintellipromouse.xml` | `0ae3d8a7e682139b5961917d1df9883a7df047222327d03c771f2563f930ed35` | DPI、尾灯、LOD、BUTTON3/4/5 UI 范围 |

| 本体 | VID:PID | ipoint device ID | XML MouseCollectionId | point64 filter 匹配 |
| --- | --- | --- | --- | --- |
| Classic IntelliMouse | `045e:0823` | 5043 | 1 | `HID\VID_045E&PID_0823&MI_00` |
| Pro IntelliMouse | `045e:082a` | 5046 | 5 | `HID\VID_045E&PID_082A&MI_00&Col01` |

Pro 布局 XML 内仍存在 `ExtendedDeviceData.Id = 5043`，属于复用的布局信息。模型准入明确同时校验 5046 和 PID 082A，测试包含误用布局 ID 的拒绝。XML collection 编号、鼠标 filter collection 与配置端点 usage 各有职责，本轮没有把它们等同。

Classic 的 `SupportsIntelliMouse` 和 Pro 的 `SupportsIntelliProMouse` 对应独立 managed setting 类及 native reader/writer。XML 中的按钮或宏名称仅为 UI/功能线索，未取得成对线协议的功能没有开放。

## 原件到命令的静态链路

Interop image base 为 `0x180000000`，本文下列地址为 RVA。

Classic reader constructor `0xc6d84`，虚表 `0x289b98`，基础构造 `0xd3f5c` 将两个传输长度设为 32。Pro reader constructor `0xc7c18`，虚表 `0x28b158`；读取 envelope `0xc8650`、写入 envelope `0xc9e34` 使用 73 字节输出、41 字节回读。Classic envelope 分别为 `0xd4178` 和 `0xd47a8`。

两者虚表 `+0xd0`、`+0xe0` 经 `0xbd994`、`0xbe27c` 的跳转进入共同 transport `0xbd008`。`MICROSOFT_TRANSPORT_02.json` 保存该链路；首轮因 leaf thunk 没有 unwind 范围而失败，真实 `StopIteration` 和零写入检查保留在 `FAILURE_02_NATIVE_EXTENT.json`。

发出路径 `0x117a80 -> 0x117b44 -> 0xf016f -> HidD_SetFeature`。实际选中的回读路径 `0x1176d0 -> 0x117938 -> 0x118c9f -> HidD_GetInputReport`。传输构造输出 report ID `0x24`，回读预置 report ID `0x27`。`MICROSOFT_FEATURE_IMPORT_PROOF.json` 记录终端导入符号，不能将回读误写为 HidD_GetFeature。

早期诊断产物名 `common-HidGetFeature.txt` 保留原名以保留过程记录；其实际终端调用经导入证明为 GetInputReport。代码接口按最终查证结果命名为 `getInputReport`。尚未证明浏览器适配层能保留这个语义，未创建真实 WebHID adapter。

## 成对命令表

表中请求包含 report ID，省略到固定总长度的零填充；响应偏移也包含 report ID。完整响应要求 report 0x27、正确子命令和 `b2 = 0` 状态。输出和回读 report ID 分离，不会剥除或重复添加 ID。

| 本体 / 字段 | 查询请求 | 修改请求 | 响应字段 | native get / set RVA |
| --- | --- | --- | --- | --- |
| Classic active DPI | `24 97 01 00` | `24 96 03 00 lo hi` | b5/b6 little-endian | `d408c` / `d45e4` |
| Pro active DPI | `24 97 00` | `24 96 02 lo hi` | b4/b5 little-endian | `c82b0` / `c9a8c` |
| Classic 五档表 | `24 87 01 00` | `24 86 0c 00 tag` 加五个 LE16 | tag b5，档位 b6 至 b15 | `d4494` / `d4c04` |
| Pro 五档表 | `24 87 00` | `24 86 0b tag` 加五个 LE16 | tag b4，档位 b5 至 b14 | `c8740` / `c9f3c` |
| Pro Shift DPI | `24 99 00` | `24 98 02 lo hi` | b4/b5 LE16 | `c93c8` / `ca6b0` |
| Pro 尾灯 RGB | `24 b3 00` | `24 b2 03 R G B` | b4/b5/b6 | `c90c0` / `ca454` |
| Pro 角度吸附 | `24 b1 00` | `24 b0 02 enabled threshold` | b4 enabled，b5 threshold | `c8484` / `c9d4c` |
| Pro 回报率代码，只读 | `24 84 00` | 本轮不开放 | b4 原始代码 | `c92e4` |
| Pro LOD 代码，只读 | `24 b6 00` | 本轮不开放 | b4 原始代码 | `c83a0` |

Classic 的 active DPI setter 验证范围 400 至 3200；Pro active/shift setter 为 200 至 16000。本模块按各本体范围校验新 DPI 值。五档表的 metadata byte 以 `stageTag` 原样保留，不将未知含义转换为新的可写档数。未修改的档位字节保留，即使原值不在新值允许范围内。角度吸附修改保持原阈值；未知 enabled 编码拒绝重写。RGB 支持显式修改单个通道，其余通道来自新鲜回读。

回报率和 LOD 虽定位到 native setter，语义枚举尚未从独立 UI/固件路径确认，因此仅返回 `reportRateCode`、`lodCode`，不标注猜测的 Hz 或高度。未提供按钮映射、宏、校准、重置、固件、配对或闪存擦写入口。

## 状态、保留与失败恢复

每次完整读取覆盖该型号的全部已实现查询，连续读取两遍并比较全部响应，包括不解释的字节。`scope = "complete-confirmed-query-set"` 明确限定范围，未宣称读取硬件全部内部配置。私有基线绑定型号、PID、source build、连接 generation、firmwareTag 和 configurationKey。后两个标签由合成 transport 提供，尚无设备端获取证明。

修改前重新读取整套状态并与已发布基线比较。每个 setter ACK 后都重新读取整套查询并比较目标及未修改数据；多步骤事务的下一个步骤也重新检查状态。不把请求值、ACK、默认值或 registry cache 当作读回。没有额外虚构 save 指令。

读写失败使会话进入 refresh-required，已开始的写入保持 uncertain。超时会发取消信号；底层 Promise 未结束时保持独占并禁止后续 I/O，关闭也不会提前释放同一 transport。发送完成失败、ACK 丢失、陈旧配置、错误 report ID、短包、错误 opcode、错误状态均有定向测试。恢复通过显式完整刷新，不自动重发写入或用旧配置回滚。

## 未完成的准入证据

真实配置接口/usage、实际输入报告行为、固件身份、配置身份、断连和重启持久性、跨平台适配及实机结果均未证明。严格整包长度和 opaque 字节一致性对真实设备是否适用仍需验证。多次读取不能证明完全相同旧响应的新鲜性，也不能保证源协议没有提供的事务原子性。

本模块只接受 synthetic transport，未注册、未接 UI。测试向量由已读 native 指令手工推导，独立状态模拟器不导入 codec；合成通过不构成硬件兼容性证据。

## 验证

`microsoft-01/RESULT.json` 保存最终 30 项定向合成测试全部通过、两个显式 TypeScript 入口检查 exit 0、命令和 PID、stdout/stderr 哈希、输入前后 SHA。没有运行全库构建或全库测试。Microsoft 测试与 Orbital 测试按顺序执行，本路没有并发测试进程。
