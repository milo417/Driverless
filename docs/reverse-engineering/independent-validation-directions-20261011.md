# 独立验证方向与工程盲点（2026-10-11）

本轮独立检查从项目代码、测试入口和证据账本开始，没有以主代理本轮结论为起点，没有执行厂商程序、逆向工具、浏览器或硬件操作。基线 HEAD 为 `6252a56a5de7431f44e9a3ef56f5f6bea0dafff1`，工作区包含本地研究资料；以下定位描述检查时的内容，其他代理随后进行的修复应单独复验。本文件是审查记录，不扩大运行时支持范围。

本轮只运行一个定向 Node 测试文件、两个明确隔离硬件的 Python 测试文件，以及一次 Vite 内存加载计数。未运行构建、全量测试或大型工具。没有真实设备，因此本轮不能给出硬件验收、物理输入行为或断电持久性结论。

## 1. P1／已确认：默认测试依赖不在 Git 中的本地浏览器产物

- 定位：`tests/vendor-virtual-hid.test.mjs:80`，`tests/virtual-hid-scyrox.test.mjs:52`，`.gitignore:67`，`.github/workflows/ci.yml:59`。
- 依据：两处分别直接读取 `output/browser/vendor-virtual-hid-20260909/classic-official-identity-results.json` 和 `output/browser/native-batch-20260909/scyrox-official-final.json`。`git ls-files` 对两个路径均无输出，`git check-ignore` 均命中；整个 `/output/` 被忽略。默认 CI 执行 `tests/*.test.mjs`，此前没有生成这些文件的步骤。
- 可复现：在仅含 Git 跟踪文件的 checkout 运行这两个测试，对应子测试将因缺少输入而产生 ENOENT。此结论来自跟踪清单和明确的 `readFile` 路径；本轮没有临时移动现有文件制造失败，也没有运行完整 CI。
- 推荐独立证据：把必要的最小、脱敏官方客户端观察归档至受跟踪的 `research/artifacts/`，记录源 SHA-256、来源版本和 `hardwareVerified:false`；用无本地输出目录的干净 checkout 验证。
- 完成条件：默认测试的全部输入可从仓库获得；这两个测试在干净 checkout 通过。不能通过默认跳过它们而宣称证据已补齐。

## 2. P1／已确认：运行时注册、导航候选和说明已分叉

- 定位：`lib/protocols/registry.ts:47`，`lib/protocols/adapter-metadata.ts:67`，`tests/adapter-coverage-parity.test.mjs:18`，`README.md:13`。
- 依据：检查时动态加载导出得到 **31 个运行时组件、410 条候选记录**；没有候选导航项的组件为 `incott`、`pwnage`、`aula`、`gwolves-htm`、`steelseries-aerox3`。README 仍写 25/402。候选记录数也不应自动当成唯一 VID/PID 数或硬件支持数。
- 可复现：`node --test tests/adapter-coverage-parity.test.mjs`，本轮 **0 通过、6 失败**，首个错误为 `Missing candidate metadata for incott`。测试后已把结果交给修复代理，未改生产代码。
- 推荐独立证据：以注册组件到 adapter ID 的集合对照检查导航完整性；对实际 PID/连接种类和功能语义使用源事实或独立描述符验证，避免仅令两张手写表相等。只读 HTM 和 Aerox 的范围必须准确表达，不能为满足覆盖测试统一赋予默认 DPI/rate 写能力。
- 完成条件：现有精确测试通过；所有已注册族都有准确导航范围；README 计数由同一可重复统计得到；目录状态仍不能提升硬件执行权限。

## 3. P1／已确认：统一验证漏掉了 35 项现有离线 Python 检查

- 定位：`scripts/verify.mjs:6`、`:12`，`package.json:17`，`.github/workflows/ci.yml:59`，`tests/native-protocol-extract.test.py:15`，`tests/koone-live-check.test.py:85`。
- 依据：统一验证发现器只筛选 `.test.mjs`；CI 和常用 npm 测试入口同样只执行 Node 测试。没有入口引用这两个 `.test.py`。后者验证的是以后可能接触设备的独立恢复脚本，遗漏这些安全保障回归有实际意义。
- 安全核对：native 测试导入模块定义，调用合成字节解析及本地 JSON 检查，不调用 archive 提取、外部进程或厂商程序。KO-ONE 测试在 `runpy.run_path` 前通过 `patch.dict(sys.modules, {'hid': module})` 把 HID 模块替换成 FakeHid，同时替换 `time.sleep`，输出仅在 TemporaryDirectory。执行的是测试文件，绝不能把真实 `scripts/research/koone-live-check.py` 直接加入 CI。
- 可复现：`python3 tests/native-protocol-extract.test.py` → **6 通过**；`python3 tests/koone-live-check.test.py` → **29 通过**。无第三方 Python 包或硬件依赖。
- 推荐独立证据：把这两个现有测试接入 verify 和 CI，记录 Python 运行时；用故意破坏恢复保护或路径校验的局部变异确认入口确实会失败。
- 完成条件：统一入口实际执行这 35 项，失败会阻断验证，日志明确为离线回归，不能计入新硬件证据。

## 4. P2／待验证的覆盖缺口：真实录制重放尚未检验当前生产会话

- 定位：`tests/virtual-hid-capture-replay.test.mjs:82`、`:94`、`:373`；`docs/reverse-engineering/koone-live-debug.md:24`。
- 依据：真实录制测试逐条遍历原始 capture，把原始 send 帧重新交给 replay，然后断言返回原始 receive 字节；最后一项仅检查 recorder 能观察合成设备。该文件没有导入 `createKooneSession` 或生产 registry。它严格验证了重放器及记录完整性，不能据此说当前生产 session 仍能完成历史真实路径。
- 可复现：检查该文件导入及循环；搜索 `createKooneSession|createMouseSession|setDpi` 无匹配。不是说现有其他合成 session 测试无效，也不是证明生产代码已回归。
- 推荐独立证据：为明确捕获的轨迹，将当前生产 session 接到严格 replay，验证 connect、既有 DPI/LOD/按钮操作和恢复是否能消费对应请求/回复。如果当前合法读取顺序已变化，应保留原始录制并说明缺口，必要时另采真实轨迹，不能重写录制迎合实现。
- 完成条件：报告分开列出“重放器通过”和“生产会话消费真实轨迹通过”；只为录制中实际出现的型号、固件、连接和操作提供回归结论。离线重放依旧不是新增硬件验收。

## 5. P2／待验证的证据独立性：官方 UI 与虚拟设备一致，不等于固件一致

- 定位：`scripts/research/virtual-hid/scyrox-device.mjs:1`、`:24`、`:62`；`research/artifacts/scyrox-virtual-seed-20260909.json:3`；`tests/virtual-hid-scyrox.test.mjs:31`、`:51`；`tests/vendor-virtual-hid.test.mjs:37`。
- 依据：Scyrox oracle 没有导入 Driverless codec，这是有价值的实现独立性；但描述符、内存、回复和写后状态都由模型提供，seed 明确不是硬件 dump。LAMZU 测试也明确指出 GET 回复来自虚拟设备。官方客户端产生的 SET 字节可独立支持“与厂商客户端编码一致”，两个客户端能读懂同一合成状态不能独立支持真实设备回复、时序或持久性。
- 可复现：追踪 seed → virtual memory → GET → official UI 的来源；检查 `hardwareVerified:false` 和 `firmwareExecuted:false`。本轮未发现这些测试故意提升为硬件证据；风险是后续汇总把它们误当第二份物理证据或叠加成支持设备数。
- 推荐独立证据：按方向维护证据：官方 UI 输出确认编码，真实独立 HID 采集确认设备描述符与 GET，真实 write/readback 确认接受，另测断电保持与外部行为。每条事实注明哪些方向仍只有模型。
- 完成条件：至少为一个代表型号取得真实描述符和原始 GET，验证命令后完整设置与未改字段；无设备时保持缺口，不通过增加模拟次数结案。

## 6. P2／待验证的工程方向：多页保存失败的设备实际状态和后续恢复

- 定位：`lib/protocols/endgame-profile-session.ts:170`、`:182`、`:186`；`tests/hid-endgame-profile.test.mjs:157`；`docs/reverse-engineering/koone-live-debug.md:40`。
- 依据：Endgame profile 保存依次发送六页，失败时明确报告可能部分生效；现有故障用例确认无成功发布，并停止会话。软件层已经承认非原子写，尚不能从内存设备推断第 N 页失败后固件是否持久保存、其余页是否继续变化，或重新连接后如何呈现部分配置。
- 可复现：现有测试的 `ack` 故障只发送一页，其他故障发送六页；逐页中断、真实 USB/固件状态与持久存储并非同一层证据。该项是研究方向，不是断言已有自动恢复承诺或可证明的硬件损坏。
- 推荐独立证据：先做离线每页故障矩阵，明确已发/未知/未发；有真实设备且有专门授权时再做低风险设置、每页后独立读取和恢复。恢复应使用新的身份与整表读取，并避免覆盖第三方改变；KO-ONE helper 现有保护可作原则参考。
- 完成条件：错误界面能准确说明结果未知；重连后显示实际完整配置；没有自动重发或把异常当撤销。硬件部分在无设备时保持未验证。

## 7. P2／待验证的系统边界：浏览器多接口身份、重连与同型号多设备

- 定位：`lib/protocols/hid-feature-group.ts:14`、`:17`、`:23`、`:37`；`lib/protocols/registry.ts:82`；`lib/protocols/hid-close.ts:19`。
- 依据：分组依赖一次 requestDevice 选择返回的物理设备集合；代码明确拒绝拿 getDevices 恢复列表推断分组，并缓存 wrapper 维持所有权。合成对象能验证缓存与关闭逻辑，不能独立确认 Ego/Chromium、不同 OS、插拔或权限恢复时浏览器对象身份是否符合这些假设。
- 可复现：静态检查显示安全边界是“同一 chooser 动作”，不是相同 VID/PID；本轮没有浏览器实测，因此不能声称已确认跨设备误分组。
- 推荐独立证据：真实多接口设备，在 Ego 任务空间记录首次选择、取消、重复选择、刷新恢复、部分接口拔线、关闭超时后的重连；条件允许时增加两只同 VID/PID 设备。记录接口 descriptor 与对象成员关系，保留原会话。
- 完成条件：接口不会跨物理设备组合；恢复授权不会绕过重新选择边界；未完成 close 的旧句柄不能被新会话接管。需真实浏览器与设备，模拟结果仅覆盖控制流。

## 8. P2／待验证的支持语义：配置回读、实际输入效果与断电保持各自验收

- 定位：`lib/protocols/dpi-operations.ts:39`，`docs/reverse-engineering/koone-live-debug.md:22`、`:24`、`:95`；`tests/native-protocol-extract.test.py:59`、`:72`。
- 依据：项目已正确声明 confirmed 只代表独立回读，KO-ONE 按钮证据只证明配置转变，不证明 click delivery；重新打开 handle 也明确不是断电测试。原生来源测试则核对账本之间的 source SHA 一致、范围和 hash 形状，没有读取原始厂商包重新计算对应 span 字节。这些都是真实而有限的检查，不能共同推出“所有功能实际有效”。
- 可复现：按上述定位列出每项断言实际消费的输入：JSON账本、协议配置、OS输入事件、断电后读取属于不同观测。
- 推荐独立证据：建立按型号/固件/连接/功能拆分的验收矩阵，分别列来源原件复核、配置 GET、可逆 SET/GET/恢复、外部输入行为、断电保持。用新独立采集或可取得的原件字节核验填补缺口，而不是重复计算同一派生 JSON 的 hash。
- 完成条件：每个对外声明可追溯到对应层的证据；未做断电测试不标持久性，未观察真实按键事件不标物理执行，下载/静态来源覆盖不计作运行时或硬件支持。

## 下一步顺序

先处理默认测试输入可重建性、候选与 registry 对齐、遗漏的 Python 检查。这三项无需新增硬件即可封闭工程缺口。随后优先接通生产会话与历史真实轨迹，而不是扩充相同来源的合成断言。需要真实设备的部分应作为明确待办保留；本轮没有足够证据把任何新增族提升为硬件通过。

## 追加独立复核：生产 KO-ONE 会话与真实捕获的兼容性

2026-10-11 后续实际把当前 `createKooneSession` 接到现有 `createCaptureReplay`，保持三个原始捕获文件字节和固定 SHA-256 不变。没有修改生产驱动、replayer 或捕获，没有建立“预期失败即兼容通过”的回归，也没有添加合成回复。诊断仅包装本地 replay 的 send 方法记录尝试的字节，随后原样转交原有严格匹配方法。

| 原始浏览器捕获 | 开始时间（UTC） | 固定 SHA-256 |
| --- | --- | --- |
| `koone-wired-browser-capture-20260908.json` | 2026-09-08 06:46:20.456 | `18f847e19cf68a76d196485c9a7c1c8906cec999241b5e7befaf7246d72b0b20` |
| `koone-wired-browser-draft-capture-20260908.json` | 2026-09-08 07:33:18.513 | `cf78b174905d6f4364a9a1d056f003e73fd0b0cb965de97323d6176cf80aaf4f` |
| `koone-wired-browser-buttons-capture-20260908.json` | 2026-09-08 07:49:45.076 | `1fb8132c6810f64b64e217ca83c06d7e239193d46a0253f6c316d1423481a49f` |

三个捕获均来自历史 KO-ONE 有线 `373e:006a`、`ffff:0000` Feature report 0/64-byte 接口；固件原始回复为 `01 07 01 0e 00 6a`。原始文件后续包含当时的写入和恢复，本轮诊断只消费它们的只读前缀，没有尝试任何设置写入，更没有访问物理设备。replay 的 `hardwareVerified` 保持 false。

**实际结果：三个 connect 均在第 12 帧停止，不能完成当前读取状态回归。** 当前生产会话严格消费了前 12 帧，即 firmware、profile、DPI table、active stage、polling rate、battery 六组请求/响应。随后第七次 GET 要求 sensor-model（`lib/protocols/koone-session.ts:333`），严格 replay 均返回 `CaptureReplayError / REQUEST_MISMATCH`，cursor 保持 12，settings write 尝试数为 0。因为 connect 未完成，不能声称已验证返回的 DeviceRuntimeState 或后续 read。

精确阻断位置如下，字节不含单独传入的 report ID 0；两者均为 64-byte payload：

```text
当前生产第七次请求：00 00 02 01 01 8f，然后 58 个 00
历史捕获第 12 帧：00 00 02 02 00 88 01，然后 57 个 00
```

前者是 unprofiled sensor-model GET，后者是 profile-1 debounce GET。检查 `research/artifacts/koone-*.json` 中全部含原始 frames 的记录，没有找到 page 1 / command 0x8f 的请求及回应；纯只读 `koone-wired-read-20260908.json` 也仅有前六组请求/响应，SHA-256 为 `a92d83e9220d54854c503cf3b57acd7b0a905a4316e948efa60cd446f553f9b2`，不足以回答当前第七次 GET。

`koone-wired-integration-readback-20260913.json` 和 receiver 对应文件虽然记录 `kooneSensorModel:2`，但其 `evidenceKind` 为 `user-readback-unreviewed`，只有 descriptor/state，没有原始请求与响应字节，不能据此构造 sensor-model 回复。现有 `tests/hid-koone.test.mjs:174` 明确使用 **Synthetic sensor fallback**，随后还合成 optional-setting 的 A2 回复；该测试有软件回归价值，但不能作为本次要求的真实轨迹集成证据。

完成条件仍未满足。至少需要采集当前生产只读 connect 的完整原始顺序，包含真实 sensor-model 请求与回应、随后实际发生的 optional-setting / macro / all-profile button-reference GET，以及最终一致性检查；也可先找到可信既有原始记录。仅补一份 sensor 回复还不能证明后续新请求都有证据。无需发送 SET 即可补齐这一读取轨迹；本轮没有该设备，因此保留精确缺口，不把历史录制重排、拼接或补默认回复伪装成一次完整真实采集。第 4 项的生产会话覆盖缺口及第 7 项的真实浏览器/接口边界均仍待验证。

## 后续限定 lint 修复与验证

依据 `.mouselab-local/full-validation-20261011/logs/lint-scoped.log` 修复 8 个文件中的 11 个 error，没有关闭或放宽任何 ESLint 规则，没有机械清理无关 warning。

- `teevolution-controlhub-session.ts` 的超时句柄改为初始化时声明 const；计时、终止和错误处理顺序未改变。
- Aerox React fixture 把观察记录同步及桥接回调注册从 render 移至 effect，并清理桥接回调；成功次数使用 React state。测试专用的设备故障注入保留为明确的外部可变设备方法。
- Corsair fixture 将模拟第三方配置变化封装为工厂返回的方法，避免直接修改 useState 持有的资源对象；observe 使用稳定 useCallback 并补齐 effect 依赖。
- Nape fixture 的 React setter 在 effect 中注册、清理，外部状态发布通过专门函数完成；保留主代理新增的完整 fakeHidApi 和禁止真实选择设备的边界。
- 两个 SteelSeries fixture server、Elecom 和 Pwnage 测试仅将局部 `module` 变量改为明确名称，不改变断言或转换行为。

修改的 8 个文件 scoped ESLint 为 **0 errors / 0 warnings**。对修改的 TypeScript/session/React fixture 入口使用实际依赖进行 noEmit 类型检查，**0 diagnostics**；没有宣称该检查覆盖整个项目。`git diff --check` 通过。

现有定向检查命令为：

```sh
node --test --test-concurrency=2 tests/hid-teevolution-controlhub.test.mjs tests/hid-elecom-r01-eg-sync.test.mjs tests/hid-pwnage-family.test.mjs tests/hid-corsair-dpi-settings.test.mjs tests/hid-steelseries-aerox.test.mjs tests/hid-nape-dom.test.mjs
```

结果 **157 通过、0 失败、0 跳过**，其中 Nape 使用隔离 jsdom 实际执行 React 控件；没有启动浏览器、访问物理 HID 或运行全仓构建。全仓 lint 和统一 verify 的最终结果由主代理的完整验证记录给出。

## 最终限定 diff 独立复查（2026-10-11）

本节只读审查本轮工作区差异及其直接依赖，没有修改生产代码，没有另跑全仓测试或构建。使用 TypeScript 配置解析（不进行编译）、文件 hash/跟踪状态和定向源码读取核验；主代理的完整验证仍是单独的运行记录。

### P1／已确认尚未封闭：本机全量验证不能推导干净检出与 Ubuntu CI 可重复

本轮新增的两份持久捕获确实与原件逐字节相同，其字节数与 `offline-capture-fixtures-20261011.json` 的 SHA-256 均匹配；测试也改为读取持久路径。但第 1 项工程缺口尚未全部封闭：

- `tests/vendor-virtual-hid-scyrox.test.mjs:58`、`:63`、`:66` 继续经 `independentOracleValidation` 读取 `output/browser/native-batch-20260909/scyrox-independent-initial.json` 和 `scyrox-independent-final.json`。只读核验确认两份文件本机存在、`git ls-files` 不包含它们。持久捕获清单只覆盖另外两份文件。
- `tests/hid-nape-dom.test.mjs:12` 从 `output/.../dom-deps/package.json` 建立 require，`:13` 加载 jsdom。本机 `require.resolve('jsdom')` 实际落在该忽略目录的 `node_modules`，根 `package.json` 没有 jsdom 依赖。即使依赖补齐，`:18` 的 mkdtemp 仍要求忽略的父目录预先存在。
- `tests/hid-nape-ui.test.mjs:14`、`:35` 无条件检查 macOS `/Applications/Google Chrome.app/...`，而 `.github/workflows/ci.yml:18` 是 Ubuntu，`:60` 仍 glob 运行该测试。该平台不兼容是明确源码事实，不是本次已执行的 CI 失败。

以上均为既存问题在本轮修复后残留，未归因为本轮新增生产回归。可执行修复：把 Scyrox 两份原始 JSON 按既有 SHA 保存到跟踪路径，修改 proof 的文件指针而保留原始 bytes/hash；把 jsdom 声明为锁定开发依赖并使用包导入，把 DOM 临时输出创建在 mkdtemp 的独立现有父目录；浏览器测试使用明确可配置的 executable 并在 CI 安装该浏览器，或单独划分明确报告的平台专用测试，不能默默将跳过写为通过。完成条件：隔离检出仅执行锁定安装和声明的构建后，离线与 DOM 检查不需要本机 `output`，Ubuntu 浏览器入口有实际配置与一次运行结果。在此之前报告应明确“本机现有环境通过”，不能说“干净检出/CI 已通过”。

### P2／已确认配置不一致，实际超时待验证：local 与 CI 并发/时限

`scripts/verify.mjs:12` 把应用测试从串行改为并发 4，`:23` 给该步骤 30 分钟；CI `.github/workflows/ci.yml:19` 仍是整个 job 25 分钟，`:60` 未设测试并发。这里没有声称 CI 一定超时，也没有发现本轮并发 4 已造成共享输出冲突；定向读取的 Nape/VPS 临时输出使用独立目录/随机端口。旧串行运行在 5 分钟终止不能证明并发 4 也需超过 25 分钟。

可执行修复：CI 显式使用同样的 `--test-concurrency=4`，按本次完整步骤实际耗时为安装/构建/测试设置统一总预算，或让 CI 调用同一入口并保留数据库环境。完成条件：记录明确运行环境与耗时的完整运行；若 CI 保留独立入口，应明确本机 30 分钟只是局部上限，不等于 CI 的运行保障。

### P2／支持文案证据边界：旧格式不能独自证明当前 TMR 物理单位

本轮 `README.md:22` 已准确收紧 SLX LOD 和旧 CLICK_MODE 格式，但仍直陈旧格式 SLX 提供“按实际 MSP 换算的 0.01–0.40 mm TMR 行程”。`docs/reverse-engineering/finalmouse-current-validation-20261011.md` 的 “TMR actuation: bytes known, current units unresolved” 明确保留当前单位、调用方和固件绑定缺口。`lib/protocols/finalmouse-session.ts:355`–`:358` 只检查原始范围、MSP 正整数和旧模式，并没有确定固件单位；格式通过不构成 mm 校准证据。这不是本轮已经证实的换算错误。

可执行修复：README 明确这里沿用历史单位解释，当前固件的物理单位尚未独立确认，并指向专项报告；不要仅根据新源码标签改编码或移植换算。完成条件：固件/型号绑定的调用链及独立原始 GET/SET 与校准证据确立后，才能宣称当前物理 mm 兼容。

另有小型测试覆盖改进：新 `tests/hid-finalmouse-current-vendor.test.mjs:31`、`:54` 的扩展 CLICK_MODE literal 使用 release 22/33，而专项报告正常枚举为 0/1/2。现有 decoder 在检查 payload 长度时就拒绝，因此本轮 fail-closed 逻辑有效；为直接覆盖合法当前布局，应至少增加或改成 `[1,0,0,2]` 的四字节例子，并保留未知值负例。不能把 22/33 形容成实际正常设备回复。

### 已排除的本轮疑点

- `tsconfig.json:34` 与 `eslint.config.mjs:16`–`:22` 排除的是独立 REA 工作副本、忽略输出和生成目录，没有新增对 `app`、`lib`、`server`、`tests` 的通配排除。实际 TypeScript 配置解析得到 379 个文件、0 配置诊断，不含 `.claude`、`rea`、`output` 或 `.mouselab-local` 文件。新增 `allowImportingTsExtensions` 与现有 noEmit 一致；`vite-env.d.ts` 仅引入 Vite 官方客户端类型，没有 any 或规则豁免。
- `scripts/test-python.mjs:6`–`:22` 只发现根 tests 的 `.test.py`，逐个通过无 shell 的 python3 argv 执行，空发现、启动失败、超时和非零退出均失败。当前两个模块已核对自包含离线边界。新增未来测试仍需独立审查，文件后缀本身不保证无硬件访问。
- SLX LOD 的发布 (`finalmouse-session.ts:339`) 与直接 setter (`:388`) 均要求 ULX，未发现另一个 group setter 绕过路径；保留 legacy GET 作为 raw snapshot 不授予写权限。本轮没有添加未经验证的 0x19 写入。
- 五个新增目录族仍全部 `hardwareVerified:false`；HTM 为 read-only，AULA 未宣传 DPI，Aerox 3 公开固件边界。新增 parity 检查对精确 endpoint/descriptor 与目录关系有价值，但不等于连到真实硬件。metadata 引入 HTM session 的依赖只见 runtime 的 type-only import，未发现由此形成运行时初始化循环。

本轮没有物理设备证据，任何合成测试、持久官方客户端模拟捕获或 REA 静态分析都不能替代硬件验证。

## 后续实修：离线输入与浏览器测试的干净镜像复验

在主代理后续明确授权后，本节修复上述尚未封闭的测试输入依赖；前一节描述的是修复前的审查快照。

- 新增保存 Scyrox independent initial/final 两份原始捕获，保留聚合证据原文、原 SHA 和来源路径，测试通过 `tests/helpers/offline-capture-fixtures.mjs` 将历史路径映射到持久副本。
- 扫描全部 `tests`/`server` 的 `.test.mjs` 中 readFile/createRequire、忽略目录及绝对路径引用，进一步补齐 Arbiter SOURCE/UI evidence、固定 SOURCES manifest、三个原始来源文件，以及 Sharkoon 两个软件 profile。Arbiter 原有 manifest SHA、源码尺寸/hash、原始 byte/UTF16 span 检查和 Sharkoon 原有 hash 断言全部保留。厂商 JavaScript 用 `.js.txt` 后缀惰性保存，仅作为读取数据，未被执行、移植或纳入项目代码扫描。其他直接 output 命中主要是现有测试生成物或环境变量开启的日志，不能把这次静态扫描说成所有间接数据依赖的形式化证明。
- `research/artifacts/offline-capture-fixtures-20261011.json` 现在记录 12 份输入（本次新补 10 份、2,613,731 字节）。逐份重新计算 size/SHA，并与本机原始输入逐字节比较，12/12 均一致。这里保存的是少量固定回归必需的源码、证据和软件数据；不代表全部安装器、下载物或原始研究工作目录都随仓库保存。
- 根 `package.json`/lockfile 固定开发依赖 `jsdom:26.1.0`；Nape DOM 测试使用标准包 import，两个 Nape 测试都先 mkdir 输出父目录。
- Nape UI 测试优先使用显式 `CHROME_PATH`，否则定位平台常见 Chrome/Chromium 与 PATH 可执行文件；缺失清楚失败，原有 UI/网络/回读断言未删减。CI 在运行应用测试前实际探测 Chrome 可执行路径、检查可执行性并写入 `CHROME_PATH`，未猜测 Ubuntu 固定绝对路径。CI 时限/并发与 README 要求的后续调整由主代理负责，不能将本机结果写为已经执行过 Ubuntu CI。

当前工作区首次定向运行这五个测试文件，**64 通过、0 失败、0 跳过**：Scyrox vendor、Nape DOM、Nape UI、Arbiter source、Sharkoon software profile。修改文件 scoped ESLint 为 **0 errors**，Nape UI 有一个既存 `no-unused-expressions` warning；未为此关闭规则。差异空白检查通过。

进一步从 `git ls-files -co --exclude-standard` 取得本轮非忽略文件，排除独立 REA 工作副本和嵌套工作树，建立独立临时源镜像；未复制或链接原仓库 node_modules、output、.mouselab-local、dist 或其他忽略输入。镜像建立时 `outputExists:false`、`localArtifactsExist:false`，共复制 1,556 个文件。随后在镜像内执行 `npm ci --ignore-scripts --no-audit --no-fund`，从锁文件独立安装 730 个包，未复用忽略目录内的 jsdom。

镜像位置：`/var/folders/k5/qxl2lpvd6bj57hcr1dytdb780000gn/T/driverless-clean-validation-20261011-d3r7dG`。运行以下七个现有文件（显式 `CHROME_PATH` 指向本机已有 Chrome，不使用已有浏览器 profile）：

```sh
node --test --test-concurrency=2 \
  tests/vendor-virtual-hid-scyrox.test.mjs \
  tests/hid-nape-dom.test.mjs tests/hid-nape-ui.test.mjs \
  tests/hid-arbiterstudio-r01-source.test.mjs \
  tests/hid-sharkoon-sgm25w-profile.test.mjs \
  tests/vendor-virtual-hid.test.mjs tests/virtual-hid-scyrox.test.mjs
```

结果 **92 通过、0 失败、0 跳过**，25.2 秒，原有实际 UI 测试包含 8 项断言、DOM 测试包含 9 项断言。日志保存到 `.mouselab-local/full-validation-20261011/logs/clean-input-targeted.log`。镜像验证的是这七个测试的可重建输入及其现有行为，没有声称完整干净检出 build/verify 或 Ubuntu CI 已完成。

独立负例在同一镜像设置 `CHROME_PATH=/__driverless_missing_chrome__` 运行现有 Nape UI 测试，得到明确的 `Chrome executable unavailable`，**1 失败、0 跳过**，符合缺失环境应失败的要求；日志为 `missing-chrome-negative.log`。本次没有新增 E2E 用例或物理设备操作；官方客户端模拟捕获仍是 `hardwareVerified:false`，软件 profile 与静态来源仍不构成硬件支持。

## 全量发现后的 Nape DOM 时序修复

主代理完整运行发现 Nape DOM 的 lost-readback 分支偶发失败：fixture 的 `errors` 数组先同步增加，React 尚未提交移除按钮控件的 render，测试只等待 `errors.length===1` 就执行“按钮不存在”断言。日志为 `verify-final.log` 的 `not ok 3946`；这不是实际设置状态被证明错误，也不能用一次定向通过掩盖。

修复仅触及 `tests/hid-nape-dom.test.mjs`：选择字段后等待实际 Save 启用，删除所有 `delay(0)` 提交假设；失败后等待可见 alert 文本，丢失回读时同时等待按钮控件移除，再保留原有按钮不存在、单次 mutation、未 confirmed、原始内存值和 explicit refresh 无额外 SET 的全部断言。轮询有原有 120×25 ms 上限，状态未达到仍失败。

并发 4 定向运行 Nape DOM/UI/bindings/session 四个现有文件，**43 通过、0 失败、0 跳过**（5.2 秒）；日志为 `nape-commit-race-targeted.log`。更新独立干净源镜像中的 DOM 测试后连续执行三次，**3/3 退出 0**，日志为 `nape-commit-race-repeat-{1,2,3}.log`。该文件 scoped ESLint **0 errors / 0 warnings**，差异空白检查通过。本次没有修改生产组件或削弱断言。

## KO-ONE 只读采集入口审查（未操作硬件）

父任务随后报告 OS 日志识别到 `CRDRAKO KO-ONE 8K RECEIVER`。因此此前“没有该设备”不能作为已经建立的硬件不存在结论；本代理并未枚举、打开或查询设备，之前无硬件 I/O 的事实仍成立。设备标签也不能代替 VID/PID、接口与实际回应的验证。

现有 `scripts/research/koone-live-check.py:16` 默认 receiver `373e:006b`。不带任何 `--verify-*` 时仅发 firmware/profile/DPI table/stage/rate/battery 六个逻辑 GET；尾部 finally (`:370`) 仅保存 trace 和 close，不会自动恢复设置。`read` 只是通用 command 的别名 (`:81`)，没有强制只读 allowlist；因此这是一条经源码审查的只读默认路径，不是结构上无法发送 SET 的专用入口。

所有 `--verify-*` 均禁止用于当前只读授权。尤其 `--verify-writes` 在 receiver 上仍可到达 DPI/回报率 SET 与 finally 恢复 SET；其他 verify 参数也包含主动设置修改。“可恢复”不等于有修改授权。`--performance-read`、`--extended-read`、`--read-button` 虽只做逻辑 GET，却硬性限定 wired (`:38`)，不适用于目前报告连接的 receiver。

现有参数没有 sensor-model 分支，脚本全文没有 `0x8f`。因此如下最小现有命令只能获取六项基线，不能补 sensor-model 缺口：

```sh
<项目已有且确认具备 hid.device API 的 Python> scripts/research/koone-live-check.py \
  --connection receiver --output <全新不覆盖历史记录的 JSON 路径>
```

没有执行这条命令。只用 `importlib.util.find_spec`、未 import hid 的检查显示系统 Python 3.14 无 `hid` 模块。找到的项目 `.mouselab-local/gw056-lifecycle-20260909/tools` 虚拟环境也未发现 hid/hidapi 安装文件；未穷举工作区外环境，未新装任何全局依赖。需要具备此脚本所用 `hid.enumerate`、`hid.device`、send/get_feature_report API 的已有环境。当前脚本在导入失败时会先于参数解析和任何硬件 I/O 停止。

为补目标，建议主代理实现单独严格只读入口或新增显式 `--sensor-model-read`，并在 open 前拒绝所有 verify 参数；在传输层验证精确只读 allowlist，而不是仅凭函数名或 `cmd>=0x80`。保持 exact VID/PID、唯一 `ffff:0000` 配置接口、target2、64-byte payload/report0；先保存真实 firmware/profile 与原始基线，然后原样发送以下 sensor GET：

```text
64-byte logical request: 00 00 02 01 01 8f + 58×00
hidapi envelope:         report ID 00 + above 64 bytes
```

依据是 `compx-codec.ts:12`、`:33` 和当前 `koone-session.ts:335`：page1/cmd8f/declared length1、无 profile 参数。响应保留完整原始 64/65-byte envelope 与所有 pending 记录，核对 A1/A0 状态、target/page/cmd 与长度；最终 sensor payload 必须恰好一字节。未知值保留 raw，不冒充具体 PixArt SKU、不补默认值、不重排或拼接旧捕获。错误只保存 trace/close；不做 SET、恢复、固件、配对、profile switch、reset 或强占输入设备。应使用全新输出文件，设置有界采集时间，不改变系统权限或卸载设备驱动。

HID transport 的 `send_feature_report` 会承载这个逻辑 GET 请求；它不是设备配置 SET，不能根据 API 名称把实际命令性质混为一谈。若限制要求连 USB HID SET_REPORT 传输也完全禁止，则当前 CompX 查询机制无法发送这条请求；本次“禁止 SET”按禁止设备设置命令解释。

仅补 sensor 的真实请求/回应能够填补精确单项缺口，不能独自建立完整当前 production connect/read 回归；后续 optional setting、宏与所有 profile 引用读取仍需真实完整轨迹。是否存在 receiver 是新事实，任何历史 fixture 或本次离线测试都不能自动升级为本次硬件通过。
