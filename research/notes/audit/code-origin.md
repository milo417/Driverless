# Driverless 代码来源与相似性审计

本次检查没有发现与指定 OpenMouse 版本逐字节一致的代码或图片文件，也没有发现达到主扫描门槛的业务代码片段重合。可以确认，Driverless 使用了外部公开设备资料、通用开源 UI 组件和公开协议研究成果。因此，合适的描述是“基于公开资料研究，独立实现自己的应用和适配流程”，不能用这次扫描证明“全部原创”或作无侵权保证。

审计同时检查了用户上传时的基线与本轮改动。上传前的开发历史、设计过程和素材授权文件不在现有证据中。详细输入清单、文件 SHA-256、扫描参数、短片段复核、依赖许可证和可重跑脚本见 `research/artifacts/code-origin-audit.json`。

## 比较范围

| 对象 | 固定版本或范围 | 实际取得的材料 |
| --- | --- | --- |
| Driverless 上传基线 | Git `92c90a7`，导入原 ZIP 的 `f72b55f...` 快照 | 基线文件内容 |
| Driverless 第一轮交付 | Git `631a3f0` | 用于区分原有与新增文件 |
| Driverless 当前工作树 | 以 JSON 中的逐文件 hash 为准 | 修改及新增代码、保留图片 |
| OpenMouse 应用 | `02cfaebae97f42f09c201aa881e74a0965230279` | `OpenMouse-Project/openmouse` 的 `control-panel` 分支 |
| OpenMouse 协议仓库 | `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` | `OpenMouse-Project/mouse-protocol` |

`control-panel` 是 OpenMouse 应用仓库的分支名称。两个上游仓库均只在研究目录做静态读取，没有运行其安装脚本、构建脚本、应用或驱动。项目此前的部分 CompX 资料和设备目录使用更早的 `eb9de5d...` 引用，本次相似性扫描的协议对照版本是上表的 `3e044d...`，不声称涵盖所有历史版本。[官方仓库结构说明](https://github.com/OpenMouse-Project/openmouse)

## 可重复的检查方法

1. 对选定的源代码、样式、HTML、SVG 和栅格图片计算原始字节 SHA-256，比较整文件一致性。清单覆盖范围单独列出，不把依赖包、构建输出或数据库内容算作项目原创代码。
2. 使用实际安装的 TypeScript 5.9.3 scanner 做词法分析。忽略空白、注释与顶层静态 import，统一字符串引号及数值字面量的写法，保留标识符名称、操作符和字符串内容。
3. 主扫描比较连续 40 个规范化 token 的窗口，窗口至少包含 6 个不同的非通用标识符。排除 `components/ui`、测试、声明文件、vendor、数据目录、研究输出及构建目录。React hooks、浏览器 HID 字段、断言函数等通用词汇不计入该标识符门槛。
4. 再以 24 token、4 个不同标识符做较敏感的检查，逐项检查较短的重合，避免一个高门槛的零结果掩盖常见结构。

注释及 import 的删除属于比较规范化，没有修改业务源文件。相邻窗口会重叠，窗口数不能换算成“抄袭百分比”。该方法会漏掉标识符重命名、翻译、语义改写、图像重绘和更短的复制；CSS 的词法结果也需要人工检查。它提供定位线索，无法证明开发者的历史行为。

主扫描中，上传基线与当前工作树都未发现满足门槛的匹配。较敏感的扫描发现的是 CSS 的 grid/flex 排版、响应式声明，以及两个 `useState` 初始化；最长片段为 29 token。相同的状态初始化已存在于上传基线。它们被归类为通用表达，不能据此认定复制了 OpenMouse 的业务实现。具体文件对、行号、窗口 hash 和人工分类保留在 JSON 中。

最终快照的主扫描覆盖上传基线 69 个业务源文件、当前 94 个业务源文件，对照 118 个协议源文件和 104 个应用源文件。当前敏感性检查得到 71 个重叠窗口、11 个文件对，人工复核后均归入上述通用表达。两次检查使用同一份读取到内存的文件快照，避免并行开发改变比较输入。

## 能确认的来源与区别

| 部分 | 证据 | 对外应如何表述 |
| --- | --- | --- |
| 应用与后端 | Driverless 为 React 应用，包含独立 API、支持证据队列和数据库；OpenMouse 应用使用 Preact 并调用独立协议包 | 架构和代码组织存在明显区别，但架构区别本身不能证明原创性 |
| 设备目录 | `data/upstream/openmouse-provenance.json` 记录上游 commit、提取方式和来源；兼容性页面显示来源名称 | 明确注明公开目录来源，不把上游记录或支持声明说成自己的实测成果 |
| CompX | 本项目代码引用固定的 OpenMouse 协议事实及采集说明 | 承认研究来源；协议数值、字段布局与源码表达分别管理 |
| Logitech、Finalmouse、Pulsar、Razer | 各适配器文档记录 libratbag、官方网页应用、OpenRazer 或公开抓包来源 | 描述实际独立实现和验证范围，保留引用，不声称这些协议由 Driverless 发明 |
| UI 基础组件 | `components.json`、`components/ui`、依赖清单和 shadcn vendor 许可证 | 注明 shadcn、Radix、React、Lucide 等组件来源 |
| 未知设备报告 | Driverless 有经用户同意的描述符报告、指纹和研究队列；OpenMouse 也存在支持请求界面和相关 worker | 具体说明数据结构和审核流程的区别，不把“收集未支持设备”宣传为独有概念 |

在这个范围内，未发现整套 OpenMouse UI 或协议实现被原样搬入的直接证据。也无法根据本次检查证明上传基线的所有代码和设计都是独立创作。公开文档应避免比证据更强的来源保证。[OpenMouse 协议边界说明](https://github.com/OpenMouse-Project/mouse-protocol)

## 许可证检查

OpenMouse 应用的 `package.json` 明确声明 `AGPL-3.0-or-later`，仓库包含 GNU AGPL v3 正文。其 LICENSE 文件为 33,449 bytes，SHA-256 为 `429cc8696668f427bbce064e7527bc1ed0f74ad0e99f44419af22836993d73b3`。这份应用许可不能自动推定为另一个仓库的许可。[固定版本 package.json](https://github.com/OpenMouse-Project/openmouse/blob/02cfaebae97f42f09c201aa881e74a0965230279/package.json)、[LICENSE](https://github.com/OpenMouse-Project/openmouse/blob/02cfaebae97f42f09c201aa881e74a0965230279/LICENSE)

在指定版本的 `mouse-protocol` 仓库中，未找到 LICENSE、COPYING 或 NOTICE 文件，package.json 也没有 license 字段。Driverless 没有把 `@openmouse/protocol` 加为依赖。仓库可公开查看不等于获得任意复制、再分发或改写实现的许可；需要实现其兼容能力时，应继续使用清楚标注来源的协议事实和自写代码，或先取得明确许可。[GitHub 的仓库许可说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)

Driverless 根目录目前没有 LICENSE，package.json 也没有选择项目自身的代码许可。应由 Milo 明确项目发布条款，本轮没有代替所有者选择。已经新增 [第三方通知](../../../THIRD_PARTY_NOTICES.md)，按实际安装包记录 29 个直接相关依赖，并完整保留其中 26 份可获得的原始许可证。

仍有三项具体缺口：`drizzle-orm`、`embla-carousel-react`、`input-otp` 的安装包中未找到许可证正文，官方版本标签页面在本环境也未能取得。现有记录包含实际 package.json 的 license 声明，不能把这个声明当成已经取得全部通知文件。发布包含这些依赖的编译产物前，应取得对应版本的原始许可证，并检查实际打包的传递依赖。当前清单没有完成整个传递依赖树的授权审计。

## 图片来源问题与本轮整改

上传基线包含三张厂商产品照片，已有来源网页和 hash，但没有明确的再分发授权材料。另有四张鼠标渲染 PNG，以及指向私有 Kyuu 几何资产的 provenance 文件；现有文件不足以证明该几何资产和渲染结果的发布权利。这是来源证据缺口，不是对既往使用作侵权判断。

本轮已采取具体修复：

- 删除三个厂商产品照片、四个历史鼠标渲染图、旧几何 provenance 和私有模型准备脚本。
- 删除 `docs/screenshots` 下三张嵌有旧渲染图的历史截图，避免截图继续携带已退出发布的素材。
- 新增项目直接编写的 `illustration-light.svg`、`illustration-dark.svg`，使用通用鼠标几何，不宣称对应某个厂商型号。
- 更新首页、连接面板、鼠标预览和来源文档，移除旧图片路径与零售型号图示声明。

新 SVG 不含脚本、远程引用或内嵌栅格图。原图和截图的基线 hash 仍保留在审计 JSON，原始图片没有重新加入本次交付。该整改只覆盖这次识别到的素材；没有据此宣称项目所有可能的设计权利问题都已清除。

## 下一步应保留的工程习惯

1. 新适配器提交同时包含字段来源、固定版本或下载 hash、自写协议说明及测试，避免把厂商 bundle 或许可不明的实现直接放进项目。
2. 将公开目录、厂商声称、协议候选、抓包验证和实机验证分别记录。公开来源不会自动升级成“Driverless 支持”。
3. 保留第三方组件和字体通知；对实际发布的前端包、容器镜像或桌面程序分别生成许可证清单，补齐三个直接依赖的文本缺口。
4. 项目自有代码的 LICENSE 由所有者确定。外部图像需要明确发布依据，默认使用本项目可追溯的自有示意图。
5. 在最终合并或发布前重新运行 JSON 中保存的扫描器并核对逐文件 hash。工作树继续修改后，旧快照结果不能自动代表新文件。

## 重跑

先准备两个公开上游仓库并检出本报告指定 commit。把审计 JSON 中 `reproducibility.script` 保存为本地 `.mjs` 文件，再使用 Node.js 执行，参数依次为 Driverless 根目录、mouse-protocol 根目录、OpenMouse 应用根目录和结果文件路径。需要 Driverless 已安装的 TypeScript 依赖。脚本只读取待比较的代码，不执行上游代码。

Driverless 的检查目录还需保留基线提交 `92c90a7` 和第一轮交付提交 `631a3f0`。单独的最终源码 ZIP 不包含这段 Git 历史，不能用当前代码替代上传基线后声称重现了基线比较。即使不具备完整历史，也可以核对 JSON 中逐文件 hash 和上游固定 commit。

默认执行 40-token 主扫描。设置 `ORIGIN_WINDOW=24` 和 `ORIGIN_IDENTIFIERS=4` 可重跑敏感性检查。输出是新的原始扫描结果，仍需要对命中的通用组件、CSS 和业务代码进行人工分类。本报告的人工结论不会被自动改写成“无抄袭”证明。

若设置 `ORIGIN_SECONDARY_OUTPUT` 为另一个结果路径，扫描器会在同一次运行中完成主扫描和敏感性检查，复用同一份输入快照。
