# 主流品牌重新核对与实际接入 — 2026-09-09

本批按当前官方网页驱动、完整 OpenMouse mouse-protocol 源码和原生开源驱动重新检查，完成四条实际接入路径。当前注册表共有 **19 个运行时组件、371 个唯一 USB 端点候选**；比上一批增加 3 个组件、102 个端点。USB 端点包括有线/接收器、共享传输与版本变体，不等于独立型号或实机通过数量。

| 品牌 | 本批实际改动 | 范围 |
|---|---|---|
| Logitech | HID++ 接收器逐槽探测、实际鼠标身份、USB 管理地址回退、8061 高回报率、软件/板载控制模式 | 7 个接收器与 6 个新有线端点；DPI/回报率按实际功能表开放，当前配置修改，不写板载配置扇区。见 [具体来源和实现](logitech-receiver-runtime-20260909.md) |
| Pulsar | 新 cMouse 会话，按实际 CID/MID 选择 x1、3950、3955 三种格式 | 62 个官方 USB 候选；DPI/逐档、活动档、回报率、RGB、消抖、Motion Sync、直线修正。独立 Y 保留，未知可选控制不影响基础设置。见 [具体来源和实现](pulsar-cmouse-20260909.md) |
| MCHOSE | M HUB Feature11/12 实际 GET06 身份与 GET67 全配置、对应 SET 操作 | 19 个型号定义、26 个端点；原系列 VID **5253** 与新系列 **3837**。DPI X/逐档、活动档、回报率、消抖、休眠、LOD、Motion Sync、直线修正。保留独立 Y、另一连接的配置、按钮和未解释字节 |
| Corsair | NXP Feature0 GET/SET 会话 | NIGHTSWORD RGB 1B1C:1B5C；编号 DPI 档、活动档、直线修正和原始抬升等级；读取回报率/固件。保留独立 Y、各档 RGB、Sniper 槽与其他配置 |

## MCHOSE 来源与关键修正

重新下载的 [官方 M HUB bundle](https://www.mchose.com.cn/assets/purify.es-DfJclCKp.js) 为 7,739,072 字节，SHA-256 `ec61056f775349abd7e650466836c714d026d36ef314ef6b70b0de5d563e70b7`。官方 picker 的十进制 `21075` 对应 `0x5253`；旧版 M7/L7/A7 与共享接收器不能错误写成 `0x5233`。型号表包含 M7、L7、A7、A7 V2、A7X、K7、AX5 的具体变体与连接限制。

[上游 A7 V2 Ultra+ 实机记录](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/docs/mchose-protocol.md)补充了 GET06/GET67 的 USB 和接收器事实：GET06 的连接模式在高三位、在线状态在 bit4；GET67 的有线索引在 byte1、无线索引在 byte2，回报率在高半字节、DPI 档在低半字节。传输字节按位反相。普通 LOD 使用原始索引1/2，Ultra 使用0/1/2，不将两套索引混用。

实现通过实际型号与连接限制生成能力，不要求特定固件版本。设置在调用时绑定显示快照，写前读取完整配置；写后重新核对实际配对身份和完整配置。重复读取不等于具有随机数认证的设备响应。

## Corsair 来源与关键修正

[上游 NIGHTSWORD 实机记录](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/captures/corsair-nightsword/PROTOCOL.md)明确修正了 NXP 的读取与写入差异：GET 的 X/Y 为大端，SET 为小端；写 DPI 记录还必须带回 RGB。Feature0 数据为64字节；GET 回包核对请求字段，有限重试过期字段，SET 后通过新 GET 判断结果。

GET `0E 01` 返回身份/固件/回报间隔，`0E 13 05` 为启用掩码，`0E 13 02` 为当前档，`0E 13 D0..D5` 为各槽配置。编号槽1–5只编辑已启用槽；槽0保留为 Sniper。当前 Sniper 状态允许编辑已保存的编号槽，其轴向提示由每档 `stageAxes` 决定。

抬升只展示设备原始1–5等级，不编造毫米或低/中/高映射。回报率 SET 会引起 USB 重新枚举，当前仅显示回读值。没有写入设备存储保存命令，标记为活动配置修改。

## 还可以继续推进的范围

主流品牌仍不能整体标成“全部型号、全部功能已支持”。已有库的支持页面包含产品标签，真正可运行的驱动还要看实现与命令。新取得的 ASUS/ROG、Roccat 原生读写源码是明确的下一批输入；雷柏官方网页也有完整读写入口，可按具体协议家族接入；HyperX、Zowie 的当前证据和缺口见 [逐品牌源码入口](mainstream-source-map-20260909.md)，不能从目录标签推导完整支持。

## 验证

本批单次最终回归 **272/272 通过**，TypeScript、定向 ESLint、VPS 构建、派生覆盖清单与研究清单检查通过；实际工作台的 **7 组合成 HID 场景**均完成设置与回读。代码/测试指纹见 [最终验证清单](../../research/artifacts/mainstream-recheck-20260909-validation.json)，浏览器结果见 [验证目录](../../output/browser/mainstream-recheck-20260909/README.md)。自动化使用合成 HID 设备；真实浏览器运行实际工作台与实际会话代码，逐项确认连接、修改和独立回读。没有新增真实鼠标验证，也没有将上游设备记录算作本项目硬件验收。
