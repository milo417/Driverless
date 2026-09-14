# Incott、Zaopin、Darmoshark 原生驱动静态批次

日期：2026-09-09。此批次重新访问官方网站并下载 8 个安装包链接，共 6 个不同 SHA-256；没有使用旧缓存冒充新下载。没有运行厂商 EXE、安装驱动或访问真实 HID。

主要结果是从 Incott 当前官方 1.4.0.3 包恢复了网页未使用的逐档 DPI GET `0x82`。它补上了此前只有 DPI SET、没有 DPI 值读取的证据缺口。Zaopin 原生 DLL 提供可继续追踪的 EEPROM API；Darmoshark 原生配置列出 18 个模型和两组当前网页之外的接口。后二者尚不足以新增生产写入能力。

机器记录、下载 URL、哈希、静态证据文件和完整 Darmoshark 配置矩阵在 [批次 JSON](../../research/artifacts/native-batch-incott-zaopin-darmo-20260909.json)。原始程序只保存在忽略目录 `.mouselab-local/native-batch-20260909/incott-zaopin-darmo/`。

## 官方来源和提取结果

| 品牌 | 当前来源 | 本次结果 |
| --- | --- | --- |
| Incott | [网页驱动](https://incott.net/mouse/)、[当前下载脚本](https://incott.net/mouse/js/public-v106.js) | HTML 的旧“最新 PC 驱动”链接仍指向 MSI；实际下载按钮 `downloadFirmware('APP')` 指向 [1.4.0.3 ZIP](https://incott.net/mouse/update/g23g24/incott-app(1.4.0.3).zip)。两者均重新下载，结论以新包复核。 |
| Zaopin | [官方下载页](http://www.zaopinworld.com/xiazaizhongxin.html) | 重新下载 Wireless Mouse `1.0.2.0_2026.06.17` 和旧 Z1 `1.1`。页面描述保留旧版本文字，必须以实际目标 URL 和包内容区分。新包用 Inno 提取。 |
| Darmoshark | [英文鼠标下载页](https://darmoshark.com/pages/mouse)、[中文下载页](https://darmoshark.cn/qudongxiazai.html) | M2 PRO、M3 PRO、M3XS PRO 的三个 ZIP 各自下载，哈希相同，内部均为 DarmosharkMouse `1.8.3.1`；另外下载 N3 `1.0.7.2`。 |

Incott 公司旧站 `www.szironcat.com` 的证书过期，Zaopin `www` HTTPS 名称校验失败。未绕过证书校验；分别使用有效的 Incott 官方网页驱动地址和 Zaopin 公开 HTTP 下载页，再从有效 HTTPS CDN 下载包。

Incott 新包使用 Inno Setup 6.4.2，现有 innoextract 无法识别。任务目录内从 [innoextract PR 210](https://github.com/dscharrer/innoextract/pull/210) 的固定提交 `376a13e7c41cc5528b6088d0dd16ec1b323a8d37` 构建了只读解包器，成功提取文件。运行的是解包工具，厂商安装程序没有执行。

## Incott：DPI 读取闭环的静态证据

当前 ZIP SHA-256：`b673fcbf7102c81ba66ded3400ed342aca4d6b52078917ee3cba1c7ee84bcc25`。

当前 `GamingMouse.exe` SHA-256：`9188e95717df25ccbd0ea1628be35ac9743a9c1686e84bff35a3ce030d5adb60`。它是 PE32/MFC 程序，映像基址 `0x400000`，PE 时间戳 2025-08-28。下表均为该文件的 VA，不是旧 MSI 的地址。

| 行为 | 函数 / 调用位置 | 已确认的线格式 |
| --- | --- | --- |
| 逐档 DPI GET | `0x44A570` | 正文 `82 stage axis 00 00 00 00 00`；回复正文 `0=82`、`2..3=raw CPI 小端`、`4..6=RGB`。 |
| 逐档 DPI SET | `0x44A490` | 正文 `02 stage rawLo rawHi R G B axis`；`axis=0` 同时设两轴，`1=X`，`2=Y`。 |
| 六档读取线程 | 真正入口 `0x435CD0`；调用 `0x435D82 / 0x435DA4 / 0x435DC4` | stage 从 0 遍历到 5。普通分支 axis=0；传感器标记 F0/F1 的分支先 axis=1 读全部六档，再 axis=2 读全部六档。自动分析把线程误归进前一个函数，已通过汇编边界校正。 |
| 回报率 GET | `0x449180` | `81`，回复正文 1 是索引；官网数组为 `[1000,500,250,125,8000,4000,2000]`。 |
| 档位状态 GET | `0x44A390` | `83`，原生复制正文 1..5；官方网页明确正文 1 为档数、2 为当前索引。其余三字节保留为未知状态。 |
| 型号/传感器 GET | `0x449E00` | `8F`；正文 1..4 进入身份缓存。完整接收器字段由官网 `readDps()` 补充。 |
| 在线状态 GET | `0x449FA0` | `8E 01`；回复正文 6 为在线标记。 |

Windows `HidD_SetFeature/GetFeature` 缓冲的首字节是报告 ID，长度包括它。网页配置接口是 Feature report ID **9**、**8 字节正文**，因此原生缓冲有 9 字节；WebHID `sendFeatureReport(9, body)` 的 `body` 中不得再加入 `09`。本报告中的所有正文偏移均排除报告 ID。

发送与接收不能混为一谈：[WebHID 规范](https://wicg.github.io/webhid/#dom-hiddevice-receivefeaturereport) 说明 `receiveFeatureReport()` 返回操作系统数据，可能保留报告 ID；Incott 官网读取函数也先跳过首字节。codec 接受精确的 8 字节正文或精确的 `09 + 8 字节`，拒绝额外填充及错误报告 ID，并尊重 `DataView.byteOffset`。

当前原生字符串也包含 `VID_093a&PID_622c` 和 `VID_093a&PID_522c`。官方网页 chooser 限定 `093A:622C` 有线、`093A:522C` 接收器，usage page `FF05` / usage `01`。这些设备 ID 共享多个模型，不能仅凭 PID 给出具体型号。

官方网页 `readDps()` 使用 GET8F：正文 1 必须为 1；正文 2 将 `1/2/3/6/8/14/9` 映射为 Ghero/G23/G24/G29/G23V2/G23V2/FM23。传感器标记有线取正文 4、接收器取正文 5；F0 为 PAW3395，F1 为 PAW3950。页面对未知标记回退 3395，不应将该 UI 回退当成确定的硬件身份。

官方 [gvarG23-v102.js](https://incott.net/mouse/js/gvarG23-v102.js) 的两个传感器表都以 `raw=(DPI/50)-1` 编码；3395 表为 50..32000，3950 为 50..45000，步进 50。这是网页所声明的可配置表，不能写成已实测物理上限。

GET82 原生代码只验证回复命令为 82；没有可证明的 stage/axis echo 或 nonce。回复正文 1 和 7 的含义仍未由该函数证明。后续会话需要串行请求、独立重复读取、身份/档位复核和写后再次 GET，不能发明不存在的回显字段。SET 返回的 OS 成功也不代表设备应用成功。新 codec 应保留 RGB，并且只改变用户选择的轴。

## Zaopin：原生 DLL 可继续追踪，未扩大适配器

新包 SHA-256：`431f5b71a0f0ac4df0db098e4bd9ac750e6cfb4d4ba47c8c73060d731fef7fb6`。其 `Sys32/HIDUsb.dll` 有 258 个具名导出，可直接定位 `UsbServer_ReadFalshData`、`UsbServer_ReadCurrentDPI`、`UsbFinder_GetData/SetData`，无需先猜大批函数。

`ReadFalshData` 在 `0x1000EE10` 将地址读取拆成最多 10 字节一块，构造命令 8、地址高低字节和长度；长度有条件 OR `0x80`。`ReadCurrentDPI` 在 `0x1000F9F0` 读取地址 4、长度 1。`0x1000E540` 的字节校验基于 `0x55-sum`。这是可用于后续追踪的传输证据；尚未完成新型号 CID/MID、固件分支和回包生命周期的完整绑定。

包内 `driver_sensor.h` 的确是明文传感器 DPI 转换常量，但不是完整 USB 协议头。默认 `usersetting/*.ini` 也不能视作从设备读取的状态。此批次没有据此扩大 Zaopin 生产写入范围。

## Darmoshark：三个当前链接是同一个包

三个 ZIP 的 SHA-256 均为 `3c0d50a787105b101fe21be07bfddce8e8d7db9d88abf75694f97b1356b32393`，应计作 3 次下载、1 个独立包，不能计成三套独立协议验证。

原生 `config.xml` 有 18 个模型。除已有网页 `1915` 家族外，还包括旧 M3/N3/M3S 的 `248A:FF12/FF10/FF18`、共享接收器 `FF30/FF31`；以及 N3 Pro/M3 8K 的 `0BDA:FFF0/FFD5`、接收器 `FFE0`。接口编号分别变化，不能把现有网页包格式套到新 PID。

配置源本身有字面 `&`，静态解析时只对内存中的 XML 输入转义；原文件不变。此外 M3S MAX 的某个 type-A 行声明 PID0725，但接口字符串写 PID0740。这一行需要交叉验证，不能直接生成 chooser。

## 复现与界限

使用 `7z` 提取 ZIP/MSI/CAB，`innoextract` 提取 Inno 包，`rabin2 -I/-i/-z/-E` 检查结构，再以只读 `r2` 做定点 `pdf/pdg/axt`。重要字段逐条对照汇编，未把反编译器错认的函数范围或未命名寄存器参数当成协议事实。

当前结论属于静态来源恢复。没有厂商原生程序运行记录、真实 HID 抓包、原生虚拟设备运行结果或新增 runtime 支持声明。

已新增 [Incott 纯 codec](../../lib/protocols/incott-codec.ts) 和 [冻结向量测试](../../tests/hid-incott-codec.test.mjs)，10 项测试通过。向量由上述汇编参数独立构造并写成字面字节，明确标为 synthetic，不是抓包；测试预期不调用被测 encoder 生成。覆盖 GET82/SET02、Windows/WebHID 边界、LE16、两种传感器边界、三种轴选择、RGB 保留、共享 PID 身份和状态参数。未注册 runtime、修改 chooser 或扩大支持列表。
