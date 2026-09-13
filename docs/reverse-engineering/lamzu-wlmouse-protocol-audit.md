# LAMZU Aurora 与 WLMOUSE 官方协议静态审计

本轮从已采集官方原件继续审读，先校验 **45 个文件、34,392,491 字节**的 SHA-256。所得事实表包含 28 条结论、13 条命令记录和 35 条厂商型号声明。只进行了离线字节读取，没有执行厂商 JS、连接设备、配对或修改运行时支持范围。

[独立事实表](../../research/artifacts/lamzu-wlmouse-protocol-audit.json)保留每条结论的证据编号；每个编号都带原件 SHA-256、零起始 UTF-8 字节偏移、片段长度与片段 SHA-256。原件位于采集 pipeline 的 `web/` 下，不随源码分发。脚本只校验数据，不执行厂商程序。

## 主要结论

- Aurora 的 64 字节 page helper 和 16 字节旧 helper 是不同分支。主枚举按 `VID == 0x3554` 选择旧 helper，其他已枚举身份选择 page helper；不能用 `IsCompx` 字段或品牌名称代替实际调用链。
- LAMZU 与 WLMOUSE page helper 都把固件的前四个 payload 字节显示为四段版本号。Driverless 原 `lamzu` 分支只显示后两段，已交给协调 agent 修正。
- 官方 page UI 的 profile 和活动 DPI 档位都从 1 开始；不能套用 KO-ONE R11 的 profile 0 → settings index 1、活动档位加 1 的规则。
- WLMOUSE 的 Type-C 配对确实读写 RF 地址和接收器中的鼠标 VID/PID，但官方页面末尾的“配对成功”没有最终 RF 连通校验。它不能直接转成 Driverless 的成功判定。
- 未获得精确实机描述符、实机响应、对码录包或断电重连后的持久性证据。本轮新增硬件支持、设置写入、对码能力均为 0。

## 原件

| 编号 | 官方原件 | SHA-256 |
| --- | --- | --- |
| L | [Aurora 主 JS](https://www.lamzu.net/static/js/index-93e057a1.js) | `5d8b1b793c0f734ae82a1f1d1045ec875bb11e0f4dd18353e4e501294df3ac21` |
| LU | [Aurora 设置与配对 UI](https://www.lamzu.net/static/js/index-bcd8cc15.js) | `72374adedeee4f50795a59a4157540894a99f04f0c3485a1323a88fdc24b5577` |
| LM | [Aurora 型号 JSON](https://www.lamzu.net/Config/env-models.json) | `4ff9fafef545256077b21506f80f50510b48be7f237ab25b08e4410ace2f31ad` |
| W | [WLMOUSE 主 JS](https://gm.wlmouse.gg/static/js/index-BhCidSvN.js) | `6b1d32de072bb9edd20f564330ccf501d56593379cbbf71334f111723c21a315` |
| WU | [WLMOUSE 设置与配对 UI](https://gm.wlmouse.gg/static/js/index-1Ml30T8K.js) | `6dc1f6ef35df574b23e7ce07634440419b38d75b18430d5ea7d6ffb163cd4c8a` |
| WM | [WLMOUSE 型号 JSON](https://gm.wlmouse.gg/Config/env-models.json) | `e2bb98a9108b0a1a2cbbb6e52a1422ef108d93f5d53fb0621937811b0a9b196f` |

文中的偏移均针对这一版原件，不适用于重新下载后变化的 bundle。链接用于来源归属；本次依据已保存且哈希匹配的副本审读。

## HID 与 64 字节布局

两个 page helper 都选择 input report ID 4，同时选择首个 item 的 `reportCount == 64` 的 feature report；发送和接收使用 feature report ID 0。相关选择逻辑位于 L **1400746**、W **1526708**。厂商代码没有在该方法检查 usage page、usage、report size、集合中的报告总长度或重复报告。因此这里只能确认厂商的选择行为，不能从源码补造一份“已验证描述符”。Driverless 已有更严格的门控应保留。

请求是清零的 64 字节数组：

| 字节 | 含义 |
| --- | --- |
| 0–1 | 这些请求中为 0 |
| 2 | target |
| 3 | 请求 length 字段 |
| 4 | page |
| 5 | command |
| 6 起 | 命令参数 |

固件查询通过 command 所处位置推断 `hidIndex`：回复 byte 5 为 command 时 `hidIndex=1`；byte 6 为 command 时 `hidIndex=0`。下表使用 `hidIndex=1`，payload 从 byte 6 开始；后一种回复表示法整体后移一字节。源码中的容错行为不等于特定 OS、固件或型号确实使用这种表示法。

| 操作 | target / page / command / length | 参数与读取 |
| --- | --- | --- |
| 固件 | `2 / 0 / 81 / 16` | payload 前四字节为十进制四段版本；另有 target 0 / 可指定 target 的独立方法 |
| 电量 | `2 / 0 / 83 / 2` | payload[0] 等于 1 表示充电，payload[1] 为百分比 |
| 当前 profile | `2 / 0 / 85 / 1` | payload[0]；UI 要求 ≥ 1 |
| DPI 表 | `2 / 1 / 81 / 10` | byte 6=profile、byte 7=6；回复 payload[1] 为数量，payload[2] 起每档 X/Y 各 16 位大端 |
| 当前 DPI 档 | `2 / 1 / 82 / 2` | byte 6=profile；payload[1] 是从 1 开始的档位 |
| 回报率 | `2 / 1 / 80 / 2` | 新布局 byte 6=profile，读 payload[1]；官方将 code 16 归一为 code 1 |
| 接收器后方身份 | `1 / 0 / 8b / 6` | byte 6=2；payload[2..3] 为 VID 大端，payload[4..5] 为 PID 大端 |

上表 command 为十六进制，其他数字为十进制。DPI 请求 length 10 与六档回复的长度不是同一件事，不能由请求长度硬推回复长度。

固件与读取方法定位：L `getFirmwareVersion` **1402401**、`getProfileID` **1406717**、`getPollingRate` **1407410**、`getDPIStageInfo` **1417696**、`getActiveDPI` **1418553**、`GetDevicePID` **1427532**。W 对应方法与完整偏移在事实表中。

## 回复、身份与 KO-ONE 边界

官方 retry helper 的已确认行为是：`A1` 或 `02` 直接返回；大于 `A1` 的状态重新发送请求；小于 `A1` 的状态先继续读取，再可能重发。普通外层最多 5 次，内层通常 30 次；WLMOUSE 对状态 0 将内层减为 3。L `retrySetGet` 位于 **1429906**，W 位于 **1557348**。

**这不能证明 A2 的语义是“不支持”或 A3 的语义是“忙”。** 源码只显示大小比较后的动作。本轮运行时修正由协议实现分工处理：LAMZU 的 A2/A3 改为携带原始状态码的未确认响应错误并终止会话，移除 A3 的 busy 分类；A0 保留原有 GET 轮询，不重新发送请求。这是缩小可接受响应范围，没有启用新命令，也不照搬厂商重发行为。WLMOUSE 名为 `retrySetGetWithDelayCheckHeader` 的方法还只计算了一次 header 条件，后续读取不更新该条件，不能当作可靠响应关联实现。

官方大部分读取设置固定 target 2，且有线 UI 也直接调用这些方法。核对 [adapter-metadata.ts](../../lib/protocols/adapter-metadata.ts) 后确认：Driverless 的 LAMZU Maya X `373e:001c` 与 INCA `37b0:0009` 有线候选原本就是 target 2，与该来源一致；只有独立的 KO-ONE 有线候选 `373e:006a` 使用 target 0。本轮不改这些映射。target 0 的独立固件方法不能据此泛化为全部设置查询也使用 target 0。事实表 `LOCAL001` 单独保存了本地映射表的哈希及定位，不与厂商原件混算。

两站 page UI 都把 profile 当作从 1 开始的值直接传入查询，并使用 `activeStage-1` 访问 DPI 表。KO-ONE R11 的实机记录应保持独立方言。LAMZU 旧 helper 的 `GetDevicePID` 在 L **1463838** 返回固定 `3554:f50f`；它不是从接收器读取的实际鼠标身份。page helper 虽有真正查询，但其返回值也可能在非 A1 状态下解析产生，需要独立严格校验。

WLMOUSE HUAN 另有 page 1 command `97`、length 5 的特殊活动 DPI 读取，见 W **1545540**：返回 X、Y 与启用标志。UI 在标志为真时直接使用 X，不能仅按六档表计算当前 DPI。

## LAMZU 两类对码

64 字节 page 分支的配对界面给出物理步骤：拔接收器，按住鼠标左、中、右键 3 秒等待指示灯，再把接收器插入并靠近鼠标。确认按钮关闭面板。本次在该 helper 与配对面板没有找到对应的 RF enter/status 命令，不能借用下面的旧命令补齐。

旧型号配对入口 `Yu` 在 LU **837656**，chooser 仅列 `3554:f50d` 和 `3554:f510`，随后使用旧 helper：

| 项目 | 静态确认结果 |
| --- | --- |
| 传输 | 16 字节 `sendReport(8)` / input report 8；与 feature report 0 路线分开 |
| 校验 | byte 15 = `(0x55 - sum(byte 0..14) - 8) mod 256` |
| 进入 | byte 0=5、byte 4=2、byte 7=11，其余校验前字节为 0 |
| 查询 | byte 0=6，其余校验前字节为 0 |
| 回复匹配 | 长度 16 且 command 相同；未检查请求序号或 RF 身份 |
| 成功消费 | `getPairResult` 返回 input byte 5；UI 将 3 解释为配对成功 |
| 等待 | 先最多 50×50 ms 等待 UI 状态 2，再等 200 ms，发送进入命令，等 1 秒；最多 50 次状态查询，每次先等 200 ms，查询内部还等待 50–100 ms |
| 取消 | 观察到的关闭/取消只隐藏 UI 或移除键盘监听；轮询没有取消条件或设备停止配对命令 |

进入命令的 boolean 结果被 UI 忽略。`receivedData` 在每次查询前也没有被清空，匹配只看长度和 command；因此重复 command 6 查询可能接受上一条匹配回复，这是需要另行排除的陈旧响应风险。已采集 chunk 中没有找到 `nPairStatus=2` 的赋值，虽然前置循环检查了这个状态。返回 3 是厂商 UI 的成功定义，仍需实机证明绑定正确、无线输入有效及重连保持。旧绑定会否立即失效、取消后设备状态与超时恢复均缺证。

## WLMOUSE Type-C 对码

WU **520325** 的 `td` 使用两根 Type-C 线分别连接鼠标和接收器。chooser 按选中型号限制身份，但写入前的兼容性循环只比较 PID，未完整比较 VID；独立实现不能照搬这个判断。

| 顺序 | 实际方法和帧 | 结果处理 |
| --- | --- | --- |
| 1 | 鼠标 `getRFAddr`：target 1、page 0、cmd `8a`、length 4 | 取得 4 字节 RF 地址；失败方法返回 `0.0.0.0` |
| 2 | 接收器同样读取 RF 地址 | 结果被丢弃，没有保存旧值 |
| 3 | 接收器 `setRFAddr(1, address)`：cmd `0a`、length 4 | 把鼠标地址写到接收器；setter 不返回确认结果 |
| 4 | 接收器 `writeMousePIDToDongle(0, VID, PID)`：cmd `0b`、length 6 | payload 为 `02 01 VID_BE PID_BE` |
| 5 | `defaultDevice4_7_02_c0(1)` | length 为 0，但 byte 6= `c0`；等 2 秒并尝试重开/读 target 1 固件最多 100 次 |
| 6 | 同方法 target 0 | 再等 2 秒并尝试重开/读 target 0 固件最多 100 次 |
| 7 | 鼠标 `switchDongleType(2, type)`：cmd `0f`、length 1 | 普通 1K=1，另一 1K=4，其余=3；类型还依赖产品名包含 `1k` |
| 8 | 页面赋值 `PairOK` | 没有最终 RF 连通/地址相等/后方身份/无线输入验证 |

方法位置为 W **1567602**、**1567971**、**1568648**、**1543674**、**1568366**。事实上 `setRFAddr`、身份写入与切换类型方法都吞掉异常；前面的 RF 读取失败默认值也没有被 `td` 拒绝。重连循环耗尽没有明确失败分支，无总超时、取消回调或 AbortSignal。因此这里确认的是报文与执行顺序，不能确认这条页面路径可靠地判断成功。

覆盖风险属于**推断**：它主动替换接收器的 RF 地址和鼠标身份字段，并丢弃旧地址，没有回滚路径。这强烈提示现有绑定可能被覆盖，但保存方式、断电后的结果与中断恢复必须再找固件或受控实机证据。RF 地址关联信息也不能作为用户公开贡献字段直接上传。

## 型号声明与下一步

事实表逐条保留 Aurora 23 行和 WLMOUSE 12 行型号 JSON 的对象字节范围，并分开有线、1K、4K/8K 身份。它们只是厂商声明。例：WLMOUSE 多款鼠标共用 `36a7:a882` 1K 身份，HUAN/HUAN M 共用 `36a7:a863`，并都列出另一 1K `373e:0065`；不能据此把接收器当作某款确定鼠标。LAMZU 同样有多个共享接收器记录以及 `IsCompx` 与实际 VID 分派不一致的字段，不能批量生成可运行适配器。

下一步应先取得限定身份和固件的描述符、读取响应及固件处理器证据，核实各精确身份的 profile、A2/A3 与回复长度，并验证已记录的 target 2 读取路线。对码还需要明确覆盖范围、进入/停止命令、总超时、取消、响应关联、RF 成功确认和断电重连，之后才能考虑独立实现。

## 可重跑验证

在本次 worktree 或同步后的主仓运行：

```sh
python3 scripts/research/verify-lamzu-wlmouse-audit.py \
  --web /Users/milo/Projects/Repos/Driverless/.mouselab-local/pipelines/eloshapes-20260907/web
```

验证包括：45 个采集原件与 manifest 的大小及 SHA、事实表全部字节片段与 anchor、JSON 对象偏移、引用完整性，本地 target 映射证据，以及“硬件验证/写入/配对未启用”标志。不执行厂商 JS，不做网络请求，不访问 HID。
