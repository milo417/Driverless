# KO-ONE 唤醒后的只读验证（2026-10-11）

用户确认鼠标已唤醒并连接接收器后，重新执行只读验证。**当前生产驱动的两次完整读取均返回成功，核心状态一致；宏内容仍不可读。全程零设置写入。** 本轮没有修改生产代码或扩大硬件支持声明。

## 实机结果

- USB `373e:006b`，KO-ONE 8K receiver；配置接口 usage page `0xffff` / usage `0`，实际 descriptor 的 report 0 为 512 bits。
- 固件 `1.7.1.14`，配置 1，传感器原始代码 2（不推断具体芯片型号）。
- 当前第 2 档，X/Y 均为 800 DPI；五档为 400、800、1600、3200、6400，X/Y 相同。
- 回报率 1000 Hz；读取时电量 23%，未充电。
- debounce 原始设置为 5、LOD 为 2、Motion Sync 关闭、Angle Snapping 关闭、Angle Tuning 为 0、休眠设置为 5 分钟。五个按键均读到基础映射，DPI 颜色及涟漪/竞技/滚轮设置也完成读取。
- 三个宏槽的 size GET 均返回 `A2`，两次读取共 6 帧。驱动保留原始回复，输出宏功能不可读提示；没有推断为空槽，也没有进入宏内容或跨配置引用读取。

先用固定基础查询执行 9 次 GET（含前后身份复查），再通过生产 `createKooneSession.connect()` 和 `read()` 执行 56 次 GET。56 个回复中 50 个 `A1`、6 个宏查询 `A2`。两次核心状态完全一致。桥接进程退出 0，原生 `hid_close` 完成后保存关闭标记，非独占模式和关闭状态均确认。

前次 A4 原始捕获保留不变。唤醒后查询成功只能说明这次读取成功；尚不能确定此前 A4 的协议含义。

## 验证方式与边界

Python hidapi 桥接先 `hid_init()`，再启用并核验非独占模式，仅打开唯一匹配的配置接口。独立 agent 静态审阅了初始化、白名单、边界和关闭路径；其指出的结果状态问题已在执行前修复：关闭失败或子进程未正常退出均记为 incomplete。

发送端只允许精确的基础/性能/按键 GET 帧和有界宏 size/content GET：槽位 1–3、偏移与长度不超过 1024 bytes、单次内容读取 1–50 bytes，整个 64 字节帧及尾部必须符合布局。离线 guard 检查 47 个合法与 47 个非法样例通过；所有 SET、分配、删除和绑定请求被拒绝。完整调用次数上限为 512；外层进程组有 60 秒总时限。响应关联与解码由未修改的生产 session 执行，桥接层仅验证 feature envelope 并保存真实字节。

这验证的是生产协议逻辑通过原生传输的读取行为。WebHID facade 的 report 描述来自原生 descriptor 校验后的规范化映射，并非本轮浏览器 WebHID 选择器验证。返回状态中原有 `hardwareVerified` / `writeMode` 字段属于现存运行时能力标记，不表示本轮验证过任何设置写入。

随后将 56 个真实请求/回复严格离线回放给同一生产 session：两次返回状态与实机快照逐项一致，全部帧消费完毕，未补造回复，宏 A2 限制保留；回放退出 0、无物理 I/O。

## 证据

- [固定基础查询捕获](../../research/artifacts/koone-awake-base-readonly-20261011.json)
- [完整生产读取原始帧](../../research/artifacts/koone-production-readonly-20261011.json)
- [两次解码快照与关闭记录](../../research/artifacts/koone-production-readonly-result-20261011.json)
- [严格离线回放结果](../../research/artifacts/koone-production-readonly-replay-20261011.json)
- [总验证机器记录](../../research/artifacts/full-validation-20261011.json)

原始帧 SHA-256：`0e797fdc9c90a38f9c619c81c60a533ef55c81ba4dd615f6dd7108766c714738`。本轮只补全该接收器、当前固件与当前状态的读取证据；宏内容、设置写入、断电保持及其他设备/固件仍未在本轮验证。
