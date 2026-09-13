# HyperX / Cooler Master / SteelSeries 官方原生包核查（2026-09-09）

本批最强新增证据是 **Cooler Master MM710 的实际原生 GET/SET 实现**：成功展开 MasterPlus 1.9.6 的 Inno 安装器，取得 `CMUOT.dll`、匹配 PDB 和 MM710 UI DLL，定位到 HID 发送函数并恢复字段偏移。没有执行安装器、原生客户端或 DLL，没有访问真机 HID，也没有增加运行时适配器。

机器记录：[native-batch-hyperx-cm-steelseries-20260909.json](../../research/artifacts/native-batch-hyperx-cm-steelseries-20260909.json)。本地原始包、展开文件和反汇编均在 `.mouselab-local/native-batch-20260909/hyperx-cm-steelseries/`，不把厂商大体积二进制加入仓库。

## 官方获取及实际数量

本轮核查 3 个品牌，持有 4 个不同版本完整包；**新增完整下载 1 个，复用已有完整缓存 3 个**。缓存包重新计算 SHA-256，并核对当前官网目标版本与 HTTP 大小。安装器中提取的 EXE/MSIX 不另算下载包。

| 品牌 / 版本 | 本轮获取 | 完整包大小 | SHA-256 |
| --- | --- | ---: | --- |
| HyperX NGENUITY 3.0.0 | 复用 | 523,288,688 | `b6f8187056e81cb8a7d5dacd493104e4b94b4feb06cd5bcb80fcd94c4c39d0c3` |
| HyperX NGENUITY Legacy 2.38.0.0 | 新下载 | 435,177,264 | `19d5744a6781130f9354cf455c16959eef8756ff683ff56cbd48ce9e50cff804` |
| Cooler Master MasterPlus 1.9.6 ZIP | 复用 | 366,120,507 | `821bd692ba9446a1048c4b2f5a705c7280398da48b7faf7e72bca7d5f1767675` |
| SteelSeries GG 118.0.0 | 复用 | 430,429,552 | `a7c2865262a8f3237212d5edf2e4a7152127a82b56488805580ed6f759c97e53` |

来源入口：[HyperX NGENUITY](https://hyperx.com/pages/ngenuity)、[MasterPlus](https://www.coolermaster.com/en-global/masterplus.html)、[SteelSeries GG](https://steelseries.com/gg/download)。官网页面与下载响应头已归档；JSON 记录精确下载 URL、重定向终点、页面哈希及 `Last-Modified`。HyperX 的 Python TLS 证书链失败后改用系统 `curl` 正常验证 TLS，未禁用证书校验。

HyperX Legacy 安装器包含 ZIP64 MSIX bundle，已静态提取其中 9 个 bundle 成员的目录及 1,058 个 x64 MSIX 成员的目录；展开 `NGenuity2.dll`、`NGenuity2Helper.exe` 和应用清单。x64 MSIX 大小 424,033,008、SHA-256 `f1694f6f96f24ea429d665e3b21f011392a8acae46fbecdd22a7f02f5216573a`。主 DLL 是无 CLR 目录的 x64 PE，Helper 有 CLR 目录。本轮未继续追它的 GET/SET，不能将新包或设备名计为 HyperX 配置支持。

SteelSeries 当前官方链接仍解析为 GG 118.0.0。沿用已有展开材料；本轮没有增加 Aerox DPI GET 或写后回读证据，也不重复计入之前的 Rival 3 成果。

## Cooler Master 原生来源链

此前仅用通用压缩列表停在安装器外层。本次使用 `innoextract 1.9`，按确切 `app/...` 路径展开，取得以下关键文件：

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `CMUOT.dll` | 6,273,024 | `64f02ab1950924c816c879a417ce2d280d128fcb0161736528e4867194f5956e` |
| `CMUOT.pdb` | 22,458,368 | `ae0219b5928ee9db372a94f15d4d86608c49ae82876df8a3293f20a2d26c11ed` |
| `MM710PerformanceWid.dll` | 3,620,864 | `71772f41c73a2e7bb551c01899e0cd0fbca10f7a8d8ecaa2008a86250ad5b61f` |
| `MM710PerformanceWid.pdb` | 3,248,128 | `362490b78f622854f15546e36aa526d5982de3859d227605f7c8167015ead25a` |
| `hidapi.dll` | 14,336 | `40fa7fb08dcb083c1344a7d73bc99b25a3282a4fcdc2616e490a0e59a51f7338` |

已直接解析 PE `RSDS` 和 PDB MSF stream 1，确认 GUID 与 Age 一致：`CMUOT` 为 `87638a52-d257-4490-8bf3-b817c31840ae / 1`，MM710 UI 为 `62c2480c-dabe-4920-9938-8b267794f7ff / 3`。`rabin2 -P` 对部分复杂 C++ 类型显示解析警告，但公共符号地址仍输出；没有依赖其错误的多维数组维度。DPI 7 组 × X/Y 两轴由反汇编中的循环次数、4 字节步长和结构偏移交叉确认。

地址按 PE 首选 ImageBase `0x10000000` 记录。JSON 同时给出 RVA 和文件偏移，避免 ASLR 混淆。

| 函数 | VA | 实际作用 |
| --- | --- | --- |
| `MM710::setMM710Performance` | `0x101f3480` | 构造多组性能 SET |
| `MM710::getMM710Performance` | `0x101f3860` | 执行独立性能 GET 并解码 |
| `MM710::setMM710DpiLevel` | `0x101f4030` | 先 GET 顺序和性能块，保留原块后改活动档 |
| `MM710::MM710ReadUsb` | `0x101f4a40` | 登记响应前缀、发送、等待匹配 |
| `MM710::MM710RxUsbThread` | `0x101f42c0` | 读取 HID 输入，处理通知并匹配待回应请求 |
| `usbHid::txData` → `txUsbWrapper` | `0x102795d0` → `0x10277620` | 最终调用 `hid_write` |
| `usbHid::rxDirectData` | `0x10277530` | 调用 `hid_read` |

`CMUOT.dll` 还导出 MM711、MM712、MM712Wired、MM720、MM730、MM731、MM830 等入口；这些入口没有被视为同协议或新增运行时支持。

## MM710 字节约定及选择条件

必须区分以下索引：

- `W`：65 字节 Windows `hid_write` 缓冲，`W[0] = 0`，`W[1..2]` 为命令和子命令。
- `P`：移除 Windows 前导 0 后的 64 字节输出数据，`P[i] = W[i+1]`。
- `R`：`hid_read` 返回的输入数据；随包 `hidapi.dll` 在 `0x10001acd..0x10001ae3` 检查 Windows `ReadFile` 缓冲首字节，若为 0 则减去一字节长度并从下一个字节复制。因此应用用 `R[0..1]` 匹配命令前缀。

MM710 的设备表初始化 `0x100abfcb` 将 `0x007b2516` 写入 VID/PID 字段，紧接着绑定 `MM710` 名称。被 `scanDevice` 使用的同一条表记录要求 **VID `0x2516`、PID `0x007b`、interface number `1`**；usage page 条件为 `-1` 通配。`0x10278f50..0x10278f87` 分别比较这些字段。

源代码对应的 WebHID 映射推断为 `reportId = 0`、64 字节 `P`。**实际 HID descriptor 尚未取得**：不能把接口号换算为 usage page，不能凭原生缓冲大小确认 descriptor 所有权或实际报告长度。HIDAPI 对输出还可按描述符要求补零；本轮已确认的是应用传入 65 字节。

读取器允许最多 65 字节的返回缓冲，仅排除错误返回，没有严格检查每个响应的实际长度。`MM710ReadUsb` 将 `W[1..2]` 保存为两个匹配字节，等待 2,000 ms。原生事件编号只存在于主机队列中，未写入这批报文；这些命令构造器没有添加 CRC。应将弱长度检查和仅前缀匹配视为厂商行为边界，而不是复制为新适配器的验证标准。

## 成对 GET/SET

下面的偏移均使用 `P` / `R`，不包括 Windows 前导 0。未赋值的请求字节由厂商 `memset` 置零。

| 设置 | GET 前缀 | SET 前缀 | 已确认字段 |
| --- | --- | --- | --- |
| 当前配置 | `52 00` | `51 00` | `P[4]` / `R[4]` 为配置索引；SET 接受 0..4 |
| DPI 档位排列 | `52 9b` | `51 9b` | `P/R[4..10]` 为线上顺序到原 UI 档位的 7 项映射 |
| DPI / 传感器块 | `52 40` | `51 40` | 见下表 |
| 轮询率 | `52 f0` | `51 f0` | `P[4]` / `R[4]` 为编码，125/250/500/1000 Hz 对应 8/4/2/1 |
| 按钮响应时间块 | `52 10` | `51 10` | `P/R[16]` 为原始响应时间代码；SET 还保留先前 GET 的 `R[12]` 到 `P[12]` |

轮询率不是由字符串猜测：UI PDB 的 `SurfaceWid::Rate` 枚举与 `connection()` 中的 `QButtonGroup::addButton` ID 一致；`checkedId` 写入结构 `+0x2c`，原生 SET 再从该字段写到 `W[5]`。GET 从 `R[4]` 回填同一结构字段。

DPI/传感器块：

| 偏移 | 含义 |
| --- | --- |
| `4` | 活动档位在线上排列中的索引 |
| `5` | 启用的档位数量 |
| `6..12` | 7 个 Y 轴 DPI 代码 |
| `13..19` | 7 个 X 轴 DPI 代码 |
| `20..26` | 各档比例字节，原生 SET 的 bit 0 表示 X 倍增，bit 4 表示 Y 倍增 |
| `27` | 有符号 8 位角度调整值 |
| `28` | `2 + angleSnap + 4 * lift`，两个布尔输入分别为 0/1 |
| `29` | `pixel_threshold`，原生 SET 对 0 替换为 10 |
| `30` | `min_sq_run`，原生 SET 对 0 替换为 16 |

原生代码先把启用档放在前面，再把禁用档放在后面，各自保持原顺序；`51 9b` 写出这次排列，`51 40` 按这个排列写各轴。活动原档必须落在启用部分。GET 用 `52 9b` 反向恢复 UI 顺序。`R[4] = ff` 触发一个兼容分支：按原顺序处理且把所有档标记启用；新适配器不应把任意坏排列都当成这个特例。

对厂商编码的正常比例字节，轴 DPI 的公式是 `100 * (code + 1) * (mode + 1)`，mode 为 0 或 1。SET 对大于 16,000 DPI 的轴先除 2，再减 100、除 100；两个轴独立处理。GET 实际把比例字节加 `0x11`，低半字节作 X 乘数、高半字节作 Y 乘数，因此模拟坏比例字节时也需按实际指令区分验证与解码。

MM710 UI 将 X/Y 输入框限制为 200..32,000 DPI，在 16,000 及以下向下对齐 100，超过 16,000 向下对齐 200。UI PDB 明确给出 `DPI_STEP_100` / `DPI_STEP_200`。按钮响应时间原始 SET 检查为 0..8，UI 滑杆为 1..8；UI 有 `ms` 标签和 `setScaleMultiple(4)`，但本轮没有追入 `SliderEx` 完成毫秒换算，不将原始代码直接标注成毫秒。

以 500 Hz 为例，64 字节输出 `P` 的前 5 字节是 `51 f0 00 00 02`，其余为 0。GET 请求为 `52 f0` 后补零；读取返回需验证前缀 `52 f0` 后再读取 `R[4]`。JSON 中提供完整 64/65 字节向量，均标记 **synthetic-from-native-disassembly**，不是设备抓包。

## 顺序、ACK 和持久化的界限

厂商 `getMM710Performance` 的顺序为：

```text
41 80 → 52 40 → 52 9b → 52 f0 → 52 10 → 读取主机指针速度/双击速度
```

厂商 `setMM710Performance` 的顺序为：

```text
41 80 → 51 9b → 51 40 → 51 f0 → 52 10 → 51 10 → 修改主机指针速度/双击速度
```

这解释了为什么不能为了只改轮询率就照搬整个原生 `setPerformance`：它会同时改多组设备设置和主机系统选项。

`41 80` 是多处读写前置命令，本轮只记录其实际字节，不猜测为认证或解锁。构造函数另发送五个通知/模式相关命令，完整前缀在 JSON 中；具体设备模式语义尚待验证。

`CMUOT_MM710::saveConfig` (`0x103465e0`) 明确构造 `41 01 → 50 55 → 41 00`。这是厂商保存入口的静态证据，尚无断电持久化验证。

**SET 只等待匹配前缀的响应，不自动做独立 GET 验证。** `getMM710Performance` 是确实独立的读取路径，可供下一步构建 fresh GET 比较；目前不能宣称厂商客户端已经替我们完成写后回读或耐久性验证。

## 复现与证据等级

本地可复现流程使用 `innoextract`、`rabin2 -P`、`r2` 和 Python `pefile`/Capstone，均按数据读取文件。核心反汇编生成器为 `.mouselab-local/native-batch-20260909/hyperx-cm-steelseries/extract-cm-evidence.py`；它按 PDB 命名地址反汇编，并给调用/数据引用附上符号。构建 JSON 的脚本检查 10 处实际机器指令字节，包含 GET/SET 立即数、轮询字段存取、VID/PID 常量及最终 HID 写调用。全部通过，两个 PDB GUID/Age 均一致。JSON 的语法与示例向量长度另行检查。

当前等级是 **官方原生反汇编 + 精确匹配调试符号**。以下仍是不同的验证阶段：独立模拟器执行、官方原生代码在拦截 HID 边界下执行、二者差分、实际 descriptor 与固件身份验证、真机写后 GET、断电持久化。原始包、函数地址和合成向量不会自动跨越这些阶段。

下一步应让独立模拟器与官方函数分别处理排列变化、禁用档、不同 X/Y、配置切换、坏前缀、短响应、延迟、断开和 fresh GET 不一致，并记录双方实际字节。实际 descriptor 与固件门槛缺失时，应继续保持 MM710 运行时写入关闭。
