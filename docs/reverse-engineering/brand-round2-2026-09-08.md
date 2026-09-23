# 八品牌官方驱动复查与第二轮逆向

本轮重新查找并下载官方网页资源或桌面安装包，完成静态拆包、协议核对和本地实现复审。新增的运行时范围是 **SteelSeries Rival 3 有线**与 **Keychron Nape Pro 轨迹球**，共三个 USB 候选端点。它们仍是实验性控制，未进行本轮实机验证。没有执行厂商安装程序、升级固件或向设备发包。

后续的[全量组件研究](component-harness.md)将当前目录、历史 OpenMouse 和 EloShapes 发现清单接入统一入口，按协议族复用检查；同时继续推进 MCHOSE、Glorious 和 Attack Shark，保留六个详细证据分支。以下保留第二轮当时的结论，后续新增证据与解析器单独记录。

## 各品牌结果

| 品牌 | 实际取得和检查的来源 | 结果与边界 |
| --- | --- | --- |
| 游狼 G-Wolves | 官方 2024-03-20 Windows 驱动，.NET IL、HID 调用和内嵌型号表 | 恢复 Feature 0、65 字节原生帧与 DPI 表格式；这些旧型号 PID 不能证明当前 HTX Ultra 或共享接收器适用，维持已有 HTX Ultra 有线范围。[证据](gwolves-native-round2.md) |
| Glorious | CORE 2.1.21 Windows 安装包、2.1.3 macOS 镜像和旧版 1.1.36；静态恢复 Inno 7 与 Electron 资源 | 找到 Eternal 的真实配置 GET 和 123 字节 profile 编码；活动 profile、多个接口关联及完整字段保留仍缺证据。新增纯研究 codec，未接运行时。[证据](glorious-core-round2.md) |
| 赛睿 SteelSeries | GG 118 官方 Windows 安装包、106 份鼠标设备声明、Rival 3 与 Aerox 3 固件 | Rival 3 `1038:1824`、固件 `0.81` 新增逐档 DPI 和回报率调节；Aerox 3 保留研究状态。[证据](steelseries-round2.md) |
| 迈从 MCHOSE | 官方 M HUB 网页及实际协议 bundle | 确认 A7 V2 Pro 有线 USB 候选 `3837:4018`、63 字节完整配置和低半字节字段顺序。E5 通知报告与严格型号确认未闭合，未开放写入。[证据](mchose-round2.md) |
| Keychron | Launcher 1.4.8、Nape Pro 产品 API、v3 配置和 Link-KM 接收器定义 | Nape Pro `3434:0440` 与经过 B2 唯一活动设备检查的 `3434:D026` 接收器可实验性修改 DPI 档位及当前连接回报率，保留另一连接的值。[证据](keychron-atk-vgn-round2.md) |
| ATK | 当前 V Hub bundle 与本地已审阅版本对比 | 发现主 bundle 已变化，保留旧固定版本的证据，不把新版本哈希冒充为已完成同等审阅。本轮修复共享 EEPROM session 的排队快照授权问题。[证据](keychron-atk-vgn-round2.md) |
| VGN | 当前 V HUB bundle 与此前固定版本比较 | 当前资源与已审阅文件一致；沿用既有型号与内部身份校验，应用相同排队快照修复。[证据](keychron-atk-vgn-round2.md) |
| Attack Shark | Controlhub 网页与官方 X3PRO 3.2.24 Windows ZIP/NSIS/Electron 文件 | 区分 Controlhub、X3PRO `3151:402A` Pan1080、X3PRO `3151:503A` CH585 三种路径；同名 X3PRO 命令不同，不能套用 ATK/VGN session。未扩大运行时。[证据](attackshark-round2.md) |

VGN 和 Attack Shark 是本轮分别核对的品牌，不能把两者名称或协议合并。上表链接均包含官方入口、原文件 SHA-256、定位证据和未解决的问题；安装包保存在被忽略的本地研究目录，未提交厂商程序。

## 实现与复审

Rival 3 的官方声明把 `04 00` 写成回报率查询，但固件表明 `04` 实际是设置命令。新实现采用固件证实的 `14 00` 查询，检查完整 DPI 表及 DCPI，再做两次一致的独立读回。保存请求后的 RAM 回读并不证明断电持久化。

Nape Pro 使用独立的 `FF60:0061`、report 0、32 字节通道，与现有 M6 的 `FFC1` 接口分开。接收器必须通过 B2 返回恰好一个活动的 `3434:0440`；不能凭 Link-KM 的名字接受其他配对设备。快照包含固件、层、方向、全部已启用 DPI 档位和两种连接的回报率。官方流程没有强制设置 ACK，写入成功以之后的完整硬件 GET 为准。

ATK/VGN 原有的排队修改会在执行时才取得授权快照，可能使用先前排队刷新或写入更新后的状态继续修改。现在在用户调用时复制已显示快照，并在执行和设备预读时分别比较。两个回归场景先在旧实现上复现失败，再验证修复；独立复审另检查了五次正常 awaited 修改均可成功。

目录、公共连接入口和覆盖报告已同步候选。产品页仍显示“实验性调节”，没有把源码推导或合成测试标成实机支持。Nape 的方向目前用于读取和状态保留，没有开放方向或层切换。

## 数据来源与审计状态

兼容目录保留 345 条 OpenMouse 来源记录和 249 条厂商来源记录。594 是来源记录数，不是独立型号数。EloShapes 用于型号线索和少量产品图，尚未导入其完整规格库；详见[数据来源](../upstream-data.md)。

本轮具体检查结果见[验证记录](../../research/notes/audit/brand-round2-verification.md)。四代理 [Fable Workflow 实现审计](../../research/notes/audit/fable-brand-round2-workflow-2026-09-08.md)和三代理修复复查均已完成。确认的问题已修复，包括 M6 接收器的 B5/03 唯一活动型号检查、其他家族的排队快照、参数校验和 X/Y 联动提示。全量测试 632 通过、0 失败、1 环境跳过；复查后的最后一处 Endgame 提示补丁另经过定向渲染和构建检查。外部代码审计、本地复审、合成测试和之前的公开 OpenMouse 源码审计分别记录，不能互相替代。
