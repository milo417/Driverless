# 本轮最终验证 · 2026-09-08

本地工作台 `http://127.0.0.1:4173/app` 已刷新到当前实现，Chrome 中 KO-ONE 有线配置接口保持连接。未部署生产服务，未上传真实录制。没有提交或回退原工作区的其他修改。

## 自动检查

| 范围 | 结果 |
| --- | --- |
| 全部应用、协议与服务器测试 | 415 项：414 通过，1 项真实 PostgreSQL 因没有 `TEST_DATABASE_URL` 跳过 |
| 随后新增的离线差分、历史快照验证 | 15 项通过；与上一行合计 429 通过、1 跳过 |
| 最后按键说明文字调整后的 UI 复查 | 28 项通过，已包含在原总数内，不重复计数 |
| Python 实机 helper 的假设备测试 | 29 项通过，不访问硬件 |
| Python 原生协议提取测试 | 6 项通过 |
| TypeScript、相关应用与研究代码 ESLint | 通过；不将第三方厂商源码纳入项目 lint |
| SSR、VPS、Edge 构建 | 通过；VPS 存在较大 chunk 提示，Edge 有 vinext 依赖导入提示，均未影响构建完成 |
| 构建入口 | 已修复非可执行 shell 和缺少 GNU timeout 的 macOS 路径；有限超时、退出码透传、终止升级和显式 Sites 环境检查通过 |

完整回归命令为 `node --test --test-concurrency=1 tests/*.test.mjs server/*.test.mjs`；HTTP 用合成数据与临时库，未把真实录制当测试上传。新增两份测试文件随后单独运行。核心日志保留在本机 `/tmp/driverless-final-*`。

## 实机与页面

本轮有线范围：`373e:006a`，固件 `01 07 01 0e 00 6a`，profile 1，配置接口 3，vendor Feature report 0 / 64 字节。以下检查均完成修改后回读、恢复和相关配置一致性检查：

| 原始证据 | 检查数 | 实测转换 |
| --- | ---: | --- |
| [DPI 与回报率](../../research/artifacts/koone-wired-write-verified-20260908.json) | 6 | DPI 1600→1700→1600；1000→500→1000 Hz |
| [LOD、去抖与切档](../../research/artifacts/koone-wired-performance-verified-20260908.json) | 9 | LOD 1→2→1 mm；去抖 5→7→5 ms；档位 3→4→3 |
| [非当前档 DPI](../../research/artifacts/koone-wired-inactive-dpi-verified-20260908.json) | 8 | 第一档 400→450→400，活动档仍为 3 |
| [扩展性能](../../research/artifacts/koone-wired-extended-verified-20260908.json) | 109 | Motion Sync / 直线修正关闭→开启→关闭；角度 0→5→0；休眠 300→360→300 秒 |
| [基础侧键映射](../../research/artifacts/koone-wired-buttons-verified-20260908.json) | 52 | 五键读回，侧键4 后退→前进→后退 |

这些检查数是具体断言数量，不是型号或功能覆盖率。没有声称逐值、逐键或断电持久化验证。接收器 DPI/回报率证据单独保留，有线新能力未顺延到接收器。

Chrome 的三份录制均已导出并离线核验：

- [184 帧](../../research/artifacts/koone-wired-browser-capture-review-20260908.json)：非当前档 DPI、LOD 1→0.7→1；92 对请求/响应。
- [124 帧](../../research/artifacts/koone-wired-browser-draft-capture-review-20260908.json)：Motion Sync 开启/恢复后直接刷新，草稿恢复为停止状态，同意未勾选、提交禁用；62 对。
- [164 帧](../../research/artifacts/koone-wired-browser-buttons-capture-review-20260908.json)：页面侧键映射、回读与恢复；82 对。没有监听物理点击事件。

最终活动档为 3 / 1600 DPI；各档 400、800、1600、3200、6400；1000 Hz；LOD 1 mm；去抖 5 ms；Motion Sync 与直线修正关闭；角度 0；休眠 5 分钟；五键基础映射恢复 1、2、3、4、5。浏览器录制没有包含标准鼠标移动或键盘输入。

## 数据与审计边界

OpenMouse 导入与当前 research / coverage / protocol summary / generated capture hook 检查通过。原生来源 1790 项、两条 native HID 导入链、KO 官方来源 4 份及 77 个引用完成离线复核。

原冻结 pipeline 的运行时代码保护仍拒绝当前 `lib/catalog-view.ts`，这是后续应用修改与旧源码基线的区别，未通过改写基线掩盖。[独立历史快照报告](../../research/protocol-extraction/frozen-pipeline-verification.json) 验证 8 个输入和 693 个资产文件、重建 3 个 JSON 输出；另列 21 个当前代码差异，不认可替代哈希。`REPORT.md` 仅做已有哈希锚定，不声称重建了正文。

第一轮 Fable 5.1 仓库审计已完成并修复问题。第二轮完整仓库读取被自动审批拒绝；已完成的 [Fable 通用优化方案](public-hid-design-fable-5.1.md) 没有读取代码或实机录制，不等同仓库审计。另已备好 [30 文件的明确复查范围](fable-review-scope.md)，等待批准后才能发送。

未知型号的自动 DPI 能力目前限于有来源和响应校验的 HID++ 协商路径；本轮没有此类未知设备实机。不支持任意未知私有协议，也没有完成全部主流驱动的逆向。
