# Driverless

多品牌鼠标与 VIA 键盘工作台：浏览器直接连接本机 HID 接口，精确匹配实验协议适配器，读取配置，并在支持的设备上逐次确认写入。未知设备经用户同意进入支持数据库和研究队列。

Driverless 是完全免费的公益项目，浏览、连接、使用已开放的功能与贡献设备资料均不收费。

**当前代码：2026-09-14 更新。** PR #15、#16 已合并；支持页面、使用文档与图示已同步当前功能。生产网站由欧洲 VPS 渲染，Cloudflare 作为 HTTPS 入口、静态资源服务和私有网关。部署与回退见 [DEPLOY.md](DEPLOY.md)。

**支持数量分开统计：31 个鼠标运行时组件、449 个精确 USB 接口候选、594 条公开来源记录。** 接口候选包含有线、接收器及硬件版本，不能当成 449 款鼠标。共享接口和内部 CID/MID 也不能直接换算成商品型号。来源矩阵保留 1,239 行、832 个严格型号标签，目录资料与实际驱动支持分别记录。

**支持状态按可用功能区分。** 已接入驱动的型号标为「支持」，可用但此前研究发现尚未解决的协议冲突或功能问题的标为「实验性支持」，只能读取的标为「只读设备」，其余标为「暂未接入」。缺少个别功能不等于整款不支持；具体功能与连接限制按型号列出。自动化和实机测试记录保留在技术文档中，不作为支持计数的门槛。

## 本版可执行范围

以下是已注册到运行入口的范围。只有编解码器、离线研究或抽象传输的组件不计入；Redragon、Microsoft、moddoMOUSE 等研究模块不会因文件存在而自动开放连接。

| 品牌 / 协议 | 已接入范围 | 主要功能与限制 |
| --- | --- | --- |
| Logitech HID++ | G102/G103/G203 指定端点，指定 PRO 系列与接收器；其它设备可按严格描述符动态发现 | DPI、回报率；实际功能表允许时提供 X/Y、LOD 和软件/板载模式切换。蓝牙排除，不写板载配置内存；共享接收器须识别实际鼠标 |
| CRDRAKO KO-ONE | `373e:006a/006b`，内部型号标记 006A、配置 1 | DPI、档位、回报率；按已读回能力开放传感器、电源、颜色、按键、快捷键和三槽宏。型号门控与宏完整回读保留 |
| LAMZU | Maya X、TACHI、INCA 8K、Maya、PARO、THORN、THORN V2、Tachi Lite、MayaX V2、Atlantis OG Champion、Atlantis Mini（11 款） | 逐档 X/Y DPI、档位、回报率、型号限定传感器/休眠/颜色、按键、快捷键和设备宏；接收器核验实际鼠标 |
| WLMOUSE | BEAST MIAO、STRIDER、YING、SWORD X、BEAST MINI、MINI PRO、MAX、X、X PRO、G（10 款） | 经典 CompX 设置、按键、快捷键与限定宏；共享 1K 接收器和 HUAN 排除 |
| Razer | 候选表中的 41 个型号/版本、64 个接口，含 Viper V4 Pro | 当前 DPI、回报率；有效档位表允许时编辑及切换档位。Viper V4 Pro 另有条件限定的 Smart Tracking 高度 |
| Finalmouse | ULX / SLX 的五个控制接口 | DPI、回报率、LOD、Motion Sync、Bhop；指定接收器灯光，SLX 的 Mechanical/Analog 和 TMR 触发行程；不是全系列固件保证 |
| Pulsar | eS Xlite vMouse，以及 cMouse 的 62 个接口和内部身份表 | DPI、档位、回报率及实际读回的传感器设置；内部编号尚未全部映射商品名，不能按接口数声称型号数 |
| ATK / VXE | 厂商 3.2.25 提取的 EEPROM 型号/身份表，包括指定 F1、X1、Z1、U2、Y9、A9、MAD、R2/V3/X3 等分支 | DPI、档位、回报率，型号限定的传感器、休眠、按键、快捷键与宏。仅接入 EEPROM 通道；名称中出现 ZERO 不证明支持 `ff05` BITMOUSE 分支 |
| VGN | Dragonfly F2 Master `3554:fb56/fb57` | DPI、档位、回报率、传感器、休眠、按键、快捷键和六槽宏；要求准确内部身份 |
| Ninjutso | Sora V2 | DPI、档位、回报率、LOD、Motion Sync 与 Slam-Click |
| MCHOSE | M7/L7/A7 指定版本、A7X Ultra、A7 Ultra(RE)、K7 Ultra、AX5 V2，共 19 个鼠标版本 | DPI、档位、回报率、传感器、休眠、按键与快捷键；型号和连接身份先核验 |
| Darmoshark | 16 个指定有线型号，见[型号表](lib/protocols/darmoshark-candidates.ts) | 五档 X/Y DPI、档位、回报率、传感器、休眠、按键/滚轮动作及快捷键；部分布局有 DPI 颜色 |
| Endgame Gear | OP1 8K / v2 / Purple Frost、XM2 8K / v2，以及 XM1r、OP1、OP1 RGB | 8K 分支编辑已保存 DPI 档、回报率与限定传感器设置，不虚构活动档；profile 分支另有档位、X/Y、按键、快捷键和颜色，OP1 RGB 有外壳灯光 |
| Incott | Ghero、G23、G24、G29、G23V2、FM23（6 款，两个共享接口） | 识别型号、传感器和配置后，编辑 DPI、X/Y 档位表、活动档及连接限定回报率；初始匹配只读不代表整个驱动只读 |
| Pwnage | StormBreaker V2、StormBreaker Max CF、Trinity、StormBreaker V3（4 款，8 个接口） | DPI、档位/颜色、回报率、传感器、电源、按键和快捷键；Symm 3 未接入 |
| AULA | V1、V1 Pro、V3、V3 Pro、V3 SE（5 款，4 个共享接口） | CID132/MID/type 核验后开放回报率、LOD、消抖、Motion Sync、直线/波纹修正、休眠、传感器模式；**DPI 编辑未实现**。与 Redragon 共用 USB 编号不代表地址表兼容 |
| Valkyrie | M5、M5 Lite、M5 Pro 的指定有线接口 | DPI 档位、活动档、回报率；按型号与回复开放 LOD、Motion Sync、直线修正 |
| Scyrox | V8、V6 及未命名的 PAW3955 分支 | DPI、档位、回报率、传感器/休眠、按键、快捷键和六槽宏；接收器核验 CID/MID |
| G-Wolves | HTX Ultra/GW_056 `5608/5617`、旧 EEPROM `5618`，以及旧 HTM 接口 | GW_056 有 DPI、性能、传感器、灯光、按键和特定固件的三槽宏；5618 由实际传感器能力限定 DPI/回报率；旧 HTM **仅只读** |
| SteelSeries | Rival 3 有线固件 0.81；Aerox 3 有线固件 `1.0.22 +1922679c` | DPI、档位、回报率；Aerox 3 另有按键与限定灯光；严格固件和完整回读门控 |
| Keychron | M6；Nape Pro 轨迹球 | DPI、档位、回报率；M6 另有 LOD、休眠。共享接收器须确认唯一活动设备 |
| ASUS | ROG Keris、Gladius II Origin、Gladius II Origin PNK LTD 有线 | DPI、回报率；型号限定档位切换、直线修正与消抖 |
| Rapoo | VT0、VT3S、VT3 指定有线版本 | DPI 档位表、活动档、回报率 |
| ROCCAT | Kone EMP | DPI 档位、活动档、回报率 |
| Corsair | NIGHTSWORD RGB | 读取设置、固件并修改 DPI；回报率写入未开放 |
| Glorious | Model O Eternal | 指定存储配置的 DPI 档位和回报率；需要两个配置通道，不虚构活动配置 |
| K-snake | X11 USB / 接收器 | DPI、档位、回报率、LOD 和限定按键动作 |
| Zaunkoenig | M2K、M3K | DPI、回报率、LOD、直线修正和左右键交换 |
| VIA 键盘 | 协议 9–13，导入定义的精确 VID/PID 和 Raw HID 通道 | 层/键位读取、逐键持久写入及回读；**不计入鼠标组件数** |

USB 编号只是第一道门槛，还须通过描述符、协议、身份和回复校验。目录补齐不会修改运行时权限。未知型号、bootloader 和共享接收器不会因目录状态或管理员审核而解锁写入。每次写入由用户操作触发，并独立回读；单项模式开关点击即提交，包含多个字段的修改保留保存步骤。回读成功不证明断电持久化或全部固件兼容。KO-ONE 和 CompX 会显示“检查当前设置 → 发送修改 → 回读确认”，阶段提示不代表提前成功，也不改变设备 I/O 或重试行为。

Mouse 未连接页面右侧循环展示本地鼠标实图与型号名；连接后按已识别型号显示匹配图片。没有匹配图片时不显示占位图。波纹修正、竞技模式等单项开关点击即生效，页面等待设备回读后更新状态。

旧地址 `/app` 与 `/devices` 分别跳转到 `/mouse` 与 `/support`，保留查询参数。`/keyboard` 与 `/docs` 保持不变。

## 当前架构

```mermaid
flowchart TD
  B[浏览器] --> W[Cloudflare Worker]
  B --> H[本机鼠标或接收器]
  W --> V[VPC 与 Tunnel]
  V --> A[VPS API 入口 127.0.0.1:3000]
  A --> S[VPS 网站 SSR 127.0.0.1:3001]
  A --> P[PostgreSQL]
  W --> R[私有 R2]
```

Cloudflare 提供静态资源并把页面和 API 请求经现有私有 VPC/Tunnel 送到赫尔辛基 CX23 VPS。API 入口处理 `/api/*`，其它动态页面交给同机 SSR 进程；PostgreSQL 仍只由 API 访问。协议通信发生在用户电脑上，服务器不接收鼠标移动或按键数据。R2 用于文件和备份。无需在 VPS 上插鼠标；网页用户的电脑提供本地硬件连接。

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
- 独立首页、配置工作台 `/mouse`、设备目录 `/support` 与九章中英文文档 `/docs`；首页使用可追溯的厂商原始顶部图片。文档包含设备通信、写入回读、服务器托管和用户贡献流程图。
- VIA 键盘工作台 `/keyboard`：导入厂商定义、布局与层、按键搜索、单键修改对照、明确持久化确认；`/keyboard?demo=1` 为独立演示。复杂 KLE 布局退回带提示的电气矩阵，保留未知 16 位键码。
- 完整本地配置演示 `/mouse?demo=1`：DPI 档位、回报率、LOD、Motion Sync、直线修正、去抖、按键映射、宏步骤、RGB 与休眠设置。
- 演示草稿校验、修改对照、撤销、恢复默认值与 JSON 导出。演示中的宏仅编辑，不在电脑上执行；演示配置刷新后重置。
- 各型号按功能列出支持范围；连接后显示设备返回的实际设置。

WebHID 授权不等于鼠标与接收器的无线对码。鼠标已开放上述有限配置写入，其中 EEPROM 或厂商设置命令可能写入板载存储；断开连接不等于撤销。没有开放原生对码、固件刷写或任意报文功能。VIA 单键修改会持久保存到键盘，操作前明确提示。界面提供分品牌官方对码入口，兼容范围见 [接收器对码研究](docs/receiver-pairing.md)。

功能拆分与芯片、固件差异见 [能力调研](docs/mouse-capabilities-research.md)，图像与字体依据见 [素材来源](docs/product-image-sources.md) 和 [设计参考](docs/design-reference-notes.md)。历史目录来源见 [公开数据导入](docs/upstream-data.md) 和 [厂商网页研究](docs/vendor-sources.md)。

## 规范驱动开发

已接入 Spec Kit 1.0.4 与 Codex 项目 skills，使用方式见 [Spec Kit 工作流](docs/spec-kit.md)，项目原则见 [.specify/memory/constitution.md](.specify/memory/constitution.md)。

## 本地开发

需要 Node.js 22.13+，本轮使用 Node.js 24.19。运行：

```sh
npm ci
npm run dev:local
```

默认地址 `http://127.0.0.1:4173`；页面与 API 同源，两个服务仅监听本机。启动器固定使用 SQLite：`.mouselab-local/mouselab.sqlite`，并显式清除继承的 `DATABASE_URL`、服务认证配置，关闭 API-only 模式。本地数据库不会自动与线上同步。

启动时从 `data/upstream/openmouse-catalog.json`（345 条）和 `vendor-catalog.json`（249 条）幂等导入 594 条公开目录记录，不生成虚构用户报告。管理员密钥位于 `.mouselab-local/admin-token.txt`，仅当前用户可读写，每次启动轮换；在管理界面填入该值即可查看研究队列。不要提交该目录或使用本地密钥部署生产环境。可通过 `MOUSELAB_DEV_PORT` 固定本地端口。

使用桌面 Chrome 或 Edge，在 HTTPS 或 localhost 下授权。手机 Safari 不提供本项目需要的 WebHID。请先关闭原厂配置工具和其它已连接设备的网页。`npm run dev:edge` 的远程 `BACKEND` binding 会使用已配置的 Cloudflare VPC 服务，不能把它视为完全离线环境；生产构建使用 `build:website`。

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

已实际下载、计算哈希并静态研究 LAMZU、WLMOUSE、Razer、Pulsar、Finalmouse、ATK、VGN、Ninjutso、Endgame、Glorious 的官方网页或离线材料。另整理 19 品牌的官方来源路线。详见 [全量来源矩阵](research/generated/DRIVER-COVERAGE.md)、[分品牌研究](docs/reverse-engineering/brand-sources.md) 与 `research/artifacts/` 证据账本。原始安装器、固件、厂商 bundle 和抓包不随本项目分发。

验收重点见 [最终审计](docs/audit/FINAL-AUDIT.md)、[代码来源审计](docs/audit/code-origin.md) 与 [第三方通知](THIRD_PARTY_NOTICES.md)。没有发现指定上游版本整文件复制或达到主扫描门槛的业务片段重合，但该结果无法证明所有代码原创或保证不存在权利问题。项目自身发布许可仍由所有者确定。

## 构建、验证和发布

```sh
npm run verify
```

本地与 CI 使用同一个 `scripts/verify.mjs`，它只构建和测试产品：类型检查、两类构建、`server/` 与 `tests/` 下的测试和 Wrangler dry-run。测试按文件独立运行，同时最多 2 个文件，每个文件包含加载和清理在内默认最多 300 秒。仅 `tests/hid-koone.test.mjs`、`tests/hid-razer.test.mjs`、`tests/hid-gwolves-new.test.mjs`、`tests/hid-compx.test.mjs` 使用 900 秒专属期限，显式 `timeoutMs` 优先；超时按失败记录并终止进程组。CI 固定分为 4 片，最多 2 个 job 同时运行，仍保留每片 25 分钟上限和必须全部成功的汇总检查。没有删除测试、把未完成当通过或自动重写证据。文件级 TAP、耗时、实际 `timeoutMs` 和 `queued/running/failed/timed-out` 等状态保存在 `outputs/verify-tests/`；未开始的文件不算已验证。`node scripts/verify.mjs --list-tests` 可核对清单，`--tests-only tests/product-boundary.test.mjs` 只做定向验证，不代表全量通过。

`driver-coverage` 记录适配器元数据及其传递源码依赖的 SHA256。协议源码即使只改解码而不改支持计数，也会使已提交 ledger 失效。所有共享源文件修改汇总后运行 `npm run driver:coverage`，审阅并一起提交 `research/generated/driver-coverage.json` 与 `research/generated/DRIVER-COVERAGE.md`，再运行 `npm run driver:coverage:check` 和 `npm run test:drivers`。`Protocol research` 工作流只检查，不替作者生成；多人审查时只在汇总结束后最终生成。引用的浏览器/厂商原始资料缺失时仍应报告失败并恢复可核验资料，不能用合成数据替代独立证据。

统一验证包含类型检查、VPS 客户端、SSR 构建、全部产品测试和 Cloudflare 生产构建。研究快照、研究协议类型检查和 `research/tests` 不在其中，由 `.github/workflows/protocol-research.yml` 运行；本地对应 `npm run research:check`、`npm run driver:coverage:check`、`npm run check:types:research` 和 `npm run test:research`，见 [研究目录说明](research/README.md)。PostgreSQL 集成测试需要专用 `TEST_DATABASE_URL`，未提供时会明确跳过；现有 GitHub CI 配置了临时 PostgreSQL 18。自动化协议测试使用合成设备，不替代物理鼠标验收。2026-09-14 完整回归仍发现主分支既有失败：部分测试依赖未入库的厂商归档或本地浏览器环境，另有 MCHOSE 独立 Y、Pulsar 灯光和 Valkyrie 设置组测试与当前接口不一致；不得把本次发布检查描述为全量测试通过。最新记录见 [验证记录](docs/verification.md)。

`npm run build:website` 生成 VPS SSR 运行包和浏览器静态资源；`npm run deploy:website` 构建网站、通过 `scripts/deploy-website.mjs` 发布并验证 CX23，再用显式 `wrangler.jsonc` 发布匹配的 Cloudflare 网关与静态资源。网站包只包含运行时依赖和客户端资源，不包含 `.git`、研究资料、测试、环境文件、source map 或构建 manifest。VPS 发布使用版本目录和原子 symlink 切换，健康检查失败时恢复上一版。Cloudflare Worker 只包含静态资源入口与网关代理；`npm run build:edge` 是网站构建的兼容别名。API 继续使用 `scripts/build-api-release.mjs` 和 `scripts/deploy-vps.mjs`，并保留 PostgreSQL 迁移与目录导入流程。发布前应验证数据库备份；独立 API 可设置 `SEED_PUBLIC_CATALOG=1` 幂等导入目录。详见 [部署说明](DEPLOY.md)、[GitHub Actions](docs/github-actions.md) 和 [备份与恢复](docs/backups.md)。

## 主要文件

| 位置 | 用途 |
| --- | --- |
| `app/page.tsx`, `components/site/` | 首页、共享导航与中英文文档 |
| `app/mouse/page.tsx`, `components/mouse-controls/`, `lib/mouse-config.ts` | 配置工作台、可复用控件与能力校验 |
| `app/keyboard/page.tsx`, `components/keyboard-workbench.tsx` | VIA 键盘工作台、单键修改与独立演示 |
| `app/support/page.tsx` | 设备目录 SSR 页面与服务端搜索 |
| `components/device-panel.tsx`, `lib/hid.ts` | 浏览器授权、HID 结构与上报预览 |
| `components/hardware-session.tsx`, `lib/protocols/` | 真实协议会话、精确适配器注册器与回读 |
| `worker/edge.ts`, `wrangler.jsonc` | Cloudflare 静态入口、私有网关、VPC 与 R2 bindings |
| `server/api.mjs`, `server/vps.mjs`, `server/website-proxy.mjs` | 业务 API、VPS HTTP 入口与网站 SSR 代理 |
| `server/postgres.mjs`, `server/migrations/postgres/` | 生产数据库适配与迁移 |
| `server/sqlite.mjs` | 本地开发和历史单机方案 |
| `server/compatibility.mjs`, `data/upstream/` | 可追溯的公开来源目录 |
| `server/support.mjs`, `server/SUPPORT_API.md` | 描述符匹配、研究队列和功能证据 |
| `research/`, `scripts/research-*.mjs` | 不随产品发布的研究协议代码（`research/protocols/`）和测试（`research/tests/`）、公开研究快照、来源收集和候选生成；见 [研究目录说明](research/README.md) |
| `deployment/`, `scripts/deploy-vps.mjs`, `scripts/deploy-website.mjs` | VPS API 与网站服务发布入口 |
| `.github/workflows/` | CI 与手动前端部署 |

旧 Sites/D1、`worker/index.ts` 和默认 Vite 配置目前保留为历史预览/构建测试入口，不参与当前生产数据链路。旧 Docker Compose + SQLite 方案见 [历史替代部署](docs/legacy-vps-sqlite.md)。
