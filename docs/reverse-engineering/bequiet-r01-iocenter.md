# be quiet! IO Center R01

## 状态与来源

此轮交付覆盖 Dark Perk Ergo/Sym 的网页普通配置静态协议、纯 TypeScript codec、网页配置文件离线查看和未注册实验会话。Windows 软件只完成安装器元数据和有界静态解包检查，内部鼠标组件未完成分析。实际硬件、无线转发和持久保存均未验证。

原始输入清单为 `output/reviews/brand-parallel-20260912/two-hour-195816/requests/bequiet/SOURCES.json`，SHA256 `6fa44c319efefb930b07d1b56b73bd1417c6ea235ddd449a048217e3c307e336`。15 个输入均匹配大小和哈希。

网页主资源为 `index-0HkaDpzq.js`，SHA256 `927fe739f427ef7cec854a402a421738c765c421cd8c227fa450fae317d0812a`。以该资产身份标识版本，不从安装器版本推导网页版本。`output/reviews/brand-parallel-20260912/pro/bequiet-r01/SOURCE_EVIDENCE.json` 索引 24 个原文摘录，附 SHA256、Python 字符偏移、UTF-16 起点和原始 UTF-8 字节区间。摘录 `.txt` 均为未执行的文本。

## 家族与连接

来源的 `Td` 类对应 Deimos / Dark Perk Ergo；`Q5 extends Td` 对应 Phobos / Dark Perk Sym，共用普通鼠标配置。静态工厂映射给出 VID `0x373F`，普通 Ergo PID `0x0003`、Sym PID `0x0005`。这些值未进入 registry。

PID `0x0007` 的接收器属于 HUB 家族。网页通过 `HubSendFrame` 转发节点报文，不能直接复用直连鼠标传输。PID `0x0004/0006/0008` 指向相关升级器类，仅在排除清单中记录。

来源检查首个 collection 的 usagePage `0xFF00`；实际普通传输使用 output report `sendReport(0, bytes)` 和 input report。当前实现要求 64 字节单帧，未实现动态报告长度、HUB 转发、多帧重组或设备选择。

依据：`web-model-names`、`web-direct-identities`、`web-model-binding`、`web-hid-transport`。

## 固定单帧

| 字节 | 含义 |
| --- | --- |
| 0 | 有效 payload 长度加 6 |
| 1 | sequence / more 标记；本轮只接受 0 |
| 2 | 协议 session ID |
| 3 | status |
| 4 | request ID；0 表示 notification |
| 5、6 | feature、command |
| 7 至 61 | payload 与保留 padding，最多 55 字节 payload |
| 62、63 | 前 62 字节的 CRC16，小端 |

CRC 初始值 `0xFFFF`，反射多项式 `0xA001`。参考测试独立使用字节反射和 MSB-first `0x8005` 形式。测试固定向量来自源码布局、默认值和明确列出的示例字段，不调用厂商函数生成预期。

解析器验证完整长度、声明长度和 CRC；响应还必须同时匹配 session、request、feature、command。所有非零 status 均失败，包括未知值；未知值保留数值。padding 和原始帧单独复制。请求计数从 2 开始，255 后回到 1。

依据：`web-enums`、`web-packet`、`web-crc`、`web-little-endian`。

## 普通配置布局

### DPI

Feature 8 的命令 3/4 分别读取/设置 DPI。数据为一字节阶段数，随后每阶段三个字节：DPI u16le，加 flags。flags bit0 为 enabled，bit1 为 active，其余位原样保留。notification 布局多出一字节前缀，其语义未推断。

源码默认五阶段为 400、800、1200、2000、30000，active index 为 1。页面滑块上限 32000，失焦校正上限 30000。本路 parser 保留任何收到的 u16；实验编辑保守使用 100 至 30000、步长 50，限定五阶段无尾部扩展。阶段数不能凭默认数组推断为全部固件固定容量。

没有 active 或存在多个 active 的输入会显式呈现，编辑必须形成唯一且 enabled 的 active 阶段。不会默认选择第二阶段来掩盖缺失状态。

### 九字节设置

Feature 8 命令 1/2 的 payload：

| 偏移 | 字段 |
| --- | --- |
| 0 | Sensitivity 原始 byte |
| 1 | AngleSnapping、RippleControl、MotionSync、PowerManagement 的低四位 flags |
| 2 | LiftOffDistance：0、1、2 |
| 3 | ClickSpeed 原始 byte |
| 4 | ResponseTime，页面范围 0 至 12 |
| 5、6 | SoftSleep 秒数 u16le |
| 7、8 | DeepSleep 秒数 u16le |

已知 soft sleep 选项为 60/300/600/900 秒，deep sleep 为 300/600/900/1800 秒，要求 soft 早于 deep。保留 flags 高四位及未修改字段；ClickSpeed 和 Sensitivity 只作为离线字节字段，不提供实验写入入口。尾部扩展可离线保存，但实验写入拒绝未知长度。

### 回报率

Feature 6 命令 1/2，payload 是实际 Hz 的 u16le，来源选项为 125/250/500/1000/2000/4000/8000。电源管理启用时，实验会话拒绝高于 1000 Hz 的修改；启用电源管理前也读取并检查当前回报率，不自动改写第二个设置。

依据：`web-mouse-commands`、`web-mouse-settings`、`web-defaults`、`web-settings-ui`、`web-dpi-ui`、`web-polling`、`web-polling-ui`。

## 按键与配置文件

按键记录头是 key、layer、type。已知 mouse type 为 3；button subtype 1 使用低五位 action-1，bit6 held，bit7 double，随后一字节 autoFire；scroll subtype 2 使用 direction-1。来源包含七个默认绑定，物理键枚举还包含 CPI 键。该枚举不证明每个键在所有设备上的写入能力。

`parseBindingsPrefix` 只遍历长度明确的记录；未知类型保留剩余全部字节。GetBindings 的总数读取代码为两个字节直接相加，缺少明确高字节语义，因此第二个计数字节非零时返回 `ambiguous-count`。没有按键实验会话或完整宏/分页实现。

网页文件扩展名为 `.webioprofile`，JSON envelope 的 `version=1, platform=web`；profile 对象版本为 3，包含 id、name、profileSettings、deviceSettings。离线 parser 通过显式 profileIndex 查看精确鼠标 device key，保留原始 JSON、未知字段、activeDPILevel 0 和重复 id 提示。它不选择设备、不重映射序列号、不应用配置、不读取或写入主机数据库。

桌面 `.ioprofile` 在网页导入器中走压缩容器 `data` 成员路径，未实现转换。网页导入存在按当前数组索引取 profile，以及以 truthiness 判断 activeDPILevel 的行为；本路仅记录证据，不复制到设备操作中。

依据：`web-bindings`、`web-binding-types`、`web-physical-keys`、`web-profile-export`、`web-profile-model`、`web-profile-import`、`web-profile-container`。

## 实验会话与失败语义

`BeQuietR01ExperimentalSession` 仅接受调用方注入的 `exchange`。构造参数 `protocolSessionId` 必须是已建立的 QLink 数值 session，和 WebCodex 工作流标识无关。会话不建立真实 HID 连接，也不负责 handshake、keepalive 或功能协商。

一次编辑操作按 GET、保留字段的修改、SET、独立 GET 顺序执行，逐字节比较读回 payload。无变化只进行 GET。普通查询只包括 DPI、设置和回报率；它没有宣称完整配置 GET。

操作串行排队，捕获调用时 patch 值。断连、超时、传输错误或响应串线会关闭或置故障状态，后续排队操作不能继续 I/O。SET 开始后的失败携带 `mayHaveChanged=true`，不会自动重试、回滚或使用缓存伪造成功。结果中的 `persistenceVerified` 始终为 false。

来源的 `getConfig` 返回缓存；本路没有用它代替独立 GET。没有可证明的普通保存/提交/重连持久性语义。

## 验证与边界

`validation/attempt-001`：65 项协议/会话合成测试通过，测试退出 0；首次类型检查出现 3 个 TS2345，退出 2，原日志保留。

修正仅增加两处 `Uint8Array` 参数类型。`RUNTIME_EMISSION_BEFORE.json` 和 `RUNTIME_EMISSION_AFTER.json` 证明编译生成的 JavaScript 哈希相同；没有重复执行已通过测试。`validation/attempt-002` 的四个协议模块严格类型检查退出 0。

`validation/attempt-003`：只执行新配置文件模块的 11 项测试，全部通过，并对该模块和 packet 依赖严格类型检查，均退出 0。目前总计 76 项不同的定向测试通过。上述验证分别有 62、62、76 个输入的前后哈希记录，全部一致。

测试涵盖源码默认字节、独立 CRC 推导、单比特损坏、长度、枚举、错误状态、未知字段、Buffer 视图、请求串线、超时、断连、排队、写后读回不符和 JSON 资源边界。全部属于合成验证。没有实际鼠标、Ego 页面或生产集成验证。

复现命令入口为 `node research/tests/helpers/bequiet-r01-validate.mjs NNN both` 或 `NNN profile`，NNN 必须是未使用的三位编号；本轮已经完成的测试无需为收尾重复运行。精确 Node/tsc 命令、开始结束时间、退出码和输入 SHA256 见各 `RESULT.json`。

## Windows 与固件

安装器 PE FileVersion/ProductVersion 为 1.3.3.0，文件说明 IO Center Setup。当前静态工具不能展开其 Inno Setup 6.3.0 内部成员，因此没有桌面鼠标协议实现或与网页相同协议的结论。

固件索引分别记录 Ergo/Sym 1.34.0、dongle 1.22.0。三个本地 `.suit` 的 SHA512 Base64 与索引 integrity 字段观察匹配；这不提供签名验证、设备适用性或普通配置支持证明。固件仅列清单，没有 DFU、配对或写入操作。

具体缺口和 root 集成前置条件分别见本路 `ACQUISITION_REQUESTS.md` 与 `INTEGRATION_REQUESTS.md`。
