# SteelSeries R03: Aerox 3 原生反应式灯效字段组

## 精确范围

Session `wc_sess_41ba1e733fab41c6b3c693403234947c`，沿用 GG 118 保存的 Aerox 3 原件。运行时仍仅接受 wired `1038:1836`、固件完整字符串 `1.0.22 +1922679c`，单个 FFC0:1 collection、无 children，report 0 的 input/output 各 64 bytes、feature 514 bytes。R03 不修改 registry 或其他共享文件。

交付目录为 `output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/steelseries/r03/`。以下证据文件名均相对此目录。R01/R02 的来源身份缺口、原件全量 SHA 未重验、无实机验证等限制继续适用。

## 实际实现与颜色命名边界

新增设置组 `steelseries-aerox3-reactive` 包含 `enabled`、`randomColor`、`component1`、`component2`、`component3`。前两项严格接受整数 0/1，后三项严格接受整数 0 至 255。必须一次提交完整五字段。读取采用 A6，写入采用 26，正常保存采用 11。

原件能证明三个原生颜色分量的 byte 顺序和实际消费，尚未证明对应的 RGB 名称。控件使用“原生颜色分量 1/2/3”，明确解释 RGB 对应未确认，不添加 RGB color picker，也不把它描述为已完成命名 RGB 支持。`common_lighting` 与 `libsteel_lighting_engine` 的解码脚本创建被平台拦截，目标在 `BLOCKED_ACTIONS.json` / SS-R03-BLOCK-01 中关闭，没有执行、替代或委托重做。此设置组仅依赖已接受的固件读写、消费与保存证据。

## 原件与可复核范围

固件输入：`.mouselab-local/pipelines/brand-round2-20260908/steelseries/unpacked/apps/engine/firmware/272111670/firmware-aerox_3-v1.0.22.bin`。

`research/artifacts/steelseries-aerox-component.json` 历史记录的完整 SHA 为 `e7497935a528db2e4df740e57fb74e760e8ccfe272965d145aaaf288f689a7b1`。本轮没有重算完整原件 SHA，以下新 SHA 均仅针对明确的字节范围，详见 `LIGHTING_CONSUMERS_SPANS.json`、`LIGHTING_STATE_SPANS.json`。

既有 Aerox descriptor 为 `.mouselab-local/pipelines/brand-round2-20260908/steelseries/decrypted-descriptors/aerox-3.scm`，历史 SHA `53f3e8484c824325bb401e56d8ef471ccacdf7421d86f265c2ca670e1e99d03a`。第 335 至 352 行声明 26 的两个开关和颜色结构；第 316 至 333 行声明默认灯效 API。这些声明只用于导航和命名，读写与生效条件以固件独立路径为依据。

固件 VA = 文件偏移 + `0x3800`，沿用 R01 的三个地址锚点。反汇编记录明确区分数据、literal pool 与可识别函数，宽窗口内跳过数据不构成整段均为指令的声明。

| 文件范围 | 用途 | 本轮证据 |
| --- | --- | --- |
| `[0x28b8,0x2934)` | A6 GET、26 SET、首开关范围检查、随机颜色归一化和分量存储 | LIGHTING_CONSUMERS.txt / SPANS |
| `[0x2934,0x2950)` | 27 只读取第一个参数，写默认模式标志 | LIGHTING_CONSUMERS.txt / SPANS |
| `[0xd94,0xf98)` | 按键触发、事件颜色复制、叠加、亮度缩放及默认基础灯效选择 | LIGHTING_STATE.txt，287 至 528 行 |
| `[0xc90,0xd7e)` | 配置加载后初始化三个基础灯效区域 | LIGHTING_STATE.txt，162 至 275 行 |
| `[0x8b4,0xb38)` | 正常配置区保存、CRC、恢复及初始化调用 | LIGHTING_CONSUMERS.txt / SPANS |
| `[0x2ab8,0x2ad6)` | 11 保存三个正常配置区域，ACK 不返回持久化验证结果 | LIGHTING_CONSUMERS.txt / SPANS |
| `[0x496c,0x4978)` | 默认亮度、默认模式、自定义开关、增量及颜色字节 | LIGHTING_STATE.txt，579 至 580 行 |

D2 的 `AEROX_REACTIVE_PAIR_SPANS.json` 保留命令表 `[0x4b6c,0x4b84)`：26 GET/SET 指针分别指向文件 0x28b8/0x28f0；27 GET 指向 0x2588 不支持 stub。R03 不发送 A7。

## 五字段与默认模式的关系

| GET/SET 字段顺序 | RAM 地址 | 证据支持的语义 |
| --- | --- | --- |
| 0 | 0x20000629 | 自定义反应式开关 |
| 1 | 0x2000062e | 随机颜色开关 |
| 2 | 0x2000062b | 原生颜色分量 1 |
| 3 | 0x2000062c | 原生颜色分量 2 |
| 4 | 0x2000062d | 原生颜色分量 3 |

默认基础灯效标志位于 0x20000628，不在这五字段中。未接入的动画进度增量位于 0x2000062a，也不在该组中。

消费函数 0xd94 的暂时抑制分支先检查 0x20000694，存在抑制时本次更新提前返回。R03 不更改此状态，也不把其计数推定为已验证的毫秒。

正常分支在 0xdba 至 0xdd4 比较按键掩码，在掩码变化、非零且自定义开关非零时创建颜色事件。0xdde 至 0xe08 的随机分支从固定调色板选择颜色；0xe1e 至 0xe28 的固定分支从 0x2000062b 复制连续三个分量。这里没有读取默认模式标志。颜色被复制进事件，因此修改固定分量影响后续触发，已经排队的事件保留此前颜色。

0xe36 至 0xe44 再次检查自定义开关；关闭时清除反应事件，随后继续基础输出。启用时遍历事件、对三区域颜色缓冲进行插值叠加。0xeec 至 0xf2a 将叠加后分量乘以独立亮度 / 100，发送到 PWM 输出。

直到 0xf2e 至 0xf40，程序才读取默认标志选择后续基础动画计算或清空基础颜色。反应式事件和混合先于该选择，因此无需切换默认标志即可配置反应式叠加。默认标志为 1 与自定义开关为 1 也同时出现在 `[0x496c,0x4978)` 默认字节中。运行时绝不发送 27，也不调用灯光 reset 来制造可见效果。

亮度为零时配置仍可读写，物理输出会受亮度缩放约束。配置读回成功不证明肉眼看到颜色、实际通道次序或特定亮度下的视觉效果。

## 保存与恢复

11 的 handler 在 0x2ab8 连续调用区域 0、1、2 的正常配置保存，地址计算为 `(region + 0x78) << 9`。区域 0 对 RAM 0x20000500 起始的 0x12f 字节计算 CRC，并保存含校验的配置块。亮度、默认模式、反应开关、增量、颜色和随机开关均在这个范围内。

0x9e8 的恢复流程从 0xf000 读回 0x133 字节至 RAM 0x20000500，检查版本字节 5 与 CRC，随后调用 0xc90 初始化灯效。CRC 不一致的默认恢复分支只作为静态证据，Driverless 没有调用该分支或发送重置请求。

26 仅写五个已知字段，不重建基础动画、默认模式或增量。正常 SAVE 会涉及其他配置区，未解析字段缺乏与外部程序并发修改的原子保证。使用设备时应避免其他控制程序并发写入。ACK 和 RAM GET 不足以证明非易失介质已持久化；无实机断电、重连或光学验证。

## 回读、过期草稿与局部失败

每个完整配置快照增加一次独立 A6。稳定读取由两个完整快照组成。任一设置提交均比较提交时快照与新的稳定快照，并保留反应式五字节；SET 后和 SAVE 后分别重新读取两个完整快照。没有变化的完整请求不写入或保存。

五字段同时提交，关闭开关或开启随机模式都保留固定分量。无效输入、缺少确认、遗漏字段或多余字段在 I/O 前拒绝。合法报文但反应式开关数值超出 0/1 时，仅隐藏本组并报告 lighting issue，仍保留原始五字节供其他设置的保留检查；显式重新读取有效值后恢复本组。

短包、错误命令、非零 padding 或超时终止不再可信的传输，不拿历史缓存补充新值。实际统一 HardwareSession 对失败显示旧读回状态并锁定写入，用户需重新读取。独立 session 的可恢复快照冲突和统一 UI 的连接清理策略分别验证。

## 验证证据

新增 `tests/hid-steelseries-reactive.test.mjs` 初次 28/28 通过，日志 `reactive-run01.json/.log`，真实测试 job `f5ea702f-d655-4941-871d-3138ff60b5e8` 退出 0，输入 SHA 运行前后匹配。最终回归、类型与 Ego 结果由本轮 HANDOFF/DELIVERY 列出，避免将准备中的验收提前标成通过。

既有 Aerox 测试仅补入新增快照字段、A6 命令断言以及局部失败时新组仍存在的断言；原有校验未削弱，设备等待未改变。R01/R02 功能不计新增。所有浏览器交互由主 agent 协调，测试传输为 synthetic。
