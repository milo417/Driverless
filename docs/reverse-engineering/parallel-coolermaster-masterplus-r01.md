# Cooler Master MasterPlus R01：MM710 未注册实验实现

## 交付边界

本轮新增独立 payload codec、事务控制和有状态模拟测试。当前新增注册 adapter 数为 0，实机验证型号数为 0。MasterPlus 原件、DLL/PDB 和汇编仅静态处理；未运行厂商代码，未访问 HID，未启动浏览器，未修改共享 registry、runtime、UI、types、依赖、配置或数据库。

交付目录记为 `OUT`：

`output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/coolermaster/`

实际独立 workflow 入口已成功。要求写入的 `SESSION_RECEIPT.json` 被安全检查明确拦截，该目标保持关闭，文件交付缺失；未尝试其他 writer、文件名、会话或委托替代。记录见 `OUT/BLOCKED_ACTIONS.json`，实际入口返回保留在工具记录中。本报告不承担替代收据的作用。

## 1. 来源和可复核范围

只读研究入口是 `docs/reverse-engineering/native-batch-hyperx-cm-steelseries-20260909.md` 和 `research/artifacts/native-batch-hyperx-cm-steelseries-20260909.json` 的 Cooler Master 部分。JSON 中提取清单位于 `newExtraction.coolerMaster`，MM710 协议研究位于根级 `mm710`。HyperX 与 SteelSeries 内容没有作为本轮实现成果。

原件目录为 `.mouselab-local/native-batch-20260909/hyperx-cm-steelseries/masterplus/app/`。

| 输入 | SHA-256 |
| --- | --- |
| 原始 `cooler-master-masterplus.zip` | `821bd692ba9446a1048c4b2f5a705c7280398da48b7faf7e72bca7d5f1767675` |
| `CMUOT.dll` | `64f02ab1950924c816c879a417ce2d280d128fcb0161736528e4867194f5956e` |
| `CMUOT.pdb` | `ae0219b5928ee9db372a94f15d4d86608c49ae82876df8a3293f20a2d26c11ed` |
| `MM710PerformanceWid.dll` | `71772f41c73a2e7bb551c01899e0cd0fbca10f7a8d8ecaa2008a86250ad5b61f` |
| `MM710PerformanceWid.pdb` | `362490b78f622854f15546e36aa526d5982de3859d227605f7c8167015ead25a` |
| `hidapi.dll` | `40fa7fb08dcb083c1344a7d73bc99b25a3282a4fcdc2616e490a0e59a51f7338` |

ZIP 中观察到安装器条目 `Installer_MasterPlus_v1.9.6.exe`，长度 366,524,536，CRC32 `35b62193`。此次补充检查读取 ZIP 中央目录；初始 SHA 核验同时涵盖已保存的提取安装器。它们均未执行。

两组 PE 的 RSDS GUID/age 与直接读取 PDB MSF 信息流得到的身份一致：CMUOT 为 `87638a52-d257-4490-8bf3-b817c31840ae` / 1，MM710PerformanceWid 为 `62c2480c-dabe-4920-9938-8b267794f7ff` / 3。

`OUT/SOURCE_CHECKS.json` 记录 16 份显式输入、16 个函数的 3,498 次指令比较、10 个字节锚点和直接反汇编范围。原始 PE 字节与已有字节列比较；没有字节列的 UI 汇编由原始 PE 重新反汇编再比较。`OUT/GATE_SOURCE_CHECKS.json` 补充 9 个入口/UI 范围、760 次指令比较、4 个回报率文本原字节及引用。每项均附来源、SHA、VA、范围或派生文件，不将这些数量计入本库支持设备数。

逐项确认 `json/MM710/component.json`、`json/MM712/component.json`、`json/MM712/Test.json` 存在。`app/Test.json` 不存在。MM710 component 含风扇、温度和功耗模板，MM712 两份 JSON 的 products 均为 null；这些文件不足以证明鼠标协议、固件或设备准入。

## 2. OEM 包到协议入口矩阵

以下清单覆盖本轮从 CMUOT PE 导出表观察到的鼠标命名入口。它不是整套 MasterPlus 所有硬件的完整审计，也不证明名称相似的入口共享协议。机器可读版本见 `OUT/SOURCE_MATRIX.json`。

| 导出入口 / 型号线索 | 原生 VA | 协议、连接与固件状态 | 本轮实现 |
| --- | --- | --- | --- |
| mm710 | `0x10341010` | MM710 性能块已静态核实；原生 USB 选择器为 2516:007B、interface 1；descriptor/固件门槛未建立 | 未注册实验 codec 和事务模块 |
| mm310 | `0x10338dc0` | 仅导出目录线索；协议、连接、固件均未准入 | 无 |
| mm310sf6 | `0x10330b40` | 同上，不推断与 mm310 相同 | 无 |
| mm311 | `0x103765f0` | 仅导出目录线索 | 无 |
| mm711 | `0x10346d30` | 仅导出目录线索，不继承 MM710 准入 | 无 |
| mm712 | `0x103573d0` | 导出目录和通用 JSON 布局；协议未建立 | 无 |
| mm712wired | `0x1034ee30` | wired 仅为入口名，未据此验证连接方式 | 无 |
| mm720 | `0x1035e850` | 仅导出目录线索 | 无 |
| mm730 | `0x10366880` | 仅导出目录线索 | 无 |
| mm731 | `0x1036ee90` | 仅导出目录线索 | 无 |
| mm830 | `0x1037ddb0` | 仅导出目录线索 | 无 |
| mm831 | `0x10385970` | 仅导出目录线索 | 无 |

## 3. MM710 payload 合约

本模块处理 64 字节应用层 payload。原生 Windows 缓冲长 65，首字节为 0，payload 从下一字节开始；观察到的 hidapi 接收路径会处理前导零。这些行为不能替代实际 HID descriptor，也不足以证明 WebHID report ID、collection ownership、usage page 或完整报告尺寸。

模块不提供真实 HID 传输，不自动把任意 65 字节输入裁成 64 字节。GET 必须是长度恰好 64 且前两字节匹配的独立回复。ACK 只检查传输关联；其内容不发布为设备状态。未观察到这些正常配置构造路径添加应用层校验和，因此不猜测 CRC 或修改未知尾部。

下表下标均从去除原生前缀后的 payload 第 0 字节开始。

| 功能 | GET / SET | 字段 | 本轮行为 |
| --- | --- | --- | --- |
| 前导命令 | `41 80` | 其余为零 | 保留原生调用线索，设备模式含义仍待验证 |
| 配置选择 | `52 00` / `51 00` | `[4]`，0..4 | 写前校验配置身份；切换后独立读取目标配置各块 |
| 七档排列 | `52 9b` / `51 9b` | `[4..10]`，packed slot 到原 UI 档位 ID 的排列 | 校验 0..6 的完整排列，保留禁用档 |
| 性能块 | `52 40` / `51 40` | 见下文 | 局部修改，不覆盖主机配置或其他性能字段 |
| 回报率 | `52 f0` / `51 f0` | `[4]`，125/250/500/1000 Hz 对应 8/4/2/1 | 保留该块其他字节 |
| 按键响应 | `52 10` / `51 10` | `[16]`，UI raw code 1..8 | 使用原始代码，不声称毫秒换算；保留 `[12]` 和其余字节 |

性能块布局：`[4]` 为当前 packed 档，`[5]` 为启用档数量，`[6..12]` 为 Y 轴代码，`[13..19]` 为 X 轴代码，`[20..26]` 为轴倍率。`[27]` 的有符号角度、`[28]` 的 flags、`[29]` 与 `[30]` 的阈值以及其余尾部全部保留。

原生 `setPerformance` 会把两个零阈值替换为 10 与 16，并调用主机指针速度和双击速度设置。本模块不复制这些副作用。DPI 编辑不会改变它们，即使原始阈值为 0。

### 档位和轴值

设倍率字节为 s，原生解码使用 `t = (s + 0x11) & 0xff`，X 的倍率为 `t & 0x0f`，Y 的倍率为 `t >>> 4`；轴值为 `(code + 1) * 100 * multiplier`，按原生 16 位结果解读。读入的未知倍率原字节保留，编辑或启用未识别档位时拒绝操作。

写入仅接受准确 UI 格点：200..16000 以 100 为步长，16200..32000 以 200 为步长。前一段代码为 `D / 100 - 1`，后一段为 `D / 200 - 1` 并设置对应轴的倍率位，X 位为 `0x01`，Y 位为 `0x10`。非法值不做四舍五入。等值编辑保留当前可读编码，即使同一 DPI 存在另一种编码。

启用集合未变时，原排列保持不动。启用集合发生变化时，按原 UI ID 将启用档和禁用档分别排列，再成对更新 order/performance；所有七档的原 X/Y/倍率记录均按身份移动。当前档必须仍然启用。order 首字节为 `0xff` 的原生兼容分支可诊断读取，DPI 写入关闭，避免未经证实的格式迁移。

主要原生函数证据：setPerformance `0x101f3480`、getPerformance `0x101f3860`、setDpiLevel `0x101f4030`、changeProfileId `0x10341860`、getCurrProfileId `0x10341d30`。活跃档原生 setter 先读取完整性能块，再复制修改头和当前档，提供保留式更新的直接依据。

### UI 范围证据

MM710PerformanceWid 的 X 范围检查为 `0x1000704e..0x1000706e`，Y 为 `0x100072b6..0x100072ca`，原始 push 值为 200 和 32000。X/Y 变化处理函数 `0x1000a900`、`0x1000aa50` 核实了 16000 分段和 100/200 格点。按键 raw 范围在 `0x10009488..0x100094ac` 为 1..8。回报率文本原字节及 setupUi 引用保存在 `gate-label-*.asm`，对应的连接 ID 8/4/2/1 在 `verified-10005650.asm` 中。

## 4. 事务与确认语义

每次完整读取由两轮相同的快照组成。每轮都在 profile GET 之间读取 performance、order、polling、buttons，校验配置身份和全部字节。写入前再次执行完整读取，与内部保存的快照逐字节比较，过期快照不产生 SET。

每个 SET 前再检查配置身份。SET 后忽略 ACK 中的请求值，重新执行独立 GET 并比较完整原始状态。order/performance 双写在两步之间也执行完整读取；第一步失败不发送第二步，第二步失败不回滚或重试，报告写入不确定并清空缓存、关闭连接。

选择配置后必须读取目标配置各块；目标 DPI 布局不可解释时不发布成功状态。这项保守限制能阻止全零 GET 请求回填被误认作配置 0 的成功回读。读取到畸形 DPI 布局时仍保留原始块，独立 polling/button 操作可在全部字节稳定的条件下继续。

单个会话只允许一个进行中的操作。超时、关闭、断开或不匹配回复会取消/隔离迟到结果；关闭后的请求不再发送，迟到回调不能复活缓存。调用者修改返回快照或已传入的编辑对象不会改变内部已规划的事务。

这些比较没有增加原协议不存在的原子 CAS 或事务 ID。外部客户端的 ABA 修改、最后一次检查与 SET 之间的竞态，以及两个 SET 之间的短暂中间状态仍然存在。未来接入真实设备必须独占连接，并验证哪些未知字段可能变化。完整字节比较可能保守拒绝含易变字段的固件，不应通过随意忽略字节解决。

## 5. 准入与未实现功能

原生扫描函数的 VID/PID/interface 选择已对实际字节复核，但没有真实 descriptor 或可执行的固件准入条件。构造函数写入对象内部 `0x0100` 的常量不能当作读取到的固件版本。

构造函数 `0x101f1e00` 还发出 `42 00`、`42 10` 和 `43 00` 的初始化序列。当前只核实原件字节，尚未证明这些模式的必要性、生命周期或退出配对；实验模块未实现这些初始化。`saveConfig` 的 `41 01`、`50 55`、`41 00` 路径没有接入，未验证断电持久化。

MM710 按键映射、宏、表面学习、角度/LOD 编辑不在本轮功能范围。已知字段仍原样保留。MM711/MM712/MM720 等不继承此实现。未来真实 HID 传输、设备准入和统一 UI 都需要独立证据与主 agent 集成。

## 6. 定向验证与失败保留

实际测试命令：

```sh
node --experimental-strip-types research/tests/hid-coolermaster-mm710.test.mjs
```

这条命令直接运行单个 node:test 脚本，未启用测试 worker，未执行全库测试入口。最终结果为 86 项通过，0 失败、0 跳过、0 取消。组合循环额外覆盖全部 5,040 个排列、127 个非空启用集合和 478 个轴格点案例；这些循环计数不重复充当独立 TAP 测试数量。

类型检查仅以新增的两个 TS 文件为入口：

```sh
node node_modules/typescript/bin/tsc --noEmit --strict --target ES2022 --module NodeNext --moduleResolution NodeNext --allowImportingTsExtensions --skipLibCheck --types node --incremental false research/protocols/coolermaster-mm710-codec.ts research/protocols/coolermaster-mm710-session.ts
```

退出码为 0，输出无诊断。没有声称全仓类型检查通过。

| 记录 | 实际结果 |
| --- | --- |
| `SOURCE_CHECK_EXECUTION.json` | exit 1；首轮脚本把无字节列 UI 助记符当作 hex，失败日志保留 |
| `SOURCE_CHECK_EXECUTION_02.json` | exit 0；修正解析后原件核验通过 |
| `TEST_EXECUTION_01.json` | exit 0；79/79，早期源码版本 |
| `tests-02.json` | exit 1；79/82，三个新增回归用例真实复现失败 |
| `tests-03.json` | exit 0；86/86，最终源码 SHA 与执行输入一致 |
| `types-01.json` | exit 0；两个明确 TS 入口 |
| `GATE_CHECK_EXECUTION_01.json` | exit 0；入口/UI 字节检查通过；调用清单误把带 __stdcall 注释的 PUSH 计为 call |
| `GATE_CHECK_EXECUTION_02.json` | exit 0；修正调用助记符过滤，原字节检查仍通过 |

三项回归修复分别是：等值 DPI 不应规范化已有编码；忽略配置 0 SET 后的 GET 请求回填不能确认成功；立即关闭必须阻止尚未调用的传输发送。测试还覆盖忽略 SET、短包、错前缀、配置竞态、部分双写、独立回读不符、迟到 SET、关闭失败及微任务边界。

模拟设备与生产 codec 相互独立，使用手工配置的五个 profile bank 和合成保留字段。所有通过结果仅证明指定源码在模拟器中的行为，未执行厂商函数，也没有实机或统一 UI 验收。

## 7. 后续独立工作

具体下一批见 `OUT/NEXT_BATCH.md`。优先可以从同一已保存 CMUOT 的 MM710 key mapping 成对函数继续纯静态 codec 工作，同时维持未注册状态。真实设备接入前仍须补齐 descriptor、固件身份、初始化/退出与持久化证据。主 agent 集成请求见 `OUT/INTEGRATION_REQUESTS.md`；本轮不请求注册或解除历史停止目标。
