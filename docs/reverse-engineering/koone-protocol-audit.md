# KO-ONE R11 读取协议审计

审计日期：2026-09-07。依据作者原 TD013 项目、2026-06-25 保存的接收器捕获以及最终 R11/R12 核对文档。本轮仅离线阅读、修改 Driverless 源码并运行模拟测试；没有连接、写入或配对物理设备。

读取字段与 R11 原始字节一致，本轮修正的是 SET_FEATURE 后立即 GET_FEATURE 的时序缺口，并修复并行 LAMZU 审计确认的四段固件版本截断。现有 USB 候选、读取白名单和硬件验证状态保持不变。完整机器可读证据见 [koone-protocol-audit.json](../../research/artifacts/koone-protocol-audit.json)。

## 范围与证据优先级

- 旧实测：`373e:006b` 接收器，interface 2、usage `ffff:0000`、64 字节 feature report 0，鼠标固件 `1.7.1.14`。
- 当前已有候选仍为 `373e:006a/006b`；有线目标 `00` 是既有源码映射，六条 fixture 都来自接收器目标 `02`。测试中替换目标的帧仅验证实现分支。
- R11 原始响应优先于早期文字：`HARDWARE_VALIDATION.md` 的 profile 1 / 85% 叙述与最终 capture 的 profile 0 / 84% 不同；本次按 capture 条目 5 / 4 与 R11 最终核对取值。
- 固件尾部 `00 6a` 在来源文档中有设备标记、校验类字段等不同解释；本实现只提取前四个版本字节，不用尾部证明接收器后的具体鼠标身份。
- `functional_app/src/td013_protocol.c` 明确标为 RAM 存储与回显的重实现。恢复的 handler map 可支持命令分组；它们都不能替代原厂固件执行或新的实机验收。

## 逐项读取

所有偏移均从 64 字节 payload 的 0 开始；report ID 0 单独传给 WebHID。请求 `[0..1]=0`、`[2]=目标`、`[3]=参数长度`、`[4]=页`、`[5]=命令`。下表的目标 `02` 是旧捕获覆盖的接收器后方鼠标；已有有线分支使用 `00`。

| 读取项 | 目标 / 页 / 命令 | 请求长度 / 索引 | 捕获状态 / 响应长度 | SET→GET / GET后间隔 | 原始条目 / 行 |
| --- | --- | --- | --- | --- | --- |
| 固件版本 | `02 / 00 / 81` | 16 / 无 | `A1` / 6 | 100 ms / 0 ms | #0 / L2–20 |
| 电池 | `02 / 00 / 83` | 2 / 无 | `A1` / 2 | 100 ms / 0 ms | #4 / L77–95 |
| 活动 profile | `02 / 00 / 85` | 1 / 无 | `A1` / 1 | 20 ms / 0 ms | #5 / L96–114 |
| 回报率 | `02 / 01 / 80` | 2 / [6]=1 | `A1` / 2 | 20 ms / 0 ms | #38 / L761–772 |
| 活动 DPI 档 | `02 / 01 / 82` | 2 / [6]=1 | `A1` / 2 | 20 ms / 20 ms | #43 / L821–832 |
| DPI 档位表 | `02 / 01 / 81` | 10 / [6]=1 | `A1` / 22 | 100 ms / 20 ms | #44 / L833–844 |

具体校验如下。每行的来源哈希、请求/响应 SHA-256、原始 JSON 对象的 UTF-8 字节范围，以及 getter 行号都保存在 JSON 对应的 `reads` 条目。

| 读取项 | 值与拒绝条件 | getter 来源 |
| --- | --- | --- |
| 固件版本 | Report argument length 4..16 (existing decoder envelope); recorded R11 length is 6. Use only response bytes [6..9] for decimal four-part version; require at least one nonzero version byte. Bytes [10..11] are excluded; their identity/checksum meaning is unresolved and they do not verify the RF peer. | `panel-sdk` L233–254 |
| 电池 | Argument length exactly 2. Response [6] charge state must be 0 or 1; [7] percentage must be 0..100. | `panel-sdk` L428–447 |
| 活动 profile | Argument length exactly 1. Raw response [6] must equal 0 for the recorded R11 read session. Repeat profile at the end; reject a changed profile instead of publishing the snapshot. | `panel-sdk` L489–500 |
| 回报率 | Argument length exactly 2; response [6] must echo settings index 1. Response [7] must map to a known polling code; 0x20 maps to 2000 Hz. | `panel-sdk` L534–558 |
| 活动 DPI 档 | Argument length exactly 2; response [6] must echo settings index 1. Response [7] is zero-based; require raw index < stage count. Convert raw 2 to UI stage 3 and select the third table entry (1600 DPI). | `panel-sdk` L1373–1388 |
| DPI 档位表 | Response [6] must echo settings index 1, [7] is stage count (accepted 1..6; captured 5). Argument length must equal 2 + 4 * count; captured 22 includes the settings-index byte. Read BE16 X/Y pairs starting at [8]; require nonzero X/Y; do not multiply by 50 or clamp read values. | `panel-sdk` L1320–1353 |

DPI 表请求的 `[7]=0` 保留 capture 查询 map 的布局；SDK 接口允许传入档位参数，不据此把本方言改成 LAMZU 的 `[7]=6`。原始 `live_capture.json` 保存的是查询 map 与响应，不是带时间戳的 USB TX 记录，因此 fixture 请求明确标为重建。

全局 profile 0 与页 1 的 settings index 1 是两个字段。目前只允许这一已捕获上下文，不泛化为任意 `profile + 1`。完整快照按条目 `0,5,44,43,38,4,5` 回放，读出固件 `1.7.1.14`、profile `0`、UI 第 `3` 档、X/Y `1600`、`2000 Hz`、`84%`、未充电。

## 本轮修正与边界

原 SDK 对固件、电池、DPI 表在发送后等待 100 ms，其余三项等待 `commonDelay=20 ms`；DPI 表与活动档还在读取后等待 20 ms。最终 frameBuilder 的 `sendAndAck` 也在首次 GET 前等待。Driverless 原先立即读取，只有收到 pending 后才等待，可能在原实现预留的处理时间之前读到旧缓冲并因严格关联失败而关闭会话。

现在仅 `koone-r11` 使用上述等待；等待可取消，`timeoutMs` 继续约束单次 HID IO，不截短预定的 100 ms。A0 最多 GET 八次、间隔 20 ms，仍不重发请求。捕获没有时间戳，100/20 ms 是原客户端的时序事实，不能称为测得的设备最小/最大处理时间。

每个回复仍须是 64 字节，保留位、目标、页、命令、长度及 index 回显均校验。A1 才解码值；A3 立即按未服务结束。A2 的广义语义在来源间并不统一，因此只说明这六项读取没有可验的数据并拒绝，不把它宣称为所有命令通用的“不支持”。原 panel 记录 A4 表示无线鼠标关机；本版仍终止，新增的 A4 用例是合成异常测试。

LAMZU 官方 Aurora bundle 的 `getFirmwareVersion` 在无 report ID 前缀时渲染响应 `[6..9]` 四段。已独立复核原件 SHA 和 byte `1402401..1402780`，将此前只显示最后两段的逻辑改为完整四段。两方言都拒绝“前四字节全零但尾部非零”的伪有效版本。LAMZU 的目标、索引和等待逻辑未在这个变更中调整。并行审计还确认，官方源码 `retrySetGet`（byte `1429906..1430575`）对 A2/A3 只执行大于 A1 后的重发分支，没有证明“不支持”或“忙”的语义。因此本轮经主线程复核，将 LAMZU A2/A3 收窄为携带原始状态码的 unverified 错误，收到一次就终止；A0 仍只 GET、不重发，最多八次。

## 固件事实的使用限度

恢复的 feature dispatch 表将 group 0 对应到 `0x0E06F3B0`、group 1 对应到 `0x0E06E59C`，与读取分组一致。功能固件重实现的 DPI 表响应现为 `2 + count × 4`，包含 index 字节，但此处以原 capture 的 22 字节作为依据。

R12 的传感器文档在 `0x0E0709B4` 报告生成和 `0x0E081E70` resolution word 路径明确纠正较早“固件逐样本缩放 delta”的解释。Driverless 保留原始 BE16 配置值，不乘 50、不套 UI clamp、不由这些读取值外推运行时传感器寄存器写入。

## 来源指纹

作者原项目根目录为本机 `TD013_KO-ONE_8K`；完整厂商 bundle、固件和捕获不随此审计文档分发。`driverless` 表示仓库根，`pipeline` 表示 `.mouselab-local/pipelines/eloshapes-20260907/`。行号为 1 起算且含末行；文件字节范围为 0 起算且不含末端。

| 来源 ID | 根 / 相对文件 | SHA-256 |
| --- | --- | --- |
| `frame-builder` | `author-project` / `01_panel/app/src/device/td013/frameBuilder.ts` | `3b78a1d6d9af0dc844af9b27dbf2a11e33b0422c4f448238d57f9489125e5872` |
| `panel-adapter` | `author-project` / `01_panel/app/src/device/td013/adapter.ts` | `00d3fa126463a799ea9b6dd4b1a4c693f75b8ea8e21b9a0b1624ed0f0f4638b6` |
| `panel-codec` | `author-project` / `01_panel/app/src/device/td013/codec.ts` | `119faa9dfea9dbc6ad4614cd0920de8184dba1d89453c5bc6e809557c13d3e40` |
| `panel-constants` | `author-project` / `01_panel/app/src/device/td013/constants.ts` | `b33b24bb3ddddad67bd2bccf0d769a64896690bac6501fa042935e21e05eaec0` |
| `panel-sdk` | `author-project` / `01_panel/hid-sdk/src/HidProtocol.ts` | `518139b857bf4014f0b82bdf5cc731fa46731650833889fc7fcf0f023d39044c` |
| `r11-capture` | `author-project` / `02_protocol/live_capture.json` | `0b903017207efdf791688d2ad18a352c6fd434a9bd03dd797d19b3449e7d0517` |
| `r11-spec` | `author-project` / `02_protocol/PROTOCOL_HW_VALIDATED.md` | `71594fb7c3c4304de9e8141c690951c114eccb9d5cc7fe1e2a7493ecce26a067` |
| `r11-core` | `author-project` / `02_protocol/reconcile_settings_core.md` | `95295e16814152e853cd67fb5e4277dd1cac5c4208333a8c9fd117d5d9e54431` |
| `r11-device` | `author-project` / `02_protocol/reconcile_device_version.md` | `ba89963059872ea3844346e9f0b1ada7179e3da561b716e05a87a99d8537d94f` |
| `hardware-record` | `author-project` / `02_protocol/HARDWARE_VALIDATION.md` | `776c22f695ac5d32957b7aa13535e93c20716d07a003502b7595db95b27f08c8` |
| `recovered-dispatch` | `author-project` / `00_firmware/buildable_source_skeleton/apps/mouse_cpurad/src/td013_mouse_feature_dispatch_recovered.c` | `4974a6fe0538f47033256877cfc6decb5e89f3a45d122ecba54635f8952b0f13` |
| `functional-skeleton` | `author-project` / `00_firmware/functional_app/src/td013_protocol.c` | `3298acd43679bd450df63d67539044451eebc7c3d27ac91d750b20a6ef51ef14` |
| `r12-sensor` | `author-project` / `03_reverse_engineering/subsystems/SENSOR_PAW3950_DATASHEET_GROUNDED.md` | `b60c981c11bfaa882257634756da17dc86d958071052afa42434a259fb59ff31` |
| `driverless-codec` | `driverless` / `lib/protocols/compx-codec.ts` | `75257d807a450b57546235559ff4d5f7517d04c8549539f0f06d64bf2d112ff6` |
| `driverless-session` | `driverless` / `lib/protocols/compx-session.ts` | `181e4d4b039972841180c39d15950478374e081c184684d5eeda971fd74c89b4` |
| `driverless-fixture` | `driverless` / `tests/fixtures/ko-one-r11-readback.json` | `6338fa957097b87a600b64b4ae21da4a1cc4e0fca1633fcd4298b39375d82b4b` |
| `lamzu-official` | `pipeline` / `web/lamzu/javascript/c67c4b9a5a87-index-93e057a1.js` | `5d8b1b793c0f734ae82a1f1d1045ec875bb11e0f4dd18353e4e501294df3ac21` |

## 重跑来源完整性核验

在仓库中运行：

```sh
PYTHONDONTWRITEBYTECODE=1 python3 scripts/research/verify-koone-audit.py \
  --author-project /Users/milo/Projects/Unsorted/OpenLock/TD013_KO-ONE_8K
```

脚本根据自身位置定位 Driverless 根目录，默认读取该仓库的 `.mouselab-local/pipelines/eloshapes-20260907/`；采集原件在其它位置时，用 `--pipeline /absolute/path/to/pipeline` 指定。只使用 Python 标准库，不联网、不访问 HID、不写来源文件或 `__pycache__`。

本轮输出：17 个来源 SHA-256、95 个证据引用、93 处行范围、14 处文件字节范围、6 条请求 map、6 条原始响应、6 条 fixture 以及 6 处捕获对象坐标全部通过。来源缺失、内容变化或坐标不符会非零退出。此核验检查来源完整性和字节对应关系，不替代逐条协议语义审阅或实机验收。

## 验证与剩余工作

- `node --test tests/hid-compx.test.mjs`：34 通过，0 失败。涵盖旧六条响应的完整回放、四段 LAMZU 版本、延迟回复/读取后间隔、等待中取消、A0 只轮询、KO-ONE A2/A3/A4 终止、LAMZU A2/A3 单次 SEND/GET 后终止、A0 八次 GET 上限及原有身份/长度/写入拒绝边界。
- `npm run check:types`：通过。
- `node node_modules/eslint/bin/eslint.js lib/protocols/compx-codec.ts lib/protocols/compx-session.ts tests/hid-compx.test.mjs`：通过。最初 shell 包装入口遇到 PATH 解析问题，已用本地直接入口完成检查。
- 离线完整性复核：17 个来源文件 SHA、6 条请求 map、6 条原始响应字节以及行/字节范围均校验。既有 `ko-one-r11-readback.json` 未改。

下一步仍需使用匹配的物理鼠标/接收器完成 Driverless 读取、重连和实际使用核验；非零 profile、其它固件与有线回复需独立证据。前后 profile 校验不能证明同一 profile 的 DPI 在读取期间未改变，也不能排除别的进程同时发出同目标命令。当前仍是实验性只读、`hardwareVerified:false`、`identityVerified:false`，未加入写入、配对或固件命令。
