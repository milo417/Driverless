# 三组待实现功能补齐与全量验证（2026-10-11）

已通过直接 REA 源码分析补齐 MCHOSE 存储 Y DPI、Pulsar vMouse 灯光、Valkyrie 分档颜色与独立轴。现有三份测试共 201 项通过，其中包括此前失败的全部 41 项；没有删改原有断言。全量验证已通过：6,282 项应用测试和 35 项 Python 测试全部通过，应用测试 0 失败、0 跳过。

## 全量验证结果

`npm run verify` 退出码为 0，用时 810.671 秒。验证在 2026-10-11 美国中部时间完成（2026-10-12 UTC）。

| 检查 | 结果 |
| --- | --- |
| TypeScript | 通过 |
| VPS 客户端构建、SSR 测试构建 | 通过 |
| 应用测试 | 6,282/6,282；0 失败、0 取消、0 跳过、0 TODO |
| 真实 PostgreSQL 集成 | 通过；使用隔离的本地 PostgreSQL 17.11，覆盖迁移、报告并发、原子审核与目录回滚 |
| Python 离线测试 | 29 + 6 = 35 项全部通过 |
| Research snapshot、Driver coverage snapshot | 通过 |
| Cloudflare 生产构建 | 通过 |
| 全仓库 lint | 0 错误、18 条现有警告 |
| 协议研究摘要、`git diff --check` | 通过 |

全量运行前后的 824 个源码、测试和配置输入哈希一致。临时 PostgreSQL 已正常关闭，临时 socket 目录已移除。首次数据库准备曾因 macOS Unix socket 路径过长而失败，尚未运行应用测试；改用短的私有临时目录后完成上述验证。构建保留现有大 chunk 和依赖动态导入警告。

可复核的结果、代码/测试哈希、原始来源范围及本地日志摘要见 [机器可读证据索引](../../research/artifacts/pending-features-completion-20261011.json)。完整验证日志保留在本地 `.mouselab-local/pending-features-20261011/full-run/logs/verify-full.log`。

三份原有测试的分项结果如下（这些用例已纳入全量统计，不重复相加）：

| 测试文件 | 通过 | 修复的既有失败 |
| --- | ---: | ---: |
| `tests/hid-mchose.test.mjs` | 49/49 | 7 |
| `tests/hid-pulsar.test.mjs` | 93/93 | 12 |
| `tests/hid-valkyrie.test.mjs` | 59/59 | 22 |
| 合计 | 201/201 | 41 |

另外运行的 MCHOSE advanced 59 项也全部通过。原三份测试的 SHA-256 与本轮实现前一致。

## 实现与独立复核

- MCHOSE 复用原完整配置事务，只改选中 Y 字段的两个字节；不调用会改变两条连接活动档的厂商 DPI 专用命令。显示时和入队后均检查能力与快照；原 X 编辑通道保持 x-only。
- Pulsar 新增命令 31 的鼠标灯光 GET/SET 与命令 30 的接收器指示灯 GET/SET。未知开关/亮度只隐藏相应控件；挂起的传输仍终止会话。灯光参与完整快照比较，其他设置修改也会检测灯光漂移。
- Valkyrie 在现有完整 DPI 报文内只改选中 RGB 三字节或 X/Y 两个字；保留八槽数据、禁用档位、当前档和配置。Lite 排除独立轴，未知 Y 只移除轴控件；六档写入范围及全黑颜色限制保留。

独立 reviewer 未发现可操作的正确性问题。复核覆盖能力/身份/配置门槛、队列与显示快照绑定、未知值与超时、原始字节保留、回读、通用 UI 字段与颜色契约；另外核验了 MCHOSE 五段、Pulsar 八个方法、Valkyrie 九段原文件字节范围和哈希。没有修改代码或重复全量测试。没有完成对应鼠标的实际 UI/设备验收。

## 实机待验范围

| 功能 | 已实现的软件范围 | 仍需对应实机确认 |
| --- | --- | --- |
| MCHOSE | 已识别型号、能力标记 255、已启用且数值有效的存储档位 Y；保留 X、两条连接索引、配置与未知字节 | 有线/接收器分别读写与回读；只改 Y 后实际 X/Y 移动效果；切换档位后的应用；断电保持与不同固件兼容性 |
| Pulsar eS Xlite vMouse | `3710:9604/5602` 且实际 PID 9604；鼠标灯光开关、原生 1–10 亮度；接收器指示灯仅对接收器开放 | 有线/接收器灯光读写；实物亮度与开关效果；断连和掉电后的状态；不同固件对可选 GET 的响应 |
| Valkyrie M5 / Lite / Pro | 现有三组有线端点、四种 runtime 身份；启用档位 RGB；M5/Pro 独立轴，Lite 排除独立轴 | 各 runtime 的颜色和独立轴写入/回读；实际颜色与轴响应；其他档位/配置保留；断电保持 |

本轮没有访问这三组物理设备或执行任何真实设置写入，没有扩大 USB 型号准入或新增 hardwareVerified 声明。KO-ONE 的只读成功记录不代替这三组实机验证。

## 分项来源与实现

- [MCHOSE 源码与实现证据](mchose-y-implementation-20261011.md)
- [Pulsar 源码与实现证据](pulsar-lighting-implementation-20261011.md)
- [Valkyrie 源码与实现证据](valkyrie-groups-implementation-20261011.md)

直接 REA 分析保留原始文件哈希和字节范围。大 bundle 的语义分析存在内存/预算限制，已使用有来源绑定的小输入分析当前功能；application coverage complete 不等于全部动态语义已证明。厂商代码未执行，模拟传输结果不冒充实机捕获。
