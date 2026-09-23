# HAVIT R01：静态来源与实验只读观察器

## 状态

本轮分析两个指定 Windows 分发包。MS1042WB/MS1043WB 家族停留在来源、组件、软件身份和已有原生传输线索；没有新增该家族的协议实现。Gaming Mouse 3.2.23 家族新增逻辑图像 codec、合成只读 session 和普通按键记录观察器。三个入口均未注册，没有实机准入，也没有配置写入功能。

项目为 `agent:device-d55e0752ba3c4726:driverless-4accce21`，实际独立 session 为 `wc_sess_c2a8ff14b127465eaae5aa35182488c6`。交付根目录为 `output/reviews/brand-parallel-20260912/pro/havit/`，下文证据文件使用该目录下的相对路径。

## 来源与版本

| 分发家族 | 原件字节数 | 原件 SHA256 | 官方目录关联 |
| --- | ---: | --- | --- |
| Gaming Mouse-V1.2.2.exe | 5,358,712 | `d46da2d512f0af8096439ea9121fb048d75e224d4b39844e68080a86f2459785` | MS1042WB / MS1043WB，目录行 172 |
| Gaming Mouse_setup_3.2.23_WIN20260730.exe | 107,251,264 | `134f47cde41fad6f47ee1936d98a7750a55bca9d62de9de1a11b5a06ced060cc` | Houyi-M1 Max G 8K、Houyi-M4 Max V 8K、MS955 Max 8K，目录行 235、236、237 |

完整原件路径、官方 URL、最终下载 URL、采集时间和目录原文见 `SOURCE_SELECTION.json`。来源清单 SHA256 为 `da2e087668af2217ec3c58a931ecb5a27f2b2585efae0b334a69680d832561a1`。

第一家族的 `app/config.xml` 声明软件版本 1.2.2；提取主程序的 PE FileVersion/ProductVersion 为 1.0.0.0。第二分发包 PE 版本为 3.2.23.0，应用 package 和 APPVersion 均声明 3.2.23。两组官方目录的 Version 字段均为 1.0。以上版本分别保存，不能用作固件适用范围。

所有原件只读。Inno、NSIS 和内层 7z 均先列成员、核对路径，再固定输出到本路目录。`PATH_REVIEW.json`、`INNER_PATH_REVIEW.json`、对应命令日志和提取文件 SHA 索引保留。没有执行、安装或 import/eval 厂商代码。

## MS104x 1.2.2

提取的主程序 `app/Gaming Mouse.exe` SHA256 为 `fa172c156302521ef755fd7711d6e05da5de168a810a3ad57bc695d58a24d4fe`。`YJXUI.dll` 是已观察到的 UI 依赖；名称本身不证明与其他品牌共用设备协议。

`config.xml` 的两个模式字面声明为 USB `A8A4:2255 / MI_02` 和 2.4G TYPE-A `A8A5:2255 / MI_02`。它们属于软件配置中的候选身份。真实 HID descriptor、连接身份和固件范围尚未建立。

该文件的接口路径属性含未转义的 `&`。严格 XML 解析在第 5 行失败，实际退出码为 1。失败脚本、日志与部分输出状态保留在 `ANALYSIS_FAILURE_01.json`；后续使用字面属性提取，没有修补或重新编码原件。来源偏移见 `ms104x-v122/CONFIG_IDENTITY_EVIDENCE.json`，恢复记录见 `ANALYSIS_RECOVERY_02.json`。

此前成功保存的 `PE_MAIN.json` 和 `NATIVE_LOCATIONS.json` 包含 UI 字段名、HID/文件 I/O 导入和初始调用位置。六处进一步原生交叉引用与三个型号定义上下文的组合提取遭工具明确拦截。精确目标及组成步骤全部保持停止，详见 `BLOCKED_ACTIONS.json`。本轮没有创建 `havit-ms104x-v122-*.ts`。

## Gaming Mouse 3.2.23 调用链

内层 `app-32.7z` SHA256 为 `bc5990020f8dde2dcd908df78f2191bf33ca314d9df1ba1abbf714fe417f8aff`。提取的桌面应用中，普通鼠标类位于 `resources/app/dist/js/8f42be58.js`，SHA256 为 `484cfe08a95c17f36e62bdbeb995673cdac441363fae707939944796b0aa6f3e`。

M1 命名子类 `e2fcbdc7.js` 明确继承 `CommonMSCH585`。这条源码关系已保存；完整型号工厂准入仍未建立。M4 只保留拦截前已有的目录上下文，MS955 Max 8K 的内部身份仍未知。MS955WB 不替代 MS955 Max 8K，HAVIT M5 Pro 也不与 Lingbao 同名型号合并。

已分析的普通链路为：

```text
CommonMSCH585 普通 getter
  -> V3.commonMsg
  -> V3.sendMsg + V3.readMsg
  -> r1.sendFeature / getFeature
  -> II 原生包装 或 PI 桌面 WebHID 包装
  -> Ta = go.getInstance()
  -> 原生 RPC sendFeatureReport / getFeatureReport
```

主 renderer 的 SHA256 为 `75357c43b04c48f2359b9e325869d7f0c46750c9945b12e5946027a488ff1f90`。`SOURCE_EVIDENCE.json` 保存 45 处片段的原文件路径、SHA、UTF-8 字节范围、UTF-16 范围、原样片段 SHA 与格式化副本位置。这些位置均已核对，格式化文件不替代原始偏移。

请求的第 7 字节为前 7 字节之和的低字节补数：`255 - (sum(bytes[0:7]) & 255)`。普通逻辑载荷按已分析包装层补齐到 64 字节。原生 RPC 会加上 report ID 前缀，ID 为零时也保留该前缀；GET 返回时移除一个前缀字节。WebHID 包装的处理不同，源代码只对非零 report ID 移除前缀。新 normalizer 要求明确指定布局，支持有偏移的 DataView，不自动猜测 framing。

已分析的原生发送包装在 RPC promise fulfilled 后返回 true。普通 setter 本身返回发送结果并调用 vendorSleep；这些 setter 内部没有独立配置 GET。上层 UI 调用后的完整行为尚未证明。发送完成、ACK、回显和缓存都不构成保存证据。

## 普通逻辑图像

| 数据 | GET 命令 | 已落实的读取/观察 |
| --- | ---: | --- |
| 身份 | `0x8f` | 校验已证实的命令字节；读取 LE32 内部 ID 和 LE16 原始固件值 |
| 普通参数 | `0x9f` | 保留完整 64 字节；解析 profile、原始去抖/睡眠字段和回报率等位置 |
| 当前 profile | `0x82` | 独立读取，与普通参数内 profile 比较 |
| 当前回报率 | `0x88` | 独立读取，与参数图像的原始编码比较 |
| DPI | `0x90` | 八个 profile，每组八个 X/Y 原始 LE16 值及 RGB；保留全部原始头字节 |
| 按键 | `0x81` | profile 参数及 block=1；保留完整 64 字节、全部 16 个四字节记录 |

回报率映射为 `1→1000`、`2→500`、`4→250`、`8→125`、`129→8000`、`130→4000`、`132→2000` Hz。未知值保留 raw，Hz 为 null。高 DPI 范围的 UI 转换和实际单位没有被推断，X/Y 以 raw 值交付。未知布尔字节同样保留原值，不折算成 false。

按键观察器只解释源表中五种精确普通鼠标记录与 type=0 的原始键盘组合字段。`[0,0,1,0]` 和 `[0,0,3,0]` 保持特殊未知标记；零记录保留“空槽或禁用待定”的含义。宏、配对、DPI 特殊操作、滚轮变体及未确认记录均保留原字节。参考默认矩阵不授予物理按键布局身份。

## Session 边界

`HavitV323ReadOnlySession` 只接受标记为 synthetic 的本地内存 transport，仓库中没有新增真实 HID adapter。该标记和 request ticket 是调用方的合成契约，不能用作硬件来源证明。

每次 refresh 完成两轮完整普通图像读取，每轮 20 个 GET，总计 40 个 GET。两轮之间比较所有原始字节。verifyUnchanged 再做两轮新读取，与 session 私有且已复制的基线比较；调用方修改返回数组不会修改内部基线。

队列按完整事务串行化。transport 与 endpoint/epoch 不能跨实例复用，旧 revision 和其他实例的 revision 被拒绝。身份变化、长度错误、关联错误、超时和关闭均阻止快照发布。晚到 promise 不恢复 session。写接口统一抛出 `WRITES_DISABLED`，不产生配置 SET。

request token、sequence、origin 和 profile 关联只存在于合成 transport 的外层信息。当前来源不足以在真实线路上验证这些字段。除身份响应外，其他原始头字节的命令/索引意义未被假定。两轮相同只说明两次完整采样一致，不能证明硬件原子快照或期间没有未观测变化。

## 验证

`validation-01/RESULT.json` 记录第一批 89 项合成测试和 codec/session 两个 TypeScript 入口检查。`validation-02/RESULT.json` 记录独立按键观察器的 27 项测试与该入口类型检查。四个实际命令均退出 0。第二批确认第一批输入未变，没有复跑第一批测试。

覆盖包含错身份、错 report、错长度、错命令关联、未知字节保持、外部变化、跨实例、并发、超时、晚到/关闭、请求回显、ACK/缓存来源拒绝，以及新鲜独立 GET 与基线不符。配置写入、写后实机回读及 SET ACK 丢失恢复均未实现，也没有对应实机通过声明。

实际定向测试命令在仓库根运行：

```sh
/usr/local/bin/node --experimental-strip-types --test --test-concurrency=1 --test-reporter=tap research/tests/hid-havit-gamingmouse-v323.test.mjs
/usr/local/bin/node --experimental-strip-types --test --test-concurrency=1 --test-reporter=tap research/tests/hid-havit-gamingmouse-v323-bindings.test.mjs
```

TypeScript 命令、完整日志、时间、退出码和输入前后 SHA 均见对应 RESULT.json。没有全库构建、测试、浏览器验证或真实 HID 操作。本轮实机验证数量为 0。

## 未取得与未确认

41 个已采集完整桌面原件中，本轮只分析两个指定包，其余 39 个仅列在 `NEXT_BATCHES.json`。102 条 Google Drive 软件入口、两条固件工具和一条 DPI 补丁仍未取得，由主 agent 独立补采。详细产品、版本、平台、已有 URL 和来源索引见 `ACQUISITION_REQUESTS.json` 与同名 Markdown。

桌面程序包含 PI/WebHID 代码、WebIOT/Mac 版本标签和桌面 HTML。这些材料不能确认独立托管网页配置器，也不能确认 macOS/Linux 设置程序。固件、配对、reset、服务、提交和部署均不在本轮执行范围。
