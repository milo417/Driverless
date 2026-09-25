# 现有驱动的功能差距与下一份证据

> **历史核对（2026-09-09）**：下文保留当时的25家族状态，含后续已补齐的旧缺口。**2026-09-10 新增支持见[本轮当前功能矩阵](mouse-feature-coverage-20260910.md)**；请以新矩阵及其来源、验证范围判断当前实现。

核对时间：2026-09-09（主流品牌、EloShapes 补充与官网协议批量实现已合入）。对象为当前工作区的 25 个注册运行时家族，依据是实际会话方法、能力发布代码、[新抓取清单](official-source-inventory-20260909.md)与四组 Fable 原稿及已完成的继续复核。本页是交付范围核对，不是新一轮完整源码审计，也不增加实机验收。本轮已接入项已与当前会话/能力代码及对应来源说明核对；上一批全局 harness 已完成；本次两小时继续工作的最终回归单独记入验证记录。这里不把来源审阅、定向测试或代码存在写成全局/实机通过。

“已接入”表示已经进入共用会话/控件路径；它不保证所有同品牌型号、固件和连接方式支持。“官网有、未接入”指已找到对应页面或协议功能；“证据不足”指尚不能确定该功能适用于当前端点，或没有建立完整读写闭环。两者不能合并成一个未经限定的缺失功能数量。完整厂商脚本、安装包和临时输出仍保留在忽略目录，来源哈希与提取事实进入仓库。

## 25 个运行时家族

| 家族与准确范围 | 当前已接入 | 官网有、当前未接入 | 证据不足及下一步精确入口 |
|---|---|---|---|
| **Valkyrie M5 / M5 Lite / M5 Pro**：`374a:a321/a318/a328` 有线，运行时四个明确型号 ID | 已启用 DPI 档、活动档、回报率；M5/Pro 的可读 LOD、直线修正、Motion Sync，完整保留八槽 X/Y/RGB | 档数调整、颜色编辑、按键、宏、配置生命周期 | 六档 SET 不能覆盖仍启用的第七/八槽；接收器与其他 Valkyrie 型号另行确认。[实现](valkyrie-m5-runtime-20260909.md) |
| **Scyrox**：`3554:f5f4/f5f7/f517` 接收器、`f5f6/f515` 有线；CID 62 与17个明确MID | 3950/3955 对应布局的逐档 DPI、活动档、回报率，来源允许且实际可读的 LOD、消抖、Motion Sync、直线修正、休眠及性能组 | 按键、宏、颜色、档数和配置生命周期 | 3955 未命名分支保留 MID 标签；不推广为猜测的商业型号，接收器逐次核验身份。[批量范围](web-brand-batch-20260909.md) |
| **Darmoshark**：16个官方产品定义确认的 `1915` 有线端点 | dms/dms_v2 的1–5档独立 X/Y DPI 表、活动档、回报率、LOD、角度、消抖、休眠、Motion Sync、直线修正、性能与滚轮组；v2另有DPI颜色 | 接收器转发、按键、宏、灯光模式、配置生命周期 | 接收器与旧 B3/B5 协议不继承此范围；高回报率要求性能模式，配置修改后独立回读。[批量范围](web-brand-batch-20260909.md) |
| **KO-ONE**：`373e:006a` 有线、`006b` 接收器；写入须匹配固件 payload `01 07 01 0e 00 6a`、profile 1、target 2 | 两端点当前 DPI、回报率；有线另有逐档 DPI、活动档、LOD、消抖、Motion Sync、直线修正、角度、休眠、六档 RGB、ripple、竞技模式、滚轮方向/窗口、26 固定动作、93 个键盘 usage 和有限单修饰键绑定；本批新增有线 DPI Lock 参数编辑 | 宏、配置生命周期；接收器的更多设置 | DPI Lock 仅按已确认有线范围开放，参数 50–30000 DPI、步进 50，X/Y 同值；其他型号开关和宏仍需独立证据。见 [按钮动作](koone-button-actions.md)、[锁定来源](../../research/protocol-extraction/koone-dpi-lock-source-facts.json) |
| **Logitech HID++**：原有 G102/G203、动态发现；新增 7 个接收器与 6 个有线端点 | `2201` 当前 DPI、`2202` 独立 X/Y/LOD、`8060/8061` 回报率、软件控制/板载模式切换；接收器先探测槽位并读取实际鼠标身份 | 灯光、宏、板载配置内容与持久化写入 | 已补上此前缺少的接收器地址路由。当前编辑是活动配置，不写板载存储扇区；[来源和验证](logitech-receiver-runtime-20260909.md) |
| **CompX LAMZU/WLMOUSE**：21 个已准入 classic 型号行、49 个精确端点 | 原有 DPI、回报率、传感器控制、RGB、X/Y 开关及完整 DPI 表；本批新增 Standard/Hyper/20K FPS 耦合模式、25 种主按键固定动作、键盘组合、两品牌 DPI Lock 和 LAMZU 连点参数 | 宏；WLMOUSE 特定接收器灯效/组合键 | 模式按各自目录/固件开关开放，逐步 SET 并独立回读。按键只来自各自五个主按键菜单；WLMOUSE 不开放 LAMZU 连点。见 [本批来源与实现](compx-classic-performance-buttons.md)。LAMZU 官方 UI 虚拟设备试验已得到 10 帧一致的 SET，仍非实机验证 |
| **Finalmouse**：ULX `361d:0100` 接收器；SLX `0300/0301` 接收器、`0310/0311` 有线 | 当前 DPI、回报率、LOD、Motion Sync、Bhop；新增接收器 LED 和 SLX 左右 TMR 模式/触发行程。ULX Bhop 仍要求可解释的 ≥8.0.3 固件；见 [实现](finalmouse-advanced-controls.md) | 完整配置切换/名称/启用，不能合并为普通 DPI 档位；其他click模式须继续核对型号 | LED 和 TMR 已完成明确型号GET/SET与独立回读；有线不查接收器灯，ULX不开放SLX TMR。MSP未知或当前行程不可解释时隐藏相应写入，不使用官网UI默认值。完整配置需覆盖所有联动设置。PerfectPolling 是说明页，CMD18 是 Bhop 窗口。 |
| **Razer**：64 个协议端点均为浏览器候选；实际 GET 确认能力 | 原有 DPI、活动档、回报率、电量和 Smart Tracking 高度；本批新增独立 X/Y DPI 表及 1–5 档、1–15 分钟休眠、低功耗阈值、接收器三灯配置、固件条件允许的旋转角度 | Smart Tracking 启用/模式和非对称抬起/落下；按键、宏、其他灯光、配置 | 旋转遵循官方 mouse firmware 严格版本比较，保留独立 enabled/角度；阈值按实际回报率开关；三灯仅 `00e6`。普通型号已使用独立当前 DPI GET/SET，档位表为可选；Mouse Feature 可由 Chromium 访问，已移除此前错误门槛。非对称 GET/SET 索引冲突仍未解决。见 [电源与 DPI](razer-product229-power-indicators-dpi.md)、[旋转与固件](razer-product229-rotation.md) |
| **Pulsar vMouse**：历史 eS Xlite `3710:9604/5602` | 原有 DPI、活动档、回报率、LOD、Motion Sync；本批新增直线修正、−30..30° 角度、Standard/Gaming 传感器模式及逐档 RGB | vMouse 的 debounce、sleep；cMouse 现由独立运行时提供 | 历史固定 vMouse 脚本已建立本批 UI→GET/SET 契约。所有可选读结束后重新核对全部 DPI、回报率、连接/配置/固件，解决尾部读取期间状态变化。当前官网不再路由 vMouse，不能把历史范围推广到 cMouse。见 [vMouse 控件](pulsar-advanced-controls.md) |
| **Ninjutso Sora V2**：鼠标 AE11–AE16、接收器 AE1C/AE8C/AE8A；核验配对身份 | 原有 DPI、活动档、回报率、LOD、Motion Sync、Slam-Click；本批新增 AE14/AE15/AE16/AE8A 的 −30..30° 有符号角度 | System Mode；配置、按键、宏、复位/配对 | 官方桌面 1.0.8 的独立 GET 符号扩展解决 3950 角度，3395 不继承。System Mode 的 SET 1/2 与 GET `===1` 冲突仍存在。见 [来源与实现](ninjutso-advanced-controls.md)。未启用 DPI 槽非零时仍禁用会清空它们的逐档写入 |
| **EEPROM16 ATK/VGN**：ATK 已知 CID/MID；VGN F2 Master `3554:fb56/fb57`、CID 109/118 与已映射 MID | 原有 DPI、活动档、回报率及身份限定传感器/休眠/消抖；本批 ATK 新增 Basic/Competitive 传感器模式、CID1 的 Competitive MAX 和 ripple | 其他性能、灯光、按键须按型号页面核对 | 已确认 ATK 181/6 性能行、169/10 功能行及配对校验，完整保留同一行中的休眠和其他标量。非 CID1 的 MAX 依赖外部固件表，当前不推广。VGN angleValueState 仍需型号启用证据。见 [实现](atk-vgn-write-support.md)、[来源](../../research/protocol-extraction/eeprom16/control-facts.json) |
| **Endgame**：OP1 8k `3367:1964`、XM2 8k v2 `1980` 有线 | 逐档 DPI、回报率、Motion Sync；OP1 1/2 mm LOD；XM2普通模式0.7–1.7 mm、Glass Mode 1/2 mm LOD及 Force max Sensor FPS；全1024字节配置比较 | 按钮等native功能需逐项提取，不能将SDK/社区名称直接计为已还原功能 | 当前配置不报告活动档，故不提供当前DPI/活动档切换。XM2完整apply路径的body[9]/mode[111]和body[113]映射已确认，未知模式/代码保留；单独selector的另一编码不能混用。下一步研究按钮记录/GET和保留边界。[实现](endgame-write-support.md) |
| **Keychron M6**：`3434:d060` 有线、`d029` 接收器仅一个活动 `d060` | 原有当前/五档 DPI、活动档、回报率、1–240 分钟休眠；本批新增 1/2 mm LOD | 按键时序、其余传感器字段、灯效、按钮/宏 | 当前 M6 配置与状态字段确认 LOD=1/2；B3/42 SET 保留其余 B4 传感器位，独立 B4 GET 验证。0/3 未知代码隐藏并保留。见 [实现](keychron-m6-write-support.md)、[LOD 来源](../../research/protocol-extraction/keychron/m6-lod-source-review.json) |
| **G-Wolves**：GW_056 `33e4:5608/5617` 由 CompX 页面分支服务；`5618` 为独立有线 Output8 EEPROM 运行时 | GW_056 完整 X/Y DPI 表/数量/活动档、回报率、LOD、Motion Sync、直线修正、角度、休眠、四段消抖/预设、SPDT、竞技、抬起消抖、滚轮等级/消抖、七档颜色、DPI 灯效、32种固定按钮动作、101个usage/修饰键组合；精确固件00 00 09 04 56 08另有三个宏槽完整生命周期；5618 只有当前活动档 DPI 与回报率；见 [GW_056 字段](../../research/protocol-extraction/gwolves/gw056-controls-source-facts.json)与 [5618 实现](gwolves-write-support.md) | GW_056 其他固件的宏、复位/刷写流程尚未接入 | 0.0.9.4固件已补齐分配、删除与14条绑定记录修复，因多块分配缺陷限制为≤4090字节单块；见 [宏生命周期](gwolves-gw056-macro-lifecycle.md)；下载固件链接不等于刷写流程，SDK profile 方法不等于该页面提供切换。GW_056 ripple 还缺 UI 调用；5618 要查 SDK `Get_Device_Eeprom_Buffer` 所属类的实际实例化与 JM_056 路由，再决定是否能扩展旧地址表；不能把 5608/5617 的功能直接移给 5618 |
| **SteelSeries Rival 3**：`1038:1824` 有线、固件 0.81 | 当前/逐档 DPI、回报率；本轮活动档切换已接入，保留五个存储槽/档数/DCPI/回报率 | DPI 档数调整已有官方 setter，但完整未启用槽行为尚未确定；按钮/灯光等仍需产品资源逐项还原 | 查已解密 `rival-3.edevice`（SHA `1057127f…`）的 dpi setter 模板，以及 firmware `0x1108` 是否复制 count 之外的槽。Aerox 3 是另一协议/描述符，不是 Rival 3 的漏项；其 DPI GET 尚不完整。[实现](steelseries-round2.md)、[native T4/T8](../../research/notes/audit/fable-source-instructions-20260909/native-components.md) |
| **Keychron Nape**：`3434:0440` 有线、`d026` 接收器仅一个活动 `0440` | 原有 DPI、活动档、回报率；本批新增当前层方向 0–315°、步进 45° 和活动层切换，保留其他层方向 | 手势、tap-hold、combo、profile 等记录功能 | 官方 Launcher 已确认 layer0 用 A7/34、其他层用 A7/39；A7/2D 切换层。当前 A7/20 必须等于活动层 A7/38，完整前后快照不接受矛盾状态。见 [来源](../../research/protocol-extraction/keychron/nape-orientation-source-review.json)、[实现](keychron-atk-vgn-round2.md) |
| **K-snake X11**：`a8a4:2255` USB、`a8a5:2255` 接收器 | 当前/逐档 DPI、活动档、连接限定回报率、LOD 与有限按钮动作 | 宏和未解释的按键扩展 | GET 没有已确认 nonce/echo，按实际配置字段和重复查询验证，不能声称回复具有强关联认证；见 [实现](ksnake-x11-implementation-20260909.md) |
| **Zaunkoenig M2K/M3K**：`0483:a3cf/a462` | DPI、回报率、型号对应 LOD、直线修正、左右键交换 | 复位、固件升级 | 官方 parawizard new v0.8 格式，修改对应位并保留其他位，独立完整配置回读；见 [实现](zaunkoenig.md) |
| **Glorious Model O Eternal**：`3794:a000` | 明确选择存储配置 1–3、逐档 DPI、回报率 | 活动配置切换、其他传感器/按钮/灯光字段 | 一次浏览器设备选择返回的两个配置接口按 Feature4/5 路由；不按设备名称拼接。完整保存其他配置内容；见 [实现](glorious-eternal-runtime.md) |
| **Pulsar cMouse**：62 个官方 USB 端点候选，CID/MID 决定 x1、3950、3955 格式 | 当前/逐档 DPI、活动档、回报率、逐档 RGB、有效回复提供的消抖、Motion Sync、直线修正 | 按键、宏、更多传感器和配置功能 | 不把 62 个端点当作 62 个型号；[来源与实现](pulsar-cmouse-20260909.md) |
| **MCHOSE M HUB**：19 个型号定义、26 个鼠标/接收器端点，VID 3837/5253 | X DPI/逐档、活动档、连接限定回报率、消抖、休眠、LOD、Motion Sync、直线修正 | 按键、宏和其他配置生命周期 | GET06 识别实际鼠标，GET67 保留完整配置及独立 Y；[本批实现](mainstream-recheck-20260909.md) |
| **Corsair NXP**：NIGHTSWORD RGB 1B1C:1B5C | 当前/逐档 DPI、活动档、直线修正、原始抬升等级；回报率/固件只读 | 其他 Corsair 型号、回报率写入、Sniper 档编辑、灯光/按键 | GET DPI 大端、SET 小端，保留每档 RGB/独立 Y；当前配置修改，回报率 SET 会 USB 重新枚举，尚未开放；[本批实现](mainstream-recheck-20260909.md) |

| **ASUS ROG 有线**：Keris `0b05:195c`、Gladius II Origin `1877/18cd` | 当前/逐档 DPI、回报率；Gladius 另有活动档切换 | 其他 ASUS 型号、Omni 接收器、按钮/灯效/宏 | 两份公开实现确认型号步进，完整设置 GET、SET＋SAVE 后回读；Keris 不推广 Gladius 切档字段。[实现](asus-wired-runtime-20260909.md) |
| **ROCCAT Kone EMP**：`1e7d:2e24` | 当前/逐档 DPI、活动档、回报率 | 其他 ROCCAT 型号、按钮/灯光及配置切换 | 当前配置完整校验和记录保持，Feature4 只选择读取配置，Feature6 一次设置写后独立回读。[实现](roccat-kone-emp-20260909.md) |
| **Rapoo VT_nrf54L**：VT0/VT3S/VT3 `24ae:4610/4611/4612` 有线 | 当前/逐档 DPI、活动档、125–8000 Hz 回报率 | 接收器、其他 Rapoo 协议、按钮/灯光和配置切换 | 每个 EEPROM 字段写后核对完整范围与当前配置；独立 Y 保持。同值双轴需要两次已确认写入。[实现](rapoo-vt-20260909.md) |

GW_056 出现在 G-Wolves 行是为保持品牌功能清单易读；它实际复用 CompX 运行时。注册表的 22 个组件数量不因此变成 23，也不能换算为完整支持的品牌或型号数量。

## 扩展研究不能混入当前完成范围

两个未注册研究组件（Attack Shark 两种分支）及其他新候选不计入上表“已接入”。K-snake、Zaunkoenig 和 Glorious 已完成本批运行时接入，范围如上。[EloShapes 批量候选](../../research/artifacts/eloshapes-batch-20260909.md)新增 21 个型号的来源映射，MCU 标签只用于安排后续源码分析，不能单独决定协议。

- Rapoo VT_nrf54L 三个有线端点已接入；接收器身份和其他协议家族仍待接入。重新访问 EloShapes 后找到的 Incott、Valkyrie M5、Scyrox、Darmoshark 与 Zaopin 入口见 [其他品牌补充](eloshapes-other-brands-20260909.md)。
- MCHOSE 已按官方 M HUB 完整型号表及实际 GET06/GET67 接入，DPI X 编辑保留独立 Y；按键、宏和更多配置功能仍待接入。
- G HUB/原生 Razer：取得并静态提取安装包不等于运行厂商驱动、完成 Fable 审计或建立 WebHID 能力。后续取得的 26 MB QMK 脚本等没有追加入已经冻结的 Fable 输入。

## 整理后的入口与实现顺序

- [整体驱动与面板方案](../driver-panel-plan.md)：页面职责、共用架构、本轮交付、后续执行顺序和实机范围。
- [统一控件说明](../shared-device-controls.md)：注册表、共用语义操作与各家代码入口；本页补充逐家未完成清单，冻结版本的旧说明不覆盖后续实现。
- [本轮来源执行入口](../../research/notes/audit/fable-source-instructions-20260909/README.md)：四组原稿、固定输入、失败状态；READY 是建议，不是完成标记。
- [原生 G HUB/Razer 静态研究](native-ghub-razer-20260909.md)：已取得包、未取得模块、尚未建立的运行与桥接路径。
- [验证记录](../verification.md)：按批次区分合成协议测试、真实浏览器和硬件操作；本轮最终全局结果已回填，不累加历史批次与复验计数。

本批已补齐 CompX Hyper/Tracking、Ninjutso 3950 角度、Nape 方向/层切换、M6 LOD、XM2 Force max Sensor FPS、KO-ONE DPI Lock 和 Razer 电源/旋转等控件。下一轮仍需处理 Ninjutso System Mode、Razer Smart Tracking 模式/非对称高度及各家宏/板载配置，并补齐精确型号、GET/SET 和保留语义。

本轮 T6 已实现，VGN 消抖范围也已由官方来源解决，不再列为进行中或缺证。GW_056 与 5618 保持独立分支。SLX TMR 的实际类型/路由结论见下方更正；Fable 原稿填反的表格保留原文，不能反过来覆盖独立来源结果。

## 硬件与原生运行边界

既有 [KO-ONE 实机验证](koone-live-debug.md)仅覆盖明确记录的 `006a/006b`、固件/profile 和读写恢复操作。有线的逐档/切档、若干性能值及侧键 4 映射有单独记录，接收器高级参数没有继承这些结果；本轮新增 RGB、波纹、竞技与滚轮未增加实机验收。

GW `5617` 只确认过真实 Feature 0 / 64 字节描述符，[来源核对](gwolves-htxu-5617-evidence.md)没有把该观察写成回复或写入验证。用户确认 Finalmouse 接收器可用的记录，不证明后来接入的 Bhop/TMR/LED 已实测。其余本轮新增项依据静态官方材料与合成 HID；真实浏览器操作合成设备也不构成物理设备验收。未验证断电持久化。

G HUB、Synapse 安装器、App Engine 与产品模块已作静态提取；没有安装或运行这些厂商程序，没有建立新的原生服务连接或本地桥。现有 HID++ / Razer WebHID 路径与完整原生驱动接入分别记录；后续Fable只对固定补充材料完成来源复核，不代表完整原生接入或最终生产代码通过审计。

## Ninjutso / VGN 本轮独立复核

06:41 UTC 对实际生产代码和新抓取原文复核，未发现实质问题。Ninjutso 的 opcode 36 使用 report 5、31 字节、byte 6=1、level 0/1/2，回读 raw[34]；3950 UI 虽以 `[2,1,0]` 排列，但标签按值 `s` 索引，仍为 0=低、1=中、2=高。VGN 的 `jm` 分支在 169/177 写两字节校验对；消抖仅 `[0,1,2,4,8,10,15,20]`，ripple 仅 0/1，保留固定 CID/MID 门槛；ATK ripple 仍未开放。

两个新增组的方法在调用时取得标量，调用方后续修改参数对象不会改变排队值。写前比较调用时完整快照，写后独立读取并比较所有既有保留字段；未知原始值隐藏控件但仍参与比较。定向复验为 Ninjutso Slam-Click 17/17、VGN 新增控制 16/16；这是作者完整 80/102 用例中的复验，不累计为额外唯一用例。没有进行新的实机操作。

## Finalmouse TMR 类型与 UI 门槛更正

[独立来源记录](../../research/protocol-extraction/finalmouse/tmr-family-source-review.json)保留五个完整脚本哈希、实际 URL 和 UTF-8 字节定位。`ZBMmZATE.js` 的 `r`（导出名 `i`）只接受 `slx_dongle` / `slx_mouse`；`Do-R1UTi.js` 导入为 `_t`，在 `pollMouse` 中据此请求 click mode、actuation 和 MSP。连接器 `B8wiu7R1.js` 把 `361d:0300/0301` 映射为 SLX dongle、`0310/0311` 映射为 SLX mouse；`0100` 为 ULX dongle。`nodes/2.DoOFwEnu.js` 的 `/tmr-ds` 路由设为 `family:"slx"`，未连接返回 no-device，ULX 返回 wrong-family。此路由和 TMR 组件没有另设固件版本下限。

TMR 页面左右分别选择 Mechanical/Analog（0/1）；Mechanical 时禁止编辑 actuation 输入。显示范围为 0.01–0.4 mm、步进 0.01，但它通过依赖各侧 MSP 的分段函数转换为协议微米值，不能直接乘 1000。官方 UI 对未知 mode 默认显示 Analog，对未取得 MSP 在等待 2 秒后默认 700 µm，并可能显示 0.3 的默认值；这些不是硬件回读事实，不可作为未来 Driverless 写入准入。切为 Analog 仍可能因该侧未校准而失败。这段是先前来源裁决；后续已按实际MSP接入SLX TMR，见 [当前实现](finalmouse-advanced-controls.md)。

## Fable 与前一批退出状态（保留历史）

真实 `claude-fable-5-1` 完成的原稿只有四组：[native/components](../../research/notes/audit/fable-source-instructions-20260909/native-components.md)、[model-specific](../../research/notes/audit/fable-source-instructions-20260909/model-specific.md)、[structured](../../research/notes/audit/fable-source-instructions-20260909/structured.md)、[expanded](../../research/notes/audit/fable-source-instructions-20260909/expanded.md)。第五组交叉核验因 API 429 会话额度失败；原生补充任务在第一次请求即 429，没有读取来源或输出审计。状态、原文和来源清单见 [execution.json](../../research/notes/audit/fable-source-instructions-20260909/execution.json)；没有替换成其他模型并署名 Fable。

本研究分支启动的官网 crawl 与两个 Fable 启动进程均已结束，06:30 UTC 的进程核验未见这些命令残留。原始响应、冻结快照、成功原稿与失败日志全部保留。没有运行厂商程序或进行新的实机 HID 操作。


## 前一批最终全局验证（本次续作前）

最终整合代码的协议 harness 662/662、应用 293/293、服务端 38 通过及 1 项 PostgreSQL 环境测试跳过，0 失败。类型、构建、浏览器及准确计数口径见本轮[验证记录](../verification.md)。本页不将局部复验视为全局完成；早期冻结代码审计、后续四组来源研究、Codex 独立实现核对和当前全量验证各自保留范围。

## 两小时继续复核

新的真实Fable 5.1 Workflow已完成：A复核四组旧报告，B追踪Razer原生/网页路径，第三组综合交叉核对；共224次只读工具调用。原稿和精确模型/输入范围见 [本次Fable记录](../../research/notes/audit/fable-continuation-20260909/README.md)。此次使用冻结来源，没有审查后来加入的GW 0.0.9.4固件及全部最终生产代码；旧429失败日志保持原样。

当前续作的第二轮完整协议 harness 为721/721，应用311/311，服务端38通过、1项真实PostgreSQL环境跳过，合计1070通过、0失败、1跳过。完整计数与范围见[当前验证记录](../verification.md)。新增SUPERLIGHT 2按键追踪只提供下一步来源入口，缺失环节见[G HUB后续](ghub-followup-20260909.md)，未开放新的按键写入。

## 本批直接源码分析与官方虚拟设备试验

14:38 UTC 起的批量工作单独记录在 [本批交付](../../research/notes/audit/direct-batch-2h-20260909/README.md)。本批未使用逆向 skill 工作流；最终代码与验证不归入先前 Fable 的只读结论。官方 LAMZU 网页程序在隔离浏览器中操作 JavaScript WebHID 模拟设备，属于新增的官方客户端互操作证据；它不改变任何实机或断电持久化验证等级。
