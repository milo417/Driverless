# Driverless

多品牌鼠标与 VIA 键盘的网页配置工具。浏览器通过 WebHID 直接连接本机的鼠标、接收器或键盘，按精确的 USB 身份和 HID 描述符选择协议驱动，读取当前设置，并在支持的设备上逐项写入、独立回读确认。无法识别的设备可在用户同意后提交描述信息，进入支持数据库和研究队列。

Driverless 是免费的公益项目：浏览、连接、使用已开放的功能和提交设备资料都不收费。线上地址：[driverless.click](https://driverless.click)。

| 页面        | 用途                                                   |
| ----------- | ------------------------------------------------------ |
| `/`         | 首页                                                   |
| `/mouse`    | 鼠标配置工作台；`/mouse?demo=1` 是不连接设备的完整演示 |
| `/keyboard` | VIA 键盘工作台；`/keyboard?demo=1` 是独立演示          |
| `/support`  | 设备目录，按型号列出支持状态和功能                     |
| `/docs`     | 中英文使用文档                                         |

旧地址 `/app`、`/devices` 分别永久跳转到 `/mouse`、`/support`，保留查询参数。

## 支持范围

下表由 [`scripts/product-facts.mjs`](scripts/product-facts.mjs) 从代码生成。

<!-- product-facts:start -->
<!-- 由 scripts/product-facts.mjs 从代码生成，请勿手改。更新：node scripts/product-facts.mjs -->

| 项目                         |    数量 | 来源                                                                                                                     |
| ---------------------------- | ------: | ------------------------------------------------------------------------------------------------------------------------ |
| 已注册的鼠标驱动             |      31 | `MOUSE_DRIVERS`，[registry.ts](lib/protocols/registry.ts)                                                                |
| 驱动下的适配器               |      37 | 各驱动的 `adapterIds`                                                                                                    |
| 精确 USB 接口候选（VID:PID） |     449 | `ADAPTER_CANDIDATES`，[adapter-metadata.ts](lib/protocols/adapter-metadata.ts)                                           |
| 其中可写 / 只读              | 446 / 3 | 候选的 `writeMode`                                                                                                       |
| 公开目录来源记录             |     594 | [openmouse-catalog.json](data/upstream/openmouse-catalog.json)、[vendor-catalog.json](data/upstream/vendor-catalog.json) |

<details><summary>按驱动统计 USB 接口候选</summary>

| 驱动                 | 适配器                                                                               | USB 候选 |
| -------------------- | ------------------------------------------------------------------------------------ | -------: |
| `valkyrie`           | `valkyrie-m5-config`                                                                 |        3 |
| `scyrox`             | `scyrox-config`                                                                      |        5 |
| `darmoshark`         | `darmoshark-config`                                                                  |       16 |
| `incott`             | `incott-gseries-config`                                                              |        2 |
| `pwnage`             | `pwnage-stormbreaker-v2`                                                             |        8 |
| `aula`               | `aula-native-eeprom`                                                                 |        4 |
| `koone`              | `koone-wired-config`, `koone-receiver-config`                                        |        2 |
| `hidpp`              | `logitech-hidpp20-wired`, `logitech-hidpp20-discovered`, `logitech-hidpp20-receiver` |       16 |
| `compx`              | `compx-page-config`, `compx-page-readonly`                                           |       51 |
| `finalmouse`         | `finalmouse-xpanel-config`                                                           |        5 |
| `razer`              | `razer-viper-v4-config`, `razer-mouse-config`                                        |       64 |
| `pulsar`             | `pulsar-vmouse-config`                                                               |        2 |
| `pulsar-cmouse`      | `pulsar-cmouse-config`                                                               |       62 |
| `mchose`             | `mchose-mhub-config`                                                                 |       26 |
| `corsair`            | `corsair-nxp-config`                                                                 |        1 |
| `rapoo`              | `rapoo-vt-config`                                                                    |        3 |
| `asus`               | `asus-wired-config`                                                                  |        3 |
| `roccat`             | `roccat-kone-emp-config`                                                             |        1 |
| `ninjutso`           | `ninjutso-sora-v2`                                                                   |        9 |
| `eeprom16`           | `atk-eeprom-config`, `vgn-eeprom-config`                                             |      143 |
| `endgame`            | `endgame-op1-config`                                                                 |        5 |
| `endgame-profile`    | `endgame-profile-config`                                                             |        3 |
| `keychron-m6`        | `keychron-m6-config`                                                                 |        2 |
| `gwolves`            | `gwolves-htx-config`                                                                 |        1 |
| `gwolves-htm`        | `gwolves-htm-readback`                                                               |        3 |
| `steelseries`        | `steelseries-rival3`                                                                 |        1 |
| `steelseries-aerox3` | `steelseries-aerox3`                                                                 |        1 |
| `keychron-nape`      | `keychron-nape-pro`                                                                  |        2 |
| `glorious`           | `glorious-eternal-config`                                                            |        1 |
| `ksnake`             | `ksnake-x11-config`                                                                  |        2 |
| `zaunkoenig`         | `zaunkoenig-m2k-m3k-config`                                                          |        2 |

</details>
<!-- product-facts:end -->

USB 接口候选包括有线、接收器和硬件版本，不等于鼠标型号数；共享接口和内部型号编号也不能直接换算成商品型号。Logitech HID++ 另可对未列出的 `046d` 设备按描述符动态发现，这部分不计入候选数。VIA 键盘不计入鼠标驱动数。公开目录来源记录是导入的第三方目录，不是已适配的型号。

设备目录把型号分为四种状态：已接入驱动的标为「支持」；可用但研究发现尚未解决的协议冲突或功能问题的标为「实验性支持」；只能读取的标为「只读设备」；其余为「暂未接入」。缺少个别功能不等于整款不支持，具体功能和连接限制按型号列出。

| 品牌 / 协议    | 驱动                                | 已接入范围                                                                                                                             | 主要功能与限制                                                                                                                                           |
| -------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logitech HID++ | `hidpp`                             | G102/G103/G203 指定端点、指定 PRO 系列与接收器；其它 `046d` 设备可按严格描述符动态发现                                                 | DPI、回报率；功能表允许时提供 X/Y、LOD 和软件/板载模式切换。排除蓝牙，不写板载配置内存；共享接收器须识别实际鼠标                                         |
| CRDRAKO KO-ONE | `koone`                             | `373e:006a/006b`，内部型号标记 006A、配置 1                                                                                            | DPI、档位、回报率；按已读回能力开放传感器、电源、颜色、按键、快捷键和三槽宏。型号门控与宏完整回读保留                                                    |
| LAMZU          | `compx`                             | Maya X、TACHI、INCA 8K、Maya、PARO、THORN、THORN V2、Tachi Lite、MayaX V2、Atlantis OG Champion、Atlantis Mini                         | 逐档 X/Y DPI、档位、回报率、型号限定的传感器/休眠/颜色、按键、快捷键和设备宏；接收器核验实际鼠标                                                         |
| WLMOUSE        | `compx`                             | BEAST MIAO、STRIDER、YING、SWORD X、BEAST MINI、MINI PRO、MAX、X、X PRO、G                                                             | 经典 CompX 设置、按键、快捷键与限定宏；排除共享 1K 接收器和 HUAN                                                                                         |
| Razer          | `razer`                             | [候选表](lib/protocols/razer-candidates.ts)中的型号与接口，含 Viper V4 Pro                                                             | 当前 DPI、回报率；有效档位表允许时编辑及切换档位。Viper V4 Pro 另有条件限定的 Smart Tracking 高度                                                        |
| Finalmouse     | `finalmouse`                        | ULX / SLX 的接收器与有线控制接口                                                                                                       | DPI、回报率、LOD、Motion Sync、Bhop；指定接收器灯光，SLX 的 Mechanical/Analog 和 TMR 触发行程；不是全系列固件保证                                        |
| Pulsar         | `pulsar`、`pulsar-cmouse`           | eS Xlite vMouse；cMouse 的[官方 USB 候选](lib/protocols/pulsar-cmouse-candidates.ts)与内部身份表                                       | DPI、档位、回报率及实际读回的传感器设置；内部编号尚未全部对应商品名，不能按接口数声称型号数                                                              |
| ATK / VXE      | `eeprom16`                          | 厂商 3.2.25 提取的 EEPROM [型号/身份表](lib/protocols/atk-eeprom-candidates.ts)，包括指定 F1、X1、Z1、U2、Y9、A9、MAD、R2/V3/X3 等分支 | DPI、档位、回报率，型号限定的传感器、休眠、按键、快捷键与宏。仅接入 EEPROM 通道；名称中出现 ZERO 不证明支持 `ff05` BITMOUSE 分支                         |
| VGN            | `eeprom16`                          | Dragonfly F2 Master `3554:fb56/fb57`                                                                                                   | DPI、档位、回报率、传感器、休眠、按键、快捷键和六槽宏；要求准确内部身份                                                                                  |
| Ninjutso       | `ninjutso`                          | Sora V2                                                                                                                                | DPI、档位、回报率、LOD、Motion Sync 与 Slam-Click                                                                                                        |
| MCHOSE         | `mchose`                            | M7/L7/A7 指定版本、A7X Ultra、A7 Ultra(RE)、K7 Ultra、AX5 V2                                                                           | DPI、档位、回报率、传感器、休眠、按键与快捷键；先核验型号和连接身份                                                                                      |
| Darmoshark     | `darmoshark`                        | 指定有线型号，见[型号表](lib/protocols/darmoshark-candidates.ts)                                                                       | 五档 X/Y DPI、档位、回报率、传感器、休眠、按键/滚轮动作及快捷键；部分布局有 DPI 颜色                                                                     |
| Endgame Gear   | `endgame`、`endgame-profile`        | OP1 8K / v2 / Purple Frost、XM2 8K / v2，以及 XM1r、OP1、OP1 RGB                                                                       | 8K 分支编辑已保存的 DPI 档、回报率与限定传感器设置，不虚构活动档；profile 分支另有档位、X/Y、按键、快捷键和颜色，OP1 RGB 有外壳灯光                      |
| Incott         | `incott`                            | Ghero、G23、G24、G29、G23V2、FM23，共享配置接口                                                                                        | 识别型号、传感器和配置后，编辑 DPI、X/Y 档位表、活动档及连接限定的回报率；初始匹配只读不代表整个驱动只读                                                 |
| Pwnage         | `pwnage`                            | StormBreaker V2、StormBreaker Max CF、Trinity、StormBreaker V3 的有线与接收器接口                                                      | DPI、档位/颜色、回报率、传感器、电源、按键和快捷键；Symm 3 未接入                                                                                        |
| AULA           | `aula`                              | V1、V1 Pro、V3、V3 Pro、V3 SE，共享接口                                                                                                | CID132/MID/type 核验后开放回报率、LOD、消抖、Motion Sync、直线/波纹修正、休眠、传感器模式；**DPI 编辑未实现**。与 Redragon 共用 USB 编号不代表地址表兼容 |
| Valkyrie       | `valkyrie`                          | M5、M5 Lite、M5 Pro 的指定有线接口                                                                                                     | DPI 档位、活动档、回报率；按型号与回复开放 LOD、Motion Sync、直线修正                                                                                    |
| Scyrox         | `scyrox`                            | V8、V6 及未命名的 PAW3955 分支                                                                                                         | DPI、档位、回报率、传感器/休眠、按键、快捷键和六槽宏；接收器核验 CID/MID                                                                                 |
| G-Wolves       | `compx`、`gwolves`、`gwolves-htm`   | HTX Ultra/GW_056 `5608/5617`、旧 EEPROM `5618`，以及旧 HTM 接口                                                                        | GW_056 有 DPI、性能、传感器、灯光、按键和特定固件的三槽宏；5618 由实际传感器能力限定 DPI/回报率；旧 HTM **仅只读**                                       |
| SteelSeries    | `steelseries`、`steelseries-aerox3` | Rival 3 有线固件 0.81；Aerox 3 有线固件 `1.0.22 +1922679c`                                                                             | DPI、档位、回报率；Aerox 3 另有按键与限定灯光；严格固件和完整回读门控                                                                                    |
| Keychron       | `keychron-m6`、`keychron-nape`      | M6；Nape Pro 轨迹球                                                                                                                    | DPI、档位、回报率；M6 另有 LOD、休眠。共享接收器须确认唯一活动设备                                                                                       |
| ASUS           | `asus`                              | ROG Keris、Gladius II Origin、Gladius II Origin PNK LTD 有线                                                                           | DPI、回报率；型号限定的档位切换、直线修正与消抖                                                                                                          |
| Rapoo          | `rapoo`                             | VT0、VT3S、VT3 指定有线版本                                                                                                            | DPI 档位表、活动档、回报率                                                                                                                               |
| ROCCAT         | `roccat`                            | Kone EMP                                                                                                                               | DPI 档位、活动档、回报率                                                                                                                                 |
| Corsair        | `corsair`                           | NIGHTSWORD RGB                                                                                                                         | 读取设置、固件并修改 DPI；回报率写入未开放                                                                                                               |
| Glorious       | `glorious`                          | Model O Eternal                                                                                                                        | 指定存储配置的 DPI 档位和回报率；需要两个配置通道，不虚构活动配置                                                                                        |
| K-snake        | `ksnake`                            | X11 USB / 接收器                                                                                                                       | DPI、档位、回报率、LOD 和限定按键动作                                                                                                                    |
| Zaunkoenig     | `zaunkoenig`                        | M2K、M3K                                                                                                                               | DPI、回报率、LOD、直线修正和左右键交换                                                                                                                   |
| VIA 键盘       | VIA 会话                            | 协议 9–13，导入定义的精确 VID/PID 和 Raw HID 通道                                                                                      | 层/键位读取、逐键持久写入及回读；不计入鼠标驱动数                                                                                                        |

Redragon、Microsoft、moddoMOUSE、Attack Shark 等只有编解码器或离线研究的模块没有注册到运行入口，不会因为文件存在而开放连接。协议细节和每个适配器的证据见 [协议运行时说明](lib/protocols/README.md) 与 [共用控件说明](docs/shared-device-controls.md)。

## 写入的安全模型

- **先匹配，后连接。** USB 编号只是第一道门槛，还须通过描述符、协议、内部身份和回复校验。未知型号、bootloader 和共享接收器上无法确认的鼠标不会解锁写入；目录状态或管理员审核也不改变运行时权限。
- **每次写入由用户操作触发，并独立回读确认。** 写入以设备当前设置为基准，写入后另行读取核对。KO-ONE 和 CompX 会依次显示「检查当前设置 → 发送修改 → 回读确认」，阶段提示不代表提前成功。单项开关点击即提交，包含多个字段的修改保留保存步骤。
- **不假定成功。** 回读不一致、超时、取消、拔线或异常回复都会结束会话，页面上保留的值标为未确认，须重新读取后才能继续修改；不自动重试，也不自动回滚。命令可能已到达设备，因此失败后应重新读取确认。
- **写入可能持久。** EEPROM 或厂商设置命令可能写入板载存储，断开连接不等于撤销。回读成功不证明断电后仍然保存，也不证明所有固件兼容。
- **不做的事。** 不提供原生对码、固件刷写或任意报文功能。设置读写只在用户电脑上进行，服务器不接收鼠标移动或按键数据；描述符摘要、设备报告和协议录制只在用户明确同意后上传。WebHID 授权也不等于鼠标与接收器的无线对码，对码请使用各品牌官方工具，兼容范围见 [接收器对码研究](docs/receiver-pairing.md)。
- **VIA 键盘** 单键修改会持久保存到键盘，操作前明确提示，写入后回读。
- **验证边界。** 自动化协议测试使用合成设备，所有适配器的 `hardwareVerified` 均为 `false`；实机证据按型号单独记录在 [docs/reverse-engineering/](docs/reverse-engineering/)。

## 本地运行

需要 Node.js 22.13 或更新版本，以及桌面版 Chrome 或 Edge（手机 Safari 没有 WebHID）。

```sh
npm ci
npm run dev
```

开发、浏览器测试与发布共用 `app/` 中的 Vinext SSR 页面，不再维护独立客户端路由入口。默认地址为 `http://127.0.0.1:4173`，页面和 API 同源，只监听本机；可用 `MOUSELAB_DEV_PORT` 固定端口。启动器在 `.mouselab-local/postgres` 运行一个本机 PostgreSQL 18（开发依赖 `embedded-postgres`，不需要 Docker 或系统安装，首次启动时创建），执行与发布相同的迁移，清除继承的生产数据库和服务认证配置，并幂等导入 `data/upstream/` 的公开目录，不生成虚构的用户报告；本地数据不与线上同步。管理员密钥每次启动轮换，写入 `.mouselab-local/admin-token.txt`（仅当前用户可读写），在管理界面填入即可查看研究队列。不要提交 `.mouselab-local/`，也不要用本地密钥部署生产环境。

连接真实设备前请关闭原厂配置工具和其它已连接该设备的网页。

## 检查

```sh
npm run verify                              # 类型检查、构建和全部产品测试
npm run test:research                       # research/ 下的研究代码与账本测试
npm run check:types:research                # research/protocols 的类型检查
npm run research:check                      # research/generated 是否为最新
npm run driver:coverage:check               # 覆盖账本是否为最新
node scripts/product-facts.mjs              # 代码改变支持数量后更新上面的表格
node scripts/check-doc-links.mjs            # 检查 README、ARCHITECTURE、docs/ 中的相对链接
```

`npm run verify` 与 CI 使用同一个 [`scripts/verify.mjs`](scripts/verify.mjs)。数据库测试都在真实 PostgreSQL 上运行：本地由 `embedded-postgres` 为每个测试进程启动临时服务器，CI 使用临时 PostgreSQL 18 服务。

修改协议源码或适配器元数据后，运行 `npm run driver:coverage` 重新生成 [`research/generated/DRIVER-COVERAGE.md`](research/generated/DRIVER-COVERAGE.md) 与 `driver-coverage.json` 并一起提交；该账本记录适配器元数据及其依赖源码的 SHA-256，由独立的 Protocol research 工作流检查。

## 文档

- [ARCHITECTURE.md](ARCHITECTURE.md)：代码分层、设备读写流程、后端拓扑和产品/研究边界
- [DEPLOY.md](DEPLOY.md)：生产部署、配置与回退
- [docs/verification.md](docs/verification.md)：验证记录
- [lib/protocols/README.md](lib/protocols/README.md)：协议运行时与各适配器范围
- [docs/protocol-research.md](docs/protocol-research.md)：研究 pipeline；[覆盖矩阵](research/generated/DRIVER-COVERAGE.md) 与 [品牌来源](docs/reverse-engineering/brand-sources.md)
- [docs/upstream-data.md](docs/upstream-data.md)、[docs/vendor-sources.md](docs/vendor-sources.md)：公开目录来源
- [server/SUPPORT_API.md](server/SUPPORT_API.md)：描述符匹配、上报和研究队列 API
- [docs/spec-kit.md](docs/spec-kit.md)：Spec Kit 工作流；项目原则见 [constitution](.specify/memory/constitution.md)
- [research/README.md](research/README.md)：研究代码的范围、运行方式，以及如何把一个协议家族升级进产品
- [research/notes/](research/notes/)：历史交接、审计与评审记录
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [代码来源审计](research/notes/audit/code-origin.md)

原始安装器、固件、厂商 bundle 和抓包不随本项目分发。项目自身的发布许可由所有者确定。
