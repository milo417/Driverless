# Return07：三条独立配置功能的接入

本轮在三个既有协议分支、四个明确命名的有线型号上补齐配置功能。没有新增 USB 候选或扩大身份匹配范围。产品变更集中在五个 codec/session 文件，复用现有统一控件和事务，新增37项针对性测试及四个实际 React 挂载交互场景。

当前项目仍有 `lib/protocols/endgame-session.ts:195` 的既有 TS2322。该单位修正属于已经明确停止的请求，本轮未修改。独立功能的验证成功不构成整个项目编译通过或发布就绪。

## SteelSeries Rival 3

边界为有线 `1038:1824`、既有 `FFC0:0001` 通道及固件版本回复 `51 00`，对应0.81。其他型号和固件保持尚未确认。

新增 `encodeSteelSeriesDpiTable` 和 `setDpiTable`。用户可以在统一 DPI 面板编辑整个表、添加档位、删除末档并保存全部。支持1至5档，200至8500 DPI，步长100，双轴同值。删除后的休眠档位编码继续保留；当前活动档必须留在新表中，切换活动档仍需显式操作。

第一轮核对 `steelseries-round2.md`、研究记录和既有单档事务。第二轮核对原始固件完整 SHA，并对文件偏移 `0x1108..0x1154` 的表写入、`0x1230..0x1268` 的读取区间、`0x11a4..0x11b4` 的保存分支做静态反汇编。GET区间包含返回后的少量导航字节，语义结论只使用实际读取分支。GG的设备声明同时明确了档数和五个编码槽。

两轮结果一致：原有 `0B` 本就携带整个表；本轮补齐 UI 和保存入口，并保留非线性 DPI 编码。事务先确认新的完整读取与显示快照一致，发送一次 `0B`，独立读取确认运行值后发送一次 `09`，随后再次读取确认。没有将传输成功或写后回显当作独立验证。断电持久化仍需实机验收。

代码：`lib/protocols/steelseries-codec.ts:49`、`lib/protocols/steelseries-session.ts:137,171`。新增测试：`tests/hid-steelseries-table.test.mjs`。

## Corsair NIGHTSWORD RGB

边界为有线 `1B1C:1B5C`、既有 `FFC2:0004` 的64字节 Feature 0通道，以及独立身份读取和配置快照。先前清单中的 `Corsair NIGHTSWORD` 保留为缩写别名，不增加型号计数。

新增每个已启用编号档1至5的 RGB 指示颜色编辑。控制组使用真实档号，即使启用掩码不连续，也不会把第三档显示成第二档。Sniper为槽0，本次不编辑该槽，不自动启用未启用的档位。

第一轮检查既有配置读取、单档写入和统一颜色控件。第二轮回到保存的原始上游读取记录、写入探测和协议记录，独立解码两组共12条档位回复。它们属于原始设备证据，不能被称为本次执行了完整 iCUE 程序分析。原始记录保留固件3.41和bootloader3.08的上下文。

GET的DPI值为大端，SET为小端；RGB位于9至11。新增颜色编辑复用已有完整档位编码器，只改变所选 RGB，保持两条 DPI 轴、Sniper、其他档位、活动档、启用掩码和其余已读取配置。保存后重新发GET获取完整双快照，不能依赖SET回复。

这些设置只作用于当前运行配置，板载持久化未接入。iCUE在自身的配置切换或重新连接流程中可能再次推送配置。本次新颜色操作使用模拟设备验证，没有新增 Driverless 实机颜色验收记录。

代码：`lib/protocols/corsair-session.ts:113,155`。新增测试：`tests/hid-corsair-colors.test.mjs`。既有Corsair测试的一条整体设置组缺失断言调整为检查LOD组缺失，未知LOD与其他设置的行为断言继续保留。

## Zaunkoenig M2K 与 M3K

分别限定有线 `0483:A3CF` 和 `0483:A462`，保留原来的 `FF00` Feature 2/3通道、`parawizard new v0.8` 固件族和型号配置值域。M2K的DPI为100至12000、步长100；M3K为50至20000、步长50。

原有清单确认了六个普通配置参数中的五项。本轮从保存的完整官方HTML独立核对USB输入绑定、普通写入与回读、六字段解析和组装，补齐USB速度配置参数。只修改配置字bit13，保留其余位和此前存储的回报率索引；Feature 3的第二个16位字保持0，不发送恢复出厂控制。

全速配置对应1000 Hz选项；切回高速后恢复按保存索引提供1000、2000、4000或8000 Hz。界面显示来自配置字，不能把它当作测量实际USB总线协商速率。遇到断连、超时或不一致的独立回读时不会发布成功或自动重试；重新连接后的实际状态仍需验证。

两个型号的固定原厂页所列普通参数现在均已接入：DPI、回报率、LOD、直线修正、交换左右键、USB速度配置。测试逐个通过统一分发执行这六项，并验证最后配置与回读。这个6/6描述限定来源中的普通参数；恢复出厂单独排除，来源未列出的宏、多档和电源功能保持尚未确认。它不能换算为两个全功能实机认证型号。

代码：`lib/protocols/zaunkoenig-codec.ts`、`lib/protocols/zaunkoenig-session.ts:108,149`。新增测试：`tests/hid-zaunkoenig-usb-mode.test.mjs`。

## 验证与材料位置

证据根为 `output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return07/`。

`steelseries/TABLE_SOURCE_PROOF.json`、`corsair/COLOR_SOURCE_PROOF.json`、`zaunkoenig/USB_MODE_SOURCE_PROOF.json` 保留原件路径、完整SHA、实际阅读范围及两轮比较。`PACKAGE_FEATURE_PROGRESS.json` 按三个限定功能记录实际工作，没有把它们标成三个整包完成。

`validation/new-features-final.json` 记录37/37。`MOUNTED_CONTROL_RESULTS.json` 记录实际React挂载后的四个操作场景，覆盖先编辑草稿不写入、显式保存、独立回读、忙碌锁定和保存后状态。DOM环境使用单独本地测试目录中的jsdom26.1.0，安装时禁用安装脚本，没有改变根依赖声明。挂载验证不包含真实浏览器布局或物理设备。

`CHANGESET.diff` 只包含相对本轮开始时的精确改动。生成前在内存中恢复并校验了旧文件SHA，没有回写或回退产品文件。完整旧任务及未提交成果继续保留。全项目回归的实际状态以独立回执为准；任何超时、既有失败和编译错误均不能由37项通过替代。
