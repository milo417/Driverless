# Endgame Gear：Return 05 实际扩展

## 本轮可用范围

本轮在现有 A0/A1 配置会话中新增三个有线端点，并给两个 v2 型号增加两项传感器调节。全部维持 `experimental-device`、`hardwareVerified=false`。端点匹配、配置读取、可编辑字段、独立回读和实机验证分开评价。

| 型号 | 有线 VID:PID | 本轮功能范围 | 仍未开放 |
| --- | --- | --- | --- |
| XM2 8K | 3367:1966 | 读取配置、编辑已启用 DPI 档位，50 至 26000、步长 50；1000/2000/4000/8000 Hz；1/2 mm LOD；Motion Sync | 活动档位识别、档位数量和活动档位切换、按钮、宏、固件操作 |
| OP1 8K v2 | 3367:1978 | 读取配置、编辑 DPI 档位，10 至 10000 步长 10，10050 至 30000 步长 50；125 至 8000 Hz 的七个明确档位；按当前 Glass Mode 解码 LOD；Motion Sync、Force max Sensor FPS、CPI Downshift、Smoothing | Glass Mode 修改、按钮、宏、固件操作，以及未证明的活动档位字段 |
| OP1 8K Purple Frost Limited Edition | 3367:1976 | 读取配置、编辑 DPI 档位，50 至 30000、步长 50；1000/2000/4000/8000 Hz；普通模式 0.7/1/2 mm LOD；Motion Sync | CPI/Smoothing 调节、Force max Sensor FPS、Glass Mode 修改、按钮、宏、固件操作 |
| XM2 8K v2，既有端点 | 3367:1980 | 保留已有能力；本轮新增 CPI Downshift 和 Smoothing | 未证明的其他能力保持原边界 |

XM2 8K 的 8 kHz 与 Motion Sync 约束沿独立核对的旧 OP1 8K 协议保留，必须先明确关闭 Motion Sync 才能切入 8 kHz。Purple Frost 的已读厂商处理函数在启用 Motion Sync 时保留当前回报率，因此不套用旧 OP1 的这项限制；实际效果仍须通过独立配置回读。

所有型号只编辑用户明确选择的已启用存储档位。没有把第一个档位当作正在使用的 DPI，也没有添加猜测的活动档位查询。每次分档编辑将该档 X/Y 同步到用户选值，其他档位、颜色和未知字段逐字节保留。现有统一界面复用 `dpiStageControls`、回报率、LOD、Motion Sync 和 `settingGroups`。

## 整理材料、完整原件和比较

本轮先读取 gaming-brands 的完整 Endgame 型号目录、分发记录及归档清单，同时复核当前候选、codec、session 和已有协议文档。随后独立读取完整保存的三个新型号原件及既有 XM2 v2 ZIP；ZIP 全成员通过校验并保留路径和 SHA。HTM 旧提取没有在本轮重复整批执行。

证据目录：`output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return05/endgame/`。`PROCESSED_ENTRY.json` 记录第一轮取得的条目，`RAW_CLIENTS.json` 和 `V2_BASELINE_COMPARISON.json` 记录完整原件、解包成员及比较。初期记录的 `runtimePromoted=false` 表示当时阶段，当前实现以本文件和最终交付索引为准。

| 输入 | 完整 SHA-256 |
| --- | --- |
| XM2 8K Configuration Tool v1.12.exe | 580a47db784a535dc72d051c7f4c2cb8c9907898fd08061d3c0ce54e2b3c7dfe |
| OP1 8K v2 Configuration Tool v1.07.zip | 05612cdc3c970f5f9ffd3e15587ffe932fdf3aefe5b52a5bcb61bfabee723742 |
| 上述 OP1 v2 ZIP 内应用 | e0494dd635e0029fcac1a90e6fa09b00f3ab72d3cfd2abf33e33425153c36c4f |
| Purple Frost Configuration Tool.exe | b387001b6fb5e6655a7a4cf36c157e7028b222a9b03677848179c7fef7bcd1ed |
| 既有 XM2 v2 完整 ZIP | 2d15d5861abc9d67d8383ee57055765ff1925eb9121faca063feb4e6f9ca2320 |
| 上述 XM2 v2 ZIP 内应用 | 57b6f1d00eef03b82cf0df1034dac94db2e4e4dd4f4752d15e5a43a9c53f9195 |
| 用于逐字节比较的 OP1 8K 原始应用 | 128478d3df9fba11971972aa8beeb8a80592dc31da04546feca6138737127069 |

本次静态语义分析限定于设备筛选、配置请求/保存、完整字段打包/解包、相关值域和界面处理函数。完整原件哈希验证、归档展开、字符串导航不等于所有成员或全部原生函数已读完。按钮和宏相关菜单在原件中仍存在，尚未转为本轮产品能力。

### XM2 8K 的具体比较

`XM2_8K_SOURCE_COMPARISON.json` 保存 OP1 8K 与 XM2 8K 的七个完整原始函数范围。枚举、Feature SET、Feature GET 状态处理、配置请求、配置解码、配置保存和配置打包逐字节一致。比较的应用前缀 `0x401000` 至 `0x41a250` 仅有五处已定位的设备 PID 低字节替换，1964 变为 1966；整程序其他区域仍存在差异，未宣称完整程序相同。

关键范围：枚举 `0x4040d0..0x4042d0`；配置读取 `0x404590..0x4046bf`；解包 `0x4046c0..0x404bd0`；保存 `0x404bd0..0x404d20`；打包 `0x404d20..0x405013`。后者 SHA 为 `8d4f67892aaa89bfb36de6993e444a7269b63b6555e20769c9964826ff3e0f3b`。明确数值处理确认 50 至 26000、步长 50。故只复用已逐项证明的旧 OP1 配置子集。

### OP1 8K v2 与 XM2 8K v2

OP1 v2 工厂的 `0x412d0f` 明确压入 PID 1978，随后压入 VID 3367。两个 v2 应用的完整解包函数 `0x403c40..0x404174` 原始 SHA 同为 `1b84b74263acf447a36d8c140055e5cc56e852bc50fc7e3c046413de2f257c0e`，完整打包函数 `0x4042d0..0x4045dd` 同为 `78a50fbba9ec03f9b331534c40832ddd6dd029a47e145fe99e705759dbd2a529`。配置请求和保存的原生调用、状态检查、拷贝长度也分别读取，不能仅凭共同 ZIP 或型号名称继承。

代码证据分别保存于 `V2_CONFIG_CODEC_COMPARISON.json`、`V2_CONFIG_IO_SPANS.json`、`V2_TUNING_UI_SOURCE.json` 和相关完整函数清单。数值处理明确使用 10000 阈值，下方 10 步长，上方 50 步长。没有按界面显示的步长 10 放行 10010 这类原生不接受的高段数值。

### 两项 v2 调节的字段与枚举

配置体字节 11 的 bit2/3 为 CPI Downshift，bit0/1 为 Smoothing，高四位不解释。原生解包把该字节复制到内部结构 `+0x29`，原生打包再复制回原始配置体 11。

CPI Downshift 在资源中留有过期三选项，但初始化函数先执行 `CB_RESETCONTENT`，再添加四项。实际界面顺序及编码为 Force Off=2、Light Timer Only=3、Medium Timer Only=1、Default=0。Smoothing 的顺序及编码为 Force Off=2、Ripple Control Off=0、Ripple Control On=1。初始化、字符串地址、选择分支、写回掩码和完整配置打包均已分别核对。

OP1 v2 的选择函数为 `0x411ab0..0x411bc0`，XM2 v2 为 `0x411aa0..0x411bb0`。原生指令先 `and dl,0xf0`，通过 `mov al,8/12/4` 或清零 AL 选择降档编码，再 OR 两个字段，写回 `+0x29`。Driverless 的单项 setter 仅替换相应位，连另一个调节值也不会被 UI 默认值覆盖。Smoothing 原始码 3 未获得定义，只隐藏该调节，保留该原始码并允许已证明的其他操作。

`settingGroups` 使用严格一字段对象：`cpiDownshift`/`smoothing` 的 key 均为 `mode`。未知组、非法数值、缺确认、额外字段、非普通对象均在 I/O 前拒绝。已有 Force max Sensor FPS 布尔组不改名。

### Purple Frost 的独立差异

原生工厂 `0x411516` 明确使用 PID 1976。其 DPI 钳制/量化函数 `0x402910..0x402968` 明确是 50 至 30000、步长 50。配置打包与解包仍和旧 OP1 的已读范围一致，UI 和设备筛选有差异，因此单列 `op1-8k-pfle` 家族。

普通模式 LOD 界面顺序为 0.7/1/2 mm。选择函数 `0x40e500..0x40e57e` 将第一项写成特殊码 `0xa7`，其余两项为 1/2，再走共同配置应用路径。独立读取显示函数检查 `0xa7` 并选择第一项。这与 v2 的 0 至 10 序号表不同，不能相互套用。

Glass Mode 原始字节 111 恰为 1 时，已读厂商界面删除 0.7 mm 并禁用回报率选择；Driverless 保留已读模式，不自动改写，LOD 仅接纳已知的 1/2。非零未知模式、未知 LOD 或无明确定义的字段不会被填成默认值，DPI 编辑仍保留这些字节。

## 事务和验证

所有新增写入沿用现有完整 1024 字节事务：捕获显示时快照，排队后核对，重新读取两次一致配置，要求与原快照一致，克隆后修改目标字段，只发送一次配置保存，确认状态后再独立读取两次完整配置并逐字节比较。ACK、UI 选中状态或厂商保存函数本身均不足以代表成功。超时和部分生效不自动回滚或重试。

最终 Endgame 专项包含新端点/字段、既有保存的数据夹具以及独立设置组件，89/89、exit0、无 skipped/cancelled；TypeScript `noEmit --incremental false` 退出 0。回执为 `pro-work/RETURN05_ENDGAME_FINAL.json`、`RETURN05_ENDGAME_FINAL_TSC.json`，记录真实时间、八个输入 SHA、输出日志 SHA 和测试期间稳定性。

另有 `return05/verify_endgame_sources.py` 对五个完整应用及指定原始函数、资源标签、设备 ID、枚举和边界进行静态断言，最终 89 项检查通过。其初次运行错把 `mov al,8` 写成另一种指令编码断言，失败现场保留在 `RETURN05_ENDGAME_STATIC.json/.log`；读回完整两个选择函数后修正为实际指令，并另存 `RETURN05_ENDGAME_STATIC_FINAL.json/.log`。静态 89 项与运行时 89 项完全不同，不能相加或混为同一次验收。

没有执行厂商代码、生成新的原厂动态 oracle、访问真实 HID 或固件。独立 React 组件检查没有替代仍受限的 home/demo/docs SSR 复验、浏览器交互、断电持久性或整库回归。原先所有拒绝范围继续保留。

## 未完成与统计

三款新型号有线配置子集已经接入，不能据此宣称 Endgame 全系列完成。无线型号、别名/特殊版的独立确认、完整按钮/宏、未开放设置和实机验证仍须按原目标推进。

现有候选元数据漏列 Incott/Pwnage/AULA 的补丁在本轮被拒，相关同步维持停止；HTM 只读运行时也须与滞后候选表分开说明。任何统计报告都应明确自己统计的是已读取原件、型号名、USB 端点、实际功能子集或硬件通过数，不能把它们互相替换。
