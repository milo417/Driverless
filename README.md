# Driverless

打开首页，连接鼠标，读取当前 DPI。输入新值并应用后，页面显示鼠标回读的结果。档位表和其他已适配功能在「更多鼠标设置」中。设备支持目录、VIA 键盘和资料上报保留独立入口。

Driverless 是完全免费的公益项目，浏览、连接、使用已开放的功能与贡献设备资料均不收费。

设备连接、DPI 编辑、驱动加载与 API 的维护入口见[当前工作台架构及 OpenMouse 对照](docs/architecture/workbench-20261118.md)。9 月版本的部署与回退信息保存在[Astra 交接](HANDOFF-ASTRA.md)和[发布记录](docs/releases/2026-09-07.md)。

**已有真实 WebHID 读写代码；硬件证据按型号、固件和功能限定。** KO-ONE 已有用户提供设备上的原生写入、回读、恢复及有限浏览器观察，详见 [实机记录](docs/reverse-engineering/koone-live-debug.md)。2026-09-08 至 2026-09-09 新增或扩展的其他控制仍只有源码分析与模拟传输验证，没有新增品牌的本地实机验收。本次改动仅在本地，尚未部署。当前 594 条公开目录资料不能当作已适配型号数；OpenMouse 来源矩阵保留 1,239 行、832 个严格型号标签，来源声明、代码候选与硬件观测分别记录。

## 本版可执行范围

2026-10-21 核对当前注册表有 58 个鼠标运行时组件、64 个适配器标识，目录元数据有 467 条精确 USB 端点候选记录；候选数不是已实测型号数。可重复生成的范围见[覆盖账本](research/generated/DRIVER-COVERAGE.md)，目录一致性修复见[验证记录](docs/reverse-engineering/catalog-parity-repair-20261011.md)。前轮全量结果与实机读取边界见[验证记录](docs/reverse-engineering/full-validation-20261011.md)；原先 41 项失败测试对应的三组功能已接入，见[完成报告](docs/reverse-engineering/pending-features-completion-20261011.md)。2026-10-14 继续接入 Pulsar vMouse 消抖、cMouse LOD/波纹修正与 Darmoshark 存储灯效亮度/速度，验证及实机待验范围见[续作报告](docs/reverse-engineering/feature-expansion-20261014.md)。2026-10-21 新增 Prime Mini、Rival 5、Rival 3 Gen 2 、Prime 有线与 Prime+ 精确固件适配，并接入 Rival 5 Destiny 2 / Rival 310 / Sensei 310 / Sensei Ten / Aerox 5 有线版固件、标称 DPI 和回报率只读会话，以及 Rival 600 的固件、活动档和标称回报率只读会话、Prime Wireless、Prime Mini Wireless、Aerox 9 Wireless、Aerox 9 Wireless WE、Aerox 5 Wireless、Aerox 5 Wireless Destiny 2、Aerox 5 Wireless Diablo IV、原版 Aerox 3 Wireless、Aerox 3 Wireless DLE 与 Aerox 3 Wireless Gen 2 普通鼠标自身 USB 连接的固件/标称 DPI/回报率/缓存电量只读会话，并补齐 Pulsar cMouse 按键、联动休眠和完整 X/Y 档位编辑、Keychron M6 按键及 AULA 指定身份的 DPI 控制；另接入 moddoMOUSE 基础配置、普通键盘组合和按固件版本限定的休眠设置，以及 Glorious V2Pro、WALLHACK、Sony INZONE 有线、be quiet Dark Perk 和 Dell MS3220 只读信息会话；代码功能与尚未注册的研究路径见[运行时功能索引](RUNTIME-SURFACE.md)，均不扩展实机验收结论。下表列出主要路径；完整清单见[运行时索引](lib/protocols/README.md)，Valkyrie、Scyrox、Darmoshark 的批量范围见[本批记录](docs/reverse-engineering/web-brand-batch-20260909.md)。

| 协议与范围 | 精确 USB 标识 | 可执行功能 |
| --- | --- | --- |
| Logitech HID++，G102/G103/G203 家族候选 | `046d:c084`、`046d:c092`、`046d:c09d`，以及通过严格描述符和动态功能发现的候选 | `2201` DPI 与 `8060` 回报率；`2202` v0 另提供当前 X/Y 整组编辑和低/中/高 LOD，标量 DPI 保留 Y；逐次同意后写入并独立回读 |
| KO-ONE 专用 CompX 会话 | `373e:006a` 有线、`373e:006b` 接收器 | 固件 `01 07 01 0e 00 6a`、配置 1 可改 DPI/回报率；有线还可逐档编辑与切换、传感器/休眠、六档颜色、波纹/竞技/滚轮设置、26 种固定动作，以及 93 个普通键盘用途与限定修饰键；最后一个左键受保护 |
| LAMZU classic 的 11 个型号 | 29 个精确端点，见 [CompX 清单](docs/reverse-engineering/compx-write-support.md) | 当前/逐档 DPI、活动档、独立 X/Y 开关与最多五档整表、回报率、型号限定传感器/休眠控制、六槽颜色与波纹修正；接收器核验实际鼠标身份 |
| WLMOUSE classic 的 10 个型号 | VID `36a7` 的 20 个精确 PID，见 [清单](docs/reverse-engineering/compx-write-support.md) | 当前/逐档 DPI、活动档、独立 X/Y 与最多六档整表、回报率、型号限定传感器/休眠控制、六槽颜色与波纹修正；排除共享 1K、HUAN 及未列出的接口 |
| Razer Viper V4 Pro | `1532:00e5/00e6` | 当前/逐档 X/Y DPI（100–50000，步进 1）、活动档、回报率；已开启 Universal Lift Cutoff 且当前代码可解释时可调低/中/高 Smart Tracking 高度，保留八个校准字节 |
| Finalmouse ULX / SLX 控制接口 | `361d:0100/0300/0301/0310/0311` | DPI、Bhop 方向/窗口；ULX 可编辑回报率及 Motion Sync，SLX 回报率仅只读且 PerfectPolling 不开放 Motion Sync；ULX 提供实验性 1/2 mm LOD，SLX LOD 因当前官方读写路径差异暂不开放；接收器提供型号限定灯光模式，SLX 接收器另有 RGB；有效旧格式回复的 SLX 四端点提供左右 Mechanical/Analog；TMR 行程沿用历史 MSP/mm 解释，当前固件的单位映射尚未确认 |
| Pulsar eS Xlite vMouse | `3710:9604/5602` | 当前/逐档 DPI（50–42000，步进 1）、活动档、连接限定回报率、LOD、Motion Sync、已确认的 0/2/4 ms 消抖；保留各档 X/Y 绑定与独立 Y；有效回复开放鼠标灯光开关及原生 1–10 亮度，接收器另有指示灯开关 |
| MCHOSE M HUB 已列型号 | [型号与 USB 清单](lib/protocols/mchose-candidates.ts)，连接后再核验实际身份 | 已有 X DPI、档位、回报率及传感器/按键功能；能力标记为 255 且存储档位有效时，可独立修改该档 Y DPI，保留 X、两条连接索引与其余配置 |
| Ninjutso Sora V2 | `1915:ae11`–`ae16`、`ae1c/ae8c/ae8a` | 当前/逐档 DPI、符合条件的固定 1–4 档联动整表、活动档、连接限定回报率、型号限定 LOD、Motion Sync 与 Slam-Click；观察到 50 DPI 可逐档修复，非零停用档禁用 DPI 值写入；[范围与验证](docs/reverse-engineering/ninjutso-fixed-table-20261021.md) |
| ATK EEPROM 指定型号/接收器 | [生成的 USB 与 CID/MID 清单](lib/protocols/atk-eeprom-candidates.ts) | 当前/指定档 DPI、活动档、回报率；内部身份和传感器限定 LOD、消抖、Motion Sync、直线修正与休眠；核验在线/无线身份并保留其他 EEPROM 字节 |
| VGN Dragonfly F2 Master | `3554:fb56/fb57` | 当前/指定档 DPI、活动档、回报率，以及准确 CID/MID 限定的 LOD、消抖、Motion Sync、直线修正、休眠和波纹修正；固定配置档设备不虚构配置档号 |
| Endgame Gear OP1 8k / XM2 8k v2 | `3367:1964/1980` | 逐档修改已保存 DPI、按模式开放回报率与 Motion Sync，以及五个物理按键的已识别基础动作和 94 种普通键组合，另有物理左/右键 Multiclick/GX 和 Slamclick 设置（XM2 过滤项须已有原厂确认标志），以及角度修正、移动抖动过滤和 OP1 波纹抑制；OP1 LOD 为 1/2 mm，XM2 普通模式为 0.7–1.7 mm、Glass Mode 为 1/2 mm；协议未提供当前活动档，不虚构当前 DPI 或档位切换 |
| Endgame XM1r / OP1 / OP1 RGB | `3367:1903/1906/1905` report0接口 | 已有逐档及轴、活动档、回报率、传感器、颜色和有限按键/79种单键组合；四槽均启用且联动时开放[固定四档整表](docs/reverse-engineering/endgame-fixed-four-table-20261021.md)，保留全部隐藏Y，六页保存后完整回读 |
| Keychron M6 | `3434:d060` 有线、`d029` Link-KM 接收器的 FFC1 接口 | GET02 元数据与模式核验后开放[固定五档联动 DPI 整表](docs/reverse-engineering/keychron-m6-fixed-five-table-20261021.md)、活动档、非分离回报率、传感器及休眠设置；11 个按键另提供有限鼠标/DPI/禁用及107种单键动作，未知映射保留；[当前协议与限制](docs/reverse-engineering/keychron-m6-status-repair-20261021.md) |
| G-Wolves HTX Ultra / GW_056 | `33e4:5608` 有线、`33e4:5617` 接收器 | 七档 X/Y DPI、基础/传感器/灯光设置、32 种固定动作（含 16 种媒体动作）及 101 个有限键盘用途；仅精确固件回复 `00 00 09 04 56 08` 开放三个宏槽的新建、编辑、绑定、替换与引用清理删除 |
| G-Wolves HTX Ultra 有线 | `33e4:5618` | 当前档双轴 DPI（50–26000，步进 50）、回报率；共享 `3854` 接收器排除，保持其他 EEPROM 字节 |
| SteelSeries Rival 3 有线、固件 0.81 | `1038:1824` | 当前/逐档 DPI、活动档、回报率；保留五个存储槽、档数与 DCPI |
| Keychron Nape Pro | `3434:0440`、接收器 `d026` 仅一个活动 `0440` | 当前/逐档 DPI、活动档、连接对应回报率；五槽稳定可读时开放[当前1–5档联动整表](docs/reverse-engineering/nape-fixed-table-20261021.md)，逐档核验全部存储值及已知配置 |
| VIA 键盘协议 9 至 13 | 导入定义的 VID/PID + `ff60:0061` Raw HID 接口 | 层数与键位读取，逐键确认后持久写入并回读 |
| Valkyrie M5 / M5 Lite / M5 Pro | `374a:a321/a318/a328` 有线 | 实际型号/配置核验，已有DPI档、活动档和回报率；M5/Pro可读的LOD、Motion Sync与直线修正，可编辑已启用档位颜色，M5/Pro 另提供独立 X/Y，Lite 不开放独立轴；完整保留八槽 X/Y/RGB |
| Scyrox 3950 / 3955 | `3554:f5f4/f5f7/f517` 接收器、`f5f6/f515` 有线 | CID62与17个MID限定的DPI、档位、回报率及传感器/休眠/性能控件；[当前1–5档联动整表](docs/reverse-engineering/scyrox-fixed-table-20261021.md)逐档验证，接收器核验实际鼠标 |
| Darmoshark dms / dms_v2 | 16个`1915`有线端点，见[型号清单](lib/protocols/darmoshark-candidates.ts) | 1–5档独立X/Y DPI表、档位、回报率、传感器/休眠/滚轮设置；v2另有DPI颜色；每条修改独立回读 |
| Pulsar cMouse | 原厂配置表中的精确 CID/MID 与 USB 候选 | 传感器格点限定的完整 X/Y 档位表、物理按钮固定动作、联动鼠标灯与性能休眠；每项独立回读并保留其他原始配置 |
| AULA 已核对身份 | `3554:f511/f5d5/fb36` 下六组 CID/MID/type | 100–26000、步进 100 的当前/逐档 DPI 与活动档；不完整数据、独立轴及扩展编码禁用 DPI 编辑，`fb35` 不继承 |
| moddoMOUSE | `2fe3:0001/0002` 仅 USB 候选，连接角色未知 | 完整身份与报告布局通过后，1.x 策略限定的独立 X/Y DPI、回报率、LOD、角度和轴方向；五个物理按键支持已知鼠标动作及93种普通键与左右修饰组合，未知行保留；1.2.0及以上的1.x固件可设0–255分钟休眠，0关闭深度休眠 |
| Glorious V2Pro 信息接口 | 原厂 CORE 中 11 个明确有线端点，见运行时索引 | 只读固件和电量；固件回复命令关联证据仍有限，不提供配置编辑 |
| Dell MS3220 信息接口 | `413c:250e`，实际 FF01/1 Feature8 | 核验两次完整身份回复，只显示固件原始编码；无 DPI、回报率、电量或配置写入，尚未实机验证 |
| WALLHACK M-001 信息接口 | `3879:1110`，完整版本组 `57/40/53` | 直接读取实际身份与固件；不把存储自定义参数当作当前 DPI 或回报率，无配置写入 |
| Sony INZONE Mouse-A 信息接口 | `054c:0fae` 有线 | 读取当前已启用配置的 DPI、原始固件和活动配置；500/1000 Hz 显示配置值，更高档保留有线回落说明；不提供配置编辑 |
| 其他设备 | 无精确适配器 | 描述符查看、候选检索、主动上报，无猜测控制命令 |

USB 编号只是第一道门槛，还须通过集合、报告尺寸、协议版本和回复校验。表格表示代码候选范围，不保证同名产品的所有固件可用。未知型号、共享接收器、bootloader 不会因目录标记或管理员审核而解锁写入。各协议的参数上限、分段 DPI、身份验证和回读限制见 [协议运行时索引](lib/protocols/README.md)。配置写入范围标为 `experimental-device`，信息会话标为 `read-only`，新增范围均为 `hardwareVerified:false`；单次回读成功不证明断电后持久化或所有固件兼容。

## 当前架构

```mermaid
flowchart TD
  B[浏览器] --> W[Cloudflare Worker]
  B --> H[本机鼠标或接收器]
  W --> V[VPC 与 Tunnel]
  V --> A[VPS Node API]
  A --> P[PostgreSQL]
  W --> R[私有 R2]
```

保留原 Cloudflare/VPS 架构。协议通信发生在用户电脑上，服务器不接收鼠标移动或按键数据。R2 用于文件和备份，结构化数据仍在数据库中。无需在 VPS 上插鼠标；网页用户的电脑提供本地硬件连接。

## 已实现与边界

- WebHID 设备授权、只读 HID 结构采集、多接口选择和断开提示。
- 真实硬件会话与演示控件分离；超时、取消、拔线、异常回复关闭会话。写入回读失败时清除页面值，不假定成功，也不自动重试。
- 经明确同意的描述符检索 `/api/v1/support/match`；查询不会自动创建报告。
- 上报前的完整 JSON 预览与用户确认；字段白名单、大小限制、幂等提交和指纹归并。
- 管理员研究队列、结构化功能证据、默认去除用户自由文本的导出。目录匹配、证据和硬件执行权限彼此独立。
- 公开目录查询、来源追踪、上游验证状态、共享 VID/PID 的多候选关系。
- 独立的用户上报、管理员审核、测试证据及审核历史。
- PostgreSQL 迁移和事务；Worker 到 VPS 的私有隧道与服务认证；私有 R2 备份通道。
- 界面支持中文和英文，首次按浏览器语言选择，可在右上角切换并记住偏好。切换语言保留设备连接、筛选和表单输入，原始设备数据不翻译。
- 独立首页、配置工作台 `/app`、设备目录 `/devices` 与九章中英文文档 `/docs`；首页使用可追溯的厂商原始顶部图片。文档包含设备通信、写入回读、服务器托管和用户贡献流程图。
- VIA 键盘工作台 `/keyboard`：导入厂商定义、布局与层、按键搜索、单键修改对照、明确持久化确认；`/keyboard?demo=1` 为独立演示。复杂 KLE 布局退回带提示的电气矩阵，保留未知 16 位键码。
- 完整本地配置演示 `/app?demo=1`：DPI 档位、回报率、LOD、Motion Sync、直线修正、去抖、按键映射、宏步骤、RGB 与休眠设置。
- 演示草稿校验、修改对照、撤销、恢复默认值与 JSON 导出。演示中的宏仅编辑，不在电脑上执行；演示配置刷新后重置。
- 独立能力模型按功能描述范围和状态；KO-ONE、ULX Sakura 提供待验证能力清单，不填入虚构实机读数。

WebHID 授权不等于鼠标与接收器的无线对码。鼠标已开放上述有限配置写入，其中 EEPROM 或厂商设置命令可能写入板载存储；断开连接不等于撤销。没有开放原生对码、固件刷写或任意报文功能。VIA 单键修改会持久保存到键盘，操作前明确提示。界面提供分品牌官方对码入口，兼容范围见 [接收器对码研究](docs/receiver-pairing.md)。

功能拆分与芯片、固件差异见 [能力调研](docs/mouse-capabilities-research.md)，图像与字体依据见 [素材来源](docs/product-image-sources.md) 和 [设计参考](docs/design-reference-notes.md)。历史目录来源见 [公开数据导入](docs/upstream-data.md) 和 [厂商网页研究](docs/vendor-sources.md)。

## 规范驱动开发

已接入 Spec Kit 1.0.4 与 Codex 项目 skills，使用方式见 [Spec Kit 工作流](docs/spec-kit.md)，项目原则见 [.specify/memory/constitution.md](.specify/memory/constitution.md)。

## 本地开发

单独体验鼠标设置可运行 `npm run dev:mouse`，打开终端给出的本机地址。选择「试用演示鼠标」，可在没有硬件时通过模拟 Rival 5 体验完整读写。此启动方式只提供前端。使用目录、上报与管理服务时运行下面的完整本地环境。

需要 Node.js 22.13+；完整验证还需要 Python 3 和已安装的 Chrome/Chromium。浏览器回归会自动查找常见安装位置，也可用 `CHROME_PATH` 指定可执行文件；缺失时明确失败，不跳过。运行：

```sh
npm ci
npm run dev:local
```

默认地址 `http://127.0.0.1:4173`；页面与 API 同源，两个服务仅监听本机。启动器固定使用 SQLite：`.mouselab-local/mouselab.sqlite`，并显式清除继承的 `DATABASE_URL`、服务认证配置，关闭 API-only 模式。本地数据库不会自动与线上同步。

启动时从 `data/upstream/openmouse-catalog.json`（345 条）和 `vendor-catalog.json`（249 条）幂等导入 594 条公开目录记录，不生成虚构用户报告。管理员密钥位于 `.mouselab-local/admin-token.txt`，仅当前用户可读写，每次启动轮换；在管理界面填入该值即可查看研究队列。不要提交该目录或使用本地密钥部署生产环境。可通过 `MOUSELAB_DEV_PORT` 固定本地端口。

使用桌面 Chrome 或 Edge，在 HTTPS 或 localhost 下授权。手机 Safari 不提供本项目需要的 WebHID。请先关闭原厂配置工具和其它已连接设备的网页。生产 SSR 开发入口 `npm run dev:edge` 的远程 `BACKEND` binding 会使用已配置的 Cloudflare VPC 服务，不能把它视为完全离线环境。

## 独立研究 pipeline

```sh
npm run research
npm run research:check
npm run test:research
npm run driver:coverage:check
npm run test:drivers
# 本地静态检查，不执行文件
npm run driver:inspect -- /absolute/path/to/vendor-driver.exe
```

`Protocol research` 是独立 GitHub Actions 工作流，可手动运行，也包含每周公开来源更新。它不依赖模型 API、专用 AI 密钥或桌面代理。只生成待审核研究资料，不提交代码、不部署、不自动发送硬件命令。

2026-09-07 保存的 OpenMouse 实时支持表有 668 条记录，其中 128 条为其 `Supported` 声明；静态列表与实时表不同。结合原目录生成 1,223 个研究候选，保留 61 组共享 USB 标识歧义。来源、归并规则、私有队列接入及限制见 [研究 pipeline](docs/protocol-research.md) 和 [生成报告](research/generated/REPORT.md)。未经同意不上传设备信息；研究候选不会自动变为可执行驱动。

## 驱动下载与审计

已实际下载、计算哈希并静态研究 LAMZU、WLMOUSE、Razer、Pulsar、Finalmouse、ATK、VGN、Ninjutso、Endgame、Glorious 的官方网页或离线材料。另整理 19 品牌的官方来源路线。详见 [全量来源矩阵](research/generated/DRIVER-COVERAGE.md)、[分品牌研究](docs/reverse-engineering/brand-sources.md) 与 `research/artifacts/` 证据账本。大体积原始安装器、固件和下载资料保存在本地研究目录；默认离线回归所需的少量固定输入另附来源及哈希，保存为不可执行的测试素材，不代表可安装驱动或硬件支持。

验收重点见 [最终审计](docs/audit/FINAL-AUDIT.md)、[代码来源审计](docs/audit/code-origin.md) 与 [第三方通知](THIRD_PARTY_NOTICES.md)。没有发现指定上游版本整文件复制或达到主扫描门槛的业务片段重合，但该结果无法证明所有代码原创或保证不存在权利问题。项目自身发布许可仍由所有者确定。

## 构建、验证和发布

```sh
npm run verify
```

统一验证包含类型检查、VPS 客户端、SSR 构建、全部应用测试、离线 Python 回归、研究快照、驱动覆盖账本、运行时功能索引和 Cloudflare 生产构建。Python 回归也可通过 `npm run test:python` 单独运行。PostgreSQL 集成测试需要专用 `TEST_DATABASE_URL`，未提供时会明确跳过；现有 GitHub CI 配置了临时 PostgreSQL 18。自动化协议测试使用合成设备，不替代物理鼠标验收。最新记录见 [验证记录](docs/verification.md)。

前端发布命令为 `npm run deploy:edge`；后端保留 `scripts/build-api-release.mjs` 和 `scripts/deploy-vps.mjs`，需要你自己的部署凭据。本轮没有连接生产数据库或验证这些凭据。独立 API 可设置 `SEED_PUBLIC_CATALOG=1` 幂等导入目录；Dockerfile 包含锁定的 API 依赖与目录文件，但本轮未构建 Docker 镜像。详见 [部署说明](DEPLOY.md)、[GitHub Actions](docs/github-actions.md) 和 [备份与恢复](docs/backups.md)。

## 主要文件

| 位置 | 用途 |
| --- | --- |
| `app/page.tsx`, `components/site/` | 首页、共享导航与中英文文档 |
| `app/app/page.tsx`, `components/mouse-controls/`, `lib/mouse-config.ts` | 配置工作台、可复用控件与能力校验 |
| `app/keyboard/page.tsx`, `components/keyboard-workbench.tsx` | VIA 键盘工作台、单键修改与独立演示 |
| `app/devices/page.tsx` | 设备目录 SSR 页面与服务端搜索 |
| `components/device-panel.tsx`, `lib/hid.ts` | 浏览器授权、HID 结构与上报预览 |
| `components/hardware-session.tsx`, `lib/protocols/` | 真实协议会话、精确适配器注册器与回读 |
| `worker/edge.ts`, `wrangler.jsonc` | Cloudflare SSR、API 代理、VPC 与 R2 bindings |
| `server/api.mjs`, `server/vps.mjs` | 共用业务 API 与 VPS HTTP 服务 |
| `server/postgres.mjs`, `server/migrations/postgres/` | 生产数据库适配与迁移 |
| `server/sqlite.mjs` | 本地开发和历史单机方案 |
| `server/compatibility.mjs`, `data/upstream/` | 可追溯的公开来源目录 |
| `server/support.mjs`, `server/SUPPORT_API.md` | 描述符匹配、研究队列和功能证据 |
| `research/`, `scripts/research-*.mjs` | 公开研究快照、来源收集和候选生成 |
| `deployment/`, `scripts/deploy-vps.mjs` | VPS 服务和发布入口 |
| `.github/workflows/` | CI 与手动前端部署 |

旧 Sites/D1、`worker/index.ts` 和默认 Vite 配置目前保留为历史预览/构建测试入口，不参与当前生产数据链路。旧 Docker Compose + SQLite 方案见 [历史替代部署](docs/legacy-vps-sqlite.md)。
