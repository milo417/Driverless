# Orbital DMS 与 DMS V2 实验模块

## 状态与证据等级

本轮为静态来源分析及有状态合成验证。源码没有注册到 Driverless registry，没有接入共享 runtime、UI、catalog 或硬件 transport。`OrbitalDmsSession` 仅接受 `mode: "synthetic"`。型号和 PID 表达来源内的匹配范围，不构成硬件支持声明。

交付证据根：`output/reviews/oem-expansion-20260912/pro/microsoft-orbital/`。来源原件根：`.mouselab-local/oem-expansion-20260912/orbital/`。所有原件仅以字节或文本读取，没有执行 Electron app、厂商 JavaScript、安装程序或固件。

## 三平台来源与内部版本

以 `.mouselab-local/oem-expansion-20260912/orbital/extracted/` 为以下路径前缀。

| 平台 | 提取目录 | package.json 内部版本 | app.asar SHA-256 |
| --- | --- | --- | --- |
| Windows | `5c356c36d3162dbb` | 0.5.0 | `3a8a1bf41736e0e147e65452f56e75297ab87dc82570aca9ffe9393fd1ee11ff` |
| Linux | `90a3907afe7f654d` | 0.6.2 | `7230df3406ac6eec8d2080c2ce3359711b88115c8cbfccb62ebacee2c91db39a` |
| Mac | `cb0ada1280a2b64e` | 0.3.0 | `5a2b9bcfb1cb58399df5ef2ca306e9b6bec4703241a34812cdc47488acb2027d` |

三份 `app-source/main.js` 和 `app-source/package.json` 均实际读取；`ORBITAL_ASAR_PROOF.json` 记录 ASAR header、成员偏移、实际字节哈希及与已有提取文件的相等检查。控制器 HTML 位于 ASAR 外的 Resources 目录，不能只读 `main.js` 就认为已分析全部配置源码。

| 控制器 | 相对上述提取目录的路径 | SHA-256 |
| --- | --- | --- |
| Windows | `5c356c36d3162dbb/desktop-resources/resources/ghost-controller.html` | `9ac60d73c34be034e4b263e5f0f4cb215ad257ee37b9a056b5347592ae98113b` |
| Linux | `90a3907afe7f654d/desktop-resources/resources/ghost-controller.html` | `c9cc4fbabae134a687b7a75689c8aa9d3da708f53ec5d6bf8ac2796cc02fa4dd` |
| Mac | `cb0ada1280a2b64e/desktop-resources/Orbital Control 0.3.0-arm64/Orbital Control.app/Contents/Resources/ghost-controller.html` | `ef98f3acfbc5d9416bcd70864a13a1f1e81b68ec286ebcef91b1e7754e1ef975` |

重点实际阅读范围：Linux 2779 至 2998、4080 至 5550、5600 至 5799；Windows 2727 至 2856、3930 至 4606、5062 至 5266；Mac 2476 至 2604、3500 至 3834、4255 至 4451。来源 manifest 的全部有路径且有 SHA 条目均另行核验。

Linux 文件名中的旧版本提示不覆盖内部 0.6.2。Mac package 包含社区构建元数据，不能将该包等同于现代官方支持承诺。保存的下载页面、错误页面及确认页仅证明发现过程。首批次固件更新器是独立静态资料，未用于推断现代全部固件兼容性。

## 型号、连接与平台范围

来源使用 VID `0x1915`、usage page `0xff0a`、usage `1`、report ID `0`、64 字节数据。写入使用来源的 output-report 路径。

| 来源端点 | PID | 协议家族 | 实验读写范围 | 限制 |
| --- | --- | --- | --- | --- |
| Pathfinder V1 本体 | `0x0747` | DMS | DPI、档位、回报率、传感器标志、LOD、角度、休眠、去抖、六键安全映射 | 有线回报率至 1000 Hz；无 V2 quick response |
| Pathfinder V1 接收器 | `0x0746` | DMS | 全部已实现查询，包括本地接收器灯光状态 | 无可靠关联本体身份证明；本轮全部写入关闭 |
| Pathfinder V2 / Ghost 本体 | `0x080c` | DMS V2 | DPI、档位、回报率、传感器标志、LOD、角度、休眠、去抖、quick response、六键安全映射 | 鼠标灯光仅保留原始读回，不提供修改 |
| Pathfinder V2 / Ghost 接收器 | `0x080b` | DMS V2 | 同 V2 本体，另含本地接收器亮度 | 先校验本地响应中的关联 VID/PID；仍无实机身份验证 |

三个来源构建均含以上 PID 分支。Windows 0.5.0 与 Linux 0.6.2 允许修改启用档数；Mac 0.3.0 的原始写入固定为五档，本模块禁止 Mac 档数修改。Mac 分支不要求 Win/Linux 的两段鼠标灯光读回。所有端点的真实固件范围均未知，`firmwareTag` 是合成 transport 的身份标签，不能当作查询得到的固件版本。

## 报文布局与成对配置

下表字节索引包含完整 64 字节数据，`b0` 为组号，`b1` 为分段，`b2` 为来源命令长度标识，`b3` 为子命令。接收器转发至本体时仅设置 `b0` 的 bit 6；本地接收器读取和亮度修改不设置该位。`b63` 使全包字节和的低 8 位为 `0xa1`。

| 查询或写入 | 组/长度标识/子命令 | 字段依据 |
| --- | --- | --- |
| 身份/电源读取 | `1/129/1` | V1 state/battery/profile 在 5/6/7；V2 在 10/11/12；V2 接收器本地关联 VID/PID 在 6 至 9 |
| 基础读取 | `4/129/1` | V1 DPI mask/current 在 6/7，五对 XY 从 8 开始；V2 在 14/13，XY 从 15 开始 |
| V2 系统读取 | `4/131/3` | 主休眠 4/5，BLE 休眠 6/7，rate 8，debounce 9，quick 10，wheel reverse 14 |
| V1 DPI 写入 | `4/181/2` | 保留已有 64 字节配置中的全部未修改字段 |
| V1 rate 写入 | `4/132/4` | rate 编码；125/500/1000/2000/4000/8000 对应 0/2/3/4/5/6，另以端点限制上限 |
| V1 sensor 写入 | `4/132/10` | flags、LOD、signed angle |
| V1 timer 写入 | `4/134/14` | 两个 16 位 timer 与 debounce；仅改变已确认主休眠，另一 timer 保持原值 |
| V2 sensor 写入 | `4/188/2` | 从完整原块复制后修改确认字段；RGB、未知 sensor flags 等保持原样 |
| V2 system 写入 | `4/144/4` | 从原块取得 4 至 19 字节；未修改的 BLE、wake、mode、RF 字段保持原样 |
| 按键读取 | `3/130/3` | 请求及响应 b4 是按键索引，响应 b5 至 b8 是大端映射值 |
| 按键写入 | `3/133/4`，禁用为 `3/129/4` | 保留至少一个主点击；新增主点击先于移除旧主点击 |
| 配置保存 | `10/129/1` | 保存 ACK 后仍独立查询全套状态 |
| 接收器灯光读取/写入 | 本地 `0/129/7`、`0/131/6` | 仅对已读回的类型 0 修改亮度，未知类型拒绝写入 |
| V2 鼠标灯光读取 | `5/131/1`，段 0/1 | 保存两段原始响应；本轮无灯光模式写入 |

源码位移、编码和范围均分别从 Orbital 控制器取得；Microsoft 模块未参与任何 Orbital 协议推断。

## 与来源行为的有意区别

源控制器存在读取按键时自动替换某些配置的逻辑，本模块的读取不执行修复。未知和宏类型按键原值完整保留，只有用户显式选定的安全基础映射可以改变。宏上传没有独立完整内容读回证明，宏写入不提供。

源鼠标灯光路径会重建含未知字段的记录，失败时部分 UI 路径回填请求值。本模块只提供原始灯光读取，不借此宣告写入成功。电池字节超出 0 至 100 时返回未知，避免源代码中的 100% 默认回填。

休眠修改不把 BLE timer 或 V1 另一个 timer 一并改成相同值。全部保留原始非目标字段；无法解释的字段没有暴露可写控制。

## 会话和失败恢复

`refresh()` 读取身份、电源、完整基础块、V2 系统块、全部六键及适用灯光块，并在读前后比对 profile。只在全部读取完成后发布独立拷贝。`apply(revision, patch)` 验证参数和目标身份，先重新读取完整状态与私有基线比较，再执行每个独立配置步骤。每步写入及适用保存之后，重新读取整套状态并验证确认字段及所有保留字节。

请求 ID、长度、组、分段、子命令和按键索引不符的响应不能满足等待器。读取的完整请求回显被拒绝。ACK 只结束报文交换，不代表配置成功。任何失败撤销 ready 状态，保留 uncertain 写入结果，没有自动重试或隐式回滚。

独占 transport 防止重入。2026-09-12 的收尾复查补充了超时发送仍未 settle 时的 draining 保护；关闭会话也不会提前释放该 transport。相关旧测试结果保留在 `orbital-01`，修正后的最终验证在 `orbital-02`。

## 尚未证明

无真实 descriptor、固件识别、实机回读、持久化重启或统一 UI 结果。来源没有事务 nonce，完全相同的历史响应、profile 的 ABA 变化及跨块原子性不能从静态源码彻底证明。当前输入未验证来源未实现的响应 checksum，严格 64 字节及 route 回显匹配仍需独立设备证据。合成结果不能证明实际广播、连接切换和射频响应行为。

## 验证入口

`research/tests/hid-orbital-dms.test.mjs` 使用独立状态模型 `research/tests/helpers/orbital-dms-memory.mjs`。手工请求向量位于 `research/tests/fixtures/orbital-dms-vectors.json`，明确标记非抓包。最终 `orbital-02/RESULT.json` 记录 35 项合成测试通过、两个显式 TypeScript 入口检查成功、命令、退出码、日志 SHA 及输入前后哈希。未运行全库测试、构建或浏览器。
