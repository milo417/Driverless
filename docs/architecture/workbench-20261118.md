# 从选择鼠标到写入设置

本次重构基于 `local-work-20261021` 的 `7182115`。本文描述这个工作区。其他分支有各自的驱动和原生桥实现。

1. 首页和 `/app` 的 `components/mouse-home.tsx` 负责选择鼠标。它把选中的设备交给 `CurrentMouseDpi`。用户主动进入「更多鼠标设置」时复用同一个设备会话。资料上报仍在完整工作台的 `DevicePanel` 中。
2. `lib/protocols/driver-resolution.ts` 按注册顺序检查描述符，返回第一个匹配的驱动。工具使用带同步构造器的注册表，浏览器使用生成的轻量清单。两者共享同一个选择算法。浏览器选定设备后再加载会话实现。需要组合多个接口的驱动在注册项里提供 `groupSelection`，仅用于同一次浏览器选择返回的接口。目录复用驱动提供的端点数据。
3. `lib/device-app/session-host.ts` 为每台设备持有会话、操作锁和最近结果。共享接口定义在 `lib/protocols/runtime.ts`，Logitech 的 HID++ 收发、身份校验和回读位于 `lib/protocols/hidpp-session.ts`。
4. `components/hardware-session.tsx` 把控件操作交给 host。状态呈现由同目录的 `hardware-session-status.tsx` 负责，诊断、导出与用户同意后的型号查询由 `hardware-session-tools.tsx` 负责。
5. `components/mouse-controls` 的两个硬件 DPI 编辑器都把查看、保存数值、启用档位作为不同操作。点档位卡只选择要查看的槽位。只有设备报告了有效的当前档和可选目标，才显示启用另一个已存档位的按钮。写入沿用会话的校验与回读。

在 HID++ 回报率查询中，完整响应里的当前值无法映射到已报告选项时，会话移除旧的回报率控件并记录该字段的问题。已独立验证的 DPI 仍可操作。后续有效读取可以恢复回报率。传输断开、响应结构损坏、配对身份变化仍由会话处理。

首页调整 DPI 只依赖浏览器和当前设备。目录、上报等联网操作通过 `lib/api-client.ts` 访问 HTTP API，通过 `lib/download-json.ts` 导出文件。服务端、VPS 和边缘入口共用 `shared/api-http.mjs` 的来源检查、响应头与请求体上限。只有抓包提交 POST 使用较大的上限。

## 2026-11-18 的 OpenMouse 对照

直接核对了 OpenMouse 应用、锁文件指定的 mouse-protocol 0.60.0，以及当天的 Bridge 源码。

| 项目 | 对本工作区的意义 |
|---|---|
| OpenMouse 把 DPI 表编辑、活动档和独立轴分别做能力判断。 | Driverless 编辑器也应允许只查看某个存储档。现已把启用档位设为单独操作。[DPI 卡片](https://github.com/OpenMouse-Project/openmouse/blob/d4afe1e2596b1224e0a502f3168504067b65277a/src/features/devices/cards/DpiCard.tsx#L44-L68) |
| OpenMouse Bridge 已提供本机 HID WebSocket，应用可以经它访问原生接口。 | 当前工作区的连接入口依赖浏览器 WebHID。涉及受保护接口时，两边可访问的设备路径有差异。[Bridge API](https://github.com/OpenMouse-Project/OpenMouse-Bridge/blob/40765f09b81b13f3477c2c997b626fef2e4eafae/README.md#L252-L265) |
| MCHOSE M HUB V2 驱动能改启用档数，并在写后读取档数。 | Driverless 的 MCHOSE 已实现存储档编辑，更改档数仍是本型号的功能差距。[上游写入与回读](https://github.com/OpenMouse-Project/mouse-protocol/blob/93c4cc601d448ea481eb59d7b785eec75ae16ec2/src/drivers/mchose/hid.ts#L556-L568) |
| 同为 Glorious Eternal，上游状态读取可以来自浏览器保存的配置或默认值。 | Driverless 从设备读取配置，写后比较完整结果。比较支持范围时应注明值来自设备、缓存还是默认配置。[上游状态来源](https://github.com/OpenMouse-Project/mouse-protocol/blob/93c4cc601d448ea481eb59d7b785eec75ae16ec2/src/drivers/glorious/hid.ts#L89-L109) |

## 当前 DPI 写入由谁确认

普通有线 Rival 5 的固件 `1.0.16 +344d4866` 支持独立读取档位。界面提交读到的状态和用户输入的值。会话在队列内确认这次读取仍属于当前设备，再核对其原始配置。它只更新活动档位的编码，先读回整张配置，再发 SAVE，最后再次读回。原始配置的比较包括隐藏槽位和按键数据。

用同一模拟设备改变当前 DPI，旧路径发出 112 个 HID 请求，新路径发出 68 个。少掉的是上层额外发起的两次完整读取。保留的请求包括三次各 22 个请求的稳定读取、一次 SET 和一次 SAVE。这里计数的是出站请求，实际耗时和断电后的保留情况仍需实机验证。其他驱动继续遵循各自的写入契约。

对照版本的 OpenMouse Rival 5 驱动在内存中维护五档预设。写入时它整表发送预设、等待并保存，然后更新缓存。已有非默认配置的鼠标会暴露这两种实现的区别。模拟设备最初有三档、活动档为第 2 档、当前值为 800；将其改为 1,600 后，Driverless 保留了档数和活动档位。这是可以重复检查的行为差异。[OpenMouse Rival 5 驱动](https://github.com/OpenMouse-Project/mouse-protocol/blob/93c4cc601d448ea481eb59d7b785eec75ae16ec2/src/drivers/steelseries/rival-5-hid.ts#L158-L168)

无线 Aerox 和 Prime 系列在通过 USB 数据线连接时，共用只读会话处理打开、独占、排队、超时、拔线和关闭。每个型号仍给出自己的命令序列、时序、固件判定和字段解码。Aerox 3 Wireless Gen 2 的独立 X/Y 轴和电池格式就保留在它自己的解析路径。Rival 5 Destiny 2 的匹配和只读权限同样独立于普通 Rival 5。
