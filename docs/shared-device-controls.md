# 统一设备控件

设备控制按“控件 → 协议驱动 → 型号参数”组织。DPI、回报率、档位和其他控件只调用统一的 `MouseSession` 接口；连接时读取的 USB ID、HID 报告格式及必要的内部型号决定使用哪个驱动。相同协议的整组型号复用控制实现。

```mermaid
flowchart LR
  D[连接设备并读取 ID / HID 描述] --> R[统一驱动注册表]
  R --> P[协议驱动 + 型号参数]
  P --> S[读取实际设置与控制能力]
  S --> U[共用 DPI / 档位 / 回报率等控件]
  U --> W[统一操作分发]
  W --> P
  P --> V[独立回读并更新控件]
```

## 共用入口

- [`registry.ts`](../lib/protocols/registry.ts) 的 `MOUSE_DRIVERS` 注册全部 25 个驱动组件。型号识别与会话创建使用同一张表，保留 KO-ONE 专用驱动优先级。
- [`control-actions.ts`](../lib/protocols/control-actions.ts) 统一 11 种操作的当前值、参数校验、方法选择及分发：DPI、回报率、单档 DPI、当前档位、LOD、消抖、Motion Sync、直线修正、角度、休眠时间、基础按键映射。
- [`hardware-commands.ts`](../lib/protocols/hardware-commands.ts) 统一完整 X/Y DPI 表、设置组、每档颜色、命名按钮动作、参数化键盘绑定及设备宏生命周期；[`settings-types.ts`](../lib/protocols/settings-types.ts) 定义其范围、选项、单位和当前值。设置组按明确字段白名单完整提交，不承载任意原始命令。
- [`runtime.ts`](../lib/protocols/runtime.ts) 中的 `DeviceRuntimeState` 提供实际读取的能力和范围。`dpi.editableStages` 开启逐档编辑，`activeDpiStage` 开启档位切换；`axes` 决定当前 DPI 修改 X 或同时修改 X/Y，`stageAxes` 可按从 1 开始编号的档位分别覆盖轴向行为。消抖和休眠的离散 `values` 列表决定可选值，休眠列表可以包含秒级间隔及协议明确支持的关闭选项。
- [`hardware-controls.tsx`](../components/mouse-controls/hardware-controls.tsx) 根据这些能力显示控件，不用型号名称决定某个控件能否操作。
- [`adapter-metadata.ts`](../lib/protocols/adapter-metadata.ts) 汇总驱动型号参数和目录功能；目录筛选与连接入口共用这些定义。

LOD 的 `liftOffDistance.current` 是设备回读后解释出的当前设定，`options` 是该型号允许应用的值。没有 `levels` 时，两者及 `setLiftOffDistance(value)` 使用来源支持的厂商标称毫米值；存在 `levels` 时，数值是协议等级，字典将其映射为该型号已确认的“超低 / 低 / 中 / 高”名称。不能把等级代码直接当作毫米数，也不以传感器通用规格代替型号证据。未知代码不开放 LOD 控件；其他设置写入仍保留这些原始字节。

LOD 下拉框保存待应用草稿，旁边的“设备当前设定”单独显示最后一次成功回读的值。选择草稿不会修改这项读数；重新读取设备，或独立回读确认写入成功后，才更新这项读数。断开连接后不再显示旧值为当前设定。毫米数表示设备的标称停止追踪设置，不是网页测得的物理离垫高度。

每次用户应用设置，统一分发层检查当前能力和对应会话方法；驱动检查设备身份、参数与设置快照，再发送命令并独立回读。断开、取消和读取失败由同一会话流程处理。新增同协议型号主要补充型号参数表；需要新的协议行为时扩展驱动，已有控件仍然复用。

全部 25 个鼠标驱动使用 [`hid-close.ts`](../lib/protocols/hid-close.ts) 统一处理可重试关闭。关闭失败的会话按浏览器设备对象保留，组件重新挂载后仍可重试；重新读取先完成旧会话清理，再创建新会话。关闭等待超时会返回失败并保留尚未完成的底层尝试，后续明确重试等待同一次尝试；底层关闭已失败且句柄仍打开时，可以重新发起关闭。尚未完成的打开操作也保留占用，直到其结束并确认句柄实际关闭后才释放，不能因等待超时就允许另一个会话接管。

## 各家已接入能力

### CompX：49 个端点共用 DPI、传感器与颜色设置

11 个 LAMZU 型号的 29 个有线/接收器端点，以及 10 个 WLMOUSE 型号的 20 个端点，共用：

| 控件 | 共用方法 | 行为 |
| --- | --- | --- |
| 当前 DPI | `setDpi(value)` | 修改当前档位的 X/Y |
| 单档 DPI | `setDpiStage(stage, value)` | 单独编辑任一实际返回的档位，不切换档位，保留其他档位 |
| 独立 X/Y 模式 | `setSettingGroup('dpiAxes', {independent})` | 按硬件返回的 0/1 开放；关闭前须先将所有启用档的 X/Y 同步并应用 |
| 完整 X/Y DPI 表 | `setDpiTable(stages)` | 硬件独立模式为 1 时开放；LAMZU 最多五档、WLMOUSE 最多六档，保持活动索引有效 |
| 当前档位 | `setActiveDpiStage(stage)` | 切换档位，保留其原有 X/Y |
| 回报率 | `setPollingRate(value)` | 使用该型号、该连接的实际支持范围 |
| LOD | `setLiftOffDistance(mm)` | 按传感器返回值与型号选择 0.7/1/2 mm；保留 WLMOUSE 模式字段 |
| 消抖 | `setDebounce(ms)` | 0–15 ms |
| Motion Sync | `setMotionSync(enabled)` | 独立布尔开关 |
| 直线修正 | `setAngleSnapping(enabled)` | 独立布尔开关 |
| 角度 | `setAngleTuning(degrees)` | −30–30° |
| 休眠 | `setSleepTimeout(minutes)` | LAMZU 的离散间隔包含 10/30 秒；WLMOUSE 支持关闭与 1–30 分钟 |
| 波纹修正 | `setSettingGroup('rippleControl', {enabled})` | 仅已确认的 0/1 值开放；未知原值保留 |
| DPI 指示颜色 | `setDpiColor(stage, color)` | 保存全部六个 RGB 槽，仅改变目标槽，不改变 DPI 档数 |

这次增加 24 个型号端点，并把逐档编辑和档位切换一次接入全部 49 个端点。接收器使用参数表中的准确鼠标 VID/PID 核验身份，不按显示名称或相同 PID 推断。新的控件能力无需在 UI 中为各型号分别增加分支。

六种基础设置也复用这一组驱动。未知 LOD 模式或超出已知选项的休眠时间只禁用相应控件；其他写入保留这些原始字节。LAMZU 已关闭休眠的设置目前仅显示关闭，因为其已审阅源码没有确认重新启用或关闭的操作；WLMOUSE 则有明确的关闭命令。

型号、源码证据、边界和测试见 [CompX 实现说明](reverse-engineering/compx-write-support.md)。共享接收器、旧 Atlantis EEPROM 分支和采用动态传感器参数的新协议仍遵循各自协议边界。

独立 X/Y 的硬件标志使用官方 `1/8D` GET 和 `1/0D` SET；它不同于仅编辑草稿的“同步 X / Y”。未保存的 DPI 草稿暂时锁住硬件模式开关，避免关闭后草稿随控件消失。未知原始模式保留，隐藏轴开关与整表；其他基础控件继续按其自身条件开放。21 个型号行、49 个端点及六份完整来源的校验见 [X/Y 来源与实现](reverse-engineering/compx-dpi-axes.md)。

颜色与波纹修正来自本轮真实 Fable 5.1 的 T3/T1 执行包，已独立核对官网 SDK 和 UI 调用。WLMOUSE 颜色 GET 使用源码中的 100 ms 等待，LAMZU 使用 30 ms；六个颜色槽与当前启用的 DPI 档数分别保留。事实清单见[颜色](../research/protocol-extraction/compx/dpi-color-source-facts.json)与[波纹修正](../research/protocol-extraction/compx/ripple-source-facts.json)。

### G-Wolves HTXU / GW_056：完整字段组与面板

新增 `33e4:5608` 有线和 `33e4:5617` 接收器，使用独立的 Feature report 0 / 64 字节分支，不能归入旧 `5618` EEPROM 协议。当前接入七档独立 X/Y DPI 与档数、活动档、回报率、LOD、Motion Sync、直线修正、角度、30–600 秒休眠、四段去抖及 A–F 预设、左右 SPDT、竞技模式、抬起消抖、滚轮扫描/去抖、七档颜色、DPI 灯效、32 种固定按钮动作，以及来源表内的键盘组合。

全表和多字段控件编辑草稿后应用；分类切换保留草稿，其他设置的回读不会顺带提交草稿。DPI 草稿未应用时暂时禁用活动档切换，应用或取消修改后恢复。底层按完整快照比较与独立 GET 验证；接收器每次核验所连接的 `33e4:5608`。设置索引固定为 1，不声称它是硬件返回的当前板载配置。键盘组合使用实际支持的 HID usage 与四个修饰键位，媒体动作逐一对应官方选项，不开放任意原始码。复位与固件流程尚未接入。来源及字段边界见 [GW_056 事实清单](../research/protocol-extraction/gwolves/gw056-controls-source-facts.json)，界面职责见 [面板方案](driver-panel-plan.md)。

固件回复精确为 `00 00 09 04 56 08` 时，另开放三个设备宏槽的新建、编辑、绑定、替换和删除。界面提供有序键盘、修饰键、鼠标、滚轮与等待事件，按真实编码计算容量；重复/按住/切换模式属于按键绑定。宏内容按 4090 字节单块上限写入，替换恢复关联绑定，删除检查并修复两个按键层的全部 14 条记录。未知内容、超大既存宏或异常槽号不允许覆写。只有完整独立回读才报告成功。固件分配行为及限制见 [GW 宏生命周期](reverse-engineering/gwolves-gw056-macro-lifecycle.md)。

未保存的宏草稿按 HID 设备对象隔离保存在页面内存中。写入失败、关闭会话或重读后缺少宏能力时仍可下载；重新读取的设备内容与草稿基线不同时，必须核对后才可保存。成功写入只清除目标槽的草稿。下载明确标记为草稿，不是当前设备配置；关闭或刷新页面会丢失未下载的草稿。浏览器失败恢复证据见 [本轮记录](../output/browser/controls-continuation-20260909/README.md)。

### Logitech HID++：按实际功能发现扩展 DPI

现有 HID++ 驱动新增 `0x2202` version 0 的当前 X/Y DPI 和 LOD。功能发现后读取传感器0的能力、分轴分页范围、LOD 实际列表和完整参数；有独立 Y 时提供同组 X/Y 编辑，标量 DPI 保留 Y。LOD 的原始 1/2/3 由官方 UI 映射为低/中/高。当前值为未解释的零、范围不可解释或版本不受支持时，不补默认值；可用的 `0x2201` 和 `0x8060` 路径独立保留。实现及原生字节证据见 [扩展 DPI](reverse-engineering/hidpp-extended-dpi.md)。

### Razer：按协议参数复用相同控制

雷蛇驱动已有 64 个明确的协议端点定义，按型号选择命令、事务值、DPI 范围和等待时间。现已全部纳入浏览器候选；普通型号优先读取和修改独立的当前 DPI，只有读到有效档位表才提供逐档编辑和切档。Viper V4 Pro 继续使用已建立的完整档位与高级控件路径。

此前关于 Mouse 集合不能提供 WebHID 配置的判断有误：Chromium 自 2023 年 5 月起允许此集合的 Feature 报告。现在接受可用的 90 字节 Feature0，或在已知型号唯一 Mouse 接口上尝试实际 GET；设置只在设备真实回复后出现。macOS 的设备打开错误提供输入监控权限提示。[浏览器源码和官方实现](reverse-engineering/razer-browser-access-official-20260909.md)记录这次更正。

具体命令、端点表、公开描述来源及测试见 [Razer 共用控件](reverse-engineering/razer-family-controls.md)。

另已静态提取官方 Synapse 4 App Engine、产品模块和 filter 驱动。新的官方 Web 229 分支补齐了 lift mode/height GET、解码和实际加载调用；`1532:00e5/00e6` 现在仅在当前 Smart Tracking 已开启、mode=1 且高度代码已知时开放低/中/高调节，独立回读并保留八个不透明校准字节。启用、模式切换与非对称抬起/落下仍未开放。见 [Smart Tracking 高度](reverse-engineering/razer-product229-web-smart-height.md)。G HUB 已沿引导安装器中的更新路径取得后续核心及鼠标模块，资料范围见 [G HUB 后续提取](reverse-engineering/ghub-followup-20260909.md)。包版本、SHA 与后续材料入口见[原生驱动研究](reverse-engineering/native-ghub-razer-20260909.md)。

### Pulsar 与 Ninjutso：共用六项控制

Pulsar vMouse 的 eS Xlite 有线端点与接收器，以及 Ninjutso Sora V2 的六个鼠标端点和三个接收器端点，共用当前 DPI、逐档 DPI、活动档位、回报率、LOD 和 Motion Sync 六项控制。两组驱动都从实际返回的档位数提供 `dpi.editableStages` 和 `activeDpiStage`；回报率仍受连接类型约束。逐档编辑保留其余档位，档位切换只修改活动档。Pulsar 还保留每档实际的 X/Y 绑定状态与独立 Y 值；Ninjutso 使用官方界面调用的独立 `0E` 档位命令。

Pulsar 的 `stageAxes` 为每档单独声明修改 X 或同时修改 X/Y。界面的轴向提示和是否存在待应用修改都使用目标档位的设置，不继承其他活动档位的绑定方式。

Pulsar 的两个端点新增 0.7/0.8/1/1.2/1.4 mm LOD 与 Motion Sync，后者保留同时返回的传感器模式字段。只有可解释的当前值才开放对应控件；已完成但不符合格式的可选查询只隐藏相应新能力，未完成或失败的底层传输仍终止会话。独立完整回读必须确认目标值并保留其他设置。详见 [Pulsar 高级控件](reverse-engineering/pulsar-advanced-controls.md)。

Ninjutso 已确认的 3950 / Sora V2 8K 分支（鼠标 AE14–AE16、正确配对这些鼠标的 AE8A 接收器）将原始代码 0/1/2 映射为厂商标称 0.7/1/2 mm。映射来自官方 8K 规格与 NinjaForce 等级顺序的联合推定，设备返回的是代码。旧款 3395 分支（AE11–AE13、AE1C/AE8C 接收器）仍显示官方代码 1=低、2=中；没有把新款规格套到旧款。两组都提供独立 Motion Sync，未知 LOD 或 Motion Sync 代码只隐藏相应控件，其他写入保留原始值。详见 [Ninjutso 高级控件与单位证据](reverse-engineering/ninjutso-advanced-controls.md)。

Ninjutso 的 DPI 表命令会清空未启用槽位。如果固件在这些休眠槽位返回非零数据，逐档编辑继续保持禁用；独立档位切换仍可使用，因为它不重写 DPI 表。协议帧、来源定位和验证边界见 [Pulsar 与 Ninjutso 实现说明](reverse-engineering/pulsar-ninjutso-write-support.md)。

Ninjutso 另新增 `slamClick` 设置组，提供低/中/高三个等级，数值 0/1/2 是等级而非毫秒。来源明确的 Feature 5 命令 36 与配置字节 34 参与完整快照验证；未知等级只隐藏本组。实现覆盖上述九个候选端点，不新增 USB 身份。

### EEPROM16：ATK / VGN 按内部型号开放基础设置

118 个 ATK USB 端点及 VGN Dragonfly F2 Master 的两个端点复用已有 EEPROM 驱动。ATK 的 85 个已知内部 CID/MID 身份按传感器选择 LOD、消抖、Motion Sync、直线修正和休眠控件；每项还须有可解释的当前值。VGN 的 LOD、Motion Sync、直线修正、休眠，以及本轮新增的消抖和波纹修正，只对固定来源表中的内部型号开放，未知内部身份的新增操作在任何 I/O 之前拒绝。VGN 消抖按其官网提供 0/1/2/4/8/10/15/20 ms，波纹修正使用 `rippleControl` 组；没有照搬 ATK 的选项或波纹支持。

ATK 休眠操作需要同步修改两行 EEPROM。驱动在两次写入之间检查身份、第一行结果和所有其他设置；第二步失败时关闭会话并提示重新读取，不报告整项成功。LOD 代码、消抖离散值、休眠单位及来源见 [ATK / VGN 控件实现](reverse-engineering/atk-vgn-write-support.md)。

### Endgame：在完整配置事务中接入 LOD、Motion Sync 和传感器帧率

OP1 8k 与 XM2 8k v2 的两个有线端点提供 Motion Sync，OP1 另开放 1/2 mm LOD。写入只更改对应设置字节，完整 1024 字节配置用于调用时快照、写前比较和独立回读。OP1 的 8 kHz 设置与 Motion Sync 互斥，XM2 的 Glass Mode 会禁用 Motion Sync；未知值不开放对应控制。XM2 8k v2 的 LOD 已按官方完整配置路径接入：普通模式 0.7–1.7 mm、Glass Mode 1/2 mm；只修改 body[9]，保留并核验 mode byte[111]。XM2 还提供官方 Force max Sensor FPS 开关：严格读取并只修改 body[113]，其他值隐藏且原样保留。详见 [Endgame 控件实现](reverse-engineering/endgame-write-support.md)。

### Finalmouse：传感器、滚轮、接收器灯与 SLX TMR

既有 ULX 接收器 `361d:0100`、SLX 接收器 `0300/0301` 及 SLX 有线 `0310/0311`，在当前 DPI 与回报率之外新增 1/2 mm LOD 和 Motion Sync。每项新能力的首次 GET 是有界可选探测：发送已完成但没有有效回复时，只隐藏该能力；发送失败或一直未完成仍终止会话。已建立的能力在后续读取中使用严格校验，未知原始值保留在其他设置的写前、写后比较中。

8 kHz 时隐藏 Motion Sync，因为官方说明它在该速率下不生效。只有本次会话实际读到过 8 kHz 才会提供该速率；在较低速率且存储的 Motion Sync 为开启时，不允许切到 8 kHz。若设备当前已经是 8 kHz 且存储位开启，仍保留当前速率选项，使共用控件能降到较低速率并保留该存储位。每次写入都比较显示时快照、完整写前快照和独立写后回读。详见 [Finalmouse 高级控件](reverse-engineering/finalmouse-advanced-controls.md)。

Finalmouse 的五个 DPI 预设按钮仍只是向当前 DPI 写入快捷值。完整配置档切换还会改变 LOD、Motion Sync、滚轮与按键设置，不能映射为仅切换 DPI 档位的共用控件，因此没有加入逐档编辑或档位切换。来源定位见 [Finalmouse 档位核对](reverse-engineering/finalmouse-razer-write-support.md)。

本轮新增 Bhop 方向（关闭、上、下、双向）与连续滚动窗口（100/500/1000/1500 ms）两个独立设置组。ULX 必须实际读取并解析出至少 8.0.3 的鼠标固件；SLX 使用其确切型号门槛，两者仍需各自有效 GET。合法 ULX 固件文本同时进入设备信息页，保留厂商 build 后缀；未知文本不填默认版本。完整固件 payload 及未知设置值参与保留检查，版本门槛不代替 8 kHz 的接收器/无线证据。详细实现与测试见 [Finalmouse Bhop](reverse-engineering/finalmouse-advanced-controls.md)。

接收器灯新增 ULX 关闭/电量/白色，以及 SLX 关闭/电量/RGB/TMR-DS 模式。颜色经明确 RGB 字段映射复用共用色板，完整组应用时保留其他字段；有线 SLX 不查询接收器灯。SLX 左右 TMR 可分别设置 Mechanical/Analog 和 0.01–0.4 mm 触发行程，行程通过每侧实际 MSP 做分段换算，未读取或未知的 MSP 不使用官网 UI 的兜底默认值。灯光与 TMR 的型号、GET/SET 和保留校验见 [Finalmouse 高级控件](reverse-engineering/finalmouse-advanced-controls.md)。

颜色草稿在分类切换和无关设置应用后保留。应用灯光模式使自定义颜色能力消失时，颜色编辑器会卸载；切回自定义颜色后从设备 RGB 重新初始化，不保留此前未应用的颜色草稿。跨能力变化的草稿恢复目前仅用于宏。

### Keychron M6 与 Nape：接入独立档位操作

M6 有线 `3434:d060` 与 Link-KM Type C `3434:d029` 的两个已准入端点，在当前 DPI 和回报率之外新增五档逐档编辑和活动档位切换。完整表命令只改变目标 DPI 或活动索引，其他档位、完整配置字节及接收器身份都参与独立回读；只有已识别的电量/充电字节不参与配置比较。接收器必须在每次状态读取前后返回相同完整身份，且恰好一个活动鼠标为 `3434:d060`。详见 [M6 控件与身份边界](reverse-engineering/keychron-m6-write-support.md)。

M6 另接入 1–240 分钟自动休眠：B4 状态字节与独立 B5/B6 GET 必须一致，SET 后重复读取全配置与身份。原始 0/255 不被解释成关闭，隐藏休眠控件，其他设置仍保留该字节。

Nape Pro 有线 `3434:0440` 与唯一活动内部身份为 `3434:0440` 的 `3434:d026` 接收器，在既有当前/逐档 DPI 和连接对应回报率之外新增活动档位切换。公共档位从 1 开始编号，驱动转为协议的零基索引；独立 GET 确认活动档并保留 DPI 表、另一连接回报率、层、方向及身份。此路径不要求 SET ACK，也不新增层或方向切换。详见 [Nape 官方协议复核](reverse-engineering/keychron-atk-vgn-round2.md)。

2026-10-21 后续：[Nape 当前1–5档联动整表](reverse-engineering/nape-fixed-table-20261021.md)在全部五槽稳定可读时接入共享编辑器，隐藏字按原值保留；逐档写入并完整核验，中途失败停止，无法保证整表原子性。

### SteelSeries Rival 3：活动档位切换

有线 `1038:1824`、固件 0.81 在逐档 DPI 和回报率之外新增 `setActiveDpiStage`。只改完整表中的一基活动索引，保留五个存储槽、档数、DCPI 和回报率；保存前后均读取两组完整快照。来源由真实 Fable 5.1 给出执行包，并复核官方资源与固件。详见 [SteelSeries 来源与事务](reverse-engineering/steelseries-round2.md)。

### KO-ONE：颜色、设置组与参数化按钮

已验证的 `373e:006a` 有线、固件 payload `01 07 01 0e 00 6a`、配置 1 范围内，新增六个 DPI 指示颜色、波纹修正、竞技模式，以及滚轮方向和 100/200/300/400/500/1000 ms 窗口。滚轮两字段作为一组提交。未知原值或未服务的可选回复只隐藏相应新增控件，其余设置继续保留；独立完整 GET 才能确认保存。

所有 KO-ONE setter 现在都在调用时复制显示快照，第二个排队编辑不会静默沿用第一个编辑后的新状态。接收器的逐档 DPI 编辑已接入原有整表写入路径，保留活动档、其余档位与回报率；新增非活动档测试使用模拟传输。颜色、设置组、按钮与档位切换仍保留各自的连接范围。来源、报文和范围见 [KO-ONE 基础组](reverse-engineering/koone-basic-groups.md)。

同一有线固件范围另接入 26 种固定动作和参数化键盘绑定。键盘 usage 取 KO-ONE 官方按键输入路径的 93 项交集；修饰键 UI 只允许 0/1/2/4/8，不能借用 GW 的任意位组合。多媒体的 14 个选项也来自 KO-ONE 自己的菜单。原有基础映射方法保留，新增操作完整读取 15 字节按键记录、保护最后一个左键、保存调用时快照并独立回读。见 [KO-ONE 按钮动作](reverse-engineering/koone-button-actions.md)。

### 本批新增协议家族

K-snake X11 的 USB/接收器、Zaunkoenig M2K/M3K 与 Glorious Model O Eternal 已接入同一注册表和面板。Glorious 选择存储配置时会切换 `settingsTarget`，使上一个配置的输入草稿不会进入新配置；同一配置内的逐档草稿继续保留。具体范围、源码入口和浏览器结果见 [本批接入记录](reverse-engineering/practical-adapter-batch-20260909.md)。

## 全部现有驱动一起使用共用控件

注册表目前覆盖 402 个目录 USB 端点，分属 KO-ONE、HID++、CompX、Finalmouse、Razer、Pulsar、Ninjutso、EEPROM16（ATK/VGN）、Endgame、Keychron M6、G-Wolves、SteelSeries、Nape、K-snake、Zaunkoenig、Glorious、Pulsar cMouse、MCHOSE、Corsair、ASUS、ROCCAT、Rapoo、Valkyrie、Scyrox 和 Darmoshark。端点数量不等于独立鼠标型号数量，也不表示每个固件都经过实机验证。连接后的能力决定具体可操作项。

HID++ 仍可通过已实现的功能查询发现设备能力；共享接收器仍由所属驱动核验内部身份。不同设备不会因为同名、同品牌或报告中出现相同数字而共用错误的命令。

测试使用合成传输验证完整的驱动读写与回读，不访问实际鼠标。实机验证范围沿用已有记录；本轮没有新增实机验收。

## 验证

以下 661 个用例为本次 GW_056 / Panel / Fable 指令扩展前的历史验证。新增功能的本轮验证结果单独汇入 [验证记录](verification.md)。

此前全量 HID 回归 569/569、UI/目录/连接/键盘六文件 87/87，以及 `ui-components` 5/5 通过，共 661 个唯一用例，0 跳过。最终 Ninjutso 定向补验 63/63 属于全量 HID 内的复验，不重复计数。TypeScript、定向 ESLint 和最终生产构建已通过。

Ego 浏览器使用合成 HID 完成新款 AE8A/AE14 的 0.7→1→0.7 mm 与旧款 AE8C/AE11 的低→中操作，确认草稿不会提前改变“设备当前设定”；中英文界面均通过。会话与该次浏览器任务空间已关闭。这些是合成设备浏览器验证，不增加实机验收范围。具体运行口径见[验证记录](verification.md)。

## 2026-09-09 主流品牌补充

已增加 Pulsar cMouse、MCHOSE M HUB 和 Corsair NXP 三个会话组件，并扩展 Logitech HID++ 的接收器及新型号有线地址路由。该批完成时为 19 个运行时组件、371 个 USB 端点候选；该批新增 102 个端点。连接后通过实际身份和配置回复生成能力，不将接收器或 USB 端点数当作鼠标型号数。Corsair held Sniper 状态的存储档位也使用独立 `stageAxes`，轴向说明与实际写入保持一致。详见 [本批实现与验证](reverse-engineering/mainstream-recheck-20260909.md)。

## 2026-09-09 EloShapes 其他品牌补充

新增 ASUS ROG 有线、ROCCAT Kone EMP、Rapoo VT_nrf54L 三个运行时组件与 7 个精确 USB 端点。该批完成时共 22 个组件、378 个端点候选。复用逐档 DPI、当前档位和回报率控件；Keris 不开放来源未确认的档位切换，ROCCAT 和 Rapoo 保留独立 Y。来源、下一批品牌入口与本轮验证见 [其他品牌补充](reverse-engineering/eloshapes-other-brands-20260909.md)。

## 官网协议批量接入 — 2026-09-09

新增 Valkyrie M5 家族、Scyrox、Darmoshark 三个驱动组件，共 24 个精确 USB 端点候选，当前总计 25 个组件、402 个候选。Valkyrie 复用逐档 DPI、档位、回报率及可读传感器控件；Scyrox 按实际 CID/MID 区分 3950/3955 布局；Darmoshark 按握手区分 dms/dms_v2，并提供完整独立 X/Y DPI 表。详细边界与验证见 [本批记录](reverse-engineering/web-brand-batch-20260909.md)。

### 多档位 DPI 编辑补齐（2026-09-09）

KO-ONE `373e:006b` 接收器的可编辑档位此前误放在有线能力分支，现与已支持的整表 DPI 写入保持一致。G-Wolves HTX Ultra `33e4:5618` 有线也接入已有按档位 EEPROM 地址写入，显示实际活动档位，并允许单独修改各个已读取的档位。两者保存非活动档时都保留活动档和其他配置，独立读取确认结果。界面的只读提示现在描述当前连接的能力，不将未接入写入解释为硬件不支持。

MCHOSE 当前 DPI 不在可写步进上或活动索引未知时，其余有效档位继续通过 `dpiStageControls` 单独编辑，保留目标档的 Y 与完整配置。已知活动索引仍可用于档位切换；逐档编辑、当前 DPI 编辑与档位切换是独立能力。

### KO-ONE 接收器与设备宏（2026-09-10）

接收器的按键、键盘组合键、电源和性能参数现在按真实回复提供，与有线共用 KO-ONE 自己的命令实现。三槽设备宏支持编辑、上传、绑定和删除，写入前完整读取所有三个 profile 的按键引用；有引用的槽需先解绑。无法读取的按钮和宏保留未知状态，不显示成默认映射或空槽。本轮验证使用内存传输，范围见 [接收器与宏](reverse-engineering/koone-receiver-controls-macros.md)。

## Ninjutso 固定档位表 · 2026-10-21

既有九个端点在当前1–4个启用档均为合法联动值、停用字全部为零时，使用共享整表编辑器，档数固定。观察到50 DPI时如实显示，使用显式逐档能力允许修复到原100起步的合法范围；不能请求写入50，最后一个50修复并回读后才显示整表。非零停用字仍禁止所有DPI值编辑，独立活动档切换保留。原有宏、身份、profile和完整配置比较继续执行，详见[来源与验证](reverse-engineering/ninjutso-fixed-table-20261021.md)。
