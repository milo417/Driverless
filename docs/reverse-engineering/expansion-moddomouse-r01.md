# moddoMOUSE R01

状态：可审阅实验模块，未注册。基础配置、五键映射、扩展板映射有完整注入 transport 验证；没有实机、浏览器、持久存储或完整产品验收。

## 固定证据

所有路径前缀为 `.mouselab-local/oem-expansion-20260912/moddomouse/raw/`。清单 `output/reviews/oem-expansion-20260912/moddomouse/SOURCES.json` 的 SHA-256 为 `5e483064ac8025b3d08222bad2e65bd66f92abcc2f0c3c0045f6b308ee1d2c30`。本路核对了其中 57 个原件的长度与 SHA；原件均未执行。

| 原件 | 完整 SHA-256 | 关键依据 |
| --- | --- | --- |
| `3f923ae93c354a59-main.js` | `3f923ae93c354a592cfa6e02378f5f56515f3e10627df7da8d15445e9118624f` | report/layout、clickmap 序列化；991 至 1003 行配置 GET；1161 至 1192 行配置 SET |
| `e33ad0c0b37b02b5-deviceProfiles.js` | `e33ad0c0b37b02b500136ec8768756fe0517a61f6488cf77b452e15a5b9b0460` | moddoMOUSE 参数范围与默认值；default/Titan 分开 |
| `ea8f7e38e434a8e6-templates.js` | `ea8f7e38e434a8e618e84c1c8c8eaae1e6b5140525e7be185d55a6d731fa84ef` | 62 至 69 行五键与键盘选项的确切线序号；32+32 扩展槽 |
| `31b2bdcd3cbca730-firmware.js` | `31b2bdcd3cbca73077e6d455ffc0dbdd1fccce9084519f42a6881e33f44afe82` | 154 至 198 行版本、产品字、PCB revision 与 pair ID；其更新分支不执行 |
| `02fb71bf74f70af2-keymap.js` | `02fb71bf74f70af2ad0d5325a5f8145c6c67f55afb82746c3c6c92901fb03034` | 22 至 43 行完整 128 字节扩展映射 GET/SET |
| `78acaf520e087f7a-55-moddo-hid.rules` | `78acaf520e087f7a25ffedcdb5253c1464afec2ac9e3197f647c052f3953aef3` | USB `2fe3:0001`、`2fe3:0002` 与 BLE 权限线索；未安装 |

官方 GitHub 归档均从实际 ZIP comment 固定 commit，见本路 SOURCE_VERIFICATION.json：

| 仓库 | commit | 角色 |
| --- | --- | --- |
| moddoio/moddoMOUSE-Arduino | `40134ec83b689179883d841aa3f9ae38bd98d399` | 1.2.0 自定义扩展板 I2C 库；32 键状态与设备设置 API |
| moddoio/moddoMOUSE-PCB | `87b2a1c42177a9b10ad3be2929aa647f9c0b4b04` | MainBoard、Front_Default/Extended/Lite/Breakout、Back_Expansion/Lite/Breakout、Side_Lite 等硬件设计目录 |

Arduino 库的 I2C 地址为 0x0a，其轮询枚举、角度宽度与 WebHID 字段存在差异。本批未把 I2C 载荷复制为 HID 报文。PCB 目录和库版本不能充当鼠标固件版本或受支持鼠标数量。PCB 归档根部未发现 README.md，已保留零结果。提供的官方仓库列表没有 moddoHUB 或鼠标主固件源码仓库；网页资源以 SHA 固定，未虚构网页 Git commit。

## 身份与连接

网页选择条件含 VID `0x2fe3`、usage page `0x00ff`、usage 1 与旧 usage 2。udev 文件给出 USB PID 0001/0002，但没有证明其完整接口描述符或与 PCB/接收器的逐一映射。本批不添加自动匹配。

Feature report 3 的载荷前 16 字节含接收器四段版本、鼠标四段版本、两个小端 uint32 产品字。产品字上 16 位是产品类别，后两字节为 PCB major/minor。接下来的两字节是最低板号字段，偏移 18 的 pair ID 为大端 uint32，偏移 22 为额外信息。HID USB PID 与此 uint32 产品字有不同含义。

鼠标产品类别仅接受 `0xa001`；有接收器版本时要求其类别 `0xa002`。`0xc001` Titan 和 `0xd001` 开发板不纳入。鼠标版本全零视为未连接。接收器版本全零仅标注 `direct-usb-candidate`，没有据此声称实机 USB 功能通过。BLE 权限规则也不构成 WebHID BLE 配置可用性证明。

实验写入额外要求完整 23 字节身份载荷，以及鼠标和存在的接收器都处于 1.x 主版本。源码给出 click assignment 的最低版本 1.0.0；本批对所有写路径采用这一保守下限，并拒绝尚未研究的未来主版本。没有验证任意 1.x 固件与任意板号组合的真实兼容性。每次写前与写后都重新读取并比较原始身份、板号、版本、pair ID 和附加字节。

## 完整配置链

`moddomouse-codec.ts` 与 `moddomouse-session.ts` 只接受注入 transport，不调用浏览器或 HID。GET 返回值包含 report ID，按实际 DataView byteOffset/byteLength 读取；SET 载荷排除 report ID。严格拒绝配置/映射的未知长度。

| report | 载荷 | 实现 |
| --- | --- | --- |
| 2 | 11 字节 | 完整配置 GET/SET/独立 GET |
| 3 | 至少 16 字节；写入要求 23 字节 | 身份读取及前后比较，无 SET |
| 13 | 15 字节 | 五个 option，随后五组 modifier/usage；完整图像保持 |
| 10 | 128 字节 | 前后各 32 个两字节逻辑槽；单槽编辑保留其他 126 字节，不推断物理按钮数量 |
| 4 | 4 字节 | 仅纯 codec 暴露原始电量字段，不伪造百分比或加入状态会话 |

配置偏移为 polling uint16LE@0、LOD@2、DPI X uint16LE@3、DPI Y uint16LE@5、invert/swap bits@7、angle int16LE@8、deep sleep@10。DPI 为 50 至 26000、步进 50；轮询为 125/250/500/1000；LOD 为 1/2；角度负 30 至正 30；sleep 字节保留 0 至 255 的原始配置语义，不擅自解释 0 的物理含义。

复制当前 11 字节后只补丁已知字段。invert/swap 仅操作低三位，其余位保持。键位 option 0 至 4 为 primary/secondary/middle/backward/forward，5 为键盘绑定。修改一个按钮时只修改该 option 与对应两字节键码；拒绝删除最后一个 primary。没有源证据的 disabled option 不提供。扩展板修改只影响指定 board/slot；没有 bulk-clear 或 reset API。

每次 read 完整读取 3、2、13、10、3。写入前重复这一过程，比较全部保存字节，确认实例绑定的版本令牌和时效后才 SET。SET 后再次独立读取完整状态。任何 collateral change、旧值返回或身份变化均导致失败，SET Promise resolve 不能直接成为成功。

官方网页的保存/应用动作就是 sendFeatureReport；未发现独立 COMMIT 命令。本批没有添加推测的保存报文。`readback-confirmed` 只证明这次注入接口的独立可读状态；`persistence` 永远为 `unproven`，不能证明断电重连保存。

## 错误与边界

非法输入、过期令牌、跨实例令牌、旧快照以及新鲜读取中的身份变化均先于 SET 拒绝。超时永久关闭实验 session，不继续 GET、不自动重试；迟到完成不会复活旧 session。SET 拒绝或独立回读不符时保留 uncertain 状态，只有已结束的 transport 上新的完整 read 才能重新同步。

未来共享 adapter 必须独占物理连接代次，断开时调用 close，不能将上次缓存或刚刚发送的请求当作 GET 返回。当前乐观比较没有设备端原子 CAS，仍存在最后比较与写入间的并发窗口。默认完整状态要求三个配置/映射 report 都可读；部分固件缺 report 时应先另做能力协商研究，禁止用默认图像填充。

RSSI/信道、加速度 report 15、实时电量会话均未实现。无线 scan/power-off 输出 11、固件 report 5/6/7、配对和擦写全部排除。下一独立任务是对固定 `b2b161b356481714-accel.js` 的 report 15 布局做完整静态读取和版本边界研究；无需碰触上述排除功能。

历史及最终测试记录见本路 DELIVERY.json。RUN03 两个跨实例回归失败有原始日志和当时源码；后续修复引入实例 UUID 绑定的字符串版本令牌。
