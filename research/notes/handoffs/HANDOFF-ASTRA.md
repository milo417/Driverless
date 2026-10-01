# Driverless → Astra 交接

## 最新专项入口：DPI 与 GPT Pro 评审（2026-09-09 晚）

本次 DPI 后续工作先读 [HANDOFF-DPI-GPTPRO.md](HANDOFF-DPI-GPTPRO.md)。用户要求新对话必须查看其中链接的同一个 GPT Pro 会话；交接包括完整报告、现有修复、尚未实施的四项改造和验收边界。下文继续保留较早的项目背景，DPI 当前范围以该专项交接与主仓现有代码为准。

## 当前继续入口（2026-09-09）

后续以主仓工作区为准。9 月 7 日发布信息及下文旧范围是历史记录；9 月 8–9 日新增协议、统一控件与驱动面板仍为本地未提交改动，尚未部署。不要以旧的只读/端点表覆盖当前实现。

当前入口是 [统一设备控件](../../../docs/shared-device-controls.md)、[逐家功能差距](../../../docs/reverse-engineering/remaining-device-functions-20260909.md)与[验证记录](../../../docs/verification.md)。注册表有 13 个鼠标驱动、202 个目录 USB 端点；准确能力仍取决于身份和实际回读。本轮继续加入 GW 固件限定宏、键盘/媒体绑定、HID++ 2202、Finalmouse 灯与 SLX TMR、Razer Smart Tracking 高度、M6 休眠和 XM2 LOD。

[新的 Fable 5.1 来源复核](../audit/fable-continuation-20260909/README.md)已完成，四组旧来源报告及补充 Razer/G HUB 材料各有明确冻结范围；不覆盖本轮后来新增的 GW 固件或全部最终生产代码。旧 429 记录保留，不当作此次成功运行。

主仓本地开发预览使用 `http://127.0.0.1:4173/app`；原 4185 审阅副本的状态不可替代主仓。没有新增实机验收或线上发布。

两小时续作最终验证：协议 721/721、应用 311/311、服务端 38 通过及 1 项 PostgreSQL 环境跳过，合计 **1070 通过、0 失败、1 跳过**；类型、构建、Lint 与两份生成清单检查通过。第二轮完整 harness 的 62 个协议/测试文件哈希与当前文件一致。[机器清单](../../artifacts/controls-continuation-final-verification-20260909.json)、[浏览器记录](../../../output/browser/controls-continuation-20260909/README.md)和[本地材料入口](../../../.mouselab-local/README-controls-continuation-20260909.md)均已整理。宏草稿恢复与手机 DPI 布局问题已修复；测试空间与临时服务已清理。

新增 SUPERLIGHT 2 按键资料已连到五键双层配置、网页 RPC 和原生 0x8110 入口。按用户追加要求，本体直接解码内置鼠标动作 ID，并完成与实际 Fable 5.1 的[独立解释对比](../audit/direct-fable-comparison-20260909/README.md)：设备映射表与主机宏请求并存，按住期间保留旧映射、松开后补发；断电保存仍未知。仍缺 RPC→活动设备配置闭环与实际 feature 发现。下一步入口在 [G HUB 后续](../../../docs/reverse-engineering/ghub-followup-20260909.md)，不得据此宣称按键驱动已完成。

## 以下为 9 月 7 日交接记录

更新：2026-09-07。接续目标：在已经完成的界面与文档版本上，继续驱动逆向、协议对照和接收器对码研究。先保留当前可运行版本，再按精确设备身份逐项推进。

## 1. 从这里开始

**后续开发使用主仓：**

```text
/Users/milo/Projects/Repos/Driverless
```

本轮新版已从 final 审阅副本发布，并同步回主仓。继续驱动开发应从主仓建立新的分支或 worktree。原 `.mouselab-local/work-review/final/Driverless` 保留为 4185 端口的审阅预览，它不是独立 Git worktree，也不再作为后续开发的唯一来源。

**Git 状态：** 已发布源码目前是主仓中的未提交改动，远程 `main` 仍为 `f72b55f`。推送及远程归档标签等待用户明确授权；继续工作前不要 reset、checkout 覆盖或丢弃这些改动。云端发布和本地旧源码归档已经完成。

| 入口 | 用途与状态 |
| --- | --- |
| `http://127.0.0.1:4185` | 当前本地预览；本次已完成浏览器检查 |
| `http://127.0.0.1:4185/docs/data-and-hosting` | 新增服务器托管与用户上报图解 |
| `.mouselab-local/work-review/` 下的 `Driverless-ui-revision.zip`、`ui-revision-manifest.json` | 本轮完整源码包及大小、SHA-256、验证清单；以最终 manifest 为准 |
| `https://driverless.click` | 已上线新版，Cloudflare Worker 与 VPS API 均完成更新 |
| `.mouselab-local/archives/20260907-before-release/` | 旧 main `f72b55f` 源码 ZIP、完整 Git bundle、旧 Worker 版本及数据库备份收据信息 |
| `/Users/milo/Projects/Repos/Driverless/.mouselab-local/work-review/research/Driverless` | 早期研究交付快照，用于对照；不要覆盖 final 中的新代码 |
| `docs/UI-REVISION.md`、`docs/verification.md` | 本轮改动与验证；旧审计、验收记录继续保留为历史 |

用户随后明确授权归档旧代码并发布。新版 Worker 为 `2d364207-69b1-4332-b2d4-b6ea29214d93`，VPS 为 `api-20260907T235621157Z`；新增 PostgreSQL `0003_support_evidence.sql` 已应用，589 条来源记录不变。真实 PostgreSQL 隔离测试通过，线上页面、品牌资源、健康与新接口验证通过。发布不代表真实硬件验收，仍未连接或写入物理设备。完整记录见 `docs/releases/2026-09-07.md`。

## 2. 这轮完成了什么

- 首页改为两张可追溯的厂商原始顶部图片轮播；保留暂停、键盘操作和减少动态效果设置。统一站点宽度与留白。
- 设备目录完整加载 589 条来源记录，补齐 7 条缺失适配器记录，共 596 条、27 个品牌。品牌默认收起，独立分页；搜索/品牌常显，其他筛选折叠。蓝牙、USB 接收器与类型未注明的无线分别处理。
- 状态计数为已验证支持 0、实验性调节 3、实验性只读 21、未适配 572。这 24 条实验记录覆盖 19 个独立 USB 编号，不是 24 款实机验证鼠标。资料来源验证与 Driverless 功能状态分开。
- VIA 工作台保留读取及逐键确认、原值校验、持久写入和回读；外部键盘工具链接仅保留 VIA。连接区与 Support 直接相邻时合并重复横线，中间有提示内容时保留分区。没有添加磁轴、快速触发、键盘宏或灯光功能。
- 中英文 Docs 现有九章。新增双向请求/响应图、用户再次编辑的写入闭环、服务器托管图、用户贡献到公开摘要的流程图；均有桌面/手机 SVG、仓库内 DOT 源码与独立渲染脚本。按用户最终反馈，四类图统一由 `DocsDiagram` 组件放在单层白色卡片中，使用中性灰描边、统一内边距和图注；通信图恢复居中的双向箭头与等尺寸节点，移除悬空的请求/响应标签。中文不使用中点分隔。Docs 标题与普通说明不加横线，设置页合并重复介绍，数据表格保留分隔线。页面不显示 Diagram source 链接，不要重新添加嵌套灰框或独立图注面板。
- “关于”与“数据与托管”明确写为完全免费的公益项目。没有引入订阅、收费或捐款流程。
- CRDRAKO panel 的介绍已改为作者在官方授权合作下开发的 KO-ONE 测试版 Web 驱动，依据完整固件逆向、内部寄存器及 PAW3950 研究，并有原项目实机记录。
- 对照原 KO-ONE R11 实测配置报文，修正 profile、活动 DPI 档位、完整固件版本与查询布局。新移植仍是实验性只读，没有借原 panel 的实测结论标记本版硬件验收完成。

## 3. 驱动入口与现有边界

先读 `lib/protocols/registry.ts`、`adapter-metadata.ts`、`runtime.ts`。UI 在 `components/hardware-session.tsx`；本机授权、描述符和上报在 `lib/hid.ts`、`components/device-panel.tsx`。目录展示由 `lib/catalog-view.ts` 与 `components/compatibility-catalog.tsx` 处理。

| 实现 | 代码与证据入口 | 当前范围 |
| --- | --- | --- |
| Logitech HID++ | `lib/protocols/runtime.ts`、`hidpp-codec.ts`、`lib/protocols/README.md` | `046d:c084/c092/c09d`；当前 DPI/回报率读取和逐次确认写入。无接收器、板载配置写入或对码 |
| CompX / KO-ONE、Maya X、INCA | `compx-codec.ts`、`compx-session.ts`、`docs/compx-adapter.md` | 7 个精确 USB 候选；只读。KO-ONE 单独使用 `koone-r11` 方言 |
| Razer Viper V4 Pro | `razer-codec.ts`、`razer-session.ts`、`docs/reverse-engineering/razer.md` | `1532:00e5/00e6`；只读 |
| Finalmouse ULX / SLX | `finalmouse-codec.ts`、`finalmouse-session.ts`、`docs/reverse-engineering/finalmouse.md` | `361d:0100/0300/0301/0310/0311` 配置接口；只读，不接触固件接口 |
| Pulsar eS Xlite vMouse | `pulsar-vmouse-codec.ts`、`pulsar-vmouse-session.ts`、`docs/reverse-engineering/pulsar.md` | `3710:9604/5602`；只读，不可套给 X2F 等其它产品 |
| VIA | `via-codec.ts`、`via-session.ts`、`components/keyboard-workbench.tsx` | 协议 9–13，定义匹配 VID/PID 与 `ff60:0061`；读取、单个基础键码写入及回读 |

型号名或 VID/PID 命中不是全部条件；还会验证集合、报告 ID、长度、目标、协议版本和回复关联。未知设备、共享接收器或 bootloader 不会因目录/管理员状态改变而解锁命令。超时、取消、异常回复与断开会使会话关闭；写入失败可能发生在设备已执行之后，不做自动重试或自动回滚。

## 4. KO-ONE 原项目是优先研究入口

**作者原项目路径，已在本轮确认存在并读取：**

```text
/Users/milo/Projects/Unsorted/OpenLock/TD013_KO-ONE_8K
```

| 相对原项目的路径 | 用途 |
| --- | --- |
| `README.md` | 固件、协议、panel 与寄存器研究总入口 |
| `01_panel/app/src/device/td013/frameBuilder.ts` | 原 panel 最终组帧实现；已绕过旧 SDK 部分错误 setter，不能照抄旧 SDK 方法表 |
| 同目录 `adapter.ts`、`codec.ts`、`macroCodec.ts` | 原 panel 的操作、解码和宏协议实现 |
| `02_protocol/HARDWARE_VALIDATION.md` | 2026-06-25 原接收器实测及 MotionSync 修改→回读→恢复→回读记录 |
| `02_protocol/live_capture.json` | 49 条原始真实响应；本轮仅离线核对配置相关帧 |
| `02_protocol/PROTOCOL_HW_VALIDATED.md`、`reconcile_settings_core.md` | R11 字段语义及与原 panel 的核对 |
| `03_reverse_engineering/subsystems/SENSOR_PAW3950_DATASHEET_GROUNDED.md` | R12 authoritative 寄存器研究，明确纠正较早 DPI 解释 |
| `00_firmware/buildable_source_skeleton/` | 恢复源码与固件分析；原件不随 Driverless 源码包分发 |

原实测对象为接收器 `373e:006b`，接口 2，usage `ffff:0000`，64 字节 feature report 0，固件 `1.7.1.14`。这些记录不能另外证明 `373e:006a` 有线枚举已实测。

本轮加入 `tests/fixtures/ko-one-r11-readback.json`：从原 capture 抽取六条配置响应并保留来源校验信息；请求按已知协议重建。`tests/hid-compx.test.mjs` 完整会话回放预期为 profile `0`、settings index `1`、UI 活动档 `3`、`1600 DPI`、`2000 Hz`、电量 `84%`、未充电、固件 `1.7.1.14`。

已修正：旧代码拒绝 profile 0、把原始档位索引 2 当成 800 DPI、把四字节固件截成 1.14。KO-ONE 查询 DPI 表的请求参数与 A3 未服务处理也按该方言限定。非零 profile 的泛化、其它固件、真实有线描述符及本版实时通讯仍待核对。LAMZU 方言保持独立；带目标替换的有线测试仍是合成测试。

## 5. 驱动逆向与对码的下一步

1. 优先对照上述 KO-ONE 最终 `frameBuilder`、R11/R12、固件源码与当前 codec/session，把每个读取命令的字段、目标、页、长度、索引、状态码和时序列成可追溯表。保持现有 fixture 回归。
2. 根据实际目标型号选择后续适配；分别核验有线、接收器和接收器后方鼠标身份，不把同系列名称或共享 VID/PID 当作同协议证明。
3. 原生无线对码从 `docs/receiver-pairing.md` 开始。已有官方路线和研究线索，但 Driverless 还没有原生对码实现。WebHID 授权、设备识别、射频配对是三件事；不能用一次 USB 发送成功代表配对成功。
4. 对码命令需要明确是否覆盖现有绑定、进入方式、用户按键步骤、结果通知、取消和超时；先审阅来源与脱敏捕获，再做限定身份的实现和异常路径测试。新写入、配对或刷写不能由研究账本自动打开。
5. 只有匹配的真实鼠标/接收器与固件完成回读、重连和实际使用核验后，才补该精确范围的实机结论。本轮没有连接任何硬件；不要把离线回放写成新的实机验收。

其他品牌研究在 `docs/reverse-engineering/`、`research/artifacts/`；先看 `brand-sources.md`、各品牌文档及 `verified-driver-reviews.json`。它们包含下载哈希和独立事实笔记，原厂完整安装器、固件、bundle、完整抓包未随源码包分发；需要原件时按来源与哈希重新定位，不要把笔记文件的哈希当作厂商原件哈希。

研究账本 `research/generated/driver-coverage.json` / `DRIVER-COVERAGE.md` 保存 1,234 个来源行、831 个严格标签，8 条审核关联 22 行。它与运行时目录的 589/596 不是同一计数。`mouse-protocol` 的新提交 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` 曾因旧 AST 导入器引用已移除的 `src/drivers/lingbao/hid.ts` 而失败；现存 340 行仍固定在 `eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf`。这是已记录的后续来源更新缺口。

## 6. 本地运行、验证与发布区分

```sh
cd /Users/milo/Projects/Repos/Driverless/.mouselab-local/work-review/final/Driverless
# 当前 4185 已在运行；需要重启时先确认端口及现有进程。
MOUSELAB_DEV_PORT=4185 npm run dev

npm run check:types
node --test tests/hid-compx.test.mjs
npm run driver:coverage:check
npm run research:check
npm run verify
```

主仓保留本机依赖；审阅副本通过 `node_modules` 链接复用。ZIP 不包含依赖或运行数据；解包后按 lockfile 使用 `npm ci`。本地启动器使用独立的本机 PostgreSQL（`.mouselab-local/postgres`，`embedded-postgres`），并替换继承的生产数据库/服务配置，不与线上同步。`npx wrangler dev` 的远程 `BACKEND` binding 可能访问真实后端，不能当作离线测试入口。

最近完整验证：273 项测试，272 通过，0 失败，1 项真实 PostgreSQL 集成因未配置 `TEST_DATABASE_URL` 跳过；类型、VPS、SSR、研究快照、覆盖账本和生产构建通过。其后的目录/UI 调整又通过 18 项 catalog/SSR 检查及生产构建。发布前又在独立临时 PostgreSQL 数据库补跑真实集成，2/2 通过、无跳过，并已删除临时数据库。最新验证见 `docs/verification.md` 和发布记录。

浏览器已验证目录组合筛选、默认折叠品牌、独立分页、KO-ONE 来源、九章文档、中英文和窄屏图解。硬件、真实 PostgreSQL、生产发布没有在本轮复验。

既有生产架构由 `DEPLOY.md`、`worker/edge.ts`、`wrangler.jsonc`、`server/vps.mjs`、`server/postgres.mjs`、`docs/backups.md` 描述：Cloudflare → 私有 VPC/Tunnel → VPS Node API → PostgreSQL；R2 是私有备份通道。D1、SQLite 和 `worker/index.ts` 已从仓库删除，只保留在 Git 历史中。`DEPLOY.md` 区分本次发布与旧部署/恢复记录，当前上线版本以最新发布记录为准。

不要把本地管理员 token、环境文件、设备序列号、个人输入或完整私有抓包加入源码包、公开文档或研究输出。保持来源与许可说明；免费公益定位不等于第三方固件、商标与图片可以任意再分发。

## 7. EloShapes 驱动采集新 pipeline

2026-09-07 按用户新要求建立 `eloshapes-20260907`。EloShapes 仅用于品牌／型号发现；官方 Web 与桌面驱动由独立采集分工获取。完整发现 1,671 条、190 个主品牌，包含联名合作方共 193 个品牌名称。首轮取得 27 个品牌的资料、17 条 Web 路线与18个桌面包，网络原件约2.0GB；另有314条明确厂商型号／连接身份声明。

后续在主仓 `/Users/milo/Projects/Repos/Driverless` 使用 `docs/reverse-engineering/acquisition-pipeline.md`。主仓 `.mouselab-local/pipelines/eloshapes-20260907/` 是指向原始 final 采集目录的符号链接，原件未移动。`REPORT.md` 与 `pipeline-summary.json` 保存最终计数，`brand-queue.json` / `model-queue.json` 保留所有发现记录及剩余工作；`web/`、`native/` 保存原件和静态证据；`analysis/vendor-device-facts.json` 保存明确对应字段的型号／连接声明。

本轮最终 `scripts/driver-pipeline.mjs`、对应测试与文档已单独同步到主仓，可用 `npm run driver:pipeline:check -- --run .mouselab-local/pipelines/eloshapes-20260907` 复核。采集任务没有修改协议或硬件权限；基线发现并保留三项并行 UI 变化，精确哈希列在配置与报告中。主仓其它未提交发布改动未覆盖，本任务没有提交或推送。并行更新的 UI ZIP 不是本轮最终 pipeline 交付入口。首轮采集完成不代表全部品牌／型号已获取或适配。

## 8. 采集后的协议第二轮

已在隔离分支 `codex/protocol-wave2-20260907` 完成四路审计并选择性同步本轮文件回主仓。入口为 `docs/reverse-engineering/protocol-wave2.md`：KO-ONE 补齐原 SDK 的可取消读取间隔；CompX 固件统一四字节版本；LAMZU A2/A3 改为未确认响应错误后终止；Ninjutso 新增离线编解码，未加入 runtime。LAMZU/WLMOUSE 与 Glorious 配对命令和状态缺口保留为带原件哈希/偏移的证据，没有开放原生配对。

完整 `npm run verify`：298 项，297 通过，0 失败，1 项真实 PostgreSQL 集成未配置而跳过；类型、两类客户端/SSR 构建、研究/覆盖账本及 Cloudflare 生产构建通过。19 个独立 runtime USB 候选与硬件验证 0 均未改变。原发布未提交改动保留，本轮没有提交、推送或部署。旧采集基线保持冻结，本轮用独立基线及 `.mouselab-local/protocol-wave2-20260907/` 验证日志/同步收据追踪。
