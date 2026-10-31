# 网页与原生驱动扩展下载 — 2026-10-11

本轮重点是实际下载更多网页驱动，并补充原生驱动和可供静态研究的社区源码。三个 GPT-6.1-sol 子任务分别负责新网页入口、原生驱动缺口及其他品牌；汇总时重新验证了进入网页归档的每个文件。

## 已保存的交付物

- [网页资源 ZIP（56,917,414 B，约 57 MB）](../../.mouselab-local/driver-expansion-20261011/exports/web-driver-resources-20261011.zip)
- [逐文件来源、路径、大小和 SHA-256 索引](../../.mouselab-local/driver-expansion-20261011/exports/web-download-index.json)
- [可纳入版本管理的汇总索引](../../research/artifacts/web-driver-download-expansion-20261011.json)
- [原生驱动缺口分支记录](../../.mouselab-local/driver-expansion-20261011/native-gaps/manifest.json)及[其他品牌原生驱动记录](../../.mouselab-local/driver-expansion-20261011/native-other/manifest.json)
- [社区源码固定提交下载记录](../../.mouselab-local/driver-expansion-20261011/open-source/manifest.json)

ZIP 内有 1,524 份有效资源，总计 224,161,491 B；按内容哈希去重后为 1,423 份。文件数包括共享框架、语言包、厂商页面及少量混合设备资源，不等于鼠标驱动或协议数量。

| 类型 | 文件数 |
|---|---:|
| JavaScript | 1,108 |
| source map | 55 |
| JSON 配置、元数据和语言包 | 89 |
| WASM | 5 |
| CSS | 82 |
| HTML（含来源页面） | 90 |
| 从 source map 恢复的鼠标 SDK TypeScript | 95 |

每个归档文件均通过 SHA-256 重算；哈希不一致为 0，ZIP CRC 检查通过。495 条失败、HTML fallback、空响应或非目标资源记录被排除，其中 337 条是 HTML fallback。126 份文件与上一轮网页下载具有相同内容哈希，因此不能把所有文件都称为此前未见的新代码。

ZIP SHA-256：`1b8a15070e1ac1d1d548dea5e4ab3265dfac04df829f3992923d8b4c3864064e`。

## 新增网页入口

这组覆盖 12 个品牌的 16 个鼠标面板入口，实际取得 360 份 JavaScript。以下链接的来源链和响应记录保存在 [web-discovery/manifest.json](../../.mouselab-local/driver-expansion-20261011/web-discovery/manifest.json)。统一归档进一步排除了非代码资源和空文件，最终纳入这一分支 416 份文件。

| 品牌 | 实际面板及取得内容 |
|---|---|
| DAREU | [All-in-One](https://dr.dareu.com/)；保存 `ohiddevice.js`、`jmdevice.js`、`tgdevice.js` 等模块；鼠标和键盘混合套件 |
| RAWM | [旧 HUB](https://www.rawmtech.com/hub.html)、[HUB 3](https://www.rawmhub.com/hub3/index.html)；主包、设备库和型号配置 |
| VAXEE | [中国区 VCC](https://vcc.vaxee.cn/)；API、device_factory 和型号模块；全球入口返回 403 |
| GravaStar | [Mouse HUB](https://hub.gravastar.com/)；实际鼠标主包及分块 |
| Fantech | [YXT 面板](https://device.yxt-tech.com/)；官方鼠标下载页链接；可能依赖本地桥接服务，未验证运行 |
| Valkyrie | [VK HUB](https://vkhub.valkyrie.com.cn/)；M5 相关入口及共享运行库，套件包含键盘 |
| Ryunix | [HUBX](https://ryunix.hubx.pro/en-us)；Hane 官方/经销商入口指向的分块 |
| Sprime | [Memory Manager](https://www.sprime.pro/)；设置、固件和 HID 模块 |
| Pwnage | [Web Hub](https://pwnage.com/pages/drivers-hub)；`hub-3.4.4.min.js`，另存仍公开的旧版包 |
| Rexus | [ARKA V](https://rexus-arka-v.yjx2012.com/)、[ARKA V JJK](https://rexus-arka-v-JJK.yjx2012.com/)、[ARKA VI](https://rexus-arka-vi.gxmouse.cn/)、[Riva 2](https://riva2.xcgaming.net/)；分别保存页面和实际分块 |
| Noir | [S1/E1](https://noirgear.yjx2012.com/)；面板和分块已取得；官方来源页的直接 GET 失败，另外保留公开检索取得的原始来源文本 |
| Teevolution | [TeevoLink](https://controlhub.top/teevolink)；app、vendor 和 sensor.json |

## AJAZZ / NACODEX 多型号面板

从 [AJAZZ 官方下载页](https://www.a-jazz.com/en/h-col-160.html)取得以下九个入口，并实际下载网页代码；逐请求记录见 [extra-panels/manifest.json](../../.mouselab-local/driver-expansion-20261011/extra-panels/manifest.json)。其中 T520 PRO 主包第一次下载中断，重试后完整取得 2,001,203 B，半截文件未进入归档。

| 官方标注的型号范围 | 面板 |
|---|---|
| AJ139 V2 MC | [139v2mc](https://139v2mc.yjx2012.com/) |
| T520 / AJ199 Carbon Fiber | [l0a91](https://l0a91.yjx2012.com/) |
| AJ199 MAX / T520 MAX / AJ139P V3 | [AJAZZ YJX](https://ajazz.yjx2012.com/) |
| T520 PRO | [ControlHub AJAZZ](https://controlhub.top/AJAZZ/) |
| AJ139 NL V3 Pro+ / Ultra | [NearLink](https://ajazz.r-z.co/) |
| AJ159 V2 系列 | [AJ159 V2](https://ajazz.szslxd-tech.com/) |
| AJ200 / T520 / AJ199 AI 系列 | [AI 面板](https://ajazz.x.isparkchip.com/) |
| NJ07 / NJ08 / NJ09 / NJ11 | [NACODEX](https://nacodex.yjx2012.com/) |
| AJ159P-3950 / AJ179P-3950 | [3950 面板](https://ajazz.xcgaming.net/) |

## 补齐已有品牌的网页材料

- **EWEADN**：从 [当前 HUB](https://new-hub.eweadn.cn/)的 Webpack 字面映射解析出 54 个动态 chunk，取得该分支 112 个资源，其中 JavaScript 59 份、有效 source map 52 份。map 中有 2,755 条源码项，按内容去重 2,354 份。单独整理出 95 份鼠标 SDK TypeScript，覆盖 freq、jiangmeng、beiying、zhanli 及共享代码；见 [源码索引](../../.mouselab-local/driver-expansion-20261011/eweadn-dynamic/mouse-sdk/index.json)。此前缺少的动态传输模块现在已有可读源码；尚未做硬件验证。
- **ATK / VXE**：通过 [官方更新接口](https://api.vxe.com/v1/device/update/win32/version)取得 3.2.27、asarVersion 77 的 60,065,440 B 更新包，并下载 [v3 网页](https://v3-hub.atkgear.com/)主包、vendor、语言包及动态模块。ASAR 内网页代码已静态提取。
- **VGN**：[HUB](https://hub.vgnlab.com/)当前主包完整保存，3,115,869 B。
- **MCHOSE**：[官网](https://www.mchose.com.cn/)网页脚本、CZ_SHARED_DATA loader、[asset-manifest](https://www.mchose.com.cn/cizhou/CZ_SHARED_DATA/asset-manifest.json?v=1)及其声明的 hashed JS 已保存。部分资源是很小的懒加载布局模块，不能视为独立鼠标协议实现。
- **IPI**：[官方软件页](https://ipigame.net/en/software)指向的 [支持中心](https://www.ipigame.cn/support)代码暴露公开 recognition-rules API。顺着该规则实际取得 dc/qbz/sp.ipigame.cn、hub.sparklinkplayjoy.com、www.sparklinkplayjoy.com、eazsoo.xsyd.top 六组面板的 HTML、主包、device/vendor、CSS 和动态模块。规则包含键盘设备，未全部计为鼠标面板。见 [补查清单](../../.mouselab-local/driver-expansion-20261011/web-supplement/manifest.json)。
- **桌面内嵌网页**：静态展开 NinjaForce 1.0.8、Pwnage Hub 0.0.17、LAMZU Aurora 1.0.37 和 ATK 更新 ASAR，保存网页脚本、配置及可用 WASM；索引记录父 ASAR 哈希和成员位置。没有把这些内嵌构建称为同版本公开网站。

## 原生驱动和社区源码

原生两组共保存 23 个发布包/更新包响应，合计 664,893,475 B（约 665 MB）；Darmoshark M2 PRO 与 M3 PRO 两个 URL 返回同一哈希，因此按内容计为 22 个不同包。原生安装包留在原下载目录，未混入网页 ZIP。

| 分支 | 本轮实际保存 |
|---|---|
| 原生缺口 | 6 个包：ATK ASAR 更新、NinjaForce CN 安装包、Scyrox RAR、Darmoshark M2 PRO / M3 PRO / M3 8K；298,863,185 B |
| 其他品牌 | 17 个包：Pwnage 4、Fantech 3、DAREU 4、LAMZU 3、Endgame 2、Zaopin 1；366,030,290 B |

另外下载并固定提交保存了 14 个社区源码仓库：rivalcfg、mouse_m908、gloriousctl、glorious-ctl、alloyctl、EWEADN-H2-Control、MouseFlash、mouse-battery-monitor、mouse_tray、mouse-battery-tray、mouse-kit、Wireless-Mouse-Firmware-Reverse-Engineering、OpenRazer、razer-macos。源码下载记录区分社区项目与厂商驱动；保存提交和源码不代表它们已经经过兼容性审查。

社区网页 MouseFlash、UMD、mouse.lunafury.games 也有独立资源快照。Titan Elite T1 面板实际下载成功，但官方来源链未核实；IPI 的另一个 ControlHub 入口同样保留社区线索标记，未混作官方确认入口。

## 未取得或尚未验证的部分

- MCHOSE 原生安装包和部分 loader CDN 超时；Incott 网页入口超时；Motospeed 官方 Web Driver 分类未解析到实际面板。
- HyperX 安装包约 503 MB，Glorious Windows/macOS 安装包约 391/651 MB，超过本轮分支的单文件预算，仅记录官方链接和响应元数据；本轮没有新下载 macOS 安装包。
- universal-mouse-drivers 的源码压缩包超过 64 MiB 上限而中止，没有计为源码下载成功；其公开网页资源另行成功取得。
- 多个站点未公开业务 source map，404 或返回 HTML 的响应已排除。AJ159 V2 中若干类似源码路径的字面引用也无法直接取得，不能据此声称抓取完整。
- 下载只证明保存了可获取的字节。本轮未运行厂商代码、安装驱动、连接设备或刷固件；归档未验证离线运行，站点仍可能依赖接口、原始域名和未取得资源。

所有原始材料保存在仓库的 `.mouselab-local/driver-expansion-20261011/` 下。该目录是本地研究材料，报告和小型汇总索引可单独纳入版本管理。
