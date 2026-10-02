# OpenMouse Bridge 的通信原理与当前边界

2026-09-08 只读核对 OpenMouse Bridge 提交 `127f88f93dba234a20c32a6c95e5a69e847137b9` 和网页 control-panel 提交 `812d0e133998d9cad87afab45bd2842e248d4cac`。未安装或运行 Bridge，未连接设备。

## 2026-09-08 历史快照

以下结论只对应上面的两个固定提交；2026-10-02 网页客户端的新增通道见后文。

Bridge 是电脑上的用户态伴随程序。网页通过本机 HTTP API 提交配置，程序通过系统原生 HID 接口与鼠标通信：

```text
OpenMouse 网页
    ↓ HTTP：状态、握手、保存配置
127.0.0.1:17846 上的 Rust Bridge
    ↓ 原生 HID：按已保存配置执行 DPI/回报率设置
鼠标或 USB 接收器
```

该 Bridge 固定提交使用 Axum HTTP，并非 WebSocket。监听地址仅为回环地址，网页来源有 allowlist；它运行在登录用户会话中，不是需要提权安装的 Windows Service。[README](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/README.md)、[HTTP 路由](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/src/api.rs)

原生设备层有两种实现：Pulsar 使用 Rust HID 驱动；其他部分品牌由 Bridge 启动 Node helper，使用 `node-hid` 包装出已有 TypeScript 驱动期望的 `HIDDevice` 接口，再调用 `@openmouse/protocol`。协议字节仍由对应品牌的驱动编码，Bridge 不会自动推导未知设备的命令。[原生层说明](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/native-hid/README.md)

WebHID 会根据设备或报告集合的用途限制网页访问，例如键盘、鼠标输入等受保护用途。原生程序可以走浏览器外的系统接口，因此有机会处理 WebHID 无法访问的配置通道；最终仍受操作系统权限和设备接口约束。[WebHID 规范](https://wicg.github.io/webhid/#security-and-privacy)

但 **Needs Bridge 是上游目录标签，不是每个型号已经通过原生实测的保证**。本次核对的 Bridge HTTP 路由与[网页客户端](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/bridge.ts)主要提供状态、握手、应用检测、保存配置及电量同步；没有通用原生设备枚举或任意 HID 报文代理 API。该快照的原生路径主要用于后台应用已保存的 DPI/回报率配置。需要其他 USB 控制传输的设备，不能仅凭这个标签推断该快照的 Bridge 已经覆盖。

当时 Driverless 仍以直接 WebHID 为主，该轮查清了 Rival 3 与 Nape Pro 的厂商配置通道，可以继续使用网页直连。协议尚未查清、缺少型号确认、缺少可靠回读，与浏览器禁止访问接口是不同问题；只有最后一种问题，才由增加本地 Bridge 的通信入口直接解决。

## 2026-10-02 补记：网页已有 WebSocket HID shim

静态复核固定在应用 `cdba319d4acf8edf337da88101e1e25b1caaf0f4`（2026-09-30）和协议 `beef2df996836dbc6a488b8c2e38a67603ec6102`（v0.22.0 tag）。**上文“没有通用枚举或 HID 报文代理 API”不能代表此时的网页客户端。** 当前 `bridge-hid.ts` 使用本机端点 `ws://127.0.0.1:17846/v1/hid`，把原生通道包装成驱动可用的 HID 接口。这里核对的是客户端契约，未安装、启动或验证当前原生 Bridge 服务端。[端点](https://github.com/OpenMouse-Project/openmouse/blob/cdba319d4acf8edf337da88101e1e25b1caaf0f4/src/bridge-hid.ts#L25)

客户端声明的命令如下；请求带递增 `id`，除枚举外按设备 `key` 定位，数据以字节数组传递。编解码仍由具体协议驱动负责。[命令定义](https://github.com/OpenMouse-Project/openmouse/blob/cdba319d4acf8edf337da88101e1e25b1caaf0f4/src/bridge-hid.ts#L84)、[请求封装](https://github.com/OpenMouse-Project/openmouse/blob/cdba319d4acf8edf337da88101e1e25b1caaf0f4/src/bridge-hid.ts#L270)

| 命令 | 客户端用途 |
| --- | --- |
| `list`、`open`、`close` | 按 vendorIds 枚举、打开和关闭指定设备 |
| `listen`、`unlisten` | 订阅和取消订阅原生输入报告，转为 `inputreport` 事件 |
| `sendReport`、`sendFeatureReport`、`receiveFeatureReport` | Output 写入、Feature 写入和读取 |
| `receiveInputReport` | 主动读取 Input Report，补充 WebHID 没有的 `GET_REPORT(Input)` 能力 |

控制应用的启动分支调用 `installBridgeHid({ force: true })`，优先连接 Bridge；成功后替换 `navigator.hid`，未连接到 Bridge 时保留浏览器自身的 WebHID。这个上游结构不表示 Driverless 已采用原生 transport，也不为未知设备生成协议或写入权限。[启动分支](https://github.com/OpenMouse-Project/openmouse/blob/cdba319d4acf8edf337da88101e1e25b1caaf0f4/src/control.tsx#L62)、[shim 安装](https://github.com/OpenMouse-Project/openmouse/blob/cdba319d4acf8edf337da88101e1e25b1caaf0f4/src/bridge-hid.ts#L612)

Rapoo **VT9 Pro 一代**是 Input 主动读取的具体例子：上游记录 `24ae:1205` 接收器与 `24ae:4405` 有线，配置通道为 `ff00:000e`、报告 `ba`、31 字节 payload；响应须用 `GET_REPORT(Input)` 获取，而非 interrupt-IN 推送。Windows 对应 `HidD_GetInputReport`，Linux hidraw 对应 `HIDIOCGINPUT`，shim 对应 `receiveInputReport`。WebHID 的 `inputreport` 监听不能替代这一请求；可读取电池的 Feature `2a` 也不能替代配置回读。[上游 transport 与电池记录](https://github.com/OpenMouse-Project/mouse-protocol/blob/beef2df996836dbc6a488b8c2e38a67603ec6102/docs/rapoo-vt9-pro-testing.md#L18)

该记录还要求配置响应先出现 busy 再接受 fresh OK；单个 OK 可能是旧缓存。它警告读取 Feature `2b` 会断开设备；写证据只到同值写后回读，没有修改值后的断电保持验证。以上均是上游针对一只设备的记录，不是 Driverless 实测或开放写入的依据。[时序与禁止查询](https://github.com/OpenMouse-Project/mouse-protocol/blob/beef2df996836dbc6a488b8c2e38a67603ec6102/docs/rapoo-vt9-pro-testing.md#L93)、[未建立的写入结果](https://github.com/OpenMouse-Project/mouse-protocol/blob/beef2df996836dbc6a488b8c2e38a67603ec6102/docs/rapoo-vt9-pro-testing.md#L121)

本地 [Rapoo VT_nrf54L 适配](rapoo-vt-20260909.md)是另一代：仅 `4610/4611/4612` 有线声明，Output `6` / Feature `8`。品牌、部分 EEPROM 地址相似不能合并这两代身份或回读方法。本补记仅更新研究事实；没有改动候选、transport、准入、写门禁或本地验证等级，也没有复制上游实现。
