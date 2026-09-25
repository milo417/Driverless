# AQIRYS R01 普通鼠标配置静态实现

## 交付级别

本批提供离线模板解析、配置文件容器 codec 和未完成传输封装的普通配置草稿。全部入口保持未注册状态。没有真实 HID session，没有实机读写、持久化或断电恢复结论。

实际项目：`agent:device-d55e0752ba3c4726:driverless-4accce21`。

实际工作 session：`wc_sess_476ac04906a94252a38ad9099adea809`。

交付目录：`output/reviews/brand-parallel-20260912/pro/aqirys-r01/`。

冻结清单：`output/reviews/brand-parallel-20260912/two-hour-195816/requests/aqirys-r01/SOURCES.json`。

冻结清单 SHA256：`e0799b31111edd84c7d8b4ae5bbb24b4ae7751283290d9c059c0ad47cc10b94c`。

## 三套 T.G.A. 身份

三个 `OemDrv.exe` 分别读取、计算 SHA256 并保留来源。原件路径、PE 索引和核验结果见 `SOURCE_READS_INITIAL.json`、各自 `*-native-index.json` 与 `FINAL_INPUT_VERIFICATION.json`。

| 来源家族 | OemDrv.exe SHA256 | 配置身份 | DPI 默认值 |
| --- | --- | --- | --- |
| T.G.A. Wired | `a0a00773086907ffb8698824d8750618fa18358b5f7e05ffe475fdc97366b84e` | VID `2EA8`、PID `2203`、Sensor `3389` | 400, 800, 1200, 2400, 3200, 6400, 16000 |
| T.G.A. original/wireless | `9f8b97c260be47ef759e15e60548b7dd5489aac4c9ff81214d5867b207891ed4` | VID `25A7`、PID `FA7B/FA7C`、CID `0F`、MID `01` | 400, 800, 1600, 2400, 3200, 6400 |
| T.G.A. Alpha | `4992e7f4444abb632bff798801ed8a7e9a64d6022f1e92d0679e9e1af4342ed6` | VID `25A7`、PID `FA7B/FA7C`、CID `0F`、MID `02` | 400, 800, 1600, 2400, 3200, 6400 |

这些身份来自原厂配置文件，不能代替设备上的身份校验。原件中的 `1.0.0.0` 固定版本候选与安装器文件名分别保存；本批没有把安装器格式版本当作产品发布版本。

### INI 默认配置

`research/protocols/aqirys-r01-tga-config.ts` 提供：

* `parseAqirysTgaDefaults`：解析身份、DM、DPI 默认值、DC 色值、四字节按键默认元组、范围与原始 DR/DEFLEVEL。
* `patchAqirysTgaDpiDefaults`：仅替换 DPI 的 ASCII 数值片段，保留其它原始字节、注释、换行、未知字段与未知重复键。身份或需要解释的字段存在重复时拒绝解析。

original 与 Alpha 的 `DPIRANGE` 明确给出 `50..10000 / step 50` 及 `10100..19000 / step 100`。Wired 配置没有相同的范围声明，因此编辑器仅接受其明确默认值集合中的值，不推导完整传感器范围。

`DEFLEVEL` 保持原始值，不推断索引基准。`DR=0x500` 和 `DR=0x1000` 保持原始 token 及整数值，分别为 1280 和 4096；没有转换为 Hz。K 元组数量不作为物理按键数量。

所有解析结果的 `qualification` 为 `offline-vendor-template`。模板编辑不能证明软件实际接纳该文件，也不能证明鼠标已经更新。

### original 与 Alpha 的 830 字节文件容器

`research/protocols/aqirys-r01-tga-profile.ts` 提供容器级解析与封装。两套本体分别验证下列指令证据，完整 VA、文件偏移、原始指令字节见 `TGA_PROFILE_CONTAINER_EVIDENCE.json`。

| 操作 | original VA | Alpha VA | 观察 |
| --- | --- | --- | --- |
| 导出旋转 | `0x4371E7` | `0x4373A7` | 每字节 `ROR 2` |
| 导出长度 | `0x4371ED` | `0x4373AD` | 循环与写入长度 `0x342`，即 830 |
| 导入旋转 | `0x4385EA` | `0x43877A` | 每字节 `ROL 2` |
| 导入标记 | `0x4385FC` | `0x43878C` | 解码后首个 LE dword 为 `0xFACB99A0` |
| 导出标志清理 | `0x4371CA` | `0x43738A` | 解码图像 offset 8 的 dword 与 `0x3FFFFFFF` 相与 |

磁盘标记字节由上述旋转独立推得为 `28 66 F2 BE`。

`decodeAqirysTgaProfileContainer` 检查精确长度和标记后返回完整原始、解码图像。`encodeAqirysTgaProfileContainer` 无损重封装全部未知字节。`buildAqirysTgaNativeProfileExport` 另外应用已观察到的两个标志位清理。两个入口的语义刻意分开。

共同容器标记无法识别型号；调用者必须指定已知来源家族，结果仍标记 `modelIdentityVerified: false`。Wired 不准入此容器 codec。830 字节内容中的 DPI、按键与设备配置结构没有被本批语义化。

## M32/M60 450.1.93

两个官网下载 RAR 的内层安装器为同一 SHA256：`23183769d4c4dc71fc970da810685974de1b87f5dcca0c9e97b92cdade519ae0`，68,811,160 字节。安装器、内层 `app-32.7z` 与大型桌面 EXE 的完整性沿用冻结采集记录。

本批实际读取 `resources/app/package.json`，SHA256 为 `81aa158f795c6ace2711f1dd161cbb8331256b6a4247ca60811599aeb955e40a`，版本为 `450.1.93`，入口为 `main_dist/main.js`。该版本与冻结安装器 metadata 相互印证。入口与 renderer 均已单独读取及 hash。

核心 renderer：`resources/app/dist/static/js/main_90f50d41.js`，SHA256 为 `82b101c6b2c5f16a110b9114785d6c0314e363db60a4f250ef7b56c8af4410cd`。`SOURCE_EVIDENCE.json` 包含 37 段普通配置相关精确摘录，记录原 UTF-8 字节及 Unicode codepoint 的半开区间，不执行 vendor JavaScript。

### 独立型号与端点声明

| 本批 variant | 内部 ID | PID | DPI 声明 | 回报率声明 |
| --- | --- | --- | --- | --- |
| `m32-402a` | 1776 | `402A` | 7 段，50..24000，步长 50 | 125, 250, 500, 1000 |
| `m32-402d` | -2147485424 | `402D` | 同上 | 同上 |
| `m60-402a` | 1775 | `402A` | 8 段，50..26000，步长 50 | 125, 250, 500, 1000 |
| `m60-402d` | -2147485423 | `402D` | 同上 | 125, 250, 500, 1000, 2000, 4000 |

四项均声明 VID `3151`、usagePage `FFFF`、usage `2`、featureReportByteLength `65`。同一 USB tuple 对应两款候选；`aqirys450Candidates` 返回候选集合，不进行自动型号准入。端点采用 PID 命名，本批没有给它们附加未经验证的连接模式名称。

`Bua` 对应 M32，`Mea` 对应 M60。两者都直接继承 `F9r`，仅覆盖默认矩阵。型号分发、完整子类和父类的普通配置方法共同构成共享布局依据。两款默认矩阵第 4、5 个元组不同，分别保留在实现及来源向量中。

### 普通配置 payload

`research/protocols/aqirys-r01-450-models.ts` 存放上述边界及两个 64 字节矩阵。

`research/protocols/aqirys-r01-450-codec.ts` 提供固定布局解析及草稿：

| 项目 | 已确认来源布局 | 本批实现 |
| --- | --- | --- |
| DPI GET | `D4`、profile byte 1、8 字节请求 | 未封装读取草稿 |
| DPI 图像 | 64 字节；byte 2 当前段、byte 3 段数；X at 8、Y at 24，各 8 个 LE16；RGB at 40 | 解析、段数/当前段/指定 DPI 草稿编辑；隐藏第 8 段与色值保留 |
| 普通 options GET | `D3`、8 字节请求 | 未封装读取草稿 |
| options 图像 | profile at 8、rate at 9、debounce at 10、flags LE16 at 12 | 解析已观察字段，未知 rate 与 flags 显式保留；回报率定点草稿修改 |
| 按键矩阵 GET | `D0`、profile at 1、64 字节请求 | 读取草稿与 16 个原始四字节元组解析 |
| 单槽恢复默认 | `50`、profile at 1、slot at 2、tuple at 8 | 使用各自型号的来源默认元组 |
| 当前 profile GET | `85`、64 字节请求；返回 byte 1 | 原始 profile 字节解析，不声明 profile 数量 |

`F9r` 的回报率编码为 125→8、250→4、500→2、1000→1、2000→132、4000→130、8000→129。基础类含 8000 的编码，不构成本批型号支持 8000 的证据；所有选中 variant 都拒绝该值。

草稿保留未知区域，不代表设备最终接受的完整报文。DPI 编辑中的 byte 1 按输入原图保留，目标 profile 绑定仍需后续确认。所有草稿均标记 `qualification: offline-unfinalized`、`transportReady: false`、`checksumPolicy: BIT7-native-unresolved`。

脚本把 payload、`CheckSumType.BIT7=0` 和设备路径交给下层 helper。校验算法、report ID、native framing、错误码、响应关联、完整 GET、独立写后读回和保存持久化尚未闭合。`parseAqirys450ReadOutcome` 的 missing/error/disconnected 状态是本批合成离线边界，不冒充厂商错误响应枚举。

## 验证

70 个测试分两次独立运行并全部通过：核心 56，新增 T.G.A. 文件容器 14。原有 56 个测试通过后未重跑。

按互斥口径统计：来源原字节/声明测试 15；合成测试 55，其中来源布局独立推导向量 18、其它边界与保留测试 37；硬件测试 0。向量由 Python 标准库 `struct` 或独立算术生成，未调用 TypeScript 编码器生成预期，未导入厂商模块。

两组本路 TypeScript 检查均退出 0。命令、UTC、退出码、输入 SHA、stdout/stderr 和日志 SHA 见 `validation/attempt01.json` 与 `validation/attempt02-profile.json`。`FINAL_INPUT_VERIFICATION.json` 确认 13 项本批读取原件/清单及既有测试覆盖输入的完整性。

## 集成限制

只允许作为离线分析库及未注册实验代码审阅。不要连接 shared registry、UI 或真实 transport。完整准入和集成待办见交付目录的 `INTEGRATION_RECOMMENDATIONS.md`、`GAPS.md` 与 `ACQUISITION_REQUESTS.md`。

本批未执行原厂程序/脚本、未联网补采、未使用真实 HID、未操作安装/服务/更新/固件/配对/数据库，未提交或推送。产品页仅作为来源索引，未确认鼠标 Web 配置器。
