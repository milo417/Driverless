# Pulsar eS Xlite 灯光链路待接入

Return06 分析对象为既有 vMouse 分支，3710:9604有线及3710:5602接收器，实际鼠标PID必须为9604，FF05:0001 Feature14、63字节配置通道。大小、别名和其他Pulsar型号没有从这些端点推导。

先阅读当前codec/session、已有写入报告和合成设备测试，再对完整保存的原件 .mouselab-local/pulsar-ninjutso-write-support/pulsar-vmouse.js 核对SHA。253467字节，SHA256为a27c8ce5976e7a4e7b386caf9f32035f8134d3e6c7bbbca941c926c78ba190bc。静态读取的原函数和UI调用位置在 return06/pulsar-axes 与 return06/pulsar-lighting/SOURCE_CALLS.json，没有执行厂商JS。

原厂帧头A5、命令、操作、长度，63字节。鼠标灯光GET31返回开关和亮度；SET31用操作2、长度2、开关及亮度。亮度UI和序列化范围为1到10，不能换成百分比。接收器灯GET30长度1，SET30长度1。原页面把接收器读取放在已连接接收器条件下，因此没有把该能力推广给有线鼠标。

现有运行时没有这两个GET和SET。已加入13项测试覆盖精确帧、无效值、可选GET隔离、超时终止、同一次显示快照绑定、独立读回、其他设置漂移、取消和隔离组件渲染。第一次执行1/13通过，12项失败。由于实际产品接入补丁被拦截，失败保持未解决，不能记为已实现。

被拒补丁还包含一次Endgame新轴字段的类型标签修正，该项同样未应用。完整停止范围见 output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return06/LIGHTING_AND_UNIT_PATCH_STOP.json。没有拆分重放或改用其他工具实施。

已有Pulsar DPI、档位、回报率、LOD、Motion Sync、角度及DPI颜色功能没有被本项分析回退。当前项目的编译问题和新的失败测试会在最终交付分别列出。
