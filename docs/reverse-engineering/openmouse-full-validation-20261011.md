# OpenMouse 分层验证（2026-10-11）

固定输入：应用 `bfc5d81be482a46d34616641336720f88ce3cdad`；协议库 `a2e4aa5fc21a844601fba1fe3611f1dc368f2a94`。本轮在 `.mouselab-local/rea-refresh-20261011/openmouse/` 的已下载源快照内安装依赖、编译、测试和回放。没有打开 HID、运行厂商下载物、修改上游或 Driverless 生产文件。机器可读结果、逐文件 SHA-256、REA evidence ID 见 [openmouse-validation-20261011.json](../../research/artifacts/openmouse-validation-20261011.json)。

## 实际结果与覆盖范围

| 检查 | 实际结果 | 限制 |
|---|---|---|
| 两项目 `npm ci --ignore-scripts --no-audit --no-fund` | 成功；协议库 306 包，应用 20 包 | 先查 package scripts/lockfile；安装阶段不执行 prepare/esbuild/fsevents 安装脚本 |
| 协议库 `npm run build` | 通过 | TypeScript 类型与编译检查 |
| 协议库构建完成后 `npm test` | 2330/2330 通过 | 上游计时 shim 将多数 fake worker 延迟压到 1 ms；不证明真实固件延迟 |
| 重点协议/注册表测试 | 605/605 通过 | Incott codec/client、MCHOSE 所有 codec/client、Logitech profile/HID++、ATK client 和 registry |
| 应用 `npm run check` | 构建 + 374/374 测试通过 | lucide 的 use-client 指令被忽略、主 JS 1.72 MB 触发 Vite chunk 警告；均未阻止构建 |
| 协议库 `npm pack --dry-run` | 通过，748 文件 | 源 package 版本仍为 0.1.0，不能凭此判断 release tag |
| Incott 短回复模拟回放 | 成功复现残缺回复被解析成 1000 Hz | 纯 fake transport，不声称真实固定长度 HID 回复能够触发 |
| ATK 应用依赖与 HEAD 的表项比较 | HEAD 的 `ATK_PRODUCTS["2,83"]` 存在；安装的 0.31.0 显式 override 不存在 | 0.31.0 已有 A9 Plus NK catalog 项；新增的是专用身份覆盖和驱动分支 |

第一次协议测试与构建被错误地同时启动，构建的 clean 删除 dist，导致 53 个 `ERR_MODULE_NOT_FOUND` 失败。这是本轮检查的执行顺序错误，不记作上游缺陷。原始失败保留在 `validation-logs/protocol-test.log`；按依赖顺序重跑的完整通过日志是 `protocol-test-after-build.log`。重点命令和所有退出码见 JSON 的 `checks`。

REA 用 `analyze_javascript_application(input_path=明确小目录, format=directory, detail=summary)` 分别解析 Incott 2 文件、MCHOSE 4 文件、Logitech 1 文件、ATK 1 文件和 Bridge 2 文件；复制清单逐项证明与原始 TS 字节相同。10/10 parsed、0 parse failures，五组 application coverage 均 complete。五组 semantic coverage 都是 unknown，仍有 conservative static unknowns。因此这次 REA 结果证明选定字节成功解析并保留静态关系候选，不证明完整运行时行为。未切换 active target、未关闭 binary、未导出整个 REA session；选定输入不含 node_modules。

## 五个主要发现

### 1. Incott 的短 FeatureTransport 回复会被补零成可用设置（P2）

[hid.ts:217](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/incott/hid.ts#L217) 先分配 64 字节，再仅复制 `min(view.byteLength,64)`；实际输入长度随后丢失。[incottFrameMatches:1145](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/incott/index.ts#L1145) 在补零后的数组上检查 ID/command。纯模拟 transport 在 flush 后返回只有 `09 81` 的 DataView，队列接受它；[incottDecodePollingRate:1245](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/incott/index.ts#L1245) 把并未收到的 rate 字节 0 解释成 1000 Hz。

复现脚本和输出位于快照 `validation-logs/incott-short-frame-replay.mjs/.log`，实际断言 `receivedBytes=2 → paddedBytes=64 → decodedRateHz=1000`。这属于畸形 transport 边界缺口；尚无真实设备触发证据。Driverless 的 [incott-codec.ts](../../lib/protocols/incott-codec.ts) `incottFeatureReply` 已严格接收 8 字节 body 或 9 字节 ID 前缀帧，应该保留。移植时必须先统一 report ID 是否包含在 DataView 内的约定，再检查长度，不能照搬上游补零。

Incott 其他可复用事实较扎实：命令串行化、发送前 flush、按实际命令决定是否检查 sub/axis echo；无线/有线 PID 和 FF05/report09 双门槛；两个外观相同的有线 collection 还要 identity probe；电量来自 unsolicited input report，宏使用 OUTPUT 传输。通过测试只是模拟覆盖，本轮没有重做这些硬件实验。`captures/incott-8k-wireless/README.md` 尾部仍保留早期“identity未解码/0x89或为电量/无per-axis read”的旧文字，与当前代码和其前部更新相冲突，不能把该 README 每一句都作为现行支持事实。

### 2. MCHOSE 至少有三套鼠标协议和独立 dock；V3 写入仍未实机验证（P2）

| 家族 | 传输/识别事实 | 可继承范围 |
|---|---|---|
| A5 Pro Max Gen1 | VID 2023，usage FFFF，64 字节 feature；F019 有线/F013 1K receiver/F015 4K receiver | 前两者被上游标硬件验证，F015 `verified:false`；公布 rate 列表最多 1000 Hz，不能因“4K receiver”名字补出 4000 Hz |
| A7 V2/M HUB | FF01/1，feature 11/12，body 取反；新版 matcher 排除已知 V3 PID | 可复用 V2 codec 和已确认字段；同 usage page 不能代表同协议 |
| V3 | FF01/1；report4D OUTPUT，63 字节 body；INPUT reply，LE command，checksum | 上游记录 receiver 读确认；所有写仍需设备验证 |
| MagDock | VID 相同但另一协议，独立 driver | 不能按品牌/usage 合并鼠标会话 |

依据：[A5 identity/rates:1](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/mchose/a5-gen1.ts#L1)、[V2 matcher:95](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/mchose/hid.ts#L95)、[V3 framing:9](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/mchose/v3.ts#L9)。

[V3 client:58](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/mchose/v3-hid.ts#L58) 明确说写入未在硬件执行；400 ms settle 沿用 V2，未对 V3 计时。测试验证 whole-block read-modify-write、未知尾字节保留、失败读阻止写、写后回读和 matcher 隔离，但不能提高硬件置信度。型号识别另有已记录陷阱：A7 V3 Ultra+ 的 `0900` product id 回报 4026（表中对应 A5 V3 Ultra+），所以 [mchoseV3FindProduct:539](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/mchose/v3.ts#L539) 优先 product string。

Driverless 当前 MCHOSE matcher 要求 FF01/1 的 feature11 容量20–64及 feature12容量64，保护强于仅看 usage；但它实现的是 V2 会话。新增 A5/V3 应建立独立 matcher/codec/session，并为实际输出/输入描述符补证。

### 3. Logitech format8 不是型号、链路和全部 flash 操作的总通行证（P2）

[onboard-profiles.ts:62](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/logitech/onboard-profiles.ts#L62) 将 format8 加入 verified/writable；2330 完整测试及重点测试覆盖了真实 full-sector fixture 的 CRC、DPI/LOD 编辑的字节保留、analog-button block、factory sector/directory 等。可移植的是这些字节布局、CRC和 read-modify-write约束。

链路上限仍按产品区分：[FULL_RATE_USB_TRANSPORT_IDS:961](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/logitech/onboard-profiles.ts#L961) 只包含 C0A9。C0A8 与 C0A9 都是 format8；前者 USB 保持1000 Hz，后者可到8000 Hz。可编辑列表还要与当前 link 的 live feature rates 相交，不能仅见 format8 就公开有线8K。

[factoryDirectoryForFormat:853](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/logitech/onboard-profiles.ts#L853) 限 format8 + sector255。[initializeBlankOnboardProfiles:1540](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/logitech/hidpp.ts#L1540) 明确：序列来自已被 G HUB 初始化设备的 reset，还没有跑在 never-linked 鼠标上。代码有 blank-directory、内置 CRC、profileCount、逐 sector回读与 directory-last保护，但“首次初始化从未链接鼠标”依然是未完成硬件结论。原有 formats2/3/4/7 支持与 MCHOSE V2按钮/宏不应重复描述成此次新增。

### 4. ATK Nearlink 新专用分支尚未进入该应用的 0.31.0 依赖（P2）

应用 package/lock/实际安装包均为 protocol0.31.0；协议 HEAD 对应 v0.33.0，但其源 package.json 仍写0.1.0。不能把两个 main 的最新状态拼成一个已经集成的产品。

HEAD [products.ts:66](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/atk/products.ts#L66) 新增 CID/MID `2,83` 的 A9 Plus Nearlink专用 override：PAW3395、1000 Hz。当前应用安装包中的显式 ATK_PRODUCTS 项为空，不过其 catalog 已有“A9 Plus NK”；所以这是精确解码和控制路径的新增，不能误写成“旧版完全不认识该名称”。独立加载两套 compiled products.js 已验证这一差异，输出在 `atk-integration-boundary.log`。

HEAD [hid.test.ts:823](https://github.com/OpenMouse-Project/mouse-protocol/blob/a2e4aa5fc21a844601fba1fe3611f1dc368f2a94/src/drivers/atk/hid.test.ts#L823) 内含上游标为线缆 firmware1.20及1.30的回复，测试确认：373b:1115，CID/MID2,83，1600DPI而不是旧 fallback 的320DPI，125/250/500/1000 Hz，1/2mm LOD，advanced行直线修正、sensor mode checksum/相邻pair保留和写后回读。另有两种 Nearlink receiver string 测试。可将这些用作移植测试向量；本轮未独立连接 Nearlink，也未证明其他固件型号。

### 5. Bridge 提供相同 API 外观，但不是浏览器授权与兼容性的等价实现（P2）

应用 [bridge-hid.ts:25](https://github.com/OpenMouse-Project/openmouse/blob/bfc5d81be482a46d34616641336720f88ce3cdad/src/bridge-hid.ts#L25) 固定连接 `ws://127.0.0.1:17846/v1/hid`，REST 使用同 host 的 HTTP。模拟测试覆盖端到端 socket命令、拒绝请求、合并并发扫描、枚举身份保持/hotplug、断线关闭设备和未完成请求拒绝；这不能证明 native Bridge 的 descriptor parser 和权限策略。

[bridge-hid.ts:444](https://github.com/OpenMouse-Project/openmouse/blob/bfc5d81be482a46d34616641336720f88ce3cdad/src/bridge-hid.ts#L444) 明确说 `getDevices` 自动枚举支持的 vendor，没有 WebHID per-site picker grant，依赖另一个仓库中 Bridge server 的 origin allowlist。本轮只有前端字节，没有审计该 server。因此只能说“客户端假设 origin allowlist”，不能声称这里已经验证过任意网站无法控制 loopback HID。

同文件 [18行](https://github.com/OpenMouse-Project/openmouse/blob/bfc5d81be482a46d34616641336720f88ce3cdad/src/bridge-hid.ts#L18) 自述 Safari 从 HTTPS 页面访问 loopback WebSocket有mixed-content限制，需由 Bridge在loopback托管应用。本轮未浏览器实测，故该结论保持为上游部署约束。另据 [bridge.ts:51](https://github.com/OpenMouse-Project/openmouse/blob/bfc5d81be482a46d34616641336720f88ce3cdad/src/bridge.ts#L51)，游戏配置除 native DPI/polling之外的 snapshot 设置仍需打开的 OpenMouse tab 通过 WebHID执行，不能继承成完整后台配置自动化声称。

## 未验证项与下一步价值

本轮已完成源字节、类型构建、现有单元测试、选定 REA解析、模拟边界复现与 Driverless matcher/codec对照。没有验证真实 HID、浏览器 mixed-content策略、native Bridge origin/descriptor实现、V3硬件写时序、Logitech never-linked初始化和新增ATK固件组合。

优先可复用内容是独立协议识别门槛、带CRC或checksum的reply验证、未知字段保留、link/feature/型号交集、写后回读以及失败时不发布成功状态。现有 Driverless 较严格的 Incott长度/目标快照、MCHOSE容量门槛应继续保留。上游支持表和“verified”字段只作为精确源版本下的研究线索；升级本地支持声明仍需对应 transport/operation 的实际证据。
