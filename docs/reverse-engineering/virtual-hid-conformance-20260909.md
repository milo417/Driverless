# 虚拟 HID 的一致性与真机依据

本次把虚拟设备从单个测试文件里的假设备，升级为可以同时用于官方网页和 Driverless 的独立协议状态机，并增加真实通信轨迹的严格回放。**虚拟测试通过表示通过了明确的模型和轨迹；不等于所有同名鼠标、固件和连接方式都已通过真机验证。**

## 已实现的两种设备

| 设备 | 依据与用途 | 不能据此推断 |
| --- | --- | --- |
| Scyrox 独立状态机 | 官方源码的命令格式、实际官方界面发出的 SET，以及明确标记的模拟初始状态；支持修改后重新读取 | 模拟 GET 来自真机、实际固件已执行、断电后保存、真实延迟或无线行为 |
| 通用录制回放器 | 完整匹配选定抓包的调用顺序、report ID 和每个字节，返回原始捕获回复 | 未录制命令的响应、新的参数组合、其他型号或固件版本 |

Scyrox 核心位于 [`scyrox-device.mjs`](../../scripts/research/virtual-hid/scyrox-device.mjs)，没有导入 Driverless 的 encoder、decoder、session 或旧测试 fixture。初始化数据由单独的 [seed](../../research/artifacts/scyrox-virtual-seed-20260909.json) 提供，注明其为模拟数据。它只实现已审查的配置命令子集；未知 opcode、未建模地址、错误长度、校验错误和保留字节错误均拒绝，不能用统一的成功回复掩盖缺口。

模型有独立内存、设备身份、配置索引和打开/断开状态；请求数据会复制，输入异步返回，支持非零 DataView 偏移，并清理关闭后的延迟事件。内存、状态和 trace 的读取返回副本。测试可以改变配对身份、配置索引和非目标内存，观察 Driverless 是否拒绝继续修改。

3950 与 3955 的 DPI 存储范围分别建模，禁止跨传感器格式的读写。3955 的扩展区域需要显式 seed；3950 不会凭空提供这块内存。独立复核发现的范围过宽问题已修复，并用源码冻结的有效校验帧验证拒绝路径。

这是 **WebHID API 层**的虚拟设备。它没有注册操作系统 USB 设备，也没有运行 Windows 原生 EXE。原生客户端的完整测试还需要 Windows HID 边界拦截或系统级虚拟 HID，以及经校准的描述符和传输行为。包中出现名为 VirtualHID 的驱动，也不能据名称认定它能够模拟某款鼠标的配置协议。

## 官方客户端差分结果

实际在 Ego Lite 中加载 [Scyrox S-center](https://www.scyrox.net/)，在页面脚本执行前注入独立设备。页面有明确的 `VIRTUAL HID` 标记。现场下载并核对官方主脚本：753,055 字节，SHA-256 `d560f4865814980807d4e2a58d6340474405c66b75626f572077ea370236532f`。

官方界面执行六个动作：DPI 1200、500 Hz、LOD 2 mm、去抖 6 ms、休眠 5 分钟、开启直线修正。休眠涉及两个字段，共发出 **7 个 SET**。让 Driverless 从同一初始状态执行相同动作，结果为：

- 七个 SET 的 report ID、长度和全部数据字节一致。
- 完整配置内存一致；非目标字节保持不变。
- 官方界面能够读取初始配置并完成全部动作；没有客户端错误。
- 初始化读取没有写入设置。设备最后已关闭，独立浏览器空间已清理。

证据：[冻结向量及验证记录](../../research/artifacts/vendor-virtual-hid-scyrox-20260909.json)、[独立模拟器中的官方客户端实际记录](../../output/browser/native-batch-20260909/scyrox-independent-final.json)、[截图](../../output/browser/native-batch-20260909/scyrox-independent-official.png)。官方发出的命令是独立观察；GET 的模拟回复不是物理固件证据。

## 故障测试的判据

测试覆盖只回显但不保存、传输错误、写后断开、配对改变、非目标字段改变、错误校验、短响应、错误 report ID、丢失回复，以及延迟事件和过期配置。写失败后禁止自动重复 SET，排队的后续修改不能继续执行。

必须区分 **写入 ACK** 和 **独立 GET**：ACK 本身丢失或损坏，但新的完整读回证明目标值及其他字段正确，可以判成功；ACK 正常而实际数据未保存，或新 GET 损坏/丢失，必须判失败。现有 Scyrox 会话执行的正是这条规则，没有为了让测试变绿而降低判断条件。

## 真实轨迹校准

已存在的 KO-ONE 有线真机记录为 `373E:006A`、固件 `1.7.1.14`、marker `006A`、配置 1。三份记录共 **472 帧**：

| 记录 | 帧数 | 原始文件 SHA-256 |
| --- | ---: | --- |
| DPI / LOD 修改与恢复 | 184 | `18f847e19cf68a76d196485c9a7c1c8906cec999241b5e7befaf7246d72b0b20` |
| Motion Sync 修改与恢复 | 124 | `cf78b174905d6f4364a9a1d056f003e73fd0b0cb965de97323d6176cf80aaf4f` |
| 侧键修改与恢复 | 164 | `1fb8132c6810f64b64e217ca83c06d7e239193d46a0253f6c316d1423481a49f` |

回放器读取现有的 `driverless-hid-capture` 格式，并用独立 evidence manifest 绑定源文件哈希、capture ID、型号、固件和操作范围。它不会因为导入 JSON 自称“真机”就自动授予硬件验证状态。完全消费一条轨迹才算该轨迹通过；改一个请求字节、调用错方法、顺序不符或存在未消费帧都不能通过。

实现入口为 [`createCaptureReplay`](../../scripts/research/virtual-hid/capture-replay.mjs)。`device` 提供虚拟 HID 方法，`replay.dispatchNextInputReport()` 显式推进录制的输入事件，结束时调用 `replay.assertComplete()`。它保留原时间戳但不重现真实时间；输入监听器须同步执行。监听器异常（包括抛出 `undefined` 等非 Error 值）会永久使当前回放失败，不能清除错误后继续算通过。

这些录制来自之前的 Driverless 真机操作，不是本轮重新连接设备，也不是官方客户端的物理抓包。录制和回放均不需要上传服务器。采集新的官方网页记录可使用现有 [配置通信录制工具](protocol-capture.md)，原生驱动则需要相应的原生采集方式。

## 复用

```sh
npm run virtual:build
npm run test:virtual-hid
node scripts/research/build-virtual-hid-hook.mjs --check
```

本轮最终验证：虚拟设备及官方向量测试 **75/75**；Incott codec 和既有 Scyrox 会话回归 **28/28**。新增代码的 ESLint、全项目 TypeScript 检查、生成脚本一致性和 diff 空白检查均通过。官方浏览器记录绑定了实际注入的状态机、生成脚本及初始/最终记录的 SHA-256，代码变化后不能继续沿用旧记录宣称通过。

生成的 [`public/research/scyrox-virtual-hid.js`](../../public/research/scyrox-virtual-hid.js) 是无网络依赖的浏览器注入脚本。它替换当前测试页面的 WebHID 表面，只返回虚拟设备，适合在隔离的测试页面中预加载。状态、trace 和故障入口在 `DriverlessVirtualHid` 上；重新加载会创建 seed 对应的新设备，**不会模拟断电持久化**。

要让虚拟通过成为某个具体设备的可靠回归门槛，需要先用那个型号、固件和连接方式的实际 descriptor、读取、修改、恢复及重新连接记录校准，再将已确认范围冻结。新硬件修订、固件、睡眠/无线重连和未捕获功能仍需补充真机依据。当前新增的模拟测试不会扩大运行时适配数量，也不会将 Scyrox 标为真机验证。
