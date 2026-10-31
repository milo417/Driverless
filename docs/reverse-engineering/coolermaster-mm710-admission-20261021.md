# Cooler Master MM710 原生会话准入补查 — 2026-10-21

本轮仍不注册真实适配器，也不新建信息会话。新增原件证据解释了主机状态字、退出报文和更新 SDK 的版本入口，但尚未建立 MM710 专属 WebHID collection 与独立固件身份 GET。已有 86 项合成测试的实验 codec/session 保持原样；本轮未把历史测试重新计作新增验证。

机器证据见 [coolermaster-mm710-admission-20261021.json](../../research/artifacts/coolermaster-mm710-admission-20261021.json)。本轮只读原件、静态反汇编和反编译；未执行原厂程序、固件、升级器，未枚举 USB 或做硬件 I/O。

## 原件与可重复核验

校验脚本位于 `.mouselab-local/strengthen-goal-20261021/coolermaster/verify-mm710-admission.py`，使用本机随附 Python 的 pefile/capstone 静态读取 PE。命令：

```sh
/Users/milo/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3 .mouselab-local/strengthen-goal-20261021/coolermaster/verify-mm710-admission.py
```

结果：**4 个原件 SHA-256 通过，12 个直接字节锚点通过，1,269 条已有 ASM 指令的字节列与原始 PE 一致，10 个原件范围重新反汇编**。JSON 保存每段 VA、结束边界、范围 SHA 和指令字节。

| 原件 | SHA-256 |
| --- | --- |
| 原 MasterPlus `CMUOT.dll` | `64f02ab1950924c816c879a417ce2d280d128fcb0161736528e4867194f5956e` |
| 同包 `CMUOT.pdb` | `ae0219b5928ee9db372a94f15d4d86608c49ae82876df8a3293f20a2d26c11ed` |
| 同包 `hidapi.dll` | `40fa7fb08dcb083c1344a7d73bc99b25a3282a4fcdc2616e490a0e59a51f7338` |
| 保存的 `FWAutoUpdateSDK.dll` | `764decca22e52cff882494bb499b9f2950537bac56a87617332660ab07b0bfd0` |

完整路径在 JSON。新 Ghidra 结果保存为本地 `mm710-native-admission-decompile.json`、`mm710-native-version-exports.json`；共六个目标函数成功。第一次批量请求中 `0x101f42c0` 未被 Ghidra 识别为函数，未掩盖此失败；接收线程改由 PDB 地址、原件字节与 Capstone 交叉核验。分析会话已保存为 `mm710-native-admission.analysis.json` 并关闭。

## 新增事实

**`0x0100` 是两个生命周期字段。** 构造函数 `0x101f1f26` 向 `[this+0x44]` 写入 word `0100`。析构函数 `0x101f1d06` 检查低字节 `+44`，决定是否进行退出交互；接收线程在 `0x101f4320` 与 `0x101f48ad` 检查高字节 `+45` 作为循环运行条件，析构在 `0x101f1d69` 将它清零。因此不能把这个主机对象常量当作读取到的固件版本。

**原生退出并非单纯关闭句柄。** 默认析构路径在 `0x101f1d1c` 构造 `41 01`，在 `0x101f1d46` 构造 `41 00`，两次经 `MM710ReadUsb` 发送并等待，然后停止接收线程、关闭 HID。父代理先前取得的 `exit_device(bool)` 将参数写入 `+44`，与这里的退出交互开关一致。报文的具体模式含义和异常恢复仍待证明，不能擅自替换为保存、回滚或固件操作。

**初始化含五次真实设备交互，不能称为纯身份读取。** `0x101f1f55..0x101f2050` 清零 65 字节原生缓冲并发送四个 `42` 载荷，最后一个 `43` 经请求/回复路径。去掉原生前缀后，非零字段的完整前缀依次为：

```text
42 00 00 00 01 00 00 01
42 10 00 00 01 00 00 01
42 00 40 00 01
42 10 40 00 01
43 00 00 00 01
```

各载荷其余位置为零。源码调用顺序已证明；四个 `42` 的必要性、状态影响及与退出的对应关系尚未证明。没有将它们发送到设备。

**MM710 原生选择器没有固定 usage page。** 静态表在 `0x100abfcb` 标识 USB `2516:007b`，其后模板 `0x10436250` 为四个 dword `1,-1,1,0`。扫描器 `0x10278ee0` 比较 VID/PID、hidapi `interface_number`，可选比较 `usage_page`；该 MM710 行为 interface 1、usage page 通配 `-1`。这不是具体 WebHID usage/page 值，也不证明任意 64 字节 vendor collection 都属于正确通道。

**枚举版本和通用更新函数不能补成 MM710 固件 GET。** 扫描器将 hidapi 结构偏移 `0x0c` 的 release number 复制到 `devInfo+0xa00`。这是原生枚举元数据，不是独立配置端点 GET；项目 `HidDevice` 也不提供 interface number 或 release number。

保存的更新 SDK 在 `0x100019fb` 同样列出 MM710 的 `2516:007b`，并在 `0x1000ad26` 调用 CMUOT `getDriverVersion`。重反编译该导出 `0x10153790`，其相关分支是 HAF700，从 `localdevice.ini` 的 `HAF700_VERSION/version` 读取；`getProVersion` 的相关分支是 MOTION1；`getBTVersion` 处理 SK622/SK653，`getDGVersion` 使用 dongle manager 缓存。本轮抽样的这些原件函数没有建立直接 MM710 固件查询。函数名或 SDK 中的 MM710 字符串不能充当查询证据。

**原生 65 字节不等于浏览器 65 字节 payload。** 保留的 hidapi 在 `0x10001acd` 检查首字节零，并于 `0x10001adb` 从下一字节复制；MM710 接收线程随后按请求前缀匹配。这个实现解释了原生前缀归一化，但没有提供完整 HID descriptor 或 MM710 特定 usage。不能直接继承 MM711 的捕获或上游 adapter。

## 剩余准入边界

需要从 MM710 专属描述符或等价原厂来源固定 WebHID root usage、report ID/type/容量，并找到实际独立固件/型号身份回复。还需解释四个 `42` 初始化、最后 `43` 和 `41 01/41 00` 退出在正常与取消路径的状态语义。只有普通配置 GET 与稳定合成图像，仍不足以把这些模式交互包装成只读信息会话。

本轮的符号名搜索只覆盖保留的 PDB 派生符号表，不能证明未命名函数中绝无其他查询。后续最有价值的输入是 MM710 实际固件、特定升级器版本命令或原厂描述符；不要猜测 GET、使用对象标志作为版本，或用 MM711 数据替代。未修改旧 codec/session、注册表、共享元数据或测试。

## Independent follow-up

The same retained hidapi backend stores actual Input/Output capacities from HidP_GetCaps and dynamically pads writes; a native 65-byte buffer does not establish a fixed browser report layout. CMUOT generic `_getVersion` sends `version` through the MasterPlus named-pipe service and parses returned text; it is not a recovered MM710 HID firmware query. The initializer, read prelude and optional cleanup remain semantically unqualified. A bounded inventory of two unpacked packages found no MM710 firmware or descriptor and did not substitute MM711 material. Four original hashes, 39 byte anchors, 14 call targets and 18 raw spans passed an independent verifier and parent rerun. The artifact retains this evidence; the research session remains unregistered.
