# OpenMouse Bridge 的通信原理与当前边界

本页分为历史观察和当前源码入口。2026-09-08 的观察固定在 Bridge `127f88f93dba234a20c32a6c95e5a69e847137b9`、网页 `812d0e133998d9cad87afab45bd2842e248d4cac`；当前核对见[当前 OpenMouse 资料入口](openmouse-current.md)。未安装或运行 Bridge，未连接设备。

## 当前入口（2026-09-22）

当前核对的 Bridge 为 `3b8d3526051ca2a10f812f959e58daf32aae0a1a`，网页为 `c0ed20539ee0eabec545a8935d8504d0499c3e96`。当前 Bridge 的 `GET /v1/hid` 是 WebSocket 原生 HID 通道，支持枚举、打开/关闭及 input/output/feature report；网页以 `BridgeHidDevice` 包装并优先尝试 Bridge，找不到时回退 WebHID。Desktop `ce5b50db69dd89402fdd236f23ee598a33ec7674` 另走 Tauri → Rust hidapi。该路径仍受回环、Origin allowlist、系统权限和平台发布范围约束，不构成型号或实机支持承诺。

当前通信路径：

```text
OpenMouse 网页 → BridgeHidDevice → WebSocket /v1/hid → 原生 HID → 设备
        └─ Bridge 不可用时 → 浏览器 WebHID → 设备
Desktop → Tauri invoke → Rust hidapi → 设备
```

固定来源：[Bridge 路由](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/3b8d3526051ca2a10f812f959e58daf32aae0a1a/src/api.rs#L30)、[HID 命令](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/3b8d3526051ca2a10f812f959e58daf32aae0a1a/src/hid.rs#L33)、[网页选择通道](https://github.com/OpenMouse-Project/openmouse/blob/c0ed20539ee0eabec545a8935d8504d0499c3e96/src/control.tsx#L62)、[Desktop 连接](https://github.com/OpenMouse-Project/Desktop/blob/ce5b50db69dd89402fdd236f23ee598a33ec7674/src/native-hid/scan.ts#L96)。这些是源码版本，不代表官网部署版本。

## 历史观察（2026-09-08）

Bridge 是电脑上的用户态伴随程序。网页通过本机 HTTP API 提交配置，程序通过系统原生 HID 接口与鼠标通信：

```text
OpenMouse 网页
    ↓ HTTP：状态、握手、保存配置
127.0.0.1:17846 上的 Rust Bridge
    ↓ 原生 HID：按已保存配置执行 DPI/回报率设置
鼠标或 USB 接收器
```

历史版本使用 Axum HTTP，并非 WebSocket；监听地址仅为回环地址，网页来源有 allowlist。这段描述只适用于上面的 9 月 8 日快照。[历史 README](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/README.md)

原生设备层有两种实现：Pulsar 使用 Rust HID 驱动；其他部分品牌由 Bridge 启动 Node helper，使用 `node-hid` 包装出已有 TypeScript 驱动期望的 `HIDDevice` 接口，再调用 `@openmouse/protocol`。协议字节仍由对应品牌的驱动编码，Bridge 不会自动推导未知设备的命令。[原生层说明](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/127f88f93dba234a20c32a6c95e5a69e847137b9/native-hid/README.md)

WebHID 会根据设备或报告集合的用途限制网页访问，例如键盘、鼠标输入等受保护用途。原生程序可以走浏览器外的系统接口，因此有机会处理 WebHID 无法访问的配置通道；最终仍受操作系统权限和设备接口约束。[WebHID 规范](https://wicg.github.io/webhid/#security-and-privacy)

但 **Needs Bridge 是上游目录标签，不是每个型号已经通过原生实测的保证**。历史 HTTP 路由的边界不能套到当前 WebSocket 通道；当前通道虽是通用 HID 代理，仍不能仅凭标签推断某个型号已覆盖。

Driverless 当前实现仍以直接 WebHID 为主。本轮查清了 Rival 3 与 Nape Pro 的厂商配置通道，可以继续使用网页直连。协议尚未查清、缺少型号确认、缺少可靠回读，与浏览器禁止访问接口是不同问题；只有最后一种问题，才由增加本地 Bridge 的通信入口直接解决。
