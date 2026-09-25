# 协议研究与可用能力记录 · 2026-09-08

本次已有可操作成果：KO-ONE 指定固件的有线参数扩展、HID++ 动态协议协商，以及真实浏览器录制与本地导出。其余大部分成果是静态协议事实、来源索引和待验证候选。下载包、方法、目录行、协议族均不能相加成为支持型号数，也未完成所有主流驱动逆向。

下表来自 [研究总索引](../../research/protocol-extraction/index.json)，其中 `lineage` 保存各输入文件的 SHA-256 与字节数。表中静态研究本身新增硬件验证型号和运行时适配器均为 0；KO-ONE 实测单独计述。

| 独立维度 | 本次结果 | 实际含义与缺口 |
| --- | --- | --- |
| 已冻结网页语料 | 17 路线、523 资产、49 条审核事实 | 501 JS、1 WASM、21 配置；602 传输调用点、1,576 操作名候选不等于已解码命令 |
| 原生驱动包 | 18 包、13 品牌、26 条审核事实 | 17 条操作事实来自 3 包；1,790 来源已校验，其中新提取 1,699；多个安装器仍未解包至设备模块 |
| 选定缺失官方源 | 6 品牌、302 文件、9 条审核事实 | Akko、Rapoo、EWEADN、VAXEE、Razer、Zowie；VAXEE 未取得 payload，另有 157 品牌未检索 |
| OpenMouse 固定版本 | 345 目录行、28 协议族、14 条手工事实 | 49 注册项、363 过滤器、405 方法定位、118 源文件；均非本地支持总数 |
| KO-ONE 扩展实测 | 4 类新参数、8 次写入/恢复、109 项检查通过 | 指定有线固件/profile；仅实测值转换有物理证据 |
| KO-ONE 按键实测 | 5 键读回、侧键4写入/恢复、52 项检查通过 | 基本鼠标动作；不包含宏、键盘动作或 DPI 专用键 |
| 浏览器录制 | 184 / 124 / 164 帧，三份已导出 | DPI、LOD、Motion Sync、侧键修改/恢复；刷新草稿恢复通过，尚未上传 |

KO-ONE 当前 [会话实现](../../lib/protocols/koone-session.ts) 有线提供 **10 类调整**：每档 DPI、切换活动档、回报率、LOD、去抖、Motion Sync、角度吸附、角度调整、休眠时长、基本鼠标按键映射；接收器只开放 DPI 与回报率。范围为 `373e:006a/006b`、固件原始字节 `1,7,1,14,0,106`、profile 1；旧 profile 0 或其他固件保持只读。有线新参数经过前读、完整设置比较、写后读回；休眠关闭 sentinel 不开放时长写入。范围端点来自源码，不表示逐值实测，更不保证断电持久化。

[扩展原始证据](../../research/artifacts/koone-wired-extended-verified-20260908.json) 与 [审核记录](../../research/artifacts/koone-wired-extended-review-20260908.json) 固定其 SHA-256；实测为 Motion Sync/吸附 `false→true→false`、角度 `0→5→0`、休眠 `300→360→300 秒`。[浏览器审核](../../research/artifacts/koone-wired-browser-capture-review-20260908.json) 对应 184 帧及导出 SHA。真实录制上传被自动审批要求对**确切 payload 与目的地址**明确授权，尚未执行。私有录制 API 已通过合成数据测试；本次未部署生产服务。

[侧键实机审核](../../research/artifacts/koone-wired-buttons-review-20260908.json) 确认五个基本按键的读回及侧键4 `后退→前进→后退`，52项检查通过；[浏览器侧键审核](../../research/artifacts/koone-wired-browser-buttons-capture-review-20260908.json) 再次确认164帧和完整恢复，未监听物理点击事件。没有已知左键时只能先恢复左键；已有唯一左键不能被移除。未知原始按键类型不开放编辑。

录制工具已补上可复用的离线步骤：人工选择帧，生成逐字节差异与连续变化区域，保留原始SHA及标签；不从差异自动推定命令、单位、校验或写入能力。[Motion Sync例子](../../research/protocol-extraction/capture-diffs/koone-motion-sync.json) 与 [DPI例子](../../research/protocol-extraction/capture-diffs/koone-dpi-stage1.json) 可供后续人工复核。

不在型号数据库内的 Logitech 端点，可以先凭 `046d`、唯一双向 `FF00:0002`、`report 0x11 / 19 字节`进入有限协商。排除已知接收器和显式蓝牙身份后，仍保留 `connection=unknown`；Root 随机回声、动态 `2201 v0/1`、单传感器、完整 DPI 范围与当前/默认值全部成立，才提供实验性标准 DPI 写入及读回。只有 `8060` 回报率特征不足以证明 DPI 能力。不扫描接收器槽、不切换 onboard host mode；其他未知协议不能靠 VID 或目录标签自动写入。详见 [发现策略](protocol-discovery.md) 与 [独立来源审查](../../research/protocol-extraction/openmouse/hidpp-discovery-review.json)。

重要纠错：KO 有线实际目标是 2；profile 1 的活动档为一基索引；LOD `0x87` 表示 0.7 mm。HID++ 的 C07D–C094 是 descriptor 缺失时的回退范围；DPI 当前值 0 应使用返回的默认值，未终止列表不能冒充完整范围。OpenMouse 的共享 GearHub/Endgame 接收器身份不能直接猜型号，缓存值或条件 no-op 不能算设备读回。

OpenMouse 从 `eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf` 更新到 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`，目录 340→345；13 个语义未变的审核引用已迁移。版本、归档/文件 SHA、字节区间见 [比较报告](openmouse-comparison.md) 和 [事实表](../../research/protocol-extraction/openmouse/reviewed-facts.json)。HID++ 审查固定 Solaar `e7304c4c451cc9bb4f206a914844525e67856a28`、libratbag `b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21`。OpenMouse 协议仓库许可未声明，本次只提取事实，不复制其驱动实现。比较报告中的早期后续建议，以当前发现策略为准。

Fable 第一轮仓库审计已完成并修复；第二轮完整仓库审计被自动审批要求明确文件传送范围，尚未执行。安全替代的 [Fable 5.1 通用优化方案](../../research/notes/audit/public-hid-design-fable-5.1.md) 已完成，不读取项目代码或实机录制，也不等同仓库审计；取舍见 [修复记录](../../research/notes/audit/protocol-audit-resolution.md)。获得批准后再完成第二轮；随后补真实未知 HID++ 协商证据，按型号补设备模块及读写恢复录制，再推进宏及更多按键动作。不得从同厂、同芯片或方法存在推定兼容。

以下命令复查仓库产物及假设备测试，不操作物理 HID：

```sh
npm run research:protocols:check
npm run research:check
npm run driver:coverage:check
node scripts/research/build-capture-hook.mjs --check
node --test tests/openmouse-import.test.mjs tests/hid-runtime.test.mjs tests/hid-koone.test.mjs
npm run test:capture
```

最终检查：完整JavaScript/API回归415项（414通过、1项真实PostgreSQL因未配置测试库跳过），新增离线工具15项通过；Python35项通过。TypeScript、相关代码ESLint、SSR/VPS/Edge构建通过。详见[验证记录](../../research/notes/audit/protocol-final-verification.md)。

原冻结pipeline的运行时代码保护仍因后续有意修改而拒绝通过；没有改写旧基线。[历史验证记录](../../research/protocol-extraction/frozen-pipeline-verification.json) 复核8个输入、693个资产文件及3份JSON输出，另列21个当前代码差异，未认可替代哈希。这证明采集快照内部一致，不表示当前运行时代码等同当时快照。
