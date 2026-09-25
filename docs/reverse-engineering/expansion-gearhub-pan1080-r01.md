# GearHub ODM / R2 协议实验模块 R01

## 交付定位

本批为可审阅、未注册的实验实现。GearHub 属于共享 ODM 工具分类。没有新增零售品牌，没有增加 Driverless 正式鼠标支持数，没有实机或浏览器验证。

交付证据根目录：`output/reviews/oem-expansion-20260912/pro/lingbao-gearhub/`。`SOURCE_EVIDENCE.json` 保存明确原件路径、SHA-256、选择器、匹配次数及 UTF-8 字节范围。`MODEL_FUNCTION_MATRIX.json` 保存逐型号、驱动版本、连接方式、实验功能和缺口。其凌豹 `productId` 字段是官网商品目录 ID，不能解释为 USB PID。

## 型号与版本边界

| 官方桌面包内部 ID | 型号 | 原件模块 | 本批状态 |
| --- | --- | --- | --- |
| 1893、3009 | Attack Shark R2 | `mouse_pan1080_r2b_3950_1k_8k` / CommonMsPan1080 | 隔离合成 session、读取、三类普通配置 |
| 3016 | Attack Shark R2 | `mouse_ry6601_qfn48_r2_1k_8k` / CommonMSCH585 | 单独家族，只读纯解码器，无 session |
| 2285 | 来源标签冲突 | iotdriver 为 `mouse_pan1080_xmg_m5promax_1k_8k` / M5PRO Max | 冲突隔离，不准入 |

R2 桌面包 `APPVersion.json` 为 3.1.12。1893/3009 的源码元数据为 VID `0x3151`、直接连接 PID `0x4026`、PAW3950、8 个配置组、6 个 DPI 档位、50 到 42000 DPI、50 步进。3016 的源码 PID 为 `0x5043`。这些元数据来自安装包，尚无实机固件适用范围确认。

1893/3009 的实际选择链：`index.b078bf5f.js` 型号条目，`943c109d.js` 工厂，`c23cea7d.js` 子类，`c5a66cc9.js` CommonMsPan1080。3016 的链为型号条目，`de895325.js` 工厂，`52b201a7.js` 子类，`7af3e54f.js` CommonMSCH585。相同零售型号不能替代内部 ID 与协议家族检查。

上述文件均位于 `.mouselab-local/oem-expansion-20260912/gearhub/extracted/8d25e91c71714775/app-payload/resources/app/dist/js/`。关键原件 SHA-256：

```text
c5a66cc9.js  5c4c77a67d1ab3972104b2a303df1be94b5a7234194dd66f066727b1ce2238a3
c23cea7d.js  fc0eca61325fd1cc721bbfe3817e0d274ad06d8a84f985f0c51c8ac68a076ef2
7af3e54f.js  69fe1cf109492a9c5015435b0fe1cf7502806caf688a67c0b1c64f0eb5fa5599
52b201a7.js  1b67afd20a20b4c3e720c8ac2dacb47abde59436e482ae0a0875f6c230816820
```

当前保存的 qmk GearHub-V5 包为 5.0.10，独立原件 `.mouselab-local/oem-expansion-20260912/gearhub/raw/e9f67d61cabf56d9-index.Bs-RnLKs.js`，SHA-256 `e9f67d61cabf56d9a13086e7f9ce0244c8828af2db65b553ab23e7fb843e0f58`。静态 AST 解析诊断为零。`QMK_STRUCTURE.json` 保存类的字节范围；没有加载或执行该厂商 JavaScript。

## Pan1080 普通状态与配置

`gearhub-pan1080-codec.ts` 只处理不含 report ID 的 64 字节 payload。请求 byte 7 为前 7 字节之和的八位反码。原始响应没有擅自补零，也没有将未知回报率转换为 125 Hz。

| 操作 | 读取 | 本批写入 | 保留内容 |
| --- | --- | --- | --- |
| 内部身份与固件版本 | `0x8F`、`0x80` | 无 | 完整身份、版本响应 |
| 普通参数 | `0xD3` | 仅专用 `0x04` 回报率请求 | 配置身份、未改参数及所有未知字节 |
| 每组 DPI | `0xD4` | `0x54` 修改指定现有档位的 X、Y、RGB | 原始头、其他档位、非活动槽、另一坐标、未改颜色 |
| 每组按键原始矩阵 | `0xD0` | `0x50` 修改一个普通鼠标按键映射 | 其他映射和未知矩阵字节 |

回报率写入仅覆盖桌面直接命令明确实现的 125、250、500、1000 Hz。解码可保留其他已知回报率编码，但不据此开放 2K/4K/8K 写入。DPI 帧有八槽容量，R2 目录声明六档；本批不增减档位，不切换当前档位，不重建全零配置。按键写入只接受五个普通按钮枚举，并阻止移除前五个普通映射中的最后一个左键。

普通参数的灯光区、休眠区、灵敏度以及未知字节均保留原始数据。byte 54 同时被原件用于 FPS 与电量颜色，保持冲突语义，不提供写入。未提供整块 option0 覆盖写入，避免厂商 setter 的默认值重建覆盖未知字段。

## Session 与验证语义

`GearhubPan1080Session` 的 transport 仅接受隔离合成来源、USB 逻辑连接、明确的 usage/VID/PID 和连接 epoch。代码没有真实 HID 实现，也没有导入共享 registry。`source: "synthetic"` 是调用契约标记，不能充当不可信回调的安全沙箱。

一次刷新执行两轮普通状态读取。每轮读取身份、版本、普通参数、八组 DPI 和八组原始按键矩阵，再读取普通参数、身份和版本作为末尾检查。两轮共 44 次读取，要求全部原始数据一致才发布快照。此覆盖范围不包括宏槽内容、独立灯效存储或固件区域。

每次配置写入先重新完成 44 次读取，与私有基线逐字节比较。随后最多发送一次 SET，经过 transport 的等待接口，再执行独立的 44 次读取。只有身份、版本、连接 epoch、全部配置组和未改字节均符合预期，才发布成功。ACK、返回的请求值、写入函数正常返回都不能代替独立读取。

同一个 transport 对象上的所有 session 共享事务队列。公开快照与私有基线分离，修改公开数组不能篡改写入依据。排队时复制用户 DPI patch，防止调用者随后修改输入。发布快照前再次检查连接与取消状态。

写后超时、取消、设备身份变化、配置组变化或不相关字节损坏均进入 uncertain。不自动重复写入，不自动回滚。恢复操作为重新读取。应用了 SET 但随后传输失败的状态也通过新的读取确认，不能直接宣称回滚成功。

## CH585 纯解码器

`gearhub-ch585-read-codec.ts` 使用 `0x9F` 普通参数、`0x90` DPI 和身份响应中的版本字段，与 Pan1080 的 `0xD3/0xD4` 路径分离。

`sourceVersion` 默认为 `desktop-3.1.12`。仅显式选择 `qmk-5.0.10` 才解释 byte 28、31 到 40 的网页扩展字段。其他来源版本拒绝；默认桌面路径保留这些字节且不赋予扩展字段语义。该参数表示分析来源版本，不表示硬件固件已获准入。DPI byte 3 保持未解释。即使内部 ID 为 3016，也不产生已绑定的零售设备对象。

## 明确限制

尚无硬件固件允许列表、硬件抓包或实际设备操作。DPI profile echo 是保守的实验准入要求，实机是否回显仍未验证。原始按键矩阵没有已证实的 profile echo；两次稳定读不能证明对恶意或失联 transport 的抗重放能力。真实设备上的读前比对与写入之间也没有设备端原子比较交换保证。

等待时间、响应 report ID 归一化、真实连接级互斥、跨句柄协调和硬件报告时序均需后续证据。`settle()` 的真实时间语义尚未实现。不得把真实 transport 伪装为 synthetic 来启用本模块。

没有接收器或蓝牙适配。当前 qmk 的共享 dongle F6/F7/FC 路径仅静态记录，不能直接套用到旧版 R2。固件更新、配对、擦写、reset 始终不在本批范围。

## 实际验证

`TEST_ATTEMPT_01.json` 保留早期 46 项通过记录；`TEST_ATTEMPT_02.json` 保留增加 R2 3016、来源版本及写入恢复边界后的 53 项通过记录。最后的源码复查修复了 Node Buffer 的 slice 共享数据和带偏移 buffer 的身份解析问题，并拒绝回报率参数隐式类型转换。当前 `TEST_ATTEMPT_03.json` 为 56 项通过、0 项失败，四个明确 TypeScript 入口检查退出码 0，13 个记录输入前后哈希一致。三个批次均保留，最终源码以第三轮输入哈希为准。

验证命令、实际 Node 路径、退出码和日志见相应 JSON 与 `.tests.log`、`.types.log`。模拟器为 `research/tests/helpers/gearhub-pan1080-synthetic.mjs`，不调用实现中的编码函数生成响应。无全库测试、构建、浏览器或实机验证。
