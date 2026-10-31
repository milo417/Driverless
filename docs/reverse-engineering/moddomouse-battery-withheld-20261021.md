# moddoMOUSE Feature 4 电量：暂不开放

121项静态检查与26段原始/当前源码证据核验通过，主执行者另核对12份源输入、9份交付文件并实际复跑。结论是暂不加入标准电量会话。原始主机代码读取Feature4的四个无符号字段：capacity、capacityMode、batteryStatus、chargerStatus；它没有解释capacityMode，却将所有超过100的capacity截成100%。这不能证明任意模式下的原始字节就是百分比。

主机枚举将44解释为充电、45放电、46充满、47放空（十六进制），charger位也有命名。但保留材料缺少设备端Feature4生成与GET派发实现，无法核验单位、未知值、副作用和版本范围。Arduino库的四字节I2C结构是电压16位、容量及位字段，布局不同，不能用其百分比/255未知规则解释HID。原始消费者也没有验证完整返回长度；现有注册匹配器只限定Feature2/3/10/13，尚未核准Feature4的尺寸和唯一所属接口。

保持现有研究用原始解码器，不展示推测百分比或充电状态。下一步需要设备端原始生产者、capacityMode转换与实际报告布局/身份绑定，且不能借用Sleep Timeout的1.2.0门槛。未修改运行时、执行厂商程序或访问真实硬件。

[机器可读结果](../../research/artifacts/moddomouse-battery-withheld-20261021.json)
