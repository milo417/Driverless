# OpenMouse Panel：设备识别与控件可用性审计

2026-09-09，只读源码审计。没有安装或执行上游代码，没有 HID 操作，没有修改 Driverless 产品文件。

OpenMouse 使用“驱动注册表 → 驱动读取 → 状态与 UI 元数据”的链路。它没有跨品牌的通用功能探测器；能出现在选择器、能创建驱动、能读到配置、某项可以写入，是四个不同判断。

## 来源

- Panel 最新 `main`：[`17ca3b66560f7561215770e47189320f78596182`](https://github.com/OpenMouse-Project/openmouse/tree/17ca3b66560f7561215770e47189320f78596182)。与已校验的 `82b58bdceb5584c88abc8b1326359b597adc6a53` 缓存相比，traits/options/availability 未改；controller 的相关识别与 DPI 逻辑未改，仅有使用统计和图片刷新变动。本文件的 controller 行号对应最新版本。
- Panel 的 [`package-lock.json`](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/package-lock.json) 固定 protocol 为 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`。本审计使用这个依赖版本，而非 protocol 仓库另一份较新快照。
- 最新 controller SHA-256：`c1b5d0dcd5342c5c3771166771c0427ce3270462758e5ee41b3ef5dec9951954`。锁定依赖的 registry、Lamzu、Logitech、G-Wolves 源文件重新按提交 URL 下载为文本；记录在 `.mouselab-local/openmouse-panel-detection-20260909/protocol-app-locked/manifest.json`。原 Panel 文件与既有下载清单逐一验过 SHA-256。缓存目录不是独立 Git checkout，父仓库 HEAD 不能当作其上游提交。

## 判定链

| 层次 | 实际依据 | 能证明什么 |
| --- | --- | --- |
| 浏览器设备选择器 | [`vendors.ts:469`](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/vendors.ts#L469) 的固定过滤表；有精确 VID/PID/usage，也有整品牌 VID。controller 第 1816 行使用这张表。 | 只限定浏览器候选，不证明设备可读或功能可写。 |
| 驱动选择 | [`registry.ts:120`](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/registry.ts#L120) 顺序寻找首个 `supports()`，再创建 client。无匹配返回 null。 | 固定驱动家族内的 ID/描述符匹配。`score` 用于多个 HID 候选排序，不是协议验证分数，也不改变同一设备的首匹配规则。 |
| 真正连接与读取 | [`controller.ts:1635`](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/device/controller.ts#L1635) 调用 `readStatus()`、`getDpiOptions()`，再读取 client 能力与发布状态。 | 读了什么、哪些字段来自真实 GET、哪些来自固定表或回退，取决于每个驱动。 |
| UI 显隐 | [`traits.ts:34`](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/device/traits.ts#L34) 固定 family 表，再由 [`availability.ts:79`](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/app/cards/availability.ts#L79) 检查 status 字段、数组和 UI flags。 | 视图是否能呈现该控件；没有额外 HID 查询，也没有统一检查该控件的 setter。 |
| 实际操作 | [`controller.ts:551`](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/device/controller.ts#L551) 的 `requireClientMethod()` 检查方法属性存在；驱动自行验证参数、发送与回读。 | 方法存在只是实现入口。是否能用于当前设备、当前 profile，仍需驱动验证。 |

未知设备没有“套一个通用鼠标驱动”的 fallback：选择后未匹配时，controller 第 1837–1858 行给出接口/VID/PID 错误。已知家族可以主动接受未列名型号，例如 [`Logitech isSupported():606`](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L606) 匹配 HID++ 描述符；其 [`readStatus():662`](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L662) 再探测响应索引、DPI feature、report-rate feature、DPI 能力、配置格式。这才是协议层动态发现。没有 DPI feature 时会尝试其他索引，最终拒绝非鼠标；没有回报率 feature 时返回空支持列表。

## 对“误禁用”的直接启发

1. **读到整表还不够，必须把能力传到 UI。** [`DpiCard.tsx:337`](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/app/cards/DpiCard.tsx#L337) 还要求 `ui.dpiStageEditor`。缺少这个标记，即使存在表数据也不显示多档编辑。Driverless 刚修复的 KO-ONE 接收器问题属于同类：已有整表写入实现，却漏发 `dpi.editableStages`。
2. **当前上游并没有替 KO-ONE/G-Wolves 自动补齐多档。** 锁定依赖的 [`Lamzu/CRDRAKO readStatus():230`](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/lamzu/hid.ts#L230) 与 [`G-Wolves readStatus():108`](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/gwolves/hid.ts#L108) 都只发布当前 DPI，没有发布 `dpiStages`/stage-editor；两者 `setDpi` 也只改活动档。因此不能以“照抄上游面板逻辑”解决我们的多档问题。
3. **固定 family 表也会造成隐藏。** traits 第 74–85 行对未知 family 默认全部关闭；`showAdvancedSection` 只打开父区域，不自动补 debounce/sleep 等子能力。availability 第 130–135 行仍要求这些家族标记。设备提供了数值，不代表 UI 就一定显示。

Driverless 当前更适合继续沿用显式运行时能力：[`registry.ts:77`](../../lib/protocols/registry.ts#L77) 先做无 I/O 的有界路由，session 读取后发布该设备可用的参数范围；[`control-actions.ts:112`](../../lib/protocols/control-actions.ts#L112) 验证槽位、范围与实际状态，第 221–229 行再检查 setter；[`hardware-session.tsx:262`](../../components/hardware-session.tsx#L262) 统一派发。排查误禁用时，应逐项追查“GET 结果 → session 能力字段 → UI 校验 → setter”，而不是只扩大品牌/USB 列表。

## 上游自身需要避开的行为

下列行为由源码条件与控制流得出，包含 LOD 默认项和自动重连问题；本轮没有运行上游面板复现。

- **未知 LOD 会显示默认可选项。** availability 第 87–89 行只有明确的空 LOD 列表才隐藏 sensor；列表完全缺失反而显示。[`PerformanceCards.tsx:244`](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/app/cards/PerformanceCards.tsx#L244) 会提供 Low/Medium/High，即使当前 LOD 缺失。controller 第 3086–3098 行仅在应用时要求 setter 存在，没有依据已读支持列表拦截。结果可能是先显示可操作，再由方法缺失或驱动报错。
- **选项不匹配与不支持混在一起。** [`options.ts:44`](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/device/options.ts#L44) 对空 offered 表和非空 current 返回 `[current]`；当前值超出静态表首尾则返回 null。Razer sleep/low-power 会据此隐藏，普通 debounce/sleep 又会回退 offered 表。它表达的是“这个选择器能否呈现当前值”，不能当作统一硬件能力结论。
- **Profile GET 失败仍有默认配置。** Lamzu driver 第 242–244 行将失败的 active-profile 读取按 profile 1 继续；可选开关失败则返回 null。前者不能作为当前 profile 已确认的证据，也不适合取代 Driverless 现有写入前快照验证。
- **自动重连的失败候选可能阻断后续候选。** 最新 controller 第 1652 行先赋 `active = client`，第 1661 行才执行可能失败的 `readStatus()`；自动重连第 1930–1932 行 catch 只关闭 client，没有清空 active。下一候选在第 1923 行因 `hasActiveClient()` 直接返回，外层同样有该检查。这是静态控制流发现，未执行上游复现；不能把“保存了 client 对象”当作“已连接并读出有效状态”。

可借鉴的是已知协议内的真实 feature 探测、用独立字段保留未知值、按单项能力开放控件。默认值、品牌家族标签和方法存在性都不应替代有效 GET 与写后回读。
