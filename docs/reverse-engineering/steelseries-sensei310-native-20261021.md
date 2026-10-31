# Sensei 310 原厂固件独立核验，2026-10-21

普通有线 Sensei 310 `1038:1722` 的原厂固件独立确认了标准配置报告和六类 GET；现在提供只读运行时候选，仅发送这些普通 GET。它与 Rival 310 的命令表相近，内存布局和保存记录长度存在具体差异，协议结论来自 Sensei 自身原件。注册、元数据和研究 harness 的整合另由协调代理处理。

机器记录：[steelseries-sensei310-native-20261021.json](../../research/artifacts/steelseries-sensei310-native-20261021.json)。原件来自已保留的 SteelSeries GG 118 包，文件 `firmware/272111394/firmware-sensei-310-1.24-B136.bin`，24,576 字节，SHA-256 `78a8b9a844b05a8ac3cffbe234679104905a01651864bc50ed46d9a411c7d91d`。相邻 `version.json` 声明 `1.36.0.0`；原厂 `sensei-310.scm` 明确正常 PID `1722`、引导 PID `1723`，并继承 `rival-310` 后把按钮记录数改为八个。原始包获取记录见 [官方原生包核查](native-batch-hyperx-cm-steelseries-20260909.md)。

## 独立报告与分派

固件映射基址为 `08002000`，向量表的复位入口为 `080069d9`，文件 `49d8` 是实际初始化代码。设备描述符位于文件 `4e78`；接口 0 的报告描述符在 `4f94`，完整 37 字节定义根 `ffc0/0001`，无编号 Input/Output 各 64 字节、Feature 262 字节。配置描述符在 `4e20`，长 84 字节，接口 0 的输入端点是 `81`。Feature 长度不是其他 SteelSeries 设备的 514 或 642 字节。复位代码将 ROM `08006e1c` 开始的初始化数据复制至 RAM `2000012c..2cc`；配置、设备和厂商报告描述符分别由实际 USB 路径引用 RAM `20000130`、`20000188`、`200002a4`。报告请求入口 `08003cb8` 读取表 `08006b5c`，以接口号索引并按 37 字节界限返回报告描述符，确认这些字节并非闲置扫描结果。

原生 `080044cc` 分派器取请求第一个字节，将高位作为读操作标记、低七位作为命令键。SET 表 `08006b80` 有 20 条，GET 表 `08006c70` 有 16 条，每条 12 字节。`080043f8` 的普通输入路径先清零 64 字节缓冲，再让 getter 写入数据，随后发送完整 64 字节；没有命令回显。控制传输的另一分支不作为普通输入回复解释。

| GET | 原生入口 | 普通 64 字节回复的已确认前缀 |
| --- | --- | --- |
| `90 00` | `08002c48` | `24 01`，版本主数 1、次数 36；设备回复不含文件名的构建号 |
| `92 00` | `08003522` | `01, active+1, slot1, 00, slot2, 00, RGB1×3, RGB2×3` |
| `d3 00 stage` | `08002b70` | 指定档 1 或 2 的一个存储代码 |
| `d4 00` | `08002b4c` | 一个回报率选择代码 |
| `d6 00` | `08002b38` | 一基活动档 |
| `fd 00` | `08002b00` | 一个模式字节 |

`92` 的首字节固定为 1，不能按原厂结构体字段名把它当成当前回报率；两组 RGB 随灯光动画变化，不能直接作为稳定设置快照比较。这些 GET 本身只建立存储代码；后续已由原厂主机模型和 CPI binding 的可达链补齐标称单位，见下文，不以默认值推测。

## 实际差异与边界

Sensei 的活动档、两档存储代码、回报率位于 `20000844..847`；Rival 310 对应位置是 `2000083a..83d`。Sensei 保存入口 `08003660` 在模式 1 下处理 256 字节记录，Rival 310 对应记录为 244 字节。活动档 SET 还包含模式相关保存分支。因此，命令相近不构成通用写入兼容证明。

本次核验重新检查完整原件哈希、向量、设备/报告描述符、版本常量和六个 getter 的表绑定，并保存 15 段带地址、文件偏移、原始字节及 SHA-256 的反汇编范围。复现脚本位于 `.mouselab-local/strengthen-goal-20261021/sensei310-native/verify_native.py`，配套 `verify.log` 和反汇编文本已保留。没有执行原厂代码、真实 HID 通信或浏览器设备访问，没有进行写入、刷写或注册。无事务编号的重复 GET 也不能证明物理回复新鲜度或断电持久化。


## 只读会话实现

新增 `lib/protocols/steelseries-sensei310-codec.ts` 和 `steelseries-sensei310-session.ts`。匹配入口为 `matchSteelSeriesSensei310Adapter`，工厂为 `createSteelSeriesSensei310Session`，adapter ID 为 `steelseries-sensei310`。只接受 PID `1722`、单独 `ffc0/1` 无子集合、无编号 Input/Output 64 字节及 Feature 262 字节；拒绝 `1723` 引导器、Rival 310 `1720` 和其他相邻型号。名称字符串不作为资格条件。

设备固件 getter 只返回两个版本字节 `24 01`，因此运行时只显示并检查 **1.36**。`version.json` 的 **1.36.0.0** 单独作为包元数据保存，不能称为设备完整读回或固件镜像认证；相同两字节版本的其他构建无法由此 GET 区分。

每次完整观察执行 `90 → 92 → d3(stage1) → d3(stage2) → d6 → d4 → fd → 90`，两次观察一致后才发布。D3 的档位在请求第 2 字节（零基偏移 2），不是请求的 selector 字节；这是本固件分派 `request+1` 和 slot handler 读取 `arg[1]` 的结果。摘要中的两档存储字节分别与独立 D3 对照，活动档与独立 D6 对照；两轮还检查 mode、polling selector 和版本。RGB 动态字节完整保留在原始帧中，但不拿它们判断存储配置是否稳定。

会话只允许一个待回复 GET。异常或重复输入、错误报告 ID/长度/填充、描述符或设备身份变化、未核验版本、超时、取消和选中设备拔出都会终止；超时后的晚到回复不用于重试。合法但不一致的设置观察不会发布，并清空前次原始快照；设置稳定后可再次明确读取。打开所有权、迟到 open 清理、队列串行和发布中的取消也有独立测试。

标准状态仍为 `writeMode: read-only`、`hardwareVerified: false`，提供固件 1.36、观察到的一基活动档，以及下文限定域内的**标称 DPI/回报率只读遥测**。**不提供 DPI、活动档、回报率、按钮或宏编辑能力对象**。`getRawSnapshot()` 返回最近一次已通过核对的原始快照副本，不产生新 I/O，也不独立建立 DPI 单位或编辑支持。所有必需 public writer 都无条件拒绝，其他 setter 不存在。GET A0、任意内存访问、序列号查询、SET、SAVE、复位与刷写均不在封闭 codec API 中。

## 本族验证结果

本轮使用 bundled Python/capstone 重新执行 Sensei 原厂验证脚本，校验原件 SHA、向量、实际描述符搬移和查表、版本常量、六 GET 绑定及全部 15 段 native 字节。之后直接检查本族反汇编中的 RAM 偏移和响应路径，才复用 Rival 的会话生命周期结构；没有按型号名称或统一地址位移推导 Sensei 协议。脚本现将纯 native 证据写至本地 `sensei310-native/native-evidence.json`，避免重跑时覆盖公开 artifact 新增的运行时结论；原脚本及原公开文档/记录已留 baseline。

独立 helper 不导入生产 codec，按 Sensei 原件合同构造零回显回复、D3 请求位置、offset DataView 和会变化的 RGB。定向 codec/session 检查现为本族 **36/36 通过、零跳过**（Rival/Sensei 合计 **72/72**），覆盖身份和报告门槛、原始版本边界、字节保存、未知原始值、禁写、两轮变化、独立读回矛盾、错误与重复回复、超时晚包、打开所有权、取消、拔出及发布终止。Scoped ESLint 无错误/警告，全项目 TypeScript 检查通过。

这些验证是静态原厂分析和合成 transport 测试，不是实机、浏览器或断电持久化验证。无事务编号的回复仍无法认证物理新鲜度；两轮一致不会改变这一限制。

```text
node --test tests/hid-steelseries-sensei310*.test.mjs
node_modules/.bin/eslint lib/protocols/steelseries-sensei310-{codec,session}.ts tests/hid-steelseries-sensei310*.test.mjs tests/helpers/steelseries-sensei310-device.mjs
node_modules/.bin/tsc --noEmit --incremental false
```


## 原厂标称单位只读遥测

后续[310 单位证明](steelseries-310-units-20261021.md)及[机器记录](../../research/artifacts/steelseries-310-units-20261021.json)从原厂 GG118 的 ASAR 字节中分别追到 Rival/Sensei 模型入口、共享 base model 和实际 CPI widget：scale100、raw min/max0/119、offset100 与 `(raw+1)*100` 算术完整闭环。两种原件自己的 sensor0f、SysTick /1000、countdown/reload 链分别验证。此次再次执行只读 verifier，**57 个检查、20 段 native 字节、7 个主机模块锚点**通过；未导入或执行原厂 JS。

转换严格限定 raw0..119 为标称100..12000 DPI（步长100），polling selector1/2/3/4为标称1000/500/250/125Hz。它们是原厂预期配置标签，**不是实测位移精度或物理USB收包频率**。设备返回1.36仍不能认证完整构建、镜像hash或实际SROM。

活动档已知时发布 `telemetry.dpiX/dpiY`；只有两档都已知才发布完整 `dpiStages`。若另一个档未知，当前已知档的 DPI 仍保留。raw120..255不外推；polling0/5..255不沿用原厂UI的1000Hz默认分支。未知项保留全部 raw snapshot 并带限制说明，不影响另一个已知遥测维度。mode仍是原始字节。所有 `dpi`、`dpiStageControls`、`dpiTable`、`pollingRate`、`activeDpiStage` 编辑能力对象均缺省；setter继续拒绝且不发包。

新增测试覆盖全部120个整数CPI转换、0/119边界、120..255未知域、四种polling及0/5/255未知选择、两种活动档和部分未知组合。独立摘要/D3/D6核对和双轮守卫未改变；已知存在的 `aa55f0` 通知仍是本会话中的终止性意外输入，有实际合成 transport 回归保证未放宽白名单。原件 verifier 继续写本地纯 native 记录，不覆盖当前公开文档/运行时 artifact。
