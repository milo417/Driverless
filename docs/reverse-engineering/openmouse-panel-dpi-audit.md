# OpenMouse Panel DPI 链路核对

核对日期：2026-09-09（America/Chicago）。这是源码审计，没有连接或写入真实 HID 设备。

## 来源版本

- Panel 使用当时远程 `main` 的 `17ca3b66560f7561215770e47189320f78596182`。其 [package-lock.json](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/package-lock.json) 固定协议依赖为 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`。本审计使用此依赖，未把 protocol 仓库最新 HEAD 当作 Panel 实际代码。
- 最新 `DpiCard.tsx`、`dpi-presets.ts`、`pending-changes.ts` 已重新下载，与原缓存 `82b58bdceb5584c88abc8b1326359b597adc6a53` 逐字一致。`controller.ts` 读取最新版；两版差异没有 DPI 语义变更。
- 相关 Finalmouse、Logitech、Lamzu 协议文件从上述锁定提交重新下载，与此前全量缓存逐字一致。下载地址、字节数、SHA-256 位于 `.mouselab-local/openmouse-panel-logic-20260909/pinned-protocol/manifest.json`；Panel DPI 文件凭据位于同目录 `current-panel/dpi-audit-manifest.json`。

## 三种 DPI 操作

| Panel 显示 | 数据来源 | 写入入口 | 语义 |
| --- | --- | --- | --- |
| 快捷 DPI 按钮 | `dpiOptions` 与固定常用值求交、贴合设备网格 | `applyDpiValue` → `setDpi` | 修改当前 DPI；驱动可能在内部更新当前硬件档位 |
| 通用多档编辑器 | `status.dpiStages` 且 `status.ui.dpiStageEditor` 存在 | `setDpiStageValue`、`setActiveDpiStage`、可选 `setDpiStageCount` | 编辑已存档位、选择当前档位、改变启用数量是不同动作 |
| Logitech 板载档位表 | 选中板载 profile 的 `dpiStages`、`defaultDpiIndex` | `writeActiveProfile({ sector, dpiStages })` | 修改所选板载配置的整张表；默认档位不等于当前运行档位 |

[DpiCard.tsx:327–419](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/app/cards/DpiCard.tsx#L327) 决定三个分支。通用编辑器不只看数组长度；它还要求驱动发布编辑能力。Logitech 板载表出现时，快捷按钮和通用编辑器隐藏。

[dpi-presets.ts:1–35](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/dpi-presets.ts#L1) 的常用值是 400、800、1600、3200、6400、8000，允许在名义值 10% 内匹配设备实际网格。它们不是从鼠标读出的六个存储槽。只有当前 DPI 而没有档位表的鼠标也会显示多个快捷按钮。

## 草稿、应用与回读

通用档位输入在失焦或 Enter 时提交，清空时恢复旧值；编辑器不会把每次按键直接转换成写入。`DpiCard.tsx:229–250` 还明确处理了空字符串被转换为 0 导致输入中断的问题。

[pending-changes.ts:29–109](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/pending-changes.ts#L29) 用内存 Map 保存草稿，同 key 替换；展示时把预览叠加到设备状态的副本。共享 sector 或 transaction 的修改用 group 合并为一次 writer。它没有把这些草稿持久化到浏览器存储。

[controller.ts:2004–2140](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/device/controller.ts#L2004) 分别暂存当前值、档位值、当前档位和数量；增加数量排在各档写入之前，减少数量排在后面。`instantFlash` 才会自动触发应用。

[controller.ts:1037–1085](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/device/controller.ts#L1037) 在 writer 成功返回后删除该批草稿，随后尝试刷新状态。最终刷新异常被转为 `null`，不阻止成功提示。因此其成功保证取决于每个协议 writer 内部的核验，不能把 Panel 成功提示理解为所有设备均经过独立严格回读。`flashPause` 还会随 reduced-motion 偏好跳过，不能作为硬件协议的固定等待保证。

## Finalmouse

[协议驱动 hid.ts:100–140](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/finalmouse/hid.ts#L100) 发布当前 DPI，不发布 `dpiStages` 或 `dpiStageEditor`。`setDpi` 发送一个 16 位数值后直接更新本地 telemetry 并返回。发送辅助方法在 178–185 行；该 setter 自身没有独立 GET。

其 [readStatus:76–88](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/finalmouse/hid.ts#L76) 触发状态报告，等待任意新报告和短暂停顿后使用缓存 telemetry；只检查 DPI 和回报率是否已经有值。新报告等待超时也直接结束等待。由此可确定 Panel 这一路没有实现 Finalmouse 硬件多档表；不能仅从界面按钮数量推导出多档协议。

Driverless 的 `lib/protocols/finalmouse-session.ts` 当前保留独立 GET 和写入后完整状态比较，并增加了有界回读重试。应保留这些核验。Panel 的 50–26000 每整数可选范围也不能自动替代 Driverless 按官方资料建立的型号范围，需单独核对固件与官方面板来源。

## Logitech

Panel [controller.ts:2240–2395](https://github.com/OpenMouse-Project/openmouse/blob/17ca3b66560f7561215770e47189320f78596182/src/device/controller.ts#L2240) 单独维护所选 profile 的 `dpiSlotPlan`，统一提交其 DPI、名称、按键等共享 sector 的修改。`defaultIndex` 是启动默认档，不是 `setActiveDpiStage`。

锁定依赖确有完整板载存储实现：

- [hidpp.ts:1883–1908](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L1883)：通过 0x8100 读取格式、目录和每个 profile sector。
- [onboard-profiles.ts:56–88](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/onboard-profiles.ts#L56)：可写格式限于 2、3、4、7。格式相同也有产品差异，例如 0xc094 的每档 LOD 字节保留原值。
- [onboard-profiles.ts:998–1047](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/onboard-profiles.ts#L998)：旧格式编码标量，格式 7 编码 X/Y/LOD；清空未使用槽，修正越界的 G-shift 索引并更新 CRC。
- [hidpp.ts:1379–1409](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L1379) 在修改前验证格式、sector 尺寸和原始 CRC。[1488–1564](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L1488) 限制到实际传感器支持的 DPI，写后逐字节回读，失败时尝试恢复原 sector。
- [hidpp.ts:1580–1596](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L1580)：依次发 0x8100 的 0x60 地址/长度、0x70 的 16 字节分块、0x80 提交。

Driverless 的 `lib/protocols/runtime.ts` 已有 Logitech 0x2201/0x2202 当前 DPI 和接收器模式切换，但此次审计时尚无上述板载 sector 档位读写。因此 Logitech 多档是明确的实现缺口。不能通过给 live DPI 添加 `editableStages` 来补齐。需要独立的 profile 目标、格式解码、表格草稿、整 sector 保留与写后核验；不能把 profile 默认档混作即时切换。

## CompX / Lamzu 与 KOONE

锁定依赖的 [src/lamzu/index.ts:22–29](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/lamzu/index.ts#L22) 明确登记 CRDRAKO KO-ONE `0x373e:0x006a/0x006b`，有线与接收器目标分别为 `0x00/0x02`，均经 Lamzu 驱动。因此以下上游路径也适用于其登记的 KO-ONE 设备，并非仅根据共享 ODM VID 推断。

锁定 Panel 依赖的 Lamzu 驱动 [hid.ts:230–288](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/lamzu/hid.ts#L230) 从当前 profile 读取完整 DPI 表及当前档，但状态只发布当前 X/Y，没有发布通用多档编辑器。`DpiCard` 中 “Compx/Keychron-style” 的注释不能证明每个 CompX 品牌都走编辑器分支。

[setDpi:396–423](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/lamzu/hid.ts#L396) 每次重新读取当前 profile、整张 DPI 表和当前档，只替换目标行，再携带数量与所有 X/Y 的大端 16 位数值整表写回，最后 GET 核对该行。这是“当前 DPI 设置内部更新当前硬件槽”，不等于 Panel 暴露任意槽编辑。

Driverless 对 KOONE 的任意档位与整表实现应以该产品自己的协议/官方包证据为依据，不能由共享 ODM VID 或 Panel 上层注释推定。当前任务另有 KOONE 接收器、逐档写入及轴锁专项核对，本报告不覆盖那份硬件证据。

## 对实现的直接要求

1. 独立表达当前 DPI 写入、已存档位编辑、即时档位选择、启用数量/整表写入，避免缺少“当前档”就隐藏可编辑的已存档位。
2. 草稿键应跟随连接、profile 目标、能力结构变化；普通回读不能清掉其他档位的未提交输入。原始输入应保留到明确提交或取消。
3. 加入快捷 DPI 时明确其只是当前值快捷操作，不伪装成硬件槽；值必须来自设备支持网格。
4. Logitech 按板载 profile sector 链路补实现，保留未知字节、格式限制、CRC 和独立回读。现有 live DPI 不能替代它。
5. 保留 Driverless 现有严格回读；应处理固件状态延迟，而不是复制 Panel 的乐观缓存或吞掉最终读取错误。

以上判断是源码行为与 Driverless 实现的对照，不是任何具体鼠标已完成真机写入验证的声明。
