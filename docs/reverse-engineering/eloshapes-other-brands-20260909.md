# EloShapes 其他品牌驱动补充 — 2026-09-09

本轮重新打开 EloShapes，读取鼠标浏览页的 **193 个品牌、1,674 个产品记录**，再沿品牌官网查找驱动。EloShapes 用于确认品牌和产品线；官网入口、USB 身份和实际协议代码分别核对。品牌目录不是驱动支持清单。

已经新增 **ASUS、ROCCAT、Rapoo 三个运行时组件、7 个明确 USB 端点**。当前注册表为 **22 个运行时组件、378 个 USB 端点候选**。这些数字不等于完整支持的品牌数或独立型号数，也不增加实机验证范围。

## 本轮实际接入

| 适配 | 精确端点与功能 | 读写边界 |
|---|---|---|
| ASUS ROG 有线 | Keris `0b05:195c`：四档 100–16000 DPI；Gladius II Origin `1877`、PNK LTD `18cd`：两档 100–12000 DPI；步进 100，均提供 125/250/500/1000 Hz | Gladius 另支持活动档切换，Keris 不开放该命令。完整设置与当前配置读取，单字段 SET＋SAVE 后独立回读；不包含 Omni 接收器。[来源](asus-wired-runtime-20260909.md) |
| ROCCAT Kone EMP | `1e7d:2e24` 有线：已启用 DPI 档、活动档、100–12000 DPI、步进 100、125/250/500/1000 Hz | 保留独立 Y、灯光及其他配置。Feature4 选择读取配置，Feature6 写入一次完整校验和记录；前后核对当前配置和完整记录。[来源](roccat-kone-emp-20260909.md) |
| Rapoo VT_nrf54L | VT0 `24ae:4610`、VT3S `4611`、VT3 `4612` 有线：最多七档 50–26000 DPI、步进 50，活动档和 125–8000 Hz | 依据官方 USB 页的回报率表，保留独立 Y、未启用档和其他字段。每个 EEPROM 写后独立核对完整设置范围及当前配置；不包含接收器与其他协议家族。[来源](rapoo-vt-20260909.md) |

三组会话通过同一注册表与共用控件选择，不新增品牌专用页面。目录元数据、覆盖生成器和协议 harness 已同步。ASUS／ROCCAT／Rapoo 分别交给另一位实现者只读审查，未发现阻止整合的问题。

## 重新找到的下一批来源

| 品牌 | 本轮实际查看的入口 | 可推进的具体内容 |
|---|---|---|
| Incott | [官方网页驱动](https://incott.net/mouse/) | 页面列出 G23、G24、G23V2、零29、零39。已静态确认 Feature9 命令、型号与档数读取，但尚未找到完整 DPI 数值表 GET，状态回复处理也存在疑点。先补实际配置回读依据，再进入会话实现。 |
| Valkyrie | [官方下载](https://dl.valkyrie.com.cn/) → [VK HUB](https://vkhub.valkyrie.com.cn/) | M5 系列页面的更新日期为 2026-08-28。当前脚本包含 M5／Lite／Pro／EVO／Super／Ultra／MAX 及接收器声明，且存在不同协议实现。M5／Lite／Pro 已定位到共同的 WebHID 配置类，有 DPI 和回报率 GET／SET；可作为下一组明确实现目标。 |
| Scyrox | [下载页](https://scyrox.com/pages/download)、[S-Center Web](https://www.scyrox.net/) | 浏览器应用仍可访问，已保存当前源码；下载页另列桌面 S-Center、V8 和 V6 更新工具。需要核对各代内部型号、EEPROM 配置布局和实际路由，不能把 V8 的布局直接推给 V8S／V6S。 |
| Darmoshark | [网页驱动](https://www.darmoshark.cc/) | 当前脚本含 M3 Pro／M3XS／M3 Pro Max／M5／M5 Pro／M5 Air／N7 等固件型号映射和 HID 配置代码。型号表是定位线索，配置命令和固件更新命令须分别核对；本轮不将表内型号注册为可写设备。 |
| Zaopin | [品牌下载页](https://www.zaopinworld.com/xiazaizhongxin.html)、[Control Hub 线索](https://www.controlhub.top/zaopin/) | Control Hub 的品牌应用与源码可访问；品牌下载站此次浏览器访问遇到证书域名错误，未绕过。此轮未新确认两者的官方互链，因此先保留为待核实来源。 |

Valkyrie 的型号声明保留了同一 USB ID 的不同配置版本及鼠标／接收器类型：12 个源码声明不是 12 款独立鼠标，也不代表已支持 12 个端点。已经定位的具体协议代码见 [下一批协议入口](eloshapes-next-protocol-leads-20260909.md)。

[本轮来源账本](../../research/artifacts/eloshapes-other-brands-20260909.json)保存 EloShapes 品牌列表、官网路线、7 份入口脚本的 URL／大小／SHA256 与 Valkyrie 原始型号声明。下载的厂商代码保留在忽略目录，未导入运行时；没有运行安装器、固件更新器或实际 HID 操作。

## 验证

- 最终定向回归：175/175，通过 10 个相关测试文件；包括 13 个 ASUS、16 个 ROCCAT、42 个 Rapoo 用例及共享目录／动作／会话／覆盖检查。
- TypeScript、定向 ESLint、VPS 构建、覆盖与研究派生文件检查通过。
- Ego Lite 中的实际工作台使用四组独立合成 HID：Keris、Gladius、Kone EMP、Rapoo VT0。四组均完成 DPI 页面修改与独立回读；另验证三家的活动档切换及 Rapoo 1000→8000 Hz。
- 真实页面验证发现并修复 Rapoo 重复发布存储档位状态而隐藏切换按钮的问题。Keris 仍正确显示当前档并禁用切换。
- 四组 DPI 修改均确认保留其他配置：ROCCAT stage3 X1600→3200 保留 Y1800／灯光，Rapoo stage2 X800→1200 保留 Y1600；ASUS 保留整个配置中的非目标字节。

首次全并发测试有一个进程以 SIGBUS 退出，随后限制测试并发为 2 的最终完整定向运行全部通过。没有将该进程异常计作通过，也没有加入重试专用产品代码。

[文件指纹和验证记录](../../research/artifacts/eloshapes-other-brands-20260909-validation.json)、[浏览器结果](../../output/browser/eloshapes-other-brands-20260909/README.md)。本轮没有新增实机验收、断电持久化验证或部署。
