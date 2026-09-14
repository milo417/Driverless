# SteelSeries R02: 精确运行时接入与 Aerox 3 按键映射

## 范围与完成边界

本轮沿用 session `wc_sess_41ba1e733fab41c6b3c693403234947c`。唯一新增共享写权为 `lib/protocols/registry.ts` 的 Aerox matcher/factory 最小接入。注册表仅增加一条 import 和一个 driver 项，其他驱动项及顺序保留。没有目录页、数据库、adapter-metadata、公共 UI/types 或依赖变更。

生产范围继续限定于有线 `1038:1836`、固件完整字符串 `1.0.22 +1922679c`、单独 `FFC0:1` collection、report ID 0、输入/输出 64 字节和 feature 514 字节、无 children。型号名称不参与放宽匹配，bootloader、邻近 PID、无线设备和其他固件不接入。Rival 3 的 `1038:1824`、固件 `0.81`、32 字节读写路径仍使用原 factory。

R01 的 Aerox DPI、完整档位表、当前档位、回报率与亮度属于既有能力。本轮新增是正式 registry 路由和六个实体键的普通鼠标动作映射，不能重复计算旧设置。

## 按键来源链

原件路径：`.mouselab-local/pipelines/brand-round2-20260908/steelseries/unpacked/apps/engine/firmware/272111670/firmware-aerox_3-v1.0.22.bin`。完整 SHA `e7497935a528db2e4df740e57fb74e760e8ccfe272965d145aaaf288f689a7b1` 仅沿用 R01 记录，本轮没有重新验证完整原件 SHA。

R01 已建立该固件 `VA = file offset + 0x3800`。本轮直接静态读取实际相关字节，范围校验值与十六进制原文保存在 `r02/AEROX_BUTTON_SPANS.json`、`AEROX_BUTTON_CONSUMPTION_SPANS.json` 和 `AEROX_BUTTON_ROUTING_SPANS.json`。未执行厂商代码或固件。

| 来源范围，半开文件偏移 | 已确认内容 |
| --- | --- |
| `[0x4b90, 0x4b9c)` | `2A` 表项，GET 指针 `0x5e45`，SET 指针 `0x5e7d`，分别对应文件 `0x2644`、`0x267c` |
| `[0x2644, 0x267c)` | GET 复制 RAM `0x20000634` 的 30 字节，再复制 `0x20000652` 的 10 字节；payload 长度 40 |
| `[0x267c, 0x26b0)` | SET 从请求偏移 1 复制前 30 字节、从偏移 31 复制后 10 字节；没有动作语义范围检查 |
| `[0x3056, 0x30a6)` | 普通鼠标动作 1 至 8 生成相应按钮位；该分支不读取映射的四个附加参数字节 |
| `[0x3184, 0x32d0)` | 实体键循环以 5 字节步长读取前六条记录，滚轮使用另外两条记录 |
| `[0x4978, 0x49b8)` | 默认配置包含版本字节，以及实体键 1/2/3/4/5/CPI 与滚轮上/下记录 |
| `[0x2ab8, 0x2ad6)` | 普通 SAVE `11` 调用三个配置保存分区；不能据此宣称断电持久性验证完成 |

descriptor `decrypted-descriptors/aerox-3.scm` 的 143 至 177 行声明八条 5 字节记录，注释区分六个实体键和两个滚轮。以上原件分支为独立交叉证据，声明本身没有被当作可读写能力。

实际报文布局为 `AA + 40-byte records + zero padding` 与 `2A + 40-byte records + zero padding`，总长 64。GET 的首字节是命令回复标签；SET 收到的两字节语义 ACK 也不能替代独立 GET。

`AEROX_BUTTON_WINDOWS.txt` 中最初选取的 `0x3676` consumer 候选实际为另一段初始化逻辑，后续 `AEROX_BUTTON_CONSUMPTION.txt` 已明确修正。它不用于按键动作实现的证据。

## 实现与保护

新增 `lib/protocols/steelseries-aerox-buttons.ts`，只提供 `mouse:left/right/middle/back/forward` 五个普通鼠标动作。界面标签使用实体键 1 至 6，避免在缺少外壳位置证据时标错左右或侧键位置。动作 4/5 的显示名称为 Mouse button 4/5。

`AA` 始终完整保留 40 字节。修改一个实体键时，仅替换该记录的 function 字节。其余四个参数字节、另外五个实体键和两条滚轮记录逐字节保留。现有组合键、媒体、CPI 或其他未知动作以 `raw:xx` 保存到状态；公共 UI 显示当前动作未接入，允许显式替换为本轮支持的普通鼠标动作。没有开放键盘、宏、媒体、禁用、滚轮修改或任意字节写入。

最后一个实体左键不能被移除。判断仅覆盖六个实体键，滚轮映射成左键不计入保护条件。需要更换原左键时，先把另一个实体键设为左键，再修改原键。该限制同时进入能力选项和编码器，修改已发布 UI 对象不能绕过。

会话的所有配置读取现在同时读取按键表。写入序列为：提交时复制快照，完整双重预读，检查与展示版本一致，发送一次 `2A`，检查 ACK，完整双重独立回读，发送一次 SAVE `11`，保存后再次完整双重读取。按钮表的四十个字节均进入一致性比较。因此，外部修改隐藏滚轮参数既会阻止按键写入，也会阻止基于旧快照的 DPI 写入。

无变化请求不发送 SET/SAVE。ACK 对应的 SET 若被忽略，独立回读不匹配会阻止保存。保存后数据不匹配不会发布乐观成功。合法报文中的未知回报率或亮度仅移除对应能力，按钮设置继续可用；截断、错误标签、非零尾部或超时视为传输异常，不能用缓存补足。

正式注册 factory 使用原完整固件门控和确认机制。缺少 `confirmRead: true` 时不打开模拟设备；写入仍要求显式确认。普通 HardwareSession 使用既有公共处理流程，协议回读错误会使该 UI 关闭当前会话并保留旧状态，重新读取走原恢复流程。本轮没有修改这一公共行为。

## 验证与版本

接入前同一 registry 测试为 7 项中 2 项通过、5 项失败，原因是 Aerox 尚无注册项；接入后 7/7 通过。负例包含邻近 PID、bootloader、错误 usage、错误报告长度、空 report/item、伪数组 items 和不完整固件字符串。原 Rival 3 路由与 0.81 读取仍通过。

新增按键测试 21 项，原 Aerox 测试 30 项、注册路由 7 项共同 58/58 通过。最终五文件串行回归含原 Rival 3 的 29 项，共 87/87 通过，退出码 0，无跳过和取消。原 Aerox 的断言仅增加完整 AA 回读和按钮源数据，原断言及设备等待保持。

五个显式 R02 TypeScript 入口对实际共享依赖检查，最终零诊断、退出码 0。没有类型占位替换，没有运行全项目检查；其他 OEM 已知错误不归本轮修复。

`r02/UI_FREEZE.json` 于 2026-09-12T09:09:55.947Z 验证并固定 23 项相关输入。`final-tests.json/.log`、`typecheck-final.json` 与 `ui-server-smoke01-smoke.json` 保存命令、版本和结果。HTTP/module smoke 的工具 ledger 业务事件 `evt_151ef744a8f042a4807769f2fa5bf2af` 记录原生退出码 0。

## Ego 验收边界

新增隔离页面 `tests/fixtures/steelseries-r02-ui.html/.tsx` 挂载未修改的实际 HardwareSession，经过正式 registry 和公共命令路由。页面使用内存 Aerox，禁止本页面的物理 HID 枚举与服务器 API/外部 fetch。配套 `steelseries-r02-ui-server.mjs` 只启动 loopback HTTP/Vite 服务，不启动任何浏览器。

本路完成 HTML 200 与模块转换 smoke，随即关闭服务；这不计为浏览器交互通过。真实 UI 验收由主 agent 在既有 Ego Lite space 1 执行，结果见本轮交付目录中的后续验收记录。冻结期间本路不修改该 UI 依赖的生产代码、registry、helper 或 fixture。R01 的历史结果继续标为 Chrome 加模拟设备；R01 GoogleUpdater 异常原样保留，没有宿主恢复或审计声明。

## 尚未覆盖

没有实机 USB 记录、物理 HID、固件刷写、断电重连、全型号覆盖或目录状态同步。当前版本中其他 Aerox/PID/无线形式仍不自动复用。本轮新增完整按键保留链仍依赖精确固件条件，USB/固件字符串检查不能构成设备身份的密码学证明。

Rival 3 去抖独立研究见 `parallel-steelseries-r02-rival-debounce.md`，未启用相关写入。新停止记录 `r02/BLOCKED_ACTIONS.json` 与原 `../BLOCKED_ACTIONS.json` 同时有效。
