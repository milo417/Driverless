# Viper V3 Pro：Motion Sync 固件关闭路径与 Corded Gaming

日期：2026-09-14。对象是 Viper V3 **Pro**（鼠标 USB 1532:00C0、接收器 1532:00C1），不外推到 V3 HyperSpeed。本轮完成静态解包、Thumb 反汇编与 Unicorn 离线执行；没有连接、写入或刷写设备。

## 结论

**找到固件层可执行的关闭分支，以及把“固定开启”改成调用该关闭分支的一字节补丁候选。** 官方固件 1.10.05 和当前官方下载的 1.14.00 均保留此逻辑。结论强于“驱动没有开关”，但目前不能称为已完成实机关闭或可直接刷入的固件。

用户提供的 PAW3950DM-T5QU 数据手册 V1.2（2024-06-18）§7.5.1、第54页明确规定以下 SPI 寄存器写入顺序：

| 操作 | 顺序（寄存器地址, 值） |
| --- | --- |
| 关闭 Motion Sync | (7F,0D), (48,FC), (7F,00) |
| 开启 Motion Sync | (7F,0D), (48,FD), (7F,00) |

地址和值均为十六进制；7F 是 bank 选择。SPI 线上写地址还带最高位，例如写48表现为C8。不能把这六个字节直接作为 USB HID 命令发送。

两个鼠标固件的函数都精确执行上述序列：参数 r0 等于1走 FD；其他值走 FC。模式选择函数末尾却固定传入1。因此候选修改是将该处 Thumb 指令 `01 20`（movs r0,#1）改成 `00 20`（movs r0,#0），利用已有关闭分支。

## 可复核的固件位置

以下地址针对从官方资源提取、以0x10000加载的 **Dev2FW 鼠标镜像**，不是更新器EXE文件偏移。

| 固件版本 | 开关函数地址 | SPI 写函数地址 | 固定传1地址 | bin 文件偏移 |
| --- | --- | --- | --- | --- |
| 1.10.05 | 0x21758 | 0x22080 | 0x12D64 | 0x2D64 |
| 1.14.00 | 0x26178 | 0x2660C | 0x1B4D8 | 0xB4D8 |

原始 SHA-256：

- 1.10.05：`498e756d898f31f12d62cad7780c6a87533fb202bc0dc5835071c5f76382c35f`
- 1.14.00：`38381dbcd4a53f2a74430cacd720ba7f21f9e34b1d9cded2be15a5fc3f954b6a`

补丁候选 SHA-256：

- 1.10.05：`eb18f4e54be6a3c8ac9a1009c82472936b4a30c93c191434e2b986381d176b8f`
- 1.14.00：`5045c35eea584077935c1285d7e7f88d5273b02f4ba50e19114e191a1053ec9a`

最新版来源：[雷蛇官方更新页](https://mysupport.razer.com/app/answers/detail/a_id/14169)，包名 `ViperV3Pro_00C100C0_FirmwareUpdater_v1.14.00_r2.exe`。包 SHA-256 为 `80dc13b70ac93d96cbe3a9af240d211acd2e12d2f798615fe157060c4d59a332`。两版均从 DeviceUpdater.resources 按资源序号恢复 Intel HEX，验证每条记录校验和及地址冲突；PID2=00C0 明确对应鼠标，避免误改接收器载荷。

## 验证强度及限制

- 1.10.05：23个离线执行案例通过，覆盖开关参数0/1/2以及10种模式选择输入的原版/补丁对照。实际执行模式配置代码，只拦截底层 SPI 写函数收集寄存器值。
- 1.14.00：27个离线执行案例通过，覆盖开关参数0/1/2及12种“当前模式已匹配”的选择器输入的原版/补丁对照。此组不执行模式重新初始化，也不验证其硬件读写与时序。
- 原版末尾写FD，补丁写FC，且恢复bank0；补丁仅改变一字节。版本与原始SHA锁定，不能跨版本套偏移。
- 所有执行均为软件模拟，SPI被拦截，没有真实传感器、无线协议栈、时序、功耗或延迟测量。
- 旧版采样路径存在周期读取与空闲读取，消费后清零增量缓存；没有发现必须同时重写IRQ的证据，但这不证明关闭后实机采样完整或延迟一定降低。
- 固件传感器初始化期待 Product_ID=0x59，用户手册为0x53。寄存器序列高度吻合，但存在雷蛇定制变种差异；不应直接移植普通PAW3950完整初始化表。

## 能否用驱动命令关闭、能否刷入

现有 V3 Synapse JS 模块没有明确 Motion Sync 开关。进一步分析1.10.05鼠标应用固件的 HID 分发器0x1F7F0，接受 class00/02/04/05/07/0B/FE；已检查的处理路径未找到任意传感器寄存器写入或直接调用该关闭函数的主机入口。class07/cmd0D虽允许变量值，但目标是固定的其他寄存器。这个结果是当前分析未找到入口，不能证明所有隐藏路径都不存在。

旧版官方更新器的鼠标路径采用 class10 标准DFU、64字节明文写入，然后读回逐字节比对；未发现该主机写入链上的加密或签名检查。新版使用同一SHA的原生 FWUpdaterDLL.dll，但不能据此假定所有托管更新流程完全相同。接收器另有Nordic路径，其CRC算法不能套到鼠标。

**引导加载程序未包含在本次已分析的鼠标应用区域内，尚未证明它接受修改后的镜像。** 明文传输、资源中的 VerifyChecksum=0、以及主机没有验签均不足以证明设备端没有验签。产物是标明 OFFLINE-UNVERIFIED 的裸bin，没有制成可直接运行的刷机更新器。

下一步实机验证应先确认引导加载程序的校验/接受规则及恢复路径，再在可恢复测试板上验证。最终关闭证据应来自SPI观察到0D:48写FC并保持，以及对应运动采样时序；仅HID返回成功或手感变化不够。

## Corded 到底是什么

截图文字是 **corded**，不是 coordinated。资料中的 Corded Gaming 是传感器运行配置，与Motion Sync独立；“强开corded”通常是在无线工作时也强制使用该配置，而不是让USB线在逻辑上连接。

旧版固件已能关联实际USB状态：SET_CONFIGURATION(1) 设置RAM 0x200000E1；状态函数0x1AE24据此选择源模式4，并调用传感器模式选择器0x12CA4。该分支选择内部模式8/9，其寄存器写入与手册Corded配置的部分关键设置一致（例如bank0寄存器40写83），但采用定制序列及10000 DPI阈值，不能当作手册全表的逐字实现。

所以已经找到进一步强制传感器配置的研究位置；本轮没有制作或验证“无线强开corded”补丁。它不必与关闭Motion Sync同时进行，也不能通过随意发送 class00/cmd04 Device Mode 实现，后者在更新器里用于进入升级模式。

## 本地产物与复现

工作目录：`.mouselab-local/viper-v3-motion-sync-20260914/`（本地忽略目录，含供应商原文件及用户资料衍生内容，不随本文进入版本控制）。

- `extract_resource_hex.py`：资源恢复与Intel HEX校验。
- `verify_motion_sync.py`：旧版23案例及版本锁定候选补丁。
- `verify_latest_motion_sync.py`：最新版27案例及版本锁定候选补丁。
- `firmware/`、`latest/firmware/`：原始bin/hex、反汇编、`motion-sync-emulation.json`、`offline-patch.json` 和 `Dev2FW-motion-sync-off-OFFLINE-UNVERIFIED.bin`。
- `datasheet-analysis/report.md`：手册页码与寄存器证据。
- `datasheet-analysis/sampling-compatibility.md`：旧版采样调用链和限制。
- `native-analysis/findings.md`：更新完整性、HID处理器与USB配置状态的函数级证据。

复现：在本工作目录使用带 Unicorn 的Python运行两个 verify 脚本；只读取镜像并写本地分析产物，无设备I/O。本文可独立保留结论，完整复现仍依赖上述本地原始载荷。

## 前端与共享协议检查记录

以下保留固件分析前的源码检查记录。其“未发现主机入口”结论不否定现在发现的固件关闭分支。

## 型号和来源

- 项目 `lib/protocols/razer-candidates.ts:101`、`:102` 将 V3 Pro 分为 USB `1532:00c0` 有线和 `1532:00c1` 接收器。
- 原 9 月 9 日深度原生报告主要检查产品 229（V4 Pro），不能直接作为 V3 型号证据。
- 9 月 11 日采集的原生 Synapse 模块产品 192 确为 V3 Pro。Windows manifest：`.mouselab-local/mainstream-drivers-20260911/major-native/source/Razer/f05ae69059cb-manifest.json`，来源 `https://apps.razer.com/synapse/products/192/mw/manifest.json`。
- Windows 型号入口：同目录 `63ad2c2c584d-main.33313feaf2ec220de5be.js`；macOS 入口：`c70d2db70217-main.2814283cb7cbb61f96b0.js`。
- 本轮从 Windows 入口的 Webpack chunk 映射取回三个直接依赖：`2520.c418c0ceb548e6e1c4db.js`、`6120.8edb169da43f3f616033.js`、`onLoad.b5d57d7e7dcab60107c3.js`。URL、SHA-256 和文件大小在 `.mouselab-local/viper-v3-motion-sync-20260914/manifest.json`。仅下载并格式化，没有执行厂商代码。

以下行号指 `.mouselab-local/viper-v3-motion-sync-20260914/` 中 esbuild 格式化副本。

## 检查到的实际入口

| 位置 | 证据 | 对本问题的意义 |
| --- | --- | --- |
| `v3-main.pretty.js:2562` | 默认配置含 `pollingRate`、`pollingRateWireless`、`inGamePollingRate`、低电量阈值、休眠、角度等 | 有线/无线回报率字段不是传感器 Corded Gaming 开关 |
| `v3-main.pretty.js:2564` | `dynamicSensitivity` 含 mode/state/加速度曲线 | 是动态灵敏度配置，没有证据说明它控制 Motion Sync |
| `v3-main.pretty.js:2693` | V3 选择 `orca5PlusCalibrationEngine` 和 `rzDevice25` | 型号到共享协议的真实绑定 |
| `6120.8edb169da43f3f616033.pretty.js:13681` | Get/Set Device Mode：class `00`，GET `84`，SET `04` | 存在设备模式命令，但不能据名称当作 sensor mode |
| 同文件 `:13687` | Normal/Bootloader/Testing/Driver/Download/Pairing/Standby/RF Test/Retail 枚举 | 枚举未定义 Corded Gaming 或 Motion Sync；Driver Mode 是不同概念 |
| 同文件 `:15503` | Proximity 命令表；包含校准、状态、硬件、配置、精度、抬升、加速度、角度 | 未发现命名明确的 Motion Sync / Corded 命令 |
| 同文件 `:16829` | `setProximitySensorConfiguration`：class `0b` / SET `05`，声明 10 字节：classId、sensorId、后续参数 | 值得后续追参数，但没有 MS 位定义，不能直接写 0 当关闭 |
| 同文件 `:15537` 附近 | 配置解码仅命名为 parm0…parm8 | 字段语义仍需型号/固件证据；该通用解码器多读的一项也不构成新字段的证明 |
| 同文件 `:16909` | `setProximitySensorControl`：class `0b` / SET `09`，4 字节参数 | 当前材料未建立此调用与 V3 Motion Sync 或 Corded 的关联；不能包装为可用开关 |

另外，对采集清单中产品 192 的 148 个 JavaScript 文件按 `motion[ _-]?sync`、独立单词 `corded`、`sensor[ _-]?mode`、`sensor[ _-]?register` 搜索，均无命中。机器记录 `.mouselab-local/viper-v3-motion-sync-20260914/v3-source-scan.json` 保存路径、URL、实际 SHA-256 和计数。关键词缺失不是不存在隐藏命令的证明。

项目当前 `lib/protocols/razer-codec.ts:1` 的读写操作列表也没有这两个操作；不能仅添加 UI 开关就声称已支持。

