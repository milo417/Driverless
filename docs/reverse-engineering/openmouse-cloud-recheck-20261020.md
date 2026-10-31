# OpenMouse 云端重新核查 — 2026-10-20

重新读取云端后，应修正上一条答复中“还缺外部协议映射”的宽泛表述。OpenMouse 已有 ATK 的 HID/配置地址映射、Pulsar 十字节灯光记录解码、迈从 A5 V3 Pro 的 `0x4d` 协议，以及 Keychron M6 的 HID 设置解码。固件研究的剩余边界需要限定到具体镜像、内部调用链或实机行为。

## 本次实际读取的云端版本

| 来源 | 固定版本 | 核查结果 |
|---|---|---|
| [应用仓库](https://github.com/OpenMouse-Project/openmouse/tree/c942669cf451824272fc070738ee0df78e3227ef) | `c942669cf451824272fc070738ee0df78e3227ef`，提交日期 2026-10-20 UTC | 应用 package 版本 2.0.0；锁定 `@openmouse/protocol` 0.45.2 |
| [协议仓库](https://github.com/OpenMouse-Project/mouse-protocol/tree/bac031567b28f2a55c616fc525b03f2d5fa452cc) | `bac031567b28f2a55c616fc525b03f2d5fa452cc`，提交日期 2026-10-19 UTC | npm 0.45.2 的 `gitHead` 指向这个提交 |
| [npm 发布包](https://registry.npmjs.org/@openmouse%2fprotocol/0.45.2) | `@openmouse/protocol@0.45.2` | 实际下载 1,566,001 字节；SHA-512 与应用 lockfile、registry 元数据一致 |

云端 GitHub compare 返回：相对 10 月 11 日的固定基线，协议库多 81 个提交、136 个变动文件；应用多 71 个提交、227 个变动文件。提交数不等于功能数。归档由上述完整 SHA 下载，未使用父 Driverless 仓库的 Git HEAD 冒充下载快照版本。

Ego Lite 实际打开了 [线上首页](https://openmouse.app/)，页面指向 `https://control.openmouse.app/`。随后控制面板的浏览器操作因任务空间被用户接管而停止。**没有确认线上控制面板部署的完整提交，也没有实测重构后的界面。** 上面的版本结论来自新读取的云端仓库及发布包，不能替代部署版本确认。

## 与第四轮固件结果重新对照

| 目标 | 云端源码已经提供什么 | 剩余问题应如何表述 |
|---|---|---|
| ATK | report `08`、16 字节 WebHID body；命令 `07/08`、大端地址、1–10 字节数据；加上报告 ID 后为 17 字节、字节和 `0x55`。另有档位数/当前档位/DPI 记录地址与 X/Y 编码。 | 有外部映射可直接交叉核验。所选 F1 V2 Extreme V3.00 镜像内完整 USB→应用→无线 IPC 调用链、档位语义边界和持久化成功仍未证明。 |
| Pulsar | `0x14/0x15` 明确命名为接收器 RGB 设置/读取。十字节为**灯光启用一字节 + 三组 RGB 共九字节**。 | 这与本次 3710:5501 V2.07 的命令号、长度、数据位置和存储记录高度吻合，是明确的语义候选；尚未证明该镜像全部字节的实际灯光行为。源码把操作限制在 dongle type 0/3，不能扩展到所有接收器。 |
| 迈从 | 独立 V3 实现使用 output report `4d`、63 字节 body、线协议版本 `01`、小端命令与 XOR；表内明确有 A5 V3 Pro PID `4035`，并包含 DPI、设置和按键读写定义。 | 上一轮副控描述符和桥接代码现在有同型号源码交叉证据。原生代码“从完整报告开头复制 63 字节，之后传输 64 字节”的差异仍存在，不能用 WebHID 单独传 report ID 来解释。 |
| Keychron | M6 已有 HID 状态、DPI、回报率、去抖和按键设置解码。 | 未解码的是特定 `keychron_m6_fw0.1.7_2504021714.kfw` 的 107,632 字节内部固件正文，不能说成“没有 M6 协议解码”。 |

具体云端证据：

- ATK：[HID 传输与地址表](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/atk/hid.ts#L52)、[DPI 编码](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/atk/index.ts#L70)。源代码 DPI 算式与原生传感器寄存器算式可在假设 `(寄存器值+1)×10` 下代数对应；这不构成物理 CPI 标定证据。
- Pulsar：[十字节 RGB 写入](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/pulsar/pulsar-hid.ts#L244)、[对应读回解码](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/pulsar/pulsar-hid.ts#L371)。接收器字段 `23/24`、`25/26` 和完整配对调用链没有因此解决。
- 迈从：[V3 封装和验证范围说明](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/mchose/v3.ts#L1)、[型号表](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/mchose/v3.ts#L472)。上游注释把已确认的帧/解码限定为 A7 V3 Ultra+，并注明写编码器未发送到设备；A5 型号列入表不代表其全部写入已实测。旧款倒位 feature `11/12`、第一代 A5 与此 V3 路径分开。
- Keychron：[M6 标识与 HID 协议](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/keychron/index.ts#L7)、[状态解码](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/keychron/launcher-mouse.ts#L25)。Launcher 协议的“8k/1k”标签与产品最大回报率不是同一个概念。全快照限定词搜索未见 KFW 解密实现，不能扩大成任何地方都不存在解码器。

这七个关键源文件与 10 月 11 日快照逐字节一致：**这些映射并非本周新增，而是前一条答复没有把已有源码与新固件结果完整对照。** 新报告保留旧固件证据，补充这层语义关联，不把外部实现等同于精确固件版本的内部证明。

## 本周新增内容中，最值得处理的差异

1. **Logitech 无线 8K 查询。** 最新上游的 `8061` GET 带 cable=0/Lightspeed=1 参数；无线仍得到 1K mask 时还查询另一能力函数。本地 [runtime.ts](../../lib/protocols/runtime.ts#L410) 的两个 GET 都传空参数。[上游实现](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/logitech/hidpp.ts#L3334)与其 Superlight 2 合成回归用例提供了具体核验方向；本次没有连接设备证明影响范围。
2. **Finalmouse Starlight X 能力限制。** 上游依据 XPanel 的 PerfectPolling 行为，令 SLX 回报率只读、不展示 Motion Sync、拒绝回报率 setter。本地 [finalmouse-session.ts](../../lib/protocols/finalmouse-session.ts#L335) 仍发布普通回报率选项，并可能显示 Motion Sync。[上游限制](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/finalmouse/hid.ts#L160)值得核对；其文档仍标注 SLX 实机未验证。SLX 命令 16/17 的读回解码本地已有，不能重复算成缺失功能。
3. **Endgame OT 封装存在明确冲突。** 最新上游按 HID descriptor 取长度，去掉 packet[0] 后发送，测试使用 63 字节 WebHID payload；本地要求并发送 64 字节 payload，旧研究认为 native 调用包含 65 字节。两侧都匹配 `FFA1:00A5`，但长度差一字节。[上游发送与长度处理](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/endgame/egg-ot-hid.ts#L508)与本地 [endgame-profile-session.ts](../../lib/protocols/endgame-profile-session.ts#L38)需要用对应厂商调用和真实描述符重新统一；更新日期较新不能单独证明哪侧正确。
4. **SteelSeries 新增 12 个协议族。** 协议表由 29 增至 69 个 endpoint 行，增加 40 个 PID 行，包含版本、配色和不同连接形态，不能称为 40 个独立新型号。新增族确有 codec、driver 和合成测试，涵盖 Sensei/Rival Pro、Sensei 310、Prime Mini、Rival 5、Rival/Aerox Gen 2、Rival 600/100/110/300、Sensei RAW。但新行仍标为未实测，不少显示默认或最后写入值；[Sensei/Rival Pro driver](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/steelseries/sensei-rival-pro-hid.ts#L28)甚至明确尚未解码 GET，单次 DPI 编辑会重写五个相同预设并清零 LOD/landing 字节。可先利用协议事实补研究，不宜照搬这种写入策略。
5. **G-Wolves 与其他修复。** xvi-new 已有实际设置读写及按键回读，新增 PID 可作为扩展候选；Fenrir 的 1-based 按键槽有具体用户反馈，但同一文档保留了相互矛盾的总体验证描述。本地 GW_056 分支已有更丰富实现，不能用新的通用驱动替换它。Razer DeathAdder V3/Viper V3 Pro 的第二次回报率提交写入，本地已经具备；这次上游修复是交叉支持证据。应用仓库还合并了 UI 重构与 DPI X/Y 编辑改进，未在本次浏览器会话实测。

## 证据与范围

机器索引：[openmouse-cloud-recheck-20261020.json](../../research/artifacts/openmouse-cloud-recheck-20261020.json)。源归档、GitHub HEAD/compare 原始响应、npm 发布包与 SHA-512 核验、七文件新旧一致性检查，以及两份独立子任务审阅记录均在 `.mouselab-local/openmouse-refresh-20261020/` 保留并记录 SHA-256。

本次是云端源码和发布包复核，仅新增研究报告与证据。未修改生产实现，未运行测试套件、厂商程序或硬件读写。提到上游测试时，表示审阅了测试源码，不表示本轮执行通过。线上首页与云端仓库均已读取，控制面板部署版本及实际操作行为仍未确认。
