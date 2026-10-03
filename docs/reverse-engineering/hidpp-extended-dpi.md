# HID++ 0x2202 扩展 DPI

当前 HID++ 会话通过 **2202 实际能力与回复合约**发现并读取传感器 0 的 X/Y 范围与参数，支持独立 X/Y 整组应用、原始 LOD 档位写入及独立回读。普通 DPI 控件只改变 X，保留当前 Y 与 LOD。2201 和 8060 的旧路径继续保留。所有验证均为源码与合成协议夹具，`hardwareVerified=false`；没有访问物理 HID，也不承诺持久化。

实现：[hidpp-session.ts](../../lib/protocols/hidpp-session.ts)、[hidpp-extended-codec.ts](../../lib/protocols/hidpp-extended-codec.ts)。测试：[hid-runtime.test.mjs](../../tests/hid-runtime.test.mjs)。官方 native 事实与精确原始字节 SHA：[ghub-round4-2202-native-20260909.json](../../research/artifacts/ghub-round4-2202-native-20260909.json)；详细原生调用链见 [G HUB 第四轮记录](ghub-followup-20260909.md)。

## 依据与版本范围

官方 G HUB 2026.5.939708 / build 824196 的 `lghub_agent.exe`，SHA-256 `7a3813b91c52fffd746f98081a8dae7f230b3855342e4d11c712cc6d31768ae2`，给出了 Fn0–7 的原生读取、能力位和完整 setter。20 个原生函数与 3 个 UI/语言片段各有偏移、长度及 SHA。官方 UI 通过 raw−1 查语言标签，确认 LOD `1=低、2=中、3=高`；Fn6 明确在禁用 Y/LOD 时写零。

Root Fn0 查询 `22 02`，回复 payload 的 index@0、flags@1、version@2。当前选择有效的 2202 功能索引，不按 feature version 设置白名单；读取后的能力、字段与回声决定是否能提供控件。2202 缺席时才使用另外协商成功的 2201；已经选择的 2202 回复错误不会自动改走 2201。原生注册参数 3 是 HID++ 2.0 协议枚举，设备 JSON 的 `dpiVersion=2` 也是应用能力字段，两者均不能当 Root feature version。合成测试覆盖 version 0、1、2、3、255 的同一已知合约，不代表已验证所有固件或未来协议格式。

此前 OpenMouse / Solaar 候选分析仍保留在 [hidpp-extended-dpi.json](../../research/protocol-extraction/openmouse/hidpp-extended-dpi.json)。其 `candidate` 状态描述的是当时审查的上游材料，不代表当前 runtime 尚未实现。新版依据补齐了 sensor count、三字节范围页回声、禁用轴填零和 LOD 编码，不能继续沿用旧材料的 `0/1/2` LOD 映射。

## 函数合约

以下偏移从函数 payload 起算，不含 report ID 和三个 HID++ 头字节。函数号由现有层放到高半字节并组合 software ID。

| 函数 | 请求 | 回复与解析 |
| --- | --- | --- |
| Fn0 | 空 | sensor count@0，必须大于零；当前仅选择 sensor 0 |
| Fn1 | sensor | echo sensor@0，LOD 选项数量@1，flags@2；bit0 独立 Y、bit1 LOD、bit2 tuning |
| Fn2 | sensor, axis, page | 三个字段必须逐字节回声；axis 0=X、1=Y；后续字节是可跨页的 BE16 流 |
| Fn4 | sensor | echo sensor，读取 Fn1 所报数量的原始 LOD 选项 |
| Fn5 | sensor | 至少 10 字节，echo sensor；布局如下 |
| Fn6 | sensor, Xhi, Xlo, Yhi, Ylo, LOD | 6 字节完整设置；ACK 的 sensor 必须匹配，之后另发 Fn5 回读 |

| Fn5 字段 | 偏移 / 长度 |
| --- | --- |
| 当前 X / 默认 X | 1 / 2、3 / 2，BE16 |
| 当前 Y / 默认 Y | 5 / 2、7 / 2，BE16 |
| 原始 LOD | 9 / 1 |

Fn2 的 `0000` 结束流；普通 word 是 DPI 边界，**高字节恰为 E0** 的 word 以低 8 位编码 step。当前解析器支持单个范围、多个相邻范围和离散值。X/Y 分别读取与验证，不把 X 范围用于 Y。页数最多 64，多段范围最多展开 4096 个值；这是实现限额。页号/轴/sensor 不符、缺终止符、零步长、未闭合范围、步长不整除和截断均拒绝。已收到的半份列表不会发布成能力。

Fn1 未定义的高四位能力标志不会改变后续字段偏移；它们使本次 2202 DPI/LOD 整组不可写，但仍保留可解码的读数。Fn4 在完整回复中出现超过四个选项、重复选项或大于 3 的值时，同样保留会话和其他可读功能，停止发布该组写控件。错误的 sensor 回声、回复短于声明的选项数、无效范围或不符合已读范围的参数仍会结束会话；这些情况不能当作可选字段缺失跳过。

## 可写状态与参数保留

独立 Y 设备通过 `settingGroups` 的 `hidpp-2202-dpi` 暴露 X/Y 数字字段，一起应用；标量 DPI 标注 `axes='x'`。`telemetry.dpiX/dpiY` 保留原始读数。LOD 使用 `levels` 标签，用户可选集合是 Fn4 实际列表与 `{1,2,3}` 的交集，不推测毫米值。

每次写入都先重新读能力、X/Y 范围、LOD 列表和 Fn5 参数，随后只替换用户请求的字段。禁用 Y 时请求 Y=0000，禁用 LOD 时请求 LOD=00，这两项有明确 native 依据。启用字段保留已读原始值；默认 X/Y 不在请求中。不支持字段的 GET 原始字节可能保持旧值或归零，回读不赋予其参数语义，但仍保留并校验默认 X/Y。

Fn6 走长报告 `0x11`，即使设备另外声明短报告也不截断六字节 payload。ACK 仅确认 sensor，随后独立读取全组，要求目标 X、受支持的 Y/LOD、默认 X/Y、能力及独立 X/Y 范围一致，再发布成功状态。超时、协议错误、回声错误和回读不一致会终止会话，不自动重试、回滚或切换模式。

**启用轴 raw DPI=0 的写回语义未确认**，不能像 2201 一样直接用 default 代替 current。支持 LOD 时的 raw0 同样没有已确认用户档位。遇到这些状态仍可连接，保留原始 telemetry 和已确认的回报率功能，但不发布 DPI/LOD 写控件，程序调用整组写也会被拒绝。它不被误判为“没有鼠标 feature”。禁用轴的零占位与这些未确认的启用状态分别处理。

连接和地址沿用现有成功 Root 握手的端点。FF 不证明有线或蓝牙运输。实现不增加 receiver 槽扫描、不切 host/onboard mode、不写 profile，也不使用 Fn7 指示器更新冒充配置持久化。

## 验证

现有定向测试覆盖旧 2201/8060 路径、2202 动态索引与跨版本能力合约、多传感器只选 0、独立轴范围、跨页 word、多段范围、致命回声/格式错误与仅限制写入的能力/LOD 值、缺终止符、raw0、整组保留、默认值改变、ACK/回读失败、排队事务、调用者草稿隔离及短/长报告选择。[历史接入验收](ghub-followup-20260909.md#第四轮生产接入)记录了当时 61 项 HID runtime 测试和 TypeScript 检查通过；该计数不是当前完整测试数量，也不是本次文档修订重新执行的结果。合成回复不等于硬件轨迹。
