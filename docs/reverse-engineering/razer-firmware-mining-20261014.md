# DeathAdder V3 Pro 原厂固件：复位路径与 RF 测试控制

日期：2026-10-14。目标为 Classic Base / Non-smooth-touch 的 DeathAdder V3 Pro `1532:00B6` 鼠标固件 2.02.00。通过 REA 的 Ghidra 静态分析，进一步解释了 9 月离线模拟中未跑完的 `FE/32`、`FE/70`、`FE/71` 路径；没有运行更新器、模拟执行固件、连接设备或生成补丁。

## 新结论

1. **`FE/32` 的参数不为 1 或 2 时，会请求 MCU 系统复位。** 它不是一条没有效果的返回分支。旧研究中“该函数不写传感器，因此不能还原”的说明需要收窄：该函数确实不直接写传感器，但复位之后正常启动是否会重新写入 Motion Sync 开启值，是另一条间接路径，不能通过叶子函数的直接调用图排除。
2. **`FE/70` 和 `FE/71` 是与 RADIO 外设关联的测试配置路径。** 找到了报文到 RAM、延后消费、RADIO 寄存器和收包计数器的链路。它们没有得到 Motion Sync 或传感器 Corded Gaming 开关的证据。
3. `FE/71` 写入的 14 字节配置可由 `FE/F1` 回读，其中最后 8 字节是四个大端 16 位字段。消费函数会清零后三个字段，并更新最后两个字段为接收成功/错误计数；不能把这些字段全部当作用户设置。

## 原件和型号边界

[Razer 官方更新页 Answer 6403](https://mysupport.razer.com/app/answers/detail/a_id/6403/) 当前仍列出 `v2.02.00_r2`，适用 RZ01-046301 / RZ01-046302，明确限定 Non-smooth-touch。不要外推到 Smooth Touch 或 Viper V3 Pro。

本轮通过官方短链 `https://rzr.to/5a8pja` 重新下载到 [原始官方包](https://dl.razerzone.com/drivers/DeathAdderV3Pro/win/300B12B1418CB3E04202C2F8227AA71E/DeathAdderV3Pro_00B700B6_FirmwareUpdater_v2.02.00_r2.exe)，4,766,328 字节、SHA-256 `5ed5a01874006c814e74aa4713f3f4b7c71a60a31e0eb856eca89fbc51c0ea14`，与 9 月保存的原件完全一致。下载文件没有执行。

本轮分析输入是原始 `firmware/Dev2FW.bin`，不是名称中带 `stock-v2.03.00`、`toggle`、`OFFLINE-UNVERIFIED` 的历史衍生镜像。原始资源 metadata 中 `PID2=00B6`、`DevFWVer2=2.02.00`。本轮重新校验原始 Intel HEX 的全部 5,361 条记录校验和、地址冲突和入口，并确认恢复结果逐字节等于原始 bin。

| 项目 | 值 |
| --- | --- |
| 原始 bin 大小 / SHA-256 | 85,712 / `89f416a75fefe32e3153dc6b346ecd3099d5d906ec9070c0e72ab2e3adc3691b` |
| 原始 HEX 地址范围 / 入口 | `0x20010000..0x20024ed0`（尾端不含）/ `0x20010201` |
| REA 分析容器 SHA-256 | `a818fced41a56561d452223748a890e5a0dff9615a74627b827f3e9be32d5316` |
| 容器映射 | ELF 文件偏移 `0x1000` 对应运行地址 `0x20010000`；全部载荷字节保持原样 |
| 工具 | REA `open_binary`、`procedure_assembly`、`read_bytes`，Ghidra 12.1.2 |

REA 不直接接受此裸 bin，因此使用透明 ELF32 ARM 封装。Thumb 入口来自原始 HEX；本轮追加由本机 clang 生成的 Cortex-M4 `.ARM.attributes` 来约束加载器。Cortex-M4 / nRF52 是由向量、指令和匹配 Nordic 外设布局支持的分析配置，并非读取芯片 ID 的实机证明。容器不映射猜测的 RAM 或外设，不是刷写文件，符号仅标识观察到的向量。

## `FE/32` 的未完成分支是系统复位

分发器 `0x2001f55c` 在 `0x2001f5ce` 调用 class-FE 处理器 `0x2001fc44`。其 `0x2001fd72` 分支比较参数字节：

```text
0x2001fd72  cmp r1,#1
0x2001fd74  beq 0x2001fd7e
0x2001fd76  cmp r1,#2
0x2001fd78  beq 0x2001fdde
0x2001fd7a  bl  0x200135b4
```

上述 16 字节原件为 `012903d0022931d0f3f71bfc05217f20`（bin 偏移 `0xfd72`）。`0x200135b4` 不是普通返回函数：

| 地址 | 观察 |
| --- | --- |
| `0x200135b4` | `dsb` |
| `0x200135b8..0x200135c2` | 从 literal 读取 `0xe000ed0c` 与 `0x05fa0004`，读取旧值，仅保留 `0x700` 后合并常量 |
| `0x200135c4` | 将结果写入 `0xe000ed0c` |
| `0x200135c6..0x200135cc` | `dsb`，进入 `nop` / 自循环等待 |

`0x200135d0` 的 8 字节为 `0ced00e00400fa05`。按小端解释，地址是 SCB AIRCR，值包含写入钥匙 `0x5fa`、保留 PRIGROUP 和 SYSRESETREQ bit 2，完整形状吻合 [Arm 官方 CMSIS `__NVIC_SystemReset`](https://github.com/ARM-software/CMSIS_6/blob/main/CMSIS/Core/Include/core_cm4.h)。这是基于官方寄存器定义对观察到的机器码的解释；未在设备上验证复位、重新枚举或恢复后的传感器状态。

这也解释了旧模拟的 `FE/32 arg0/arg3` 未跑完现象：没有实现 SCB 系统复位时，软件会继续停在等待循环。它不能证明设备上调用无效，也不能作为只改一个传感器位的实时开关。

## `FE/70`、`FE/71` 的报文到 RADIO 链路

处理器从 `0x2001fed4` literal 加载参数缓冲区 `0x2000059c`（90 字节报文的 `+8`）。`FE/70` 在 `0x2001fd06` 尾跳到 `0x200208b8`；`FE/71` 在 `0x2001fd10` 尾跳到 `0x20020964`。

| 命令 | 静态观察 |
| --- | --- |
| `FE/70` | 复制参数 `p[0..9]` 到 `0x2000052c..0x20000535`；`p[0]=0` 清 `0x2000052a` 并重新启用 IRQ1；非零设置 `0x2000052a/2b=1`，首次进入先走外设停用/等待路径 |
| `FE/71` | 复制 `p[0..5]` 到 `0x20000538..3d`；将 `p[6..13]` 解成四个大端半字到 `0x2000053e/40/42/44`；设置 `0x20000536/37=1` |
| `FE/F1` | 尾跳 `0x20020ad8`，读回 `0x20000538..45`，半字重新编码为大端，和 `FE/71` 对应 |

两条 SET 路径会调用 `0x200206b8`。该函数末段在 `RADIO+0x010` 写 1 后轮询 `RADIO+0x110`，等待外设禁用事件；它还调用 `0x20013462(1)` 禁用 NVIC IRQ1。对应 Nordic 官方布局中 IRQ1 是 RADIO，`+0x010` 是 TASKS_DISABLE，`+0x110` 是 EVENTS_DISABLED。因此“模拟尚未跑完且无 SPI 写”可以由外设等待解释；本轮没有声称动态模拟盲区已完全覆盖。

配置并非到 SET handler 返回就结束。`0x20020918` 是找到的后续消费者：

```text
FE/70 -> RAM flags 0x2000052a/2b
       -> 0x20020918 -> 0x20020538 -> 0x20020bf4 / 其他 RADIO 路径
FE/71 -> RAM flags 0x20000536/37
       -> 0x20020918 -> 0x200207d0 -> 0x20020bc0
                       -> 0x20020b24 -> 收包/错误计数
```

`0x20020bf4` 的 literals `0x20020c1c..23` 为 `001000400c150040`，即 `0x40001000` 与 `0x4000150c`。它设置 RADIO SHORTS，写 `MODE`、`TXPOWER`、`FREQUENCY`，并触发 TASKS_TXEN。`0x20020b24` 从 `0x40001000+0x10c/0x130/0x134` 读取 END / CRCOK / CRCERROR，检查报文内容、更新两个半字计数器，再清事件。

这些地址与 [Nordic 官方 nRF52840 RADIO 说明](https://docs.nordicsemi.com/r/bundle/ps_nrf52840/page/radio.html) 及 [版本固定的官方 nrfx 头文件](https://github.com/NordicSemiconductor/nrfx/blob/v3.14.0/mdk/nrf52840.h) 相符。由此可支持“RF 测试配置和收包计数”的解释；不单凭这组共享外设地址断言具体 MCU 型号、每个参数的完整名称或正常游戏模式兼容性。

## 分析边界和产物

Ghidra 将一些尾跳的函数合并进 `FUN_2001fc44`，所以向 `procedure_pseudo_code(0x200208b8)` 请求不保证得到独立 SET handler；没有用合并后的 C 伪代码证明函数边界。未映射的外设还可能让伪代码遗漏存储，系统复位就是实例：本轮以地址明确的 assembly、literals 和原件 bytes 为证据。一般性的“全固件没有隐藏入口”结论不能由这些定向读取得出。

此研究没有证明 bootloader 接受改动镜像、配置掉电保持、实机成功返回、无线链路可用性、Motion Sync 关闭、Corded Gaming、延迟或功耗改善。本轮没有改变协议实现或新增 UI 控件。

- 可提交机器记录：`research/artifacts/razer-firmware-mining-20261014.json`，含版本锁、原件来源、地址和 REA evidence id。
- 本地原始证据：`.mouselab-local/firmware-mining-20261014/razer/rea-cortex-m4-evidence.json`。
- 本地复核：`verification.json`（HEX 恢复 / 原始 bin / ELF 载荷 / REA byte reads 一致）；`official-source-refresh.json`（官方下载 URL、大小、SHA）。
- 复核脚本：在仓库根目录运行 `python3 .mouselab-local/firmware-mining-20261014/razer/verify_source.py`，仅检查文件与地址，不执行目标代码；复现依赖本地保存的原始 HEX、bin、分析容器和 REA 记录。
- 封装工具：`.mouselab-local/firmware-mining-20261014/tools/wrap_arm_firmware.py`；clang metadata object 是分析配置文件，不含目标代码。
