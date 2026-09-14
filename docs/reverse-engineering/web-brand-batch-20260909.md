# 官网协议批量实现 — 2026-09-09

本批把上一轮找到的 Valkyrie、Scyrox、Darmoshark 官网协议接入 Driverless 的统一设备面板。运行时组件从22增至25，精确 USB 端点候选从378增至402；新增24个端点不等于24个独立鼠标型号，也不表示已完成实机验收。

| 家族 | 新增端点 | 本批功能和范围 |
|---|---:|---|
| Valkyrie M5 / M5 Lite / M5 Pro | 3个有线 | 实际型号与当前配置核验；读取完整八槽 X/Y/RGB，六档范围内修改已有启用档、活动档及回报率。M5/Pro 在GET有效时开放LOD、Motion Sync、直线修正。独立Y与颜色保留。 |
| Scyrox | 2个有线、3个接收器 | CID62及17个MID选择3950/3955配置布局；逐档DPI、活动档、回报率，实际可读的传感器、消抖、休眠及性能设置。接收器逐次核验所连鼠标；3955未命名分支保留MID标签。 |
| Darmoshark | 16个有线 | 官方产品定义确认型号；握手选择dms/dms_v2；1–5档独立X/Y DPI表、活动档、回报率、LOD、角度、消抖、休眠、Motion Sync、直线修正及性能/滚轮设置；v2另有DPI颜色。 |

三家使用共用 `MouseSession` 和控件，不新增按品牌分叉的面板。每次编辑先比较设备当前配置与页面显示快照，写后独立读取，检查目标值及应保留的字段。高回报率按设备/型号上限限制；来源明确要求的性能模式作为联动设置处理。

来源入口：Valkyrie [官方程序](https://vkhub.valkyrie.com.cn/js/index.a72343d0.js)、[CH585协议](https://vkhub.valkyrie.com.cn/js/54f33508.js)与[本地实施记录](valkyrie-m5-runtime-20260909.md)；Scyrox [官方程序](https://www.scyrox.net/assets/index-DUfu8aky.js)、[型号声明](https://www.scyrox.net/cfg.json)；Darmoshark [官方程序](https://www.darmoshark.cc/main.c13d27c0c38ce98a.js)和程序引用的产品 API / v3 定义。原始厂商文件保留在忽略的研究目录，仅静态阅读；独立实现和来源哈希进入仓库。

Incott另行复核了官方网页和固定提交的社区工具，仍未找到完整、真实的DPI数值表GET。社区工具将档位号映射到六个硬编码预设，不能作为设备配置读回；本批未将它加入运行时。见 [Incott读回复核](incott-readback-recheck-20260909.md)。

Valkyrie、Scyrox 和 Darmoshark 的实施细节分别见 [M5家族](valkyrie-m5-runtime-20260909.md)、[Scyrox](scyrox-20260909.md)、[Darmoshark](darmoshark-config-20260909.md)。

验证已完成：新增协议测试137项（13+18+106）、共用目录/控件/研究集成测试129项，合计266项通过；TypeScript、定向ESLint、VPS构建、生成目录一致性和差异检查通过。三份协议harness的52条代码和测试指纹与当前文件一致，没有将重复运行累计为额外用例。构建仍有已有的大chunk提示。

Ego Lite真实工作台完成五条模拟设备流程：Valkyrie M5、Scyrox3950/3955、Darmoshark dms/dms_v2。逐档修改、活动档、回报率、分段DPI限制、独立Y/其他配置保留及V2颜色均取得设备侧回读结果。所有模拟会话已关闭；另外修复并检查了八档DPI按钮在桌面和390px窄屏的文字溢出。详见 [浏览器记录](../../output/browser/web-brand-batch-20260909/README.md)与[完整验证清单](../../research/artifacts/web-brand-batch-20260909-validation.json)。

本批只有源码分析、独立模拟传输与浏览器集成验证，未打开真实HID，也未执行厂商程序、部署或提交代码。既有全量审计与历史实机结论不自动覆盖本批新增代码。
