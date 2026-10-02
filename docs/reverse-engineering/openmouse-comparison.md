# OpenMouse 源码与 Driverless 对照（2026-09-08）

此文记录当天较早的目录对照阶段。后续已完成九品牌配置适配，当前运行时范围与验证结果见 [后续接入记录](2026-09-08-driver-expansion.md)；下文的 Driverless 能力描述保留为接入前的状态。

2026-10-02 补记：本文的固定版本与当时结论继续保留。当前网页已有原生 WebSocket HID shim，见 [Bridge 补记](openmouse-bridge.md#2026-10-02-补记网页已有-websocket-hid-shim)；`ff43` 也不能单独证明 Bluetooth，见 [HID++ 证据缺口](protocol-discovery.md#2026-10-02-addendum-ff43-is-not-exclusive-bluetooth-evidence)。两项更新均未改变本地准入或写权限。

本次实际修复了目录导入器的上游布局漂移，并更新公开目录。没有新增运行时适配器、接触物理设备或执行上游代码。

## 版本与真实差异

- 历史锁定：`eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf`。
- 本次通过官方 commits/main 获取的 HEAD：`3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`，提交时间 `2026-09-07T07:22:11Z`。
- [官方 compare](https://github.com/OpenMouse-Project/mouse-protocol/compare/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf...3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4)：42 个提交、50 个变化文件。它是抓取时的 HEAD，不保证未来仍为最新。
- 旧归档 SHA-256 `2c3fa709ebe8d34c48aa91635e2ccbec29eb2cc7746e85bce6a12028458b736a` 与原 provenance 一致。新归档与 118 个源文件哈希见 [comparison.json](../../research/protocol-extraction/openmouse/comparison.json)。

| 独立计数维度 | 历史 | 本次 |
| --- | ---: | ---: |
| 目录记录 | 340 | 345 |
| 品牌字段不同值 | 27 | 30 |
| 品牌＋型号标签 | 274 | 279 |
| USB 标识出现次数 | 408 | 411 |
| 协议回复身份 | 8 | 10 |
| 注册驱动项 | 47 | 49 |
| 发现过滤器 | 357 | 363 |
| 上游 verified=true 条目 | 16 | 16 |
| 键盘例外 | 2 | 2 |

30 个品牌字段包含新增的 **GearHub ODM transport 分组**，不是 30 家商业鼠标品牌。345 条也不是 345 个可即插即用型号。Valkyrie 有新 codec 和 capture，但没有注册 driver，未为凑数塞进目录。

逐条身份差异为 **新增 7、移除旧形态 2、语义修改 2、原有语义不变 336**。所有旧 ID、commit 和来源链接保存在 [locked-catalog](../../research/protocol-extraction/openmouse/locked-catalog/openmouse-catalog.json)，新旧完整映射在 comparison.json 的 `delta`：

- 新增 Corsair NIGHTSWORD RGB `1b1c:1b5c`，Microsoft Pro `045e:082a` / Classic `045e:0823`。
- 旧 Lingbao 两行 `3151:4026` / `3151:402d` 不再直接断言为 M5 Pro；改为 GearHub 两条 USB transport 身份，加 M5 Pro `deviceId=2285` / Attack Shark R2 `deviceId=1893` 两条回复身份。总计这部分净增 2 行。
- Endgame `3367:1970` / `3367:1984` 从 OP1w 4K v2 改为 OP1w/XM2w 4K v2 中性名称，同 ID 保留，避免按共享接收器 PID 猜错型号。
- 未改变任何条目的本地验证等级。新条目全部 `catalog-only`，未继承上游注释为本地实测。

原 importer 在新版本因 `src/drivers/lingbao/hid.ts` 删除而 ENOENT。现已按源码存在性兼容历史 Lingbao 与新 GearHub 布局，增加静态 Corsair/Microsoft 声明解析。重新导入历史归档，340 条 records 和 counts 与原 JSON 逐值一致。解析仍限 TypeScript AST 允许的字面量表达式，不安装、不 import、不运行上游包。

## 能力矩阵的证据等级

[comparison.json](../../research/protocol-extraction/openmouse/comparison.json) 含 28 个源码协议族、405 个相关方法定位（含公共签名）、118 个非测试 TS/JS 文件哈希；49 条注册项全部映射到实际 import 的协议目录。它同时保存身份方法、transport API、readDPI、setDPI、rate、buttons、macros 每项的文件、行号、URL、调用名和方法哈希。

下表 **体** 只表示发现非空源码方法体，绝不等于完成 I/O 调用链审计或已实测；**读回** 只用于手工跟到具体请求/解析的重点族；**缓存** 不算设备读回；**条件** 表示部分型号分支不可用；**—** 表示本次公开操作命名索引未发现，不声称协议永远不支持。完整身份方法及具体 VID/PID 在 JSON 中，浏览器实际使用仍需 descriptor 匹配。`getDpiOptions`、`getSupportedPollingRates` 这类选择列表不是读取设备。

没有把“方法存在”转成写权限，也没有把空方法与声明混为一谈：AST 分别记录 `declaration-only`、`empty-stub`、`return-only-no-io`、`unsupported-throw`、`implementation-body-present`。本次操作范围未发现完整空方法体；**Microsoft Classic 的条件早退** 是真正要防的 no-op，简单数空方法抓不到。14 条手工核查事实、精确字节区间与 SHA 在 [reviewed-facts.json](../../research/protocol-extraction/openmouse/reviewed-facts.json)。

| 源码族（注册项数） | transport | 身份 | readDPI | setDPI | rate | buttons | macros / 缺口 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [atk](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/atk/bitmouse-hid.ts#L155)（2） | O/I | 注册matcher＋回复身份 | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [attackshark](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/attackshark/hid.ts#L309)（1） | F/I/G | 注册matcher | 条件：25a7 状态；X11不可达 | — | 条件 | — | X11原生通道；无宏API |
| [corsair](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/corsair/hid.ts#L112)（1） | F/G | 注册matcher | 读回 | 读回确认写 | 只读 | — | 无宏API；改rate会重枚举 |
| [endgame](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/endgame/egg-op1-hid.ts#L140)（2） | I/F/G | 注册matcher | 体 | 体 | 体 | 体 | 未发现宏API；型号/固件待核 |
| [fantech](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/fantech/hid.ts#L289)（1） | F/G | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [finalmouse](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/finalmouse/hid.ts#L76)（1） | I/O | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [gearhub](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/gearhub/hid.ts#L552)（1） | F/G | 注册matcher＋回复身份 | 读回 | 读回确认写 | 读写 | 读写 | 无宏录制；先查deviceId |
| [glorious](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/glorious/classic-hid.ts#L144)（2） | F/G | 注册matcher | 缓存 | 体；core2拒绝 | 缓存/条件写 | — | 非classic与classic均不得声称DPI读回 |
| [gwolves](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/gwolves/hid.ts#L108)（1） | O/I | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [keychron](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/keychron/m6-hid.ts#L96)（2） | I/O | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [ksnake](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/ksnake/hid.ts#L182)（1） | I/O | 注册matcher | 读回 | 读回确认写 | 读写 | 读写 | 拒绝macro/custom；键表共识与偏移修复 |
| [lamzu](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/lamzu/hid.ts#L230)（1） | I/F/G | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [logitech](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L662)（1） | O/I | 注册matcher＋回复身份 | 体 | 体/按feature | 体/按feature | 体 | BLE需long report；不继承wired写路径 |
| [mchose](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/mchose/dock-hid.ts#L123)（2） | I/O/F/G | 注册matcher＋回复身份 | 体 | 体 | 体 | 体 | 宏引用可读，录制未实现；含dock |
| [microsoft](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/microsoft/hid.ts#L45)（1） | F/I/G | 注册matcher | 读回 | 体 | Pro读写；Classic常量/早退 | — | 无宏API |
| [moddo](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/moddo/hid.ts#L70)（1） | G/F | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [ninjutso](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/ninjutso/hid.ts#L130)（1） | F/G | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [orbital](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/orbital/hid.ts#L54)（1） | O/I | 注册matcher | 体（JS委托） | 体（JS委托） | 体（JS委托） | — | 须加载仓库内host-protocol.js |
| [pulsar](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/pulsar/pulsar-hid.ts#L125)（3） | I/O/F/G | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [razer](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/razer/cobra-hid.ts#L178)（5） | F/G | 注册matcher | 体 | 体 | 体 | 体 | 未发现宏API；型号/固件待核 |
| [steelseries](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/steelseries/aerox3-hid.ts#L79)（11） | O/I/F | 注册matcher | 条件：Rival3/Aerox3为缓存 | 体 | 体/缓存 | 体 | 11实现不等价；无宏API |
| [teevolution](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/teevolution/hid.ts#L158)（1） | I/O | 注册matcher＋回复身份 | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [valkyrie](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/valkyrie/index.ts#L15)（0） | codec | 回复codec | codec | codec | codec | 未验证 | 未注册；native≠WebHID |
| [vgn](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/vgn/hid.ts#L78)（1） | I/O | 注册matcher | 体 | 体 | 体 | — | 未发现宏API；型号/固件待核 |
| [wallhack](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/wallhack/keyboard-hid.ts#L68)（2） | I/O | 注册matcher | 体/键盘不适用 | 鼠标分支体 | 鼠标分支体 | — | 鼠标与键盘分开 |
| [wlmouse](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/wlmouse/hid.ts#L250)（1） | I/F/G | 注册matcher＋回复身份 | 体 | 体 | 体 | 体 | 未发现宏API；型号/固件待核 |
| [wooting](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/wooting/hid.ts#L167)（1） | I/O/F/G | 注册matcher | 不适用：键盘 | 不适用 | 不适用 | — | 保留键盘例外 |
| [zaunkoenig](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/zaunkoenig/hid.ts#L59)（1） | F/G | 注册matcher | 体 | 体 | 体 | 体 | 未发现宏API；型号/固件待核 |


F=sendFeatureReport，G=receiveFeatureReport，O=sendReport，I=inputreport。此列只是源码 transport 证据，report ID、长度和 HID collection 不能从同一字母推断。CompX 共享 codec 通过 Lamzu/WLMouse 等驱动使用，不另算一条注册项。

## 最有用的五项落地改进

1. **先修正可连接身份与目录刷新（已完成数据与 importer）**。GearHub 的同 VID 不是同协议，transport 不是型号；Endgame 使用共享型号标签。下一步识别 UI 可消费 `identityKind=protocol-identity` / `vendor-declared-transport`，在读到 deviceId 前保持共享 transport 身份，未知值保持未知。这里已经比直接搬上游目录更准确：没有沿用 `gearHubProfileFor()` 对未知 ID 返回 M5 Pro 的 fallback。[GearHub 身份源码](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/gearhub/index.ts#L214)

2. **将“读设备”和“显示缓存”分成 operation 证据（本次事实层已完成）**。Glorious `readStatus()` 调用 `loadState()`；classic 只额外读电量。SteelSeries Rival3/Aerox3 明确 `valuesVerified:false`、DPI/rate来自 lastWritten/defaults。Microsoft Classic 的 `setPollingRate()` 无 I/O早退。目录里只能列相应的缓存/条件写能力，不能宣称双向验证；这也阻止未来适配器错误地把返回请求值当确认。详情及定位见 reviewed-facts 的 `glorious-cached-dpi`、`steelseries-write-only`、`microsoft-conditional-noop`。本次没有改 UI 或运行时权限。

3. **利用现有 HID++ codec 增加独立 BLE 只读会话候选**。上游新支持 `usagePage=0xff43`、long report `0x11`、目标 `0xff`；BLE descriptor 没有 `0x10`。Driverless 的 [runtime.ts](../../lib/protocols/runtime.ts) 目前只收三个有线 USB PID。可复用 codec 的解析，新增 descriptor/mode gate 和只读 feature 探测；不能把 target `0xff` 当有线连接并复用 onboard 写路径。先验证 long-only descriptor 拒绝 short report、回复 deviceIndex/feature/function 匹配、断线；真实 BLE 描述符和回复仍需实机补证。[新 transport 分支](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L3185)

4. **做 GearHub-V5 独立只读适配器，不扩充 Fantech VID 白名单**。`3151:4026` direct；`3151:402d` receiver。64字节 feature report `0`；接收器先 `F6 05` 选鼠标，`F7` 查 byte0读就绪/byte5写就绪，发鼠标命令后 `FC` notice-read。Fantech 的 sendCommand 则仅写 command+arguments，无上述 relay 和校验；sendQuery 拒绝短包/全零包，HID ACK 不算协议响应。鼠标命令 byte7 为 `255-sum(byte0..6)` 模256，relay三个命令不加该校验。GET_USB_VERSION=`8f`，回复 bytes1..4 LE deviceId；DPI GET=`d4`，byte2当前档、byte3档数、X从byte8/Y从byte24开始LE16。回报率在OPTIONPARAM0=`d3` byte9：125/250/500/1000/2000/4000/8000对应8/4/2/1/132/130/129；旧`83/03`独立rate命令被上游确认无效。先独立实现这些事实的编码/解析和拒绝全零/错echo/超时，再接session；未得到本地原件描述符与读回前不开放写。[relay](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/gearhub/hid.ts#L202)、[checksum](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/gearhub/index.ts#L196)

5. **Corsair NIGHTSWORD 是范围清晰的新族只读候选**。`1b1c:1b5c`，必须 `ffc2:4` collection（usage3不会答），feature0、64字节，GET=`0e`、SET=`07`；GET回声校验首4字节。现有 [codec/session 分层](../../lib/protocols/README.md) 可独立实现相同事实；优先 GET identity/DPI/current-stage，避免一开始就做会重枚举的rate写。DPI读取BE、写入LE，SET无ACK而需独立GET确认，两个差异值得用官方 capture 字节做回归向量。只记录协议事实，不复制上游驱动实现。[协议与capture](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/captures/corsair-nightsword/PROTOCOL.md)

后续按键工作可优先参考 K-snake 修复：GET_KEYS=`08`，SET_KEYS=`09`；vendor数组含report ID，真正payload的六个槽位在bytes9..32。上游修复提交 `554df20d2c14…` 明确对应写坏按键问题；现在读取用最多5次候选求一致，写入拒绝macro/custom并读回确认。Driverless尚无该session，不能为了移植按键功能扩大KO-ONE的已验证写范围。[字节定位](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/ksnake/index.ts#L356)

## 与本地执行路径的界限

本地 registry 的先后顺序是 KO-ONE → HID++ → CompX/Finalmouse/Razer/Pulsar只读；这些路径与上游49个注册项不能等同。现有 metadata 包含19个USB候选；KO-ONE `373e:006a/006b` 的DPI/rate双向写读恢复有本地专属证据，事实来自 `research/artifacts/koone-*20260908.json`，不来自本次上游静态审核。Ninjutso只有本地codec，尚无registry会话。此次catalog净增5行不增加任何本地可写设备。

厂商网页原始包解析已有web/native/mainstream多批事实；此处只增OpenMouse源码对照，不把其14条事实与前批49/26/9条相加成支持数。Valkyrie原生DPI/rate写读恢复仍是上游作者证据，其报告明确没有浏览器/Bridge集成；配置descriptor没有output/feature，不能把本地`.sendReport`假设为已可行。

## 许可与复核

新旧仓库根目录均无LICENSE/COPYING/NOTICE，package.json无license字段。结论为 `not-declared`，不能继承 OpenMouse 应用仓库的许可；本次不把这些未声明许可驱动源码复制到runtime。本地临时归档不随项目分发。提交产物仅静态公共标识、协议事实、定位、哈希和独立研究脚本。

复核命令（源码归档须为指定commit，可放任意只读目录；脚本不获取或运行vendor包）：

```sh
node scripts/research/import-openmouse-catalog.mjs --commit 3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4 --source /path/to/mouse-protocol-3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4
node scripts/research/openmouse-compare.mjs --source /path/to/mouse-protocol-3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4 --compare research/protocol-extraction/openmouse/official-compare.json --archive /path/to/archive.tar.gz
```

本次OpenMouse回归测试通过，历史340条重新导入逐值一致。`catalog-support` 的新594源行/601显示行/30品牌字段断言通过；KO-ONE runtime/metadata原有不一致由对应owner另行修复。本次静态研究未运行动态硬件测试。

## 派生账本同步

`research-run.mjs` 与 `driver-coverage.mjs` 已重新生成当前输出：1,223 个研究候选；覆盖账本1,239行＝668现场列表＋226静态列表＋345协议目录，映射1,239、遗漏0。历史1,234行测试继续读取锁定340目录与原review文件。13个审核行引用按稳定record ID且仅语义不变时迁移，8条审核/22个关联保留，原审核文件与历史目录不修改。默认review入口为 `openmouse/current-driver-reviews.json`，迁移证据为 `openmouse/review-migration.json`。

研究汇总 `research/protocol-extraction/index.json` 新增OpenMouse来源链：345源目录行、28族、14手工事实、405方法、118源文件；其新增硬件验证/运行时适配器均为0，只描述本次静态导入，不代表主线程另行完成的KO-ONE实机功能。三个生成器的 `--check` 均通过；覆盖/研究/OpenMouse测试及隔离release-startup测试通过。KO目录路由由对应owner修复，保留19个USB候选，不扩大写入匹配范围。
