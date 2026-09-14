# Driverless 最终工程与来源审计

审计日期：2026-09-07。项目所有者：Milo。工作分支：`feature/protocol-research`。审计对象为用户提供的源码及本轮增量；没有发布生产站点或推送远端。本报告关注可验证的工程事实、来源和界面体验，不构成法律鉴定。

## 1. 结论

Driverless 已形成独立的鼠标与 VIA 键盘工作台，包含浏览器协议会话、用户同意上报、支持数据库、研究队列和独立研究 pipeline。它与 OpenMouse 的目标有交集，底层都利用 WebHID 访问厂商配置接口；这些通用原理和产品类别本身不能用来判断抄袭。

当前不能声称 Driverless 已全面优于 OpenMouse，也不能承诺支持其表单上的所有鼠标。19 个鼠标 USB 身份已进入本地实验适配范围，其中包含不同接收器身份，全部仍待实机验收。VIA 已实现真实通信和单键持久改写，但灯光、宏、旋钮和磁轴专有功能尚未接入。原生无线对码尚未实现。

针对固定 OpenMouse 版本的扫描未发现整文件一致的代码或图像，也没有发现达到主扫描门槛的业务代码重合。较短的重合经检查属于常见 CSS 与 React 状态初始化。这支持“在已检查范围内，未发现直接搬运证据”的结论，无法证明全部原创或排除更早的复制、改写、重命名与素材权利问题。

本轮已移除缺少授权证据的旧厂商照片和关联模型素材，改用项目自有通用示意图，并补充第三方通知。项目自身 LICENSE 和三个依赖的许可证正文仍需补齐。

## 2. 原理与架构区别

WebHID 通过用户电脑上的浏览器与本地 HID 接口通信。页面实现厂商的报文编码、回复解析和事务处理；操作系统仍负责基础 USB/HID 驱动。VPS 负责数据库和研究服务，无需购买并连接每一种鼠标。[Chrome WebHID 文档](https://developer.chrome.com/docs/capabilities/hid)

| 维度 | Driverless 当前实现 | OpenMouse 已观察范围 | 判断 |
| --- | --- | --- | --- |
| 设备通信 | React 中的独立会话和协议 codec；精确身份与报告结构检查 | Preact 应用调用独立协议包，官网说明使用 WebHID | 技术路线相同，应用与实现组织不同 |
| 未知设备 | 明确同意、JSON 预览、描述指纹、数据库归并、管理员证据队列 | 有支持请求界面、支持表和相关 worker | 该产品概念有重叠，不能宣传为独有发明 |
| 数据架构 | Cloudflare 前端、VPS API、PostgreSQL；本地 SQLite，私有 R2 备份 | 官网强调本地配置和不上传遥测；支持请求另有流程 | 应准确说明 Driverless 何时上传、上传什么 |
| 写入验证 | 少数 Logitech 活动设置；VIA 单键持久改写；确认后回读 | 上游有多协议与设置功能，其声明不等于本轮实机测量 | Driverless 需要更多真实硬件证据 |
| 键盘 | VIA 9 至 13、定义导入、布局、层与基础改键 | 本次审计的 OpenMouse 应用主要面向鼠标 | 扩展产品范围已有实际代码 |
| 无线配对 | 已研究官方流程和部分命令，原生功能未开放 | 具体能力随协议和型号变化 | 不能将 WebHID 授权写成 RF 对码成功 |

OpenMouse 页面与代码来源：[首页](https://openmouse.app/landing)、[控制面板](https://control.openmouse.app/)、[应用仓库](https://github.com/OpenMouse-Project/openmouse)、[协议仓库](https://github.com/OpenMouse-Project/mouse-protocol)。

## 3. 实际可执行范围

| 协议 | 精确候选身份 | 本轮实现与限制 |
| --- | --- | --- |
| Logitech HID++ | 046d:c084、c092、c09d | 协商能力，读取 DPI/回报率；单次同意后改活动值并回读，不保存板载配置 |
| CompX | 373e:006a、006b、001c、001d、001e；37b0:0009、0010 | KO-ONE、Maya X、INCA 候选只读；接收器后方型号仍待核验 |
| Razer Viper V4 Pro | 1532:00e5、00e6 | 捕获到的 90 字节 Feature 协议，DPI 档位、回报率、电量只读 |
| Finalmouse | 361d:0100、0300、0301、0310、0311 | ULX/SLX 控制接口只读 DPI 和回报率；固件接口排除 |
| Pulsar eS Xlite | 3710:9604、5602 | vMouse report 14；先检查附属 PID 与无线状态，再读取设置 |
| VIA 键盘 | 定义文件的 VID/PID，加 ff60:0061 Raw HID、32 字节 input/output report 0 | 协议 9 至 13；读层数与键位；确认后单键持久写入，先核对原值，再回读结果 |

型号名称、USB ID、类似芯片均不足以证明全部固件兼容。未知接口、bootloader 和含歧义的接收器不会凭数据库记录自动解锁写入。无硬件时可从 `/app?demo=1` 和 `/keyboard?demo=1` 检查演示；演示数值与真实回读分开。

VIA 已使用 OWLab Vento80 官方完整 JSON 做布局验证，解析出 6×17 电气矩阵、88 个物理位置。复杂 KLE 旋转、可选布局或无法明确映射的定义，会退回有提示的电气矩阵。磁轴触发行程和快速触发属于厂商扩展，VIA 基础协议不能自动提供这些能力。[Qwertykeys / OWLab 官方固件与定义](https://www.qwertykeys.com/pages/fw)

## 4. 全量型号与驱动研究

| 统计口径 | 结果 | 不代表什么 |
| --- | --- | --- |
| 全部来源行 | 1,234 行，完整保留实时表、静态表、旧目录 | 不代表 1,234 种唯一鼠标 |
| 严格型号标签 | 831 个，165 个规范化品牌字段 | 包含表单噪音与版本差异，不能自动纠错合并 |
| 本地鼠标 USB 候选 | 19 个身份，对应历史来源中 12 行 | 不代表 19 个实机通过型号 |
| 精确来源审核 | 8 条审核关联 22 个来源行 | 不代表全部来源已逐个下载和逆向 |
| 品牌来源清单 | 19 品牌，13 条网页路线或线索 | 发现官方入口不等于已解码协议 |
| 实机验证 | 0 | 所有鼠标和键盘仍需真实设备验收 |

1,234 行中保留 2 个键盘例外，其余 1,232 个鼠标来源行均仍待实机验证。来源矩阵没有把未分发的厂商原件放进仓库，因此逐行原件校验计数 `inspectedArtifactSourceRows` 保持 0。实际下载与静态分析单独保存在以下证据账本，不能混用这两个计数。

| 品牌 | 实际取得和分析的材料 | 结果与剩余工作 |
| --- | --- | --- |
| LAMZU | 安装器、MAYA 工具包、Aurora HTML/JS/型号 JSON，10 个对象 hash | 多协议分支、接收器身份、托管 SDK 对码调用；原生 RF 负载尚未完整还原 |
| Razer | 官方网页资源、Windows 驱动、公开 Viper 抓包 | 驱动 hash 与 695 条报告 CRC 核验；独立只读适配 |
| Pulsar | Bibimbap 两套网页应用和 Fusion 离线 ZIP/EXE | 两套协议与配对命令差异；离线包内层应用未完全展开 |
| Finalmouse | 官方 XPanel 页面与 JS 共 95 个文件 | ULX/SLX 报文差异、精确控制接口与配对线索；只读适配 |
| Endgame / Glorious | 4 个官方工具包 | 2 个 Endgame 精确接口、11 组 Glorious 鼠标/接收器关系与部分配对协议 |

厂商安装器和原生代码没有执行；原始 bundle、固件、抓包和反汇编全文不随源码交付。各品牌记录包含官方地址、字节数、SHA256、定位方法和未完成事项。完整矩阵及证据位于 `research/generated/DRIVER-COVERAGE.md` 和 `research/artifacts/`。

## 5. 相似性、许可证与素材

对照版本为 OpenMouse 应用 `02cfaebae97f42f09c201aa881e74a0965230279` 和协议仓库 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`。Driverless 同时检查上传基线 `92c90a7` 与当前代码，逐文件 hash 记录在 `research/artifacts/code-origin-audit.json`。

主扫描比较 40 个规范化 token 的连续片段，至少包含 6 个不同的非通用标识符；另以 24 token、4 个标识符做敏感性检查。排除依赖、测试、生成数据和 UI 基础样板，保留人工分类。短重合最长为 29 token，涉及通用 CSS 和已存在于基线的两个状态初始化。没有将零匹配换算为“原创率 100%”。

| 项目 | 审计结果 | 处理 |
| --- | --- | --- |
| OpenMouse 应用许可 | 固定版本明确 AGPL-3.0-or-later | 未加入为依赖，未复制其应用实现；不能把应用许可推定给另一个仓库 |
| mouse-protocol 许可 | 固定版本没有发现 LICENSE 或 package license 字段 | 保留协议事实来源，避免直接复制许可不明的实现 |
| 公开设备目录 | 原项目已记录 OpenMouse 来源及提取方法 | 继续署名，不把上游支持声明变成 Driverless 实测 |
| UI 与字体依赖 | 29 个直接相关依赖已列出，保留 26 份实际取得的许可证 | 已新增 THIRD_PARTY_NOTICES；传递依赖未完成全面授权审计 |
| 三个依赖文本缺口 | drizzle-orm、embla-carousel-react、input-otp 安装包未带已找到的正文 | package 声明已记录，发布编译产物前补齐相应版本通知 |
| 历史图片 | 3 张厂商照片、4 张渲染图及私有模型来源缺少发布依据 | 移除原图、3 张关联历史截图、provenance 和准备脚本；改用 2 张自有 SVG |
| 项目自身许可 | 根目录仍无 LICENSE | 由项目所有者确定发布条款，本轮没有代选 |

公开可见不自动等于允许复制再分发。[GitHub 的仓库许可说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)。上述素材结论指授权证据不足，没有断言既往使用侵权。完整方法和重跑脚本见 `docs/audit/code-origin.md`。

## 6. UI 审计与键盘设计

本轮实际查看 OpenMouse 首页及未连接控制页、VIA 与 Qwertykeys 的配置入口、RAKKA 国际配置站的连接和演示流程，并保存截图。比较采用观察到的任务路径，未凭配色或个人偏好评定全面胜负。

| 观察 | 优点 | 改进或限制 |
| --- | --- | --- |
| Driverless 首页 | 主操作、演示、目录搜索与来源说明有清楚层级，现有白底/橄榄绿风格延续 | 页面同时讲多种设置，需持续注明实机与演示范围 |
| OpenMouse 未连接页 | 添加设备目标明确，深色界面干扰少，侧栏保留设备入口 | 首次未连接时可见的功能预览有限；英文切换后顶端状态仍保留中文 |
| Driverless VIA 页面 | 物理位置、当前层、选中键、修改前后和保存范围可连续查看 | 新用户需要自行取得正确 VIA JSON；复杂布局回退尚不如专用渲染器完整 |
| VIA / Qwertykeys 入口 | 授权动作集中，固件文档入口明确 | 未连接时主要显示品牌插画与授权动作，本轮未验证真实设备连接后的页面 |
| RAKKA 演示 | 设备演示、基础/专家模式、配置文件、按键与触发分类齐全 | 本轮窗口出现尺寸过小拦截；其磁轴专有能力不能由 VIA 基础改键代替 |

来源：[VIA](https://usevia.app/)、[Qwertykeys 配置工具](https://cfg.qwertykeys.com/)、[RAKKA 国际配置站](https://kb.rakka.dev/#/)。页面根据浏览器语言显示本地化文字，截图反映本次观察状态。

键盘工作台沿用项目视觉系统，新增了本地 60% 演示、层选择、键码搜索和单键对照；没有导入 RAKKA、OWLab 或 VIA 的品牌插画、样式文件或页面代码。可借鉴的原则是操作分组与状态清晰，专有功能须独立研究后再增加。

当前预览可以显示 Driverless 的 SSR 界面，但浏览器无法导入开发交互入口，重新加载后仍失败。此次截图可证明可见布局，不能证明客户端交互或真实硬件已经验收。源码构建、协议模拟和 SSR 路由测试单独记录。

## 7. 验证结果与验收顺序

软件回归共 256 项，255 项通过、1 项真实 PostgreSQL 集成跳过、0 失败。TypeScript、VPS、SSR 与研究检查通过，Cloudflare 生产构建另行直接确认全部 5 个阶段完成。定向 ESLint 为 0 错误、1 个 effect 清理 ref 警告。完整记录以 `docs/verification.md` 为准，覆盖 TypeScript、VPS 构建、SSR 路由、API/数据库流程、协议会话、VIA 布局和研究快照，再完成 Cloudflare 生产构建。测试使用合成 HID 设备，真实 PostgreSQL 集成因环境缺少专用测试库而跳过。

本轮复查修复了 CompX 未持有会话时借用已打开设备发送查询、嵌套非 vendor 祖先未正确排除，以及 Razer/Pulsar 主动节流被误算进传输超时的问题。回归检查实际收发、时序、所有权和取消效果，未以测试数量证明兼容性。

仍未完成：真实鼠标/键盘验收、原生 RF 对码、所有目录型号逐个下载逆向、Docker 镜像运行、真实 PostgreSQL 集成、远程 Actions 执行、GitHub 推送和生产发布。GitHub 连接器读取目标仓库仍返回 404，本轮继续使用上传源码完成工作。

建议先在本机运行 `npm ci` 和 `npm run dev:local`，检查鼠标与键盘演示，再用已有设备完成只读验收。对可写设备逐键或逐项确认，拔线后重连核对持久范围。详细步骤见 `docs/ACCEPTANCE.md`。

无需购齐所有鼠标的持续路径是：用户同意上报描述结构，数据库按指纹聚合需求，研究公开协议，发布有限适配器，由持有精确型号的志愿者确认。优先补实机证据和少数高需求型号，可降低成本；一次成功不能推广为整个品牌兼容。

## 附录：审计截图

截图采集于本轮审计，Driverless 为本地 SSR 状态。第三方截图只用于本报告的界面比较，未加入应用资源。

![Driverless 首页](screenshots/driverless-home.jpg)

![OpenMouse 首页](screenshots/openmouse-landing.jpg)

![OpenMouse 未连接控制页](screenshots/openmouse-control-final.jpg)

![Driverless VIA 键盘布局](screenshots/driverless-keyboard-full.jpg)

![Qwertykeys VIA 入口](screenshots/qwertykeys-via.jpg)

![RAKKA 窗口尺寸提示](screenshots/rakka-demo.jpg)
