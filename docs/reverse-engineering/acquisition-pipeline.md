# 官方驱动采集 pipeline

2026-09-07 新建 `eloshapes-20260907`，在 HANDOFF-ASTRA 指定的 final 副本内工作。EloShapes 用于发现鼠标名称；驱动入口再由各品牌官网确认。此次目录完整取得 1,671 条记录、190 个主品牌；包含联名合作方共 193 个品牌名称。

本地运行目录：`.mouselab-local/pipelines/eloshapes-20260907/`。采集从 final 副本开始；期间最新 handoff 已将后续开发入口切回主仓 `/Users/milo/Projects/Repos/Driverless`，本轮新增工具、测试及文档已单独同步到主仓。主仓中的上述运行目录是指向原始采集目录的符号链接，原件未搬动或重复复制。

## 产物入口

| 入口（相对于运行目录） | 用途 |
| --- | --- |
| `REPORT.md`、`pipeline-summary.json` | 本轮采集量、失败候选、输入哈希与运行时基线核对；以最终生成值为准 |
| `discovery/catalog.json` | 完整型号、变体、来源 ID/slug、尺寸、重量、传感器与连接规格；未知值保留 null |
| `discovery/brand-link-candidates.json` | 品牌网站与购买链接候选；尚未核实的链接不会标记为官方驱动 |
| `brand-queue.json`、`model-queue.json` | 所有主品牌及型号的后续研究队列；品牌来源关联与精确型号兼容性分开 |
| `web/manifest.json`、`web/README.md` | 官网→Web 应用→JS/WASM/鼠标配置原件的来源链、版本线索与静态报告 |
| `web/derived-device-configs.json` | MCHOSE 压缩鼠标配置的离线解压结果、型号标签与父原件哈希 |
| `native/manifest.json`、`native/README.md` | 官方桌面原件、版本冲突、包内文件、静态检查与下载状态 |
| `native/identity-evidence.json` | 明确设备配置与历史身份的原件重核；每项保留证据等级 |
| `analysis/vendor-device-facts.json` | WLMOUSE、LAMZU、G-Wolves 明确成对的型号／连接方式／VID/PID 厂商声明；引导程序与歧义字段另列 |

这是一轮完整目录发现及优先品牌采集，尚未取得每个品牌、每个型号的全部驱动。未查品牌、未选旧版本及失败 URL 仍保留在队列或对应清单中。静态源码中的导出文件名或示例也可能成为失败 URL 候选，因此失败候选数不能当作不可用品牌数。

## 本地复验

在主仓 `/Users/milo/Projects/Repos/Driverless` 执行：

```sh
npm run driver:pipeline -- --run .mouselab-local/pipelines/eloshapes-20260907
npm run driver:pipeline:check -- --run .mouselab-local/pipelines/eloshapes-20260907
node --test research/tests/driver-*.test.mjs
npm run research:check
npm run driver:coverage:check
```

汇总器不发网络请求。它重算 downloaded/generated 文件的完整 SHA-256，检查大小、来源时间、文件路径、发现目录完整性、三阶段完成标记与运行时源码基线。网络下载数仅计算 `downloaded`；解压、脚本、脱敏头和派生索引属于 `generated`。报告输入发生变化后 `--check` 会失败，需先检查新来源再重新生成。

重新获取网页与安装器的命令分别写在三个阶段的 README。EloShapes 采集器要求新空目录；Web 采集器可按品牌 slug 重跑并复用哈希一致的本地文件。需要新网络快照时使用新的运行目录和配置，保留旧原件，不能把本地缓存复验时间当作新下载时间。

## 后续从哪里开始

先根据 `brand-queue.json` 选择尚未获取的官方来源，或从 `analysis/vendor-device-facts.json` 与 `native/identity-evidence.json` 选择有明确身份声明的型号。继续核对有线、接收器、接收器后方鼠标、共享 USB ID、报告集合、长度及固件版本，再研究读取命令与响应关联。

此次只建立研究输入，没有启用新适配器、写入、配对或刷写权限；下载包未安装或执行，设备未连接。所有厂商原件都放在被忽略的本地运行目录中。界面交付 ZIP 在并行工作中也有更新，其 pipeline 工具与本轮最终文件哈希不同；本轮应采用主仓中已同步的 pipeline 工具和本地运行目录，不以该 ZIP 作为这轮采集交付。主仓已有并行发布留下的未提交改动，本采集任务只同步了自己的工具、测试与文档，没有提交、推送或覆盖其它改动。

## 并行改动记录

采集期间基线检测到 `components/site/site-header.tsx`、`components/site/site.css`、`app/layout.tsx` 三项 UI 文件变化。本采集任务没有编辑这些文件，现场变化已保留；`pipeline.json` 逐项保存旧哈希、保留哈希和说明。全量源码不再宣称完全未变，协议与 HID 文件仍与最初基线一致。后续出现未登记路径或不同哈希仍使校验失败。
