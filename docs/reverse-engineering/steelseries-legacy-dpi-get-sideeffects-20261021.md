# SteelSeries 旧系列 DPI GET 的配置 RAM 副作用

2026-10-21。本轮直接核对各型号原厂固件字节，确认普通 Rival 500、600、700、710 的 GET12/GET13 都可能在传感器记录缺失时修改配置 RAM。因此，不能因为命令名为 GET，或连续两次返回一致，就把这两条命令视为无条件纯只读 DPI 查询。

这是静态原件结论，没有执行、模拟或刷写固件，没有真实硬件读写，也没有因此新增 DPI 能力。

| 精确原件 | 独立地址映射 | 原生记录读取路径 | 配置内记录偏移 | 复现结果 |
|---|---|---|---|---|
| Rival 500，0.101 | VA=file+0800a000，由自身复位/初始化/描述符指针核验 | GET13 e2c0→d41c→ce48 | +15e1+6×index | 23 项静态检查、12 段字节 |
| Rival 600，2.52 | VA=file+0800a000，由自身复位/初始化/描述符指针核验 | GET13 fb74→10188，实际创建101c8 | +1745+6×index | 104 项静态检查、2 项源代码算例、31 段字节 |
| Rival 700／710，0.114 | VA=file+0800a000，由自身复位/初始化/描述符指针核验 | GET13 ea4e→10444 | +1599+6×index | 50 项静态检查、13 段字节、两个完整原件哈希 |

表内函数地址为相对08000000的十六进制简写；完整 VA、文件偏移、原件哈希及验证脚本保存在[机器可读证据](../../research/artifacts/steelseries-legacy-dpi-get-sideeffects-20261021.json)。Rival 700／710 两份完整固件仅在普通 USB PID 和产品名中的一个数字处不同，共两个字节；代码相同是全文件比较结论，没有类推到其他型号或版本。

每个型号的相关记录都是25项、每项6字节。查找请求的传感器 PID 失败后，代码寻找空记录，把 PID、第一档原始值0、第二档原始值32、第二档 DCPI=0写入所选配置 RAM；该路径不清除第一档 DCPI。随后查询返回新建记录中的数值。GET12 汇总路径也调用同类查找/创建逻辑。阶段合法性检查发生在查找后，发送无效档位同样不能保证不修改配置。

这些存储目的地属于实际配置区域，不是回复缓冲。没有把 RAM 写入等同于立即保存 flash，也没有证明所有可达状态都已有目标 PID。第一次读取得到的值可能刚刚由读取本身创建；后续稳定重复不能证明它们是用户原先保存或使用的值。

Rival 600 另有独立核验的最小信息候选：固件10、活动档16、回报率14。这三条的资格与 DPI GET 的限制分别记录。Rival 500／700／710 的成功 USB 接收及最小信息命令随后完成下面的原件研究；接收失败边界、单位和运行时生命周期仍未满足本轮准入范围。原件版本字符串也不认证完整固件镜像，所有型号均无实机验收。

各验证脚本位于机器证据记录的任务目录，需要带 Capstone 的项目随附 Python；脚本只读原件数据并生成证据，不执行原厂代码。不同型号、不同阶段的检查数不相加冒充一次全项目测试。

## Independent follow-up

A second analyst reproduced the original Rival 500 and 700/710 checks (23 and 50), then independently pinned all three complete images and 39 raw spans. The parent reran the new 158 static assertions successfully; these include bounds/pointer checks, not 158 distinct behavior discoveries. No material conflict was found. The 700/710 stage comparison instruction precedes allocation stores, but its conditional branch follows all four stores, so invalid-stage allocation remains possible. Independent complete descriptor parsing also preserves each model’s own layout: Rival 500 mouse input is 12 bytes, whereas 700/710 mouse input is 9 bytes. Normal control remains 32/32/578 in each image. This does not close their USB consumer lifecycle or admit a runtime. Machine-readable review evidence is attached to the accompanying artifact.

## Rival 500／700／710 USB 路径后续

自身 SET_REPORT09 到缓冲复制、控制状态 IN 完成、普通 consumer，再到 GET10/14/16 与32字节 IN81 回复的成功路径现已闭合。三个原件完整哈希、39段原始字节、183项静态检查由父级复跑通过。700/710代码等价来自全文件仅两个身份字节不同，两个完整描述符仍分别解析。

Rival 500固件回复65/00，对应标称0.101；700/710回复72/00，对应0.114。活动档分别读取RAM28和RAM2130+9，回报率分别读取所选配置+18d0/+1888。这里确认的是原始字段来源，主机单位与异常值范围未在该阶段推导。GET12/13的配置RAM副作用限制保持不变。

接收路径另有必须保留的边界：500的efbc..efea及700/710的f7e8..f850按剩余请求长度和端点最大包长决定复制数量，局部没有比对实际PMA RXCOUNT；持久请求缓冲没有在每次SET_REPORT前清空。派发仍受控制状态6约束，不能宣称每次失败都会派发旧数据，但当前证据也不能证明短包/失败时绝不复用旧字节。WebHID发送完整32字节后，这种硬件异常历史是否可达仍未知，没有实机故障复现。

因此本阶段仍不注册500/700/710运行时。机器证据新增 `usbRouteFollowup500700710` 保存完整来源、实际回调链、解析结果与限制。
