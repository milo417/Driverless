# 驱动来源重新搜索与 REA 复核 — 2026-10-11

这次重新联网检查了项目的驱动来源、当前厂商发布物和 OpenMouse 最新仓库，并下载原件重新分析。结论有所变化：OpenMouse 已显著扩展；Finalmouse 当前发布代码包含新的配置路径；EWEADN、Delux 当前服务器提供含源码正文的 source map。另一方面，Darmoshark 主程序和 OpenMouse 的 Ninjutso 驱动没有变化，不能靠刷新版本关闭原先的宏协议缺口。

这是来源与静态协议研究，未修改生产驱动、运行安装器或操作设备。下文明确区分已下载、已静态分析与尚需深入逆向的材料；“未找到源码”只指本次检查的来源。

## 本轮实际取得什么

| 范围 | 实际结果 | 边界 |
|---|---|---|
| Web 来源 | 57 个配置来源，加 Ninjutso 中国站；共 58 个来源条目、40 个来源分组 | 分组包含同品牌不同入口，不是 40 个独立品牌 |
| 原始响应 | 1,256 个唯一 URL，1,071 次成功下载，185 个失败；成功响应共 228,422,288 字节 | 失败包括静态引用的 404，不代表整个品牌不可获取 |
| 响应验证 | 1,071 份文件重新计算 SHA-256，全部匹配；108 个资源 URL 实际返回 HTML | 已将 HTML fallback 排除出代码材料统计 |
| 排除 fallback 后 | 872 个 JS、25 个 JSON、7 个 source map、3 个 WASM，另 56 个无扩展名入口 | JS/JSON 包含界面、框架、型号资料，不全是协议实现 |
| source map | 7 份有效 v3 map；展开 1,278 个 `sourcesContent` 条目，1,271 个唯一内容哈希，含重复项 8,911,364 字节 | 厂商提供的源码对应关系，未独立复现其构建 |
| 原生路线 | 原清单 19 品牌，加 Razer；下载 27 个包/模块及 1 份 iCUE 元数据，约 1.13 GB | 部分路线仅核当前链接；大型原生程序尚未全面反编译 |
| OpenMouse | 两个仓库固定 HEAD 源码包、完整树和比较记录 | 应用依赖的 npm 发布版本不能默认等于协议仓库 HEAD |
| 其他公开资料 | libratbag、Solaar、ckb-next、Keychron ZGM、Logitech cpg-docs，另核官方 SDK | 灯效/游戏集成 SDK 不等于鼠标配置协议源码 |

与 `research/artifacts/official-web-acquisition-20260909.json` 比较，排除 HTML fallback 后有 **293** 个响应与旧内容哈希相同、**54** 个在相同 URL 下变更、**616** 个为本轮新观察到的 URL 与内容。这是字节比较，不是新增功能计数。递归抓取有深度与每品牌上限，另外记录了 546 条跳过引用（含重复引用），没有声称穷尽互联网或所有历史版本。

原件与逐 URL 状态保存在 [Web manifest](../../.mouselab-local/rea-refresh-20261011/web/manifest.json)、[响应验证与新旧哈希](../../.mouselab-local/rea-refresh-20261011/web/validation.json)、[展开源码索引](../../.mouselab-local/rea-refresh-20261011/web/recovered-sources/index.json)。原始厂商代码及大包仍在忽略目录中；可版本管理的摘要是 [研究索引](../../research/artifacts/rea-network-refresh-20261011.json)。

## OpenMouse 当前仓库改变了哪些判断

| 仓库 | 固定 HEAD | 本项目比较基线 | 差异 |
|---|---|---|---|
| [openmouse](https://github.com/OpenMouse-Project/openmouse/tree/bfc5d81be482a46d34616641336720f88ce3cdad) | `bfc5d81be482a46d34616641336720f88ce3cdad` | `02cfaebae97f42f09c201aa881e74a0965230279` | 领先 464 commits |
| [mouse-protocol](https://github.com/OpenMouse-Project/mouse-protocol/tree/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94) | `a2e4aa5fc21a844601fba1fe3611f1dc368f2a94` | `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` | 领先 233 commits |

协议仓库完整 tree 从 241 增至 479 个 blob：新增 240、删除 2。registry 从 49 增至 80：新增 32 个 client，移除旧 Keychron M6 client，由四个 Launcher 分支接替。注册项包含键盘和同品牌多种传输，不能写成“80 个鼠标”。当前应用支持表共 663 条，状态分别为 supported 142、likely 100、driver 46、unknown 32、pr 8、bridge 14、quickwin 1、pending 320。支持表声明不等于本项目实现或实机验收。

有价值的协议证据：

- **Incott**：新增 driver、测试及实机 captures。`0x82` 独立 X/Y 读取需要同时核对请求轴与回复轴；宏上传为 8-byte Feature header 加十个 32-byte OUTPUT report（ID `09`）。宏长度表达式曾被反混淆工具误读，实机 buffer 才纠正；但没有建立宏 GET/ACK，仍不能据此开放要求独立完整读回的宏编辑。[实机记录](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/docs/incott-testing.md#L1149)
- **MCHOSE**：明确区分新增 A7 V3 的 `0x4d` OUTPUT 协议、A5 Gen1 的 XVI 协议与现有 M HUB V2。V3 写入尚未实机验证，A5 Gen1 的 4K 路径也不能跟随其他路径自动提升。V2 的按钮读取、宏名称与时序资料在旧基线已经存在；这次确认其内容，不能将其记为新增。[V3 边界](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/mchose/v3-hid.ts#L47)
- **Logitech**：当前树有完整的 profile/sector/CRC/宏引用处理，但其中相当部分在旧基线已存在。本轮明确新增关注点是 format 8、模拟按键 profile 持久化及 C0A9 USB report-rate 例外；不是“现在才有宏与板载配置”。适合按设备格式及真实捕获逐项复核。[格式实现](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/logitech/onboard-profiles.ts#L41)
- **Ninjutso**：`hid.ts` 与 `index.ts` 相对 `3e044` 的 Git blob 完全相同，未增加按钮/宏实现。旧 catalog 已有 Sora V3、TEN/TEN AIR 的部分 PID，不能当本轮新增。[当前 driver](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/ninjutso/hid.ts)
- **Pwnage / AULA / Darmoshark**：完整 registry/tree 仍无相应运行时 driver。应用中的 pending/unknown 条目不能补上本项目的协议缺口。

应用 HEAD 固定 `@openmouse/protocol` **0.31.0**，对应 tag commit `83e59811fc46a56137a22b8e5674258399613126`；协议 HEAD 对应最新发布 **v0.33.0**，多两个 ATK A9 Plus NearLink 身份/连接与 sensor-mode 提交。两个 HEAD 未完全集成。协议 HEAD 的 package 字段仍是 **0.1.0**，不能用该字段推断实际发布版本。当前协议仓库新增许可证声明 `AGPL-3.0-or-later`，此次只做事实研究，未复制实现。

应用 README 还明确提到 Chrome 153+ 对 Razer 配置接口的保护及 Bridge 路径。这是需要重新核查的浏览器边界，不能继续直接套用九月的可达性结论；本轮未亲测该浏览器行为。[固定 README](https://github.com/OpenMouse-Project/openmouse/blob/bfc5d81be482a46d34616641336720f88ce3cdad/README.md#L85)

完整上游比较、逐项链接与精确新增清单见 [OpenMouse 复核](../../.mouselab-local/rea-refresh-20261011/openmouse/summary.md) 和 [机器比较结果](../../.mouselab-local/rea-refresh-20261011/openmouse/comparison.json)。

## 厂商当前字节与 REA 分析

### Ninjutso：网页和桌面存在具体字段冲突

重新获取了 [全球面板](https://www.ninjaforce.co/) 和 [中国面板](https://ninjaforce.ninjutso.cn/)。当前 `BiYPX5p0.js` 明确包含按钮分包、宏 ID 去重、Feature 7 的宏上传以及 Feature 16 的宏读取；读路径仍受目录中已绑定槽位限制。主机侧的去重与调用顺序不能证明设备固件会自动更新宏目录。

当前网页配置模块 `CmYbJtZK.js` 无条件把 `slice(26,54)` 当按钮区，同时在 3950 分支读取 byte 26 为角度。已有桌面 1.0.8 原件 `createSoraV2-DL6g5ddD.js` 则对 3950 从 `slice(27,55)` 读取按钮。当前网页不是独立、无冲突的修复证据。需要相同 PID、固件与响应样本才能裁决，不能仅按发布日期选择一方。

两份新网页模块均经 REA 重新静态解析，0 parse failures；原件哈希、偏移与上下文见 [字段观察](../../.mouselab-local/rea-refresh-20261011/analysis/manual-observations.json)。这是对客户端实现的观察，未证明真实设备字节布局。

### Finalmouse：确有协议层变化

旧协议 chunk `Do-R1UTi.js` SHA-256 为 `5e9ae6ea31c1a47e52ff202a1041cdfbf7a24d8a5db9239610f17b10bdc26ea6`；当前 `idjvmUDg.js` 为 `8a78acbf01f69f855eb0ca089db04709c30812ac876c67fd803522c8edcd11c2`。两个模块均经过 REA 静态解析与版本比较。

REA 稳定身份比较返回 added 46 / removed 52 / changed 0，但压缩标识符及依赖名称变更影响匹配，不能解释成“新增 46 项功能”。独立静态比较已找到 CLICK_MODE 扩展、TMR calibration/capture 与 LOD 编码分支变化；具体字段和型号边界见 [Finalmouse 差异复核](../../.mouselab-local/rea-refresh-20261011/analysis/finalmouse-delta.md)。

独立比较中 62 个命令枚举值完全一致，244 个旧函数中 227 个有结构对应。CLICK_MODE `0x1f` 新路径把原来两个 mode 字节扩展为四字节，加上左右 release 参数；LOD 新分支依据设备类型，不能误称固件判断。当前依赖虽含 `1.1.1` 版本检查 helper，仍未找到它约束这些写入路径的调用证据。另发现 capture 状态解析器检查最小 38 字节、实际读取 39 字节的静态边界疑点，未执行或实机验证。

### G HUB：新原生样本、未变的 preload，以及 REA 的识别边界

G HUB 从旧 `2026.5.939708` 更新至官方 `2026.6.981214`。新 `lghub_agent.exe` 为 97,271,448 字节，SHA-256 `1fe8d2e0da5acea8829eb96fcf65e8b7efa4f03a5eff53ffae15469de6c9a22b`；ASAR 与 main/app bundle 也已换版。但 `preload.bundle.js` 的 SHA-256 仍为 `e17250fa6cc8ec9690ff3340baf4aaff591497e321992755f3225ec95ca86c36`，与旧文件逐字节相同。

本轮 REA 对 preload 解析成功，但 Electron API 计数为 0；人工查看原始字节可直接看到 `ipcRenderer` 和 `contextBridge.exposeInMainWorld`。这说明此 bundle 的包装/别名解析没有闭合，不能把工具的零计数当成接口不存在。语义 coverage 标记 unknown，640 个 semantic unknowns 被保留。

新版大程序只完成归档展开、PE imports/CLR/debug 引用与导航索引，尚未沿原生调用图恢复 `0x2202` / `0x8110`。数字字符串出现在 SVG 坐标或 webpack module ID 中也不构成特征证据。官方 [cpg-docs](https://github.com/Logitech/cpg-docs/tree/f9107a4e3190d798f9be8c5d596f255f5e5741d2) 目前取得的文档仅覆盖 framing 与 IRoot，没有填上这两个特征的资料缺口。

### source map 与没有变化的材料

EWEADN 当前 map 中实际含 `mouseService.ts`、`commonApi.ts`、`zhanli/macroUtility.ts`、动态灵敏度 codec、设备匹配与传感器规则。它们与 Delux 的应用 map 已展开并记录来源 URL、map 哈希、source index、原始名称及内容哈希。

已确认 Zhanli 动态灵敏度载荷为 **22 字节**，包含五组 uint16LE speed 与五组 Q10 gain；`0xD4` 通知解码也有明确实现。宏编码为 1 字节槽号加每动作 4 字节，槽号 0..3，并有按下/释放及循环参数。Alpha7、Z7Max 分别有精确 VID/PID 和 usage 选择条件。这些是实际 codec 与型号资料；动态导入的鼠标 transport 模块未在恢复集合中出现，完整 HID report 长度、配置 opcode、CRC、ACK 与宏目录 GET 仍未确定。详见 [EWEADN 源码复核](../../.mouselab-local/rea-refresh-20261011/analysis/eweadn-source-map-review.md)。

Darmoshark 当前 runtime、polyfills、main 三份 JS 与旧来源索引的内容哈希完全相同。重新下载没有带来新的宏生命周期证据。Solaar 固定 HEAD 与旧 pin 相同；libratbag 相对旧 pin 只多一个 ASUS TUF M3 Gen II 的设备定义，未新增后端协议实现。Keychron ZGM 仍是早期公开仓库框架，不能称已取得现售鼠标固件源码。

## 原生发布物与尚未深入部分

| 材料 | 本轮进展 | 尚未建立 |
|---|---|---|
| Razer 4.0.827 | 当前 discovery 恢复新的 manifest 地址；下载 App Engine 与 Synapse Web，核 manifest MD5，展开 ASAR/native node | 新版配置协议差异与实机响应 |
| SteelSeries GG 121 | 下载约 433 MB，展开 Engine、Aerox/Rival 型号定义及配套固件资料 | 新 GET/SET 与 descriptor 证据 |
| Swarm II 1.0.0.59 | 下载约 90 MB，展开 EXE/service/updater | 鼠标协议是否改变；发布说明主要是界面与翻译 |
| Corsair iCUE | 下载当前元数据与 19 个模块包，包含 Bragi/Legacy DLL 和鼠标型号资料 | 每型号传输与读回闭环 |
| Cooler Master 1.9.6 | 官方版本、重定向与缓存大小重新核对，旧包本地完整 SHA 重算一致 | 本轮未重新下载远端全包，不能声称当前远端每字节相同 |
| HyperX 3.1.0、ASUS Gear 等 | 当前官方版本及精确包链接已记录 | 部分大包未下载，不能称已分析新版二进制 |

完整 20 条路线、公开 SDK 的用途、失败响应以及未解析的 ATK/VXE/VGN installer 状态见 [原生分支报告](../../.mouselab-local/rea-refresh-20261011/native/summary.md) 和 [原生 manifest](../../.mouselab-local/rea-refresh-20261011/native/manifest.json)。AULA 两个 Web 入口 403，ATK 两个旧入口 TLS 证书过期；仍保存其其他成功入口，不把单一路由失败推广为整个厂商不可获取。

## 研究优先级与验收边界

1. **Finalmouse 与 EWEADN 当前源码**：优先将明确新增字段、设备条件和真实传输路径映射到本项目；区分客户端已实现与设备已验证。
2. **Incott 捕获及 MCHOSE 新协议分支**：以原始收发样本核对独立轴相关性、设备身份和协议匹配，避免把同品牌新 PID 塞入旧 matcher。
3. **Logitech 新原生 agent 与上游 format 8**：已有可重复定位的新样本，可继续做原生特征调用链；当前仍缺型号/固件对应的独立 GET、ACK 与持久化证据。
4. **Ninjutso / Darmoshark 宏**：当前重新搜索并未关闭目录与字段冲突，应保留原限制，等待能裁决的设备捕获或独立实现。

本轮运行了 REA 6.4.0 对五份孤立 JS 输入的静态分析及一次 Finalmouse 版本比较；“application complete”只表示被提供的模块范围完整，不能代表全应用或运行时完整。所有解析均 0 failures，语义不确定项保留。完整 session Evidence 已导出至 [REA bundle](../../.mouselab-local/rea-refresh-20261011/analysis/rea-session-bundle.json)，所选 summary views 也分别保存。

未运行生产测试或实机验收，因为本轮仅新增研究材料。先前 baseline 检查发现的本地 metadata/registry 不一致仍是独立工程问题；这次获取新资料没有自动修复它。
