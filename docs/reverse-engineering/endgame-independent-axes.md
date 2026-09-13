# Endgame 独立存储轴编辑

Return06 在五个已限定的有线型号中加入了存储档位的独立 X/Y 编辑：OP1 8K 3367:1964、XM2 8K 3367:1966、OP1 8K v2 3367:1978、XM2 8K v2 3367:1980、Purple Frost 3367:1976。没有增加 USB 候选或宣称新的商业型号覆盖。

## 当前交付限制

新编解码、会话路径和统一设置组通过了103项选定测试，包含新增独立轴、原有设置和既有静态数据夹具。然而当前完整 TypeScript 检查失败，位置为 endgame-session.ts195：设置字段使用了尚未在共享类型中声明的 DPI 单位。同一项修正与 Pulsar 灯光补丁一起被拦截，没有应用或等价重试。因此这项新增能力仍属于已测试的实现草稿，当前工作树不能标为编译通过或发布就绪。

证据位于 output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return06/validation/endgame-axes-green-02.json 和 types-after-block.json。精确停止范围见同级 LIGHTING_AND_UNIT_PATCH_STOP.json。旧 Return05 的成功结果仅作历史基线。

## 两轮来源与比较

先核对现有 codec/session 和 Return05 的 XM2_8K_SOURCE_COMPARISON、V2_CONFIG_CODEC_COMPARISON、RAW_CLIENTS，再读取五个完整保存的 PE 原件并核对 SHA。OP1 v2 同时比较了原始 ZIP 内的成员。只进行静态 PE 读取和 Capstone 解码，没有执行或模拟厂商机器码。

原件 SHA：OP1 为128478d3df9fba11971972aa8beeb8a80592dc31da04546feca6138737127069；XM2 为580a47db784a535dc72d051c7f4c2cb8c9907898fd08061d3c0ce54e2b3c7dfe；Purple Frost 为b387001b6fb5e6655a7a4cf36c157e7028b222a9b03677848179c7fef7bcd1ed；OP1 v2成员为e0494dd635e0029fcac1a90e6fa09b00f3ab72d3cfd2abf33e33425153c36c4f；XM2 v2成员为57b6f1d00eef03b82cf0df1034dac94db2e4e4dd4f4752d15e5a43a9c53f9195。

旧版完整打包函数0x404d20..0x405013和两个v2的0x4042d0..0x4045dd逐项保留在 return06/endgame-axes。存储体35+5*i是独立轴标记，其后两个LE16分别保存X和Y。旧OP1应用路径0x4125b7..0x41266b把显示值复制进相应结构，再比较轴值产生标记。两款v2的0x410cc7..0x410cf9及0x410ce7..0x410d19独立确认第一档的比较和标记。

发现旧OP1第四档路径0x412658..0x412664比较的是第三档的UI值。当前编辑器按实际选中档位的X/Y计算标记，测试覆盖第三档相等、第四档不同的情形，避免复刻这个串档行为。初期线性导航和局部定位存在未对齐结果，它们仅作导航产物，不作为新的语义结论。

## 编码和用户操作

只开放已有启用档位。保存值相等时写标记0，不相等时写1。每次只修改所选档位的五个字节，保留启用档数、其他档位、全部未知字节以及原有型号特定传感器设置。既有单值编辑仍将两个轴设为相同值。

完整事务复用显示快照绑定、两次新读取、一次A0保存、A1状态读取、两次独立完整配置回读。所有1024字节都必须等于预期；取消、外部修改、忽略写入、其他字节漂移和排队陈旧编辑不能发布成功。

两款v2仍严格使用10/50分段DPI值域；Purple Frost和旧版仍保留各自的50步长、LOD和Motion Sync规则。没有添加活动档位猜测、档数编辑、配对、固件、按钮或宏功能。

完整原件的语义分析没有因这些已核对函数而完成。硬件验证、持久化和实际描述符兼容性仍未确认。
