# Driverless UI 参考与决策

研究日期：2026-09-05。参考用于理解排版、信息结构与交互，不复制品牌资产。

| 已核实的事实 | Driverless 的设计决策 |
| --- | --- |
| [OneKey 官方字体源码](https://raw.githubusercontent.com/OneKeyHQ/app-monorepo/x/packages/components/src/hocs/Provider/web-fonts.css) 使用 Roobert 400–700、Geist Mono，并全局开启等宽数字。 | 使用自托管 Geist 与系统中文回退；USB 标识用等宽字体，数据数字启用 `tabular-nums`。未复制 Roobert 字体文件。 |
| [OneKey 导航源码](https://raw.githubusercontent.com/OneKeyHQ/app-monorepo/x/packages/components/src/layouts/Navigation/Tab/TabBar/DesktopLeftSideBar.tsx) 区分当前页面、悬停与按下状态，图标配合文字标签。 | 稳定侧栏、简短页面名称；不在标题旁堆叠英文小标签或宣传徽章。 |
| [OKX Portfolio 官方说明](https://www.okx.com/en-gb/help/how-do-i-manage-my-assets-in-my-okx-wallet-web) 将资产、授权与活动按任务归入同一工作界面。 | 采用工作台结构：当前设备为主，社区设备为紧凑列表，技术资料按需展开。未验证 OKX 的生产字体，不据此指定字体。 |
| [Transitions](https://transitions.dev/) 提供面板展开、标签指示器、骨架到内容和加载到成功等状态转场。 | 动效用于操作反馈与层级变化；高频数据保持稳定；支持减少动态效果设置。 |
| [Componentry](https://componentry.dev/docs/components/hover-transition) 支持可组合默认/悬停内容、方向与时长。 | 借鉴组件封装与细节，重要操作常驻；设备工作台不采用磁吸按钮、粒子标题或 WebGL 背景。 |
| [Morphicons 官方文档](https://github.com/guillermolg00/morphicons#usage) 接受 SVG 图标数据，减少动态效果需要显式 `reducedMotion="user"`。 | 图标变形仅用于同一操作的状态切换；静态列表使用统一 Lucide 图标。 |

## 社区设备预览

`CommunityPreview` 直接读取 `/api/v1/devices`，沿用公共设备记录类型。服务器按 `last_seen` 倒序返回，预览取前 3 项；展示名称、USB 标识、审核阶段和上报次数。加载、空数据、失败分别呈现，失败提供重试，不显示模拟统计或样例设备。

浅色卡片使用 16px 圆角、1px 分隔线；16px 标题、14px 正文、13px 辅助信息。布局与尺寸为本项目决策，并非上述产品的逐像素测量。真实鼠标支持能力与审核状态仍以服务端数据为准。

## 实际组件间距测量

2026-09-05，在 Codex Chromium 浏览器 1280×720 桌面视口中读取 DOM computed styles：

| 页面 | 网格间距 | 卡片圆角 | 文字区内边距 / 内部间距 |
| --- | --- | --- | --- |
| Transitions 首页 `#components` | 24px，三列各 320px | 外层 24px，预览区 14px | card-meta gap 6px |
| Componentry 文档 `#text-animations` | 16px，三列 | 16px | 文字区 8px 16px 16px，标题/说明 gap 6px |

Driverless 采用 24px 主网格、16px 次级网格、24px 卡片内边距、16px 圆角；关系紧密的文本间隔 6–8px。此处为实测与实施选择，不把两者混称。


## 2026-09-05：界面精简

直接检查 https://app.onekey.so/market 与 https://www.okx.com/en-us/markets/prices 。采用紧凑横向导航、黑白主色、细分隔线与按需显示信息。移除首页重复标题、社区推广卡、步骤条、空设备档案和宣传页脚。只有连接设备后展示真实设备资料；设备设置仍如实标记未开放。KO ONE 使用三张本地静态图片，无 WebGL。
