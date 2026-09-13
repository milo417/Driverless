# CompX 只读实验适配器

2026-09-10 更新：KO-ONE 有线 `373e:006a` 与接收器 `373e:006b` 分别优先路由到 `koone-wired-config`、`koone-receiver-config`，目标均为 `02`，写入限固件字节 `01 07 01 0e 00 6a`、profile `1`。两种连接现在按实际回读提供每档 DPI、档位切换、回报率、性能参数、电源、五键动作、键盘组合键和三槽设备宏。接收器曾被有线条件漏挡的功能已接入；未服务的回复仍保留未知状态。宏改删需完整读取三个 profile 的按键引用并先解绑。新增接收器/宏路径只有源码与模拟验证，详见 [接收器与宏实现](reverse-engineering/koone-receiver-controls-macros.md)；此前实机操作保持 [各自验证范围](reverse-engineering/koone-live-debug.md)。以下保留独立只读实现及注明日期的旧 R11 回放。

日期：2026-09-07。代码独立实现于 `lib/protocols/compx-codec.ts` 和 `lib/protocols/compx-session.ts`。没有复制第三方函数或导入第三方驱动包。仅实现公开协议事实支持的读取，不提供 DPI 写入、回报率写入、对码、刷写、恢复出厂设置或任意报文入口。

## 身份与范围

| 设备 | USB 标识 | 鼠标命令目标 |
| --- | --- | --- |
| CRDRAKO KO-ONE 有线 | `373e:006a` | `02`（2026-09-08 实机修正旧候选 `00`） |
| CRDRAKO KO-ONE 接收器 | `373e:006b` | `02` |
| LAMZU Maya X 有线 | `373e:001c` | `02` |
| LAMZU Maya X 接收器 | `373e:001d`、`373e:001e` | `02` |
| LAMZU INCA 8K 有线/8K 接收器 | `37b0:0009`、`37b0:0010` | `02` |

最初的 USB 候选映射来自 [固定上游产品表](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/lamzu/index.ts)，属于来源核对。2026-09-07 的只读审计另对照了作者自有 TD013 项目的真实读取记录，当时没有重新连接实机。直接调用 `compx-session.ts` 的返回值仍标记 `hardwareVerified:false`、`identityVerified:false` 和 `writeMode:read-only`；KO-ONE 统一入口则使用独立会话的当前范围。收到结构正确的接收器回复，不能单独证明任意 RF 对端的具体零售型号。

匹配还要求唯一的、64 字节 feature report 0，位于厂商集合，且不属于通用鼠标/键盘的顶层集合。INCA 与 KO-ONE 有线/接收器都额外要求 `ffff:0000`；KO-ONE 两种连接已有独立实机记录。INCA 依据 [INCA 只读采集说明](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/docs/lamzu-inca-testing.md)。Maya X 的精确 usage 值仍缺少此处的独立实机证明。未知 PID、INCA 1K 的 `000f` 以及 bootloader `000a/0002` 没有开放。

## 协议事实

报告 ID 为 0，WebHID 发送 payload 固定 64 字节。头部依次为状态、保留字节、目标、长度、页、命令，剩余为参数。`a0` 仅继续读取、`a1` 才解码值。LAMZU 官方源码没有证明 `a2` 是“不支持”或 `a3` 是“忙”，当前遇到两者均携带原始状态码报错并终止，不重发。KO-ONE R11 的 `a3` 表示本次读取未服务，直接报错；`a2` 也因没有可验数据而终止。详见[官方样本审计](reverse-engineering/lamzu-wlmouse-protocol-audit.md)。读取命令使用以下有限白名单，没有通用发送 API。[固定帧格式来源](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/compx/codec.ts)、[固定命令事实来源](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/src/drivers/lamzu/hid.ts)

| 读取项 | 页 | 命令 | 请求长度 | 请求参数 |
| --- | --- | --- | --- | --- |
| 固件 | `00` | `81` | 16 | 空 |
| 电池 | `00` | `83` | 2 | 空 |
| 活动 profile | `00` | `85` | 1 | 空 |
| DPI 档位 | `01` | `81` | 10 | 当前 profile、`06` |
| 活动 DPI 档 | `01` | `82` | 2 | 当前 profile |
| 回报率 | `01` | `80` | 2 | 当前 profile |

DPI 响应中，profile 和档位数量后是各档 X/Y 的大端 16 位值，不额外乘 50。LAMZU 活动档按 1 起算。KO-ONE R11 在译码边界从零起算索引转为统一的一起算显示档位。返回真实 X/Y、全部档位、活动 profile/档、电池、固件和回报率，不虚构 DPI 最小值、最大值、步进或出厂默认值。没有可编辑能力对象。[上游采集的 DPI 证据](https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/docs/lamzu-inca-testing.md)

## 严格回复边界与已知兼容性风险

- 只接受 64 字节返回值，验证状态、目标、页、命令、长度和 profile 回显。没有静默截断或容错猜测。
- 固件回复需要 4 至 16 字节，前四字节不能全零；两方言均显示前四字节的完整版本号，忽略尾部。DPI 列表数量、字节数和活动档必须一致。
- 单请求串行发送，`a0` 等待仅重新读取 feature report，不重复发送命令。每次 IO 有超时，最多读取 8 次。KO-ONE 按原 SDK 在固件、电量、DPI 表查询发送后等待 100 ms，其余查询等待 20 ms；DPI 表和活动档读取后再等待 20 ms，等待可取消。
- 返回头目标必须与请求一致。这比现有上游实现更严格。上游模拟 KO-ONE 回复没有为无线报文填充目标；作者保存的 R11 接收器响应已确认回显目标 `02`，其他固件仍须分别核验。如果设备清零该字段，本实现会报错并关闭，不宣称该硬件可用，也不会自动降低校验。
- 在一组状态读取的开始和结束各读一次活动 profile；过程中更改 profile 会使快照作废。
- WebHID 规定不使用报告 ID 的接口传入 `0`；使用报告 ID 的接口禁止将 `0` 当作编号。规范仅对有编号的报告提示返回值可能含报告 ID。因此本适配器按照已核对的无编号接口和 64 字节描述符读取完整 64 字节，不自动剥离首字节；65 字节会被拒绝。[WebHID receiveFeatureReport 规范](https://wicg.github.io/webhid/#dom-hiddevice-receivefeaturereport)
- 没有事务 nonce，不能证明其它程序同一时刻发出的同目标命令从未混入。因此使用前关闭原厂网页/驱动，暂不启用周期性后台刷新。

## 接入约定

调用 `matchCompxAdapter(device)` 仅检查描述符，不打开设备。`createCompxSession(device, {confirmRead:true})` 创建会话；`connect()` 才执行实验读取。`confirmRead:true` 必须来自用户明确点击实验读取入口，禁止页面加载或后台枚举时自动设置。`read()` 刷新，`disconnect()` 释放自身打开的设备。拔线、取消、超时和错误回复终止会话，必须重新创建，避免旧响应污染新请求。

同一 HID 对象通过 WeakMap 保持单一会话所有权。取消后尚未完成的打开仍保留占用，直到其完成并关闭；旧会话不能关闭后来取得所有权的会话。断开事件以 `CustomEvent.detail` 提供具体错误，界面可区分超时、目标不匹配和主动取消。

状态中的只读数据放在 `telemetry`，与可写 DPI 控件分开。`setDpi()` 与 `setPollingRate()` 一律拒绝，并且不发送任何报文。已由 `lib/protocols/registry.ts` 接入统一入口，真实硬件界面提供明确的实验读取按钮、只读提示和本地回读 JSON 导出。授权选择设备后不会自动发送查询。

测试命令：`node --test tests/hid-compx.test.mjs`。测试使用独立合成设备和协议事实向量，覆盖报文边界、型号/集合校验、取消、拔线、超时、profile 变化及写入拒绝。合成测试通过不构成实机可用证明。

## KO-ONE 自有项目来源与历史 R11 回放（2026-06-25 / 09-07 审计）

CRDRAKO panel 是作者在 CRDRAKO 官方授权合作下，为 KO-ONE 制作的测试版 Web 驱动。作者项目 `TD013_KO-ONE_8K` 保留完整固件逆向资料、三个镜像的恢复源码、WebHID 命令映射和 PAW3950 寄存器研究。原 panel 已有真实读取及 MotionSync 修改、回读和恢复记录；这不等于新 Driverless 代码已完成实机验收。

本次对照的记录为 `02_protocol/live_capture.json`、`02_protocol/PROTOCOL_HW_VALIDATED.md`、`02_protocol/reconcile_settings_core.md` 和 `02_protocol/HARDWARE_VALIDATION.md`，日期 2026-06-25，接收器 `373E:006B`，固件 `v01.07.01.14`。完整源文件的 SHA-256 及六条无序列号、无实际输入事件的读取帧保存在 `tests/fixtures/ko-one-r11-readback.json`。

以下语义属于保存的 profile-0 R11 回放和直接调用旧只读会话；不覆盖2026-09-08独立 KO-ONE 会话的 profile-1 实测：

- 全局活动 profile 的原始值是 `0`，页 1 的设置请求索引是 `1`；这两个字段不混为一谈，也不外推为任意 profile 加一。当前读取只接受已记录的 profile 0 上下文。
- 固件显示前四个字节 `1.7.1.14`，尾部设备标识不参与版本。
- DPI 列表请求保留实际记录中的参数字节 `[7]=0`，LAMZU 保持 `[7]=6`。
- 原始活动索引 `2` 对应 1600 DPI；对外 `activeStage=3`，与通用 UI 的第一、第二、第三档语义保持一致。
- `a3` 未服务、错误目标、错误索引回显、越界档位和前后 profile 改变均终止会话。

2026-09-07离线完整读取按捕获条目 `0,5,44,43,38,4,5` 回放，验证固件、profile、DPI 档位、2000 Hz、84% 电量和未充电状态。当时的接收器捕获没有被标记为有线实测；有线分支仅有合成测试。后续[逐项协议审计](reverse-engineering/koone-protocol-audit.md)补齐了原 SDK 的读取间隔，并按官方原件修正 LAMZU 四段固件版本和 A2/A3 处理。2026-09-08的真实有线 target2 和独立配置会话另有捕获，不修改旧记录的原始字节。
