# Driverless 与 OpenMouse 分层验证（2026-10-11）

本轮按用户澄清直接使用 REA 工具，没有加载逆向 skill。对当前 Driverless 工作区及固定版本 OpenMouse 做工程验证、源字节研究、独立复核和边界实验；对发现的本地问题实施最小修复。对本机 KO-ONE 接收器执行受限只读查询；首次返回 A4 后停止，用户确认唤醒后重试，当前生产驱动两次读取成功，宏内容仍不可读。全程未写入设备设置。没有运行厂商安装器、提交或发布代码。

## 已实施修复

- 将下载到 `rea/` 的外部研究源码排除出本项目 TypeScript 和 ESLint 扫描，保留生产源码和测试检查；补充 Vite 环境类型、现有 `.ts` 导入支持及 DPI 单位类型。
- 修复 11 项 ESLint error，主要为测试 fixture 的 React render 副作用、变量名称和一个生产会话的 const 定时器句柄。全仓 lint 现在 0 errors，18 warnings；未降低规则。
- 将默认回归所需的 12 份固定输入原样保存在 `research/artifacts/`，包括既有纯模拟官方客户端捕获、Arbiter 静态证据与源字节、Sharkoon 软件 profile；厂商 JS 以 `.js.txt` 惰性保存。相应测试不再依赖被忽略的 `output/` 或 `.mouselab-local/`。原字节、长度和 SHA-256 见 [fixture 清单](../../research/artifacts/offline-capture-fixtures-20261011.json)。这不是新增硬件捕获。
- 锁定 jsdom 26.1.0，DOM 测试改为标准包 import；创建临时输出父目录。浏览器测试支持 CHROME_PATH 和平台定位，CI 探测可执行路径，缺失明确失败。独立非忽略源镜像重新 npm ci 后，7 个受影响文件 92/92 通过、0 跳过；缺失 Chrome 负例按预期失败，未实际执行 Ubuntu CI。
- 统一验证与 CI 纳入 35 项原有离线 Python 测试。`unittest discover` 无法发现含点/连字符的测试文件，新增 runner 按文件执行，不把 0 tests 当通过。
- 统一验证原先对每阶段都设 5 分钟上限，完整协议测试在 1095 项后超时。现改为应用测试最多 30 分钟、4 文件并行，其余阶段仍 5 分钟；CI 总预算 40 分钟、同为 4 文件并行。保留真实 transport settle 和全部断言。
- 补齐已存在的 Incott、Pwnage、AULA、HTM、Aerox 注册元数据：31 个运行时组件、428 条候选记录。候选条目不是已验证鼠标数量；AULA 不宣称未实现的 DPI，HTM 保持只读，Aerox 保持精确固件/USB 范围。详见 [目录一致性报告](catalog-parity-repair-20261011.md)。
- 根据当前官方源码对 SLX LOD 实施保守权限限制，ULX 保留实验性 LOD；SLX 不再凭旧 0x15 回显开放修改。官方 SLX mouse 写路径改用 0x19，但 dongle 仍有 0x15 路径，不能简单声称全部 SLX 已迁移。新四字节 CLICK_MODE 已由现有解码拒绝，未猜测新布局。该限制可能收窄旧 SLX 固件原本有效的功能，待精确固件实测恢复。详见 [Finalmouse 报告](finalmouse-current-validation-20261011.md)。
- CSS 的两个 import 移到 source 指令前，消除实际构建出现的 import 顺序警告。

## 验证结果

最终命令、退出码、计数和证据哈希汇总于 [机器记录](../../research/artifacts/full-validation-20261011.json)。完整输出保留在本地 `.mouselab-local/full-validation-20261011/logs/`。

**结论：工程与研究验证已执行，项目尚未全绿，硬件支持也未完成验收。**

| 检查 | 最终可确认结果 |
| --- | --- |
| TypeScript | 退出 0 |
| ESLint | 退出 0；0 errors、18 warnings |
| VPS、SSR fixture、Cloudflare 生产构建 | 各自通过；仍有包体积与无效动态 import 提示 |
| 全量 Node（202 个文件） | 6282 项：6238 通过、43 失败、1 数据库项跳过；统一 verify 退出 1 |
| 全量失败后的 Nape 修复复测 | 4 个相关文件 43/43 通过；干净输入镜像中 DOM 测试另重复 3 次通过 |
| 全量失败后的 harness 映射修复复测 | 4 个相关文件 27/27 通过；HTM 12/12、Aerox 30/30 通过（有重叠，不相加） |
| 固定离线输入的干净镜像验证 | 独立安装依赖后 92/92 通过、0 跳过 |
| Python | 35/35 通过 |
| 真 PostgreSQL | 独立临时数据库 2/2 通过 |
| Research、coverage、protocol summary 快照 | 检查通过 |
| Finalmouse 当前源码边界补充用例 | 最后校正 fixture 后 13/13 通过；此前相关回归 127/127 通过（有重叠） |

全量输出先完整打印了测试汇总，但统一 runner 同时报告应用测试阶段 `ETIMEDOUT`。系统电源日志记录期间多次维护/合盖睡眠，包括约 907 秒和 920 秒的暂停；其 3335.8 秒墙钟时长不能作为正常运行耗时基准。后续 Python、快照和 edge 构建已分别执行。修复后采用定向复测，没有再次执行全部 202 个文件，所以不将推算出的通过数当成一次新的全量结果，也没有确认 30 分钟预算在 CI 上足够。

43 项失败中的两项已定位并修复：Nape DOM 测试用 `delay(0)` 假定 React 已提交，改为等待实际 Save/alert/控件状态；研究 harness 缺少已注册的 HTM、Aerox 独立映射，现已补齐。剩余 **41 项是已有测试覆盖但生产功能尚未实现的断言**：MCHOSE 独立 Y 为 7 项、Pulsar 灯光为 12 项、Valkyrie 分档独立轴/颜色为 22 项。MCHOSE/Pulsar 基线定向结果为 123 通过、19 失败；Valkyrie 与 harness 最终定向结果为 45 通过、22 失败。未删除或降低这些测试。

上述三组功能有此前自动审核拦截的历史记录，记录的原因是“因 OpenAI 无法确定请求的安全状态，已拦截此工具调用”。本轮发现记录前曾短暂制作本地补丁并取得定向通过；随后准确恢复原文件，临时绿色结果不计入交付。本轮没有收到新的自动审核拒绝。这里保留的是工程现状与历史经过，不把本地 STOP 文档当作新的平台权限要求。详细失败与恢复证据见 [回归分类报告](validation-regression-repair-20261011.md)及机器记录。

Ego Lite 使用一个隔离 task space 和本地临时数据库完成语义交互检查：鼠标演示 DPI 改为 1200、切换英文后保留值；目录搜索 Aerox 与 AULA，确认 AULA 不开放 DPI；键盘演示将 Esc 草稿改为 Z 后，必须点击 Apply to demo 才应用。最终重载使用修复后的 VPS 构建，目录及键盘应用通过。截图调用失败，因此没有声称像素级视觉验收；几次等待使用了错误的路由或文本预期，随后通过当前快照纠正，不记作产品失败。task space 已关闭；临时 preview server 已停止。

真实 PostgreSQL 单独在 127.0.0.1 随机端口和独立数据目录运行；2/2 通过，覆盖 migrations、report races、atomic reviews 和 catalog rollback。随后关闭该临时 cluster。统一 verify 未配置 TEST_DATABASE_URL 的数据库项与此独立运行分开记录，不将 skip 记为通过。

## 对照项目与直接 REA 研究

[OpenMouse 报告](openmouse-full-validation-20261011.md)：应用固定 commit `bfc5d81be482a46d34616641336720f88ce3cdad`，协议库固定 commit `a2e4aa5fc21a844601fba1fe3611f1dc368f2a94`。协议库 build 和 2330/2330 tests、应用 check/build 和 374/374 tests 均通过。重点 605 项与全量重复，不相加。最初并行 build/test 的 clean 引起 53 个模块缺失属于本轮执行顺序问题，按依赖顺序重跑通过。

独立 fake transport 复现上游 Incott 将 `09 81` 两字节短回复补零到 64 字节，并解码出并未收到的 1000 Hz。Driverless 已严格校验 8/9 字节长度，无需复制该上游行为。MCHOSE V3 写时序、Logitech never-linked 初始化、ATK 新 Nearlink 分支与应用所用协议版本差异、native Bridge 的服务端授权均分别保留证据边界。

[EWEADN 报告](eweadn-transport-validation-20261011.md)：95 个恢复源码文件及 18 个 source map 的绑定和哈希全部一致。直接 REA 解析 Zhanli、Freq、Jiangmeng、Beiying 及恢复的 MousePix/Bull 依赖。Freq/K-snake 与 Jiangmeng/EEPROM 有编码亲缘，但命令头、尾字段、ACK 校验、响应关联、宏长读存在差异；没有泛化 USB matcher 或新增写路径。

REA 的 application complete 仅表示指定静态输入的解析覆盖；semantic unknown/partial 仍存在。Evidence bundle 的 `unknowns:0` 是该导出账本字段，不能覆盖各 application analysis 中的 semantic unknowns。各 agent 工具会话的 bundle 分开保存，不能把父会话导出称作整个团队的全部证据。

## 独立复核与未完成的硬件验证

[独立报告](independent-validation-directions-20261011.md) 检查了默认测试可复现性、目录与注册一致性、Python 遗漏，以及证据是否真正独立。它进一步将当前生产 KO-ONE session 接到三份未修改的历史实机原始捕获：均消费前 12 帧/6 组 GET 后，在新增 sensor-model GET（page 1 / command 0x8f）停止。旧捕获没有相应回复，后续仅有 state 摘要，不能凭此补造原始包。这些历史轨迹回放没有 SET 尝试；它们不是当前硬件读取通过，也不是当前硬件失败证据。

随后通过 macOS IOHID 清单确认本机存在 `373e:006b` KO-ONE 8K 接收器。受限脚本先初始化 hidapi，再明确以非独占方式打开唯一配置接口；descriptor 确认 report 0 为 512 bits。脚本只允许固定 GET 查询，不包含设置或恢复命令。实际只发出 firmware GET，回复以 `A4` 开头，立即停止并关闭句柄；sensor-model 查询尚未执行。A4 的含义尚未确定，不能据此断言鼠标睡眠、断连或固件故障。原始请求、回复和 descriptor 见 [本轮实机只读捕获](../../research/artifacts/koone-readonly-20261011.json)。

把这一个真实错误帧接入当前生产 session 严格回放，确认仅一次 GET、零设置写入，并以 `Unknown CompX response status.` 拒绝后关闭设备，见 [回放结果](../../research/artifacts/koone-error-replay-20261011.json)。这证明当前拒绝路径能处理该帧，不证明完整设备读取成功。首次报告完成时尚未收到唤醒确认，因此当时没有重试。随后用户确认已唤醒，追加验证结果如下。

**唤醒后追加验证通过：**固定基础查询 9 GET，随后当前生产 session 的 connect/read 两次完整快照共 56 GET，核心状态一致；当前为 800 DPI、1000 Hz、固件 1.7.1.14、电量 23%。56 个回复中 50 个 A1、6 个宏槽 size 查询 A2，驱动保留宏不可读提示，不将其当作空槽。非独占模式、零设置写入及原生句柄关闭均确认。真实帧严格离线回放也通过，两次快照逐项相同。见 [追加验证报告](koone-awake-readonly-validation-20261011.md)。这没有改变此前 41 项待实现断言，也未增加硬件写入验证声明。

仍需实际设备才能完成的工作包括：KO-ONE 宏内容/跨配置引用完整读取；各型号和固件的 descriptor/身份/回复校验；多接口、重连和同型号多设备；多页保存中途失败的实际状态与恢复；参数回读之外的实际输入效果、断电保持；Finalmouse 新单位/固件绑定。模拟设备、官方 UI 回放和静态源码不能代替这些验收。本轮完成本地工程与研究验证，并补充当前 KO-ONE 生产读取成功及宏不可读的实机证据；没有新增任何 hardwareVerified 声明。
