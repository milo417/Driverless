# Keychron OEM 独立批次来源与覆盖说明

完整交接目录：`output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/keychron/`。

独立 session 为 `wc_sess_383df52f88b84356a72ef207f0b5ae86`。最终状态和平台停止边界以目录中的 `HANDOFF.md`、`DELIVERY.json`、`PLATFORM_STOP.json` 为准。最后实际回归 161/161 通过后另有少量未复测修改，不能标记最终工作区全部通过。

## 来源优先级

先读取现有实现与 processed 材料，再回到用户保存的完整 Launcher、设备定义、懒加载页面、原始安装器及选定原生成员。processed 功能说明和 XML 型号声明不能代替 GET/SET 证据。

主 Launcher 原件为 `.mouselab-local/official-web-full-20260909/keychron-m6-nape/1156d960dc55.js`，SHA-256：`1156d960dc55e42b475615a0e48ab40b1f7f56b21fe06edac94140121f1715d8`。

Nape 设备定义 `nape-device-v3.json` 的 SHA-256：`355bb18f742ce2c3e1da71acffeb09703affc81b78af072cd6613d7c5ea2f60c`。定义保存八个角度布局，0 度布局中实体列 0..5 分别是 03、04、01、02、m1、m2，旋钮两个方向由独立 encoder 命令表示。本批不开放第七矩阵列编辑，也未完成全部图形布局验证。

## Nape 命令及取证范围

原始命令类位于主 Launcher 字节 1900625..1913000，范围 SHA-256 为 `30af1ed1b652c61ebec7e71072972c1eaed2b330c227a7608c5d46bae8014b5d`。包装函数位于 1921000..1930789，范围 SHA-256 为 `c75bdf843b5bc408d6e7ed63c4a5be1e6ab03be51676c6979d0949a2b64e819e`。范围采用半开区间。

按键 GET 使用 12 和 layer*14 的字节偏移，一层读七个大端 16 位键码；正常按键 SET 使用 05、layer、row=0、column 和大端键码。旋钮 GET/SET 使用 14/15、layer、encoder=0、direction 和大端键码。手势 GET/SET 使用 A7/2A 与 A7/29，四个小端 16 位键码。所有数字为十六进制，报告长度 32 字节。

Nape 的 Launcher 基类设定 protocol=12。对应键码枚举提供正常鼠标代码 209..220；其他协议枚举中的旧鼠标数字不能直接复用。该证据见 `detail-inspection.json` 和 `native-code-review.json` 的枚举导出、选择函数及 3005860..3007210 范围。

当前映射允许常规鼠标动作、禁用、适用层透传和某字段自身已有的未知值保留，不提供任意键码输入。未知值保留不意味着已经解析对应动作的完整存储生命周期。

## 生命周期未闭合项

保存的 Nape 页面 `808.94f64f89ea67fe23.js`，SHA-256 为 `dbcccebffb41bb72d4b9534d9ce404b46e506f7a6ebf1e6fbdb5378522edaba8`。页面显示 combo 容量 30、每组合 2 到 4 个实体键，并有四键保留组合约束。tap-hold 页面先写 CUSTOM(41) 激活，再写 tap/hold 参数。

底层 combo GET 过滤条件拒收 cols=0 的回复，不能把超时解释为已确认空槽。tap-hold 删除请求使用 2F，但厂商代码等待 25 回复。删除后索引变化、空值表示和双写失败恢复没有完整固件证据，因此本批没有开放这些编辑功能。手势四元组编辑也没有扩展为 force-gesture/scroll 模式编辑或全设备重置。

## M6 分支冲突

主 Launcher 3425457..3435901 显示 FFC1 接口默认进入 8k，保存的 M6 D060 JSON 没有 protocol 覆盖。同一代码中 8k 系统设置使用 B5/20 字节，kc_lite 使用 B3/63 字节。现有 M6 LOD processed 材料和实现采用后者。1780838..1782500 还明确把 status byte 1 定义为 profile.current，把 byte 2 低四位定义为 DPI 档位。

保存的 M6 高级设置页面 `368.1ddb9bb6690e619c.js`，SHA-256 为 `76d282d8a8b77524b0ebd8e47f640be03e996a1b5a20a9f1ab0d6913324c59c5`，在 25000..31300 显式给全局和逐键去抖 slider 设置最大 20 ms。边界证据没有消除协议分支冲突。本批保持 M6 生产源码不变，不将去抖、滚轮和 profile 的候选命令计入已新增能力。

## 原生版本和型号

两份原安装器通过静态抽取 18 个指定成员并与现有 expanded 逐项 SHA 匹配，建立精确版本目录对应。选取的 15 个 Keychron XML 两版相同，DeviceDriver.exe、DUI.dll 与 config.xml 有差异。完整映射与成员 SHA 在 `native-mapping.json`。

原生 M6 有线 D03F、M6 4K 有线 D046 与 Launcher D060 分开记录。接口连接信息和型号 XML 不被转换成写能力或准入。PE 静态调用点窗口仅用于定位后续研究范围，不被解释为已恢复完整高层 HID 协议。

## 验证边界

独立合成设备验证了常规设置生命周期、隐藏层比较、接收器身份变化、错误 ACK、发送失败、忽略 SET、局部读取丢失和显式恢复。真实 React 控件在 DOM 中执行了九个交互场景，保留代码输入 SHA 和 HTML。宏控件未测试，相关传递入口被 fixture 和加载边界隔离。

真实 Chrome 两次未提供调试入口，未完成浏览器交互。未使用真实 HID 或执行厂商程序。最后几处源码修改在成功回归之后，收尾验证创建又被平台拦截，故当前最终源码未获得完整复测结论。失败日志、依赖发现事件和意外传递依赖构建均保留，不从报告中移除。
