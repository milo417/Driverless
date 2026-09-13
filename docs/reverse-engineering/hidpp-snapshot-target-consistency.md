# HID++ 快照目标一致性

后续证据：Return 05 从完整 G HUB 原件独立确认了 Fn4 的双字节大端配置标识，与本文实现一致，见 [8100 原生字段核对](hidpp-onboard-profile-id.md)。本文保留 Return 04 的修正和验收时间；新证据没有增加板载配置编辑能力。

2026-09-11 17:02 UTC 验证。本次修正沿用已实现的接收器路由、身份读取与配置模式命令，没有新增型号、板载配置编辑、按钮或宏能力。

## 已复现的问题

`lib/protocols/runtime.ts` 的 `readState` 原来只在读取开始时检查配对身份、配置模式及当前板载目标。DPI 和回报率 GET 完成后直接发布状态。合成接收器在最后一个设置 GET 回应后切换配置、模式或配对身份时，旧实现仍会返回混合目标的快照；相同问题也会影响写后回读。

配置模式 setter 原来先单独检查一次模式，再调用会直接发布状态的 `readState`。设备在两次读取之间切回原模式时，setter 仍可能履行成功的 Promise。

## 修正

`readProfileTarget` 复用已有 8100 Fn2 模式 GET；模式为 1 时再读取已有 Fn4 目标。配置读取前后分别获取这些值，并在末尾重新核对已有 0003 身份。观察到目标、模式或身份改变时，沿用原有失败关闭路径，清除会话状态，不发布该快照。

配置模式 setter 使用不发布的完整回读，核对最终模式仍为请求值后才发布。ACK 或较早的一次模式 GET 不再单独作为最终成功依据。

不具备这些已协商功能的端点不会凭空收到相应查询。既有可选回报率 GET 隔离保持不变。没有加入 SET 重试、自动回滚、配对扫描扩展或存储写入。

## 来源与范围

本次分析对象为现有 Driverless 实现和可重复的合成接收器时序。模式与目标字段沿用现有协议，不把新增一致性检查描述为厂商的原子事务。

保留的来源包括 G HUB 原始 `lghub_agent.exe`，SHA-256 `7a3813b91c52fffd746f98081a8dae7f230b3855342e4d11c712cc6d31768ae2`，及既有 `GHUB_BUTTONS_ONBOARD_RAW_2590.json` 研究记录。本次没有重新完成整个 PE 的独立语义分析。

已保存的 libratbag 提交 `b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21`，`src/hidpp20.c` 的模式 GET/SET 和当前 profile GET 源码也作了核对。该源码把 profile 回应的第一个字节保留为 unknown_0，第二个字节作为 index。本次保留 Driverless 原有两字节目标标识并比较其变化，不据此增加 profile 编号或编辑能力。

## 验证

新增四项回归覆盖读取期间配置/模式/身份改变，DPI 与回报率写后目标改变，配置模式写入后的完整回读，以及正常快照的 GET 顺序和无额外 SET。

前三项在旧实现上 0/3，通过第一处修正后完整 HID++ 与既有 native fixture 专项为 96/96。模式竞态的第四项先在第一处修正后复现为 0/1；最终两文件专项 97/97、退出码 0，TypeScript noEmit 退出码 0。实际命令、日志 SHA、输入 SHA 及时间见 `output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/RETURN04_GHUB_FINAL_2590.json` 和 `RETURN04_GHUB_FINAL_TSC_2590.json`。

最终 runtime SHA-256：`fbacef3821a7dfd3f3ab61ca63a425ad21a5b25285cbf2bc9aa6ea8cd43826f2`。
测试 SHA-256：`1eaa7a971c60c8fbc7c8b4e0582bdcbce814154e16d895a41514dbf7ccae9da3`。

## 未验证项

前后 GET 是乐观一致性检查，不能检测期间改变后又恢复原值的所有情形，也不能保证最后一次 GET 之后设备不再变化。没有原子快照、断电持久化或实机验证结论。旧 G HUB 8100/8110 的板载 profile、按钮、宏整合仍未完成；既有动态 oracle 拒绝保持停止。本次没有产生新的原厂动态 oracle。
