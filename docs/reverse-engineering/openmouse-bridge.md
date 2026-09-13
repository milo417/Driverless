# OpenMouse Bridge 的通信原理与当前边界

2026-09-08 只读核对 OpenMouse Bridge 提交 `127f88f93dba234a20c32a6c95e5a69e847137b9` 和网页 control-panel 提交 `812d0e133998d9cad87afab45bd2842e248d4cac`。未安装或运行 Bridge，未连接设备。

Bridge 是电脑上的用户态伴随程序。网页通过本机 HTTP API 提交配置，程序通过系统原生 HID 接口与鼠标通信：

```text
OpenMouse 网页
    ↓ HTTP：状态、握手、保存配置
127.0.0.1:17846 上的 Rust Bridge
    ↓ 原生 HID：按已保存配置执行 DPI/回报率设置
鼠标或 USB 接收器
```

当前实现使用 Axum HTTP，并非 WebSocket。监听地址仅为回环地址，网页来源有 allowlist；它运行在登录用户会话中，不是需要提权安装的 Windows Service。[README](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/README.md)、[HTTP 路由](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/src/api.rs)

原生设备层有两种实现：Pulsar 使用 Rust HID 驱动；其他部分品牌由 Bridge 启动 Node helper，使用 `node-hid` 包装出已有 TypeScript 驱动期望的 `HIDDevice` 接口，再调用 `@openmouse/protocol`。协议字节仍由对应品牌的驱动编码，Bridge 不会自动推导未知设备的命令。[原生层说明](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/native-hid/README.md)

WebHID 会根据设备或报告集合的用途限制网页访问，例如键盘、鼠标输入等受保护用途。原生程序可以走浏览器外的系统接口，因此有机会处理 WebHID 无法访问的配置通道；最终仍受操作系统权限和设备接口约束。[WebHID 规范](https://wicg.github.io/webhid/#security-and-privacy)

但 **Needs Bridge 是上游目录标签，不是每个型号已经通过原生实测的保证**。本次核对的 Bridge HTTP 路由与[网页客户端](https://github.com/OpenMouse-Project/openmouse/blob/812d0e133998d9cad87afab45bd2842e248d4cac/src/bridge.ts)主要提供状态、握手、应用检测、保存配置及电量同步；没有通用原生设备枚举或任意 HID 报文代理 API。现有原生路径主要用于后台应用已保存的 DPI/回报率配置。需要其他 USB 控制传输的设备，不能仅凭这个标签推断当前 Bridge 已经覆盖。

Driverless 当前实现仍以直接 WebHID 为主。本轮查清了 Rival 3 与 Nape Pro 的厂商配置通道，可以继续使用网页直连。协议尚未查清、缺少型号确认、缺少可靠回读，与浏览器禁止访问接口是不同问题；只有最后一种问题，才由增加本地 Bridge 的通信入口直接解决。
