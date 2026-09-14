# SteelSeries GG 118: Aerox 3 独立实现与家族边界

## 范围与结论

本批 session 为 `wc_sess_41ba1e733fab41c6b3c693403234947c`。现有 Rival 3 功能不计入新增。本批新增独立 Aerox 3 codec、session、模拟传输和定向测试，未修改全局 registry/runtime/adapter-metadata、共享 UI/types、package/lockfile 或其他 OEM。

实现条件固定为 USB `1038:1836`、有线 Aerox 3、固件完整字符串 `1.0.22 +1922679c`、一个 `FFC0:0001` collection、无子 collection、report ID 0 的 64-byte input/output 和 514-byte feature 描述符。正常设置只使用 input/output；不发送 feature、固件升级、重置、bootloader 或真实 HID 操作。`1837` bootloader、其他 PID、无线连接及不同固件均不匹配。

模块尚未加入全局设备注册。`hardwareVerified` 保持 false。模拟器没有实机回包，不支持全型号或断电持久化结论。

## 证据位置与身份状态

下文 `RAW` 指 `.mouselab-local/pipelines/brand-round2-20260908/steelseries`。
`OUT` 指 `output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/steelseries`。

先读取的 processed 材料为：

| 路径 | 本批读取返回的 SHA-256 |
| --- | --- |
| `research/artifacts/steelseries-round2.json` | `f364ecb48c2c927387a817db4e8cecdc900f7bc01c7e0a652cae63cac897701f` |
| `research/artifacts/steelseries-aerox-component.json` | `e2f6233d26dde0aa4730b9e38cdc0925ce163afa8192ec2cb6db085e951ad360` |
| `RAW/decrypted-descriptors/aerox-3.scm` | `53f3e8484c824325bb401e56d8ef471ccacdf7421d86f265c2ca670e1e99d03a` |
| `RAW/decrypted-descriptors/rival-3.scm` | `1057127f3eeeb30e2215e11e45e346bae2e68103b0307df9422af8637b9c2ab4` |
| `RAW/decrypted-descriptors/rival-310.scm` | `1aa9bfa8235adc766bc94ce667f3f6c0fc1a15ecba5a97e296bf5e29fff67889` |
| `RAW/decrypted-descriptors/sensei-310.scm` | `991a396d93c520b3ad836bfd0330506e5f898203301ff44e647ba80f1faf21f7` |

以下完整原件 SHA 来自既有 processed 记录，本批没有重新计算。不能把它们写成本批独立身份核验通过：

| 原件 | 既有记录的 SHA-256 |
| --- | --- |
| `RAW/SteelSeriesGG118.0.0Setup.exe` | `a7c2865262a8f3237212d5edf2e4a7152127a82b56488805580ed6f759c97e53` |
| `RAW/unpacked/apps/engine/SteelSeriesEngine.exe` | `57edf7615097fe9ce0a6f9ec1f2e1325513c706be7fe8219df7d7d0b6dcfc2ff` |
| `RAW/unpacked/apps/engine/SSEdevice.dll` | `ceb51b5889be66519a5a225c08cef9781bb05fc1c5d6d2f6c8e4422c25037e1f` |
| `RAW/unpacked/apps/engine/HIDDLL.dll` | `edf32a6aafefc63575c454a04dfd256d5ac94e1fcef63e9e6ce7d0ba9a47da25` |
| `RAW/unpacked/apps/engine/firmware/272111670/firmware-aerox_3-v1.0.22.bin` | `e7497935a528db2e4df740e57fb74e760e8ccfe272965d145aaaf288f689a7b1` |
| `RAW/unpacked/apps/engine/firmware/272111652/firmware-rival-3-0x51.bin` | `1e99964eea4b933a1e6673b9e9f9f25e44106785244f8560ac605574b5052883` |

原件清单/完整 SHA 核对脚本的创建被平台拒绝，目标已关闭，未拆分、改名或换工具重做。随后独立执行的是上述两个固件文件内的正常命令语义静态读取。没有执行安装器、EXE、DLL 或固件。没有重新解密 descriptor，没有独立重读全部旧版本安装包或辅助 libratbag/rivalcfg 源码。

## 批次依赖

1. SS-A：确认 Aerox 链接地址映射、命令表、回复封装及保存路径。
2. SS-B：依赖 SS-A，实现完整 DPI 表、单档编辑、当前档位和回报率的读写及前后回读。
3. SS-C：依赖 SS-A 和 SS-B 的串行传输/快照处理，实现亮度与可局部失效的可选功能。
4. SS-D：依赖 SS-B/SS-C，测试共享命令路由、实际统一控件、异常及恢复。实际结果以 OUT 中各 run 的日志和 DELIVERY.json 为准。

## 地址映射修正

Aerox 保存固件使用 `VA = file_offset + 0x3800`。三个独立位置一致：

- reset vector `0x3c59` 的 Thumb 入口位于文件 `0x458`，其启动指令设置 SP 并初始化数据区。
- 固件字符串 literal `0x82d4` 位于文件 `0x4ad4`，内容为 `1.0.22 +1922679c`。
- dispatcher 的表地址 literal `0x82e8` 位于文件 `0x4ae8`，共 23 条 12-byte 记录。

`AEROX_DISPATCH_AND_SETTINGS.txt` 曾按 literal 直接作为文件地址读取，得到全零表。此中间结果保留为失败解释，不作为支持证据。`AEROX_RESOLVED_DISPATCH.txt` 第 1 至 26 行明确纠正地址映射，SHA 为 `5f42d0263412dd92ca4ae9b2e36444adbcdabb6084dc65e3e405bd5a585a402f`。

所有下表区间使用文件偏移；Thumb 函数指针清除低位后减 `0x3800` 才得到文件位置。

## Aerox 正常命令证据

| 功能 | Wire GET / SET | 表记录范围 | 实际函数及回复 |
| --- | --- | --- | --- |
| 固件 | `90` / 无 | `[0x4b18,0x4b24)` | GET `[0x2bdc,0x2bf8)`，字符串来自 `0x4ad4` |
| 完整 DPI 表 | `AD` / `2D` | `[0x4bb4,0x4bc0)` | GET `[0x2714,0x2744)`；SET `[0x2744,0x2788)`；count、零基 active、5 个 code |
| 独立档位 | `AC index` / 本批不用 `2C` | `[0x4ba8,0x4bb4)` | GET `[0x26b0,0x26e0)`；返回 enabled 和 code；index 为 0 至 4 |
| 独立当前档位 | `AE` / 本批用 `2D` | `[0x4bc0,0x4bcc)` | GET `[0x2788,0x279c)` 返回零基 active；原生 `2E` 只写 active，`2D` 另设置更新标志 |
| 回报率 | `AB` / `2B code` | `[0x4b9c,0x4ba8)` | GET `[0x25cc,0x25e0)`；SET `[0x25e0,0x25fc)`，code 1 至 4 |
| 亮度 | `A3` / `23 value` | `[0x4b60,0x4b6c)` | GET `[0x2888,0x289c)`；SET `[0x289c,0x28b8)`，value 0 至 100 |
| 保存设置 | 无 / `11` | `[0x4b24,0x4b30)` | handler `[0x2ab8,0x2ad6)` 调用保存 helper 三次，参数 0、1、2 |

`AEROX_FUNCTION_WINDOWS.txt`、`AEROX_HANDLER_REFERENCES.txt`、`AEROX_DISPATCH_AND_SETTINGS.txt` 和 `AEROX_RESOLVED_DISPATCH.txt` 包含对应机器指令、字节或 literal。

### 回复封装和独立 GET

文件 `[0x2ca8,0x2d74)` 的 dispatcher 将低 7 位命令用于选表，将高位用于选择 GET/SET 函数。GET 回复有完整命令字前缀，后接函数 payload；普通 output 路线通过 endpoint 4 返回 64 bytes。

因此完整表回复为 `AD count active c0 c1 c2 c3 c4` 后补零；回报率回复为 `AB code` 后补零。descriptor 对 polling GET 的片段未包含这个命令前缀，不能直接据此构造 decoder。

文件 `[0x1644,0x1700)` 附近也构造 `AD` 同步消息，但走 endpoint 3。同步声明没有单独证明 GET。独立 GET 的依据来自已定位的命令表和 endpoint 4 dispatcher。本批不监听 FF00 同步 collection。

HID descriptor 原件范围 `[0x4820,0x4845)`：

```text
06c0ff0901a10106c1ff150026ff00750809f09540810209f19540910209f2960202b102c0
```

### 保存语义

`11` handler 调用文件 `0x9b4` 的 helper，进而到 `[0x8b4,0x978)` 的配置写入函数。三个索引分别选择 `0xf000`、`0xf200`、`0xf400` 配置区。函数包含校验计算、擦除、逐字写入及比对；保存区域覆盖当前 DPI/回报率及亮度对应 RAM。

保存是设备正常配置保存，会触及当前多个配置区。本批没有执行该原生代码，也没有向真实设备发送保存指令。其零状态 ACK 不能证明保存成功，更不能证明断电重连后的持久性。模拟器有专门用例显示：忽略非易失保存但保留 RAM 状态时，实时回读仍可能一致。因此不发布 persistenceVerified 或实机完成声明。

## 实现策略

`steelseries-aerox-codec.ts` 只复用经两份 descriptor 一致确认的 DPI 数值映射和回报率列表。64-byte Aerox 帧、回复前缀及零基 active 均独立实现，未扩展既有 Rival 3 matcher。

DPI 范围为 200 至 8500，步长 100，协议使用 84 项非线性 code 表。UI 用 1-based 档位，编码时转换为 0-based。完整表支持 1 至 5 档；缩短表时必须保留当前档位。所有活动档必须是受审 code，停用槽可保留不透明原字节，禁止把未知 code 解释为某个 DPI。重新启用槽位需用户提供明确有效值。

每次稳定读取执行两遍：完整表 `AD`、五个 `AC`、独立 active `AE`、polling `AB`、brightness `A3`。完整表与独立读取必须一致，两遍快照也必须一致。

写入前捕获提交时快照并冻结编码结果。进入队列后重新读取；快照变化即拒绝旧提交。合法 no-op 不发 SET 或 SAVE。写入顺序为 SET、ACK、独立稳定 live read、SAVE、ACK、独立稳定 post-save read，全部一致才发布新状态。live mismatch 不发送 SAVE；post-save mismatch 不发布乐观成功。错误后需显式读取恢复。

已成帧且命令正确的 polling/brightness 非法领域值导致对应能力隐藏并显示 feature issue，其他独立读取仍保留。长度、命令、padding、身份、超时等传输错误结束会话，不能通过跳过错误继续写入。

设备通信等待保持 descriptor 的 10ms 间隔、500ms 初始化与 200ms 保存后等待；测试没有缩短这些等待或降低断言标准。

## 家族差异与未实现边界

| 家族 | 已查证差异 | 本批处理 |
| --- | --- | --- |
| Rival 3 `1038:1824`、0.81 | 32-byte 帧、1-based active、`1B/13/14` GET、`0B/04/09` SET/保存 | 保留原实现；29 项现有定向测试通过，不计新增 |
| Aerox 3 `1038:1836`、精确 1.0.22 build | 64-byte 帧、命令前缀、0-based active、`AD/AC/AE/AB/A3` GET、`2D/2B/23/11` 写入 | 新增独立模块；全局注册未改；无实机声明 |
| Rival 310 `1038:1720` | descriptor 固件 1.36.x；6 条按键映射；`90` 的固件回复结构与 Aerox 不同 | 仅 descriptor 研究，未实现、未扩展匹配 |
| Sensei 310 `1038:1722` | descriptor 包含 Rival 310，再覆盖为 8 条按键映射及不同 SROM | 保留继承与布局差异，未实现 |

Rival 3 原生 `08 00 make break` 和 `18 00` 的双字段路径已静态读取，见 `RIVAL3_DEBOUNCE_STATIC.txt`、`DEBOUNCE_GET_AND_AEROX_HEADER.txt`。仍缺完整时间单位、正常用户范围及保存恢复链路确认，未将双字段压缩成统一 UI 的单个毫秒 debounce 控件。

Aerox 按键映射表有 8 个 5-byte 项，部分其他灯效也存在 GET/SET handler；没有完成字段级回读、安全约束与保存交互审查，不发布对应可写能力。加速、减速和平滑在 descriptor 中使用 SSE 驱动命令，本批不把这些 host-side 声明当作 WebHID 能力。

## 测试与风险

`tests/hid-steelseries-aerox.test.mjs` 的 30 项测试在 RUN01 全部通过，原生退出码 0。覆盖格式、固件门控、非线性 DPI、隐藏槽保留、共享命令路由、独立前后回读、ACK 假成功、保存不等于持久化、提交可变参数、队列旧快照、局部异常、超时、取消、设备所有权和静态统一 UI 控件。

真实浏览器测试使用 `tests/fixtures/steelseries-aerox-ui.*`、本批独立模拟器和 actual HardwareControls，不使用全局注册，不访问 navigator.hid。浏览器每次使用 OUT 下的独立 profile/cache。RUN01 因测试服务器未启用 HTML 路由而失败，未执行设置点击；其日志还显示 Chrome 自动唤起 GoogleUpdater，可能产生宿主范围外日志写入，已明确保留此副作用，未声称其影响已完整审计。后续入口使用本进程 `--disable-updater-scheduler` 和 `--disable-crashpad-for-testing` 等参数，未修改共享服务配置或用户 Chrome 设置。

浏览器入口参数依据 Chromium 原生 `chrome/browser/chrome_browser_main.cc` 中对 `kDisableUpdaterScheduler` 的判断；HTML 修复依据 Vite `appType` 的 `mpa`/`custom` 定义。参考位置：

```text
https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/chrome_browser_main.cc
https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/common/chrome_switches.h
https://vite.dev/config/shared-options.html#apptype
```

最终浏览器运行、类型检查和交付状态以 OUT 中的 HANDOFF.md、DELIVERY.json 及不可覆盖的 run 日志为准。最终三个显式测试文件串行运行 59/59 通过，其中既有 Rival 3 为 29 项、新增 Aerox 为 30 项。TYPECHECK_RUN01 使用真实共享依赖，仅对两个新增生产入口和一个 UI fixture 入口进行语义诊断，结果为零诊断、退出码 0；没有替换共享类型或过滤这些入口的错误。此结果不代表依赖文件或整个项目通过。

真实 Chrome RUN03 和最终 RUN04 各通过 10 个相同交互场景，两个运行的原生退出码均为 0。场景包括无写入初始化、无效 DPI 锁定、编辑/增删档位、回报率、亮度、busy/stale 锁定、局部异常和重新读取恢复。测试使用实际统一组件与实际命令路由，传输端为本批模拟器；未测试正式全局设备发现路径。RUN01 的 HTML 路由失败和 RUN02 的 JSX 开发运行时预打包失败均保留，未更改协议断言或设备等待。

最终 fixture 增加了真实 HidDevice 类型要求的 productName 字段；该版本已重新通过 59 项串行回归与 RUN04 浏览器验证。未验证全项目构建，不归本批的已知错误没有修复或重跑。
