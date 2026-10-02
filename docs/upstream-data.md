# OpenMouse 公开目录导入

## 当前数据来源（2026-09-08）

兼容目录当前导入两份独立来源：OpenMouse 固定提交 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` 的 **345 条记录**，以及厂商公开配置中的 **249 条记录**，共 **594 条来源记录**（当前总数见 [README 的支持范围](../README.md#支持范围)，由数据文件生成）。同一鼠标可能有多个连接端点，也可能被两个来源分别收录；594 不是不同型号数量或已适配数量。运行时适配器另外提供本地候选，是否开放控制由实际接口、协议读取与固件检查决定。

OpenMouse 当前快照包含 30 个品牌名称字段、279 个不同型号标签、363 条选择器规则和 49 个驱动注册项；其中有共享 ODM 名称、键盘及配件，不能把这些字段直接当作鼠标品牌或驱动数量。精确计数和来源见 [当前目录](../data/upstream/openmouse-catalog.json)与[提取记录](../data/upstream/openmouse-provenance.json)。

[EloShapes](https://www.eloshapes.com/)目前用于型号发现、驱动采集线索及[六张产品图片](product-image-sources.md)，没有把它的完整规格数据库导入兼容目录。官方驱动页面和下载文件另行建立协议来源。EloShapes 的外形或硬件规格、OpenMouse 的上游支持声明，都不会自动提升为 Driverless 的实机支持。

以下内容保留 **2026-09-06 初次导入**的方法和历史数字；其中旧提交与 340/589 等计数用于追溯，不代表上面的当前快照。

## 初次导入记录

本次仅批量读取 OpenMouse 的公开 GitHub 仓库，提取设备身份、上游功能声明、验证标记及来源。没有访问其私有数据库、用户上报、Supabase 管理接口或任何需要登录的数据；没有执行上游安装脚本、构建脚本或驱动代码。

## 快照

- 仓库：[OpenMouse-Project/mouse-protocol](https://github.com/OpenMouse-Project/mouse-protocol)
- 固定版本：[`eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf`](https://github.com/OpenMouse-Project/mouse-protocol/tree/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf)
- 上游提交时间：2026-09-06 07:54:14 UTC。
- `data/upstream/openmouse-catalog.json`：供本地数据库导入的标准目录。
- `data/upstream/openmouse-discovery.json`：WebHID 选择器规则及驱动注册表，仅用于分析。
- `data/upstream/openmouse-provenance.json`：源码文件哈希、固定版本链接、提取范围和限制。

| 内容 | 数量 |
| --- | ---: |
| 目录记录 | 340 |
| 品牌名称 | 27 |
| 不同的品牌＋型号标签 | 274 |
| 上游明确验证声明 | 16 |
| 上游明确未验证 | 190 |
| 上游未说明验证状态 | 134 |
| 协议回复中的身份记录 | 8 |
| 键盘记录 | 2 |
| WebHID 选择器规则 | 357 |
| 驱动注册项 | 47 |

**340 是目录身份记录数，不是 340 款已适配鼠标。** 同一型号的有线、接收器、固件 PID 可能分别列出。目录还包括共享接收器、配件、键盘、一个上游演示 PID，以及一个无固定 PID 的接口协议家族。Driverless 没有对其中任何设备进行实机验证，全部保留 `mouseLabStatus: "catalog-only"`。

覆盖品牌：ATK、Attack Shark、CRDRAKO、Endgame Gear、Fantech、Finalmouse、G-Wolves、Glorious、K-snake、Keychron、Lamzu、Lingbao、Logitech、MCHOSE、Ninjutso、Orbital、Pulsar、Razer、SteelSeries、Teevolution、VGN、VXE、WALLHACK、WLMouse、Wooting、Zaunkoenig、moddoMOUSE。

## 数据怎样得到

导入器读取 TypeScript 的语法树，只接受字面量、声明引用、数据对象/数组、Map/Set 及受限的表达式数组映射。它不会 `import()` 上游 JavaScript、运行上游函数，也不会执行 `npm install`。公开源码中的数据表先规范化，再写入 JSON。

对于上游存放在驱动文件常量或注释中的少量设备身份，导入器读取对应常量，并记录该文件和符号。没有固定产品名单的宽泛匹配器只进入单独的 discovery 文件；不会根据一个品牌的 VID 推导出该品牌所有型号都受支持。

当前上游本身描述了几种来源，可按记录的固定版本链接追踪：

- Razer 目录注明参考 OpenRazer 的产品表，另有部分型号经上游硬件验证。
- Ninjutso 的目录和报文来自官方 NinjaForce 网页驱动。
- G-Wolves 目录注明来自官方网页驱动配置；HTX Ultra 与未验证条目分开。
- Lamzu Inca 记录区分官方 Aurora 产品表与上游实机验证的 PID。
- MCHOSE 的型号表注明来自 M HUB 网页包。
- SteelSeries 各协议家族引用 rivalcfg、libratbag、OpenRGB 的实现与差异。

这些来源说明属于上游的陈述。源码能表明实现意图，不能代替 Driverless 的设备测试。

## 复现与更新

在项目根目录执行，使用项目已有 TypeScript 依赖：

```sh
# 重建本次固定快照。只请求一个公开源码归档。
node scripts/research/import-openmouse-catalog.mjs --commit eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf

# 获取 main 当前提交，再导入。用于人工检查后的更新。
node scripts/research/import-openmouse-catalog.mjs

# 从已经获取的同版本源码重建，不发网络请求。
node scripts/research/import-openmouse-catalog.mjs \
  --commit eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf \
  --source /path/to/mouse-protocol-eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf
```

可用 `--out /path/to/output` 输出到隔离目录；用 `--fetched-at <ISO时间>` 固定抓取时间以比较输出。`--source` 的版本应由调用者保证与 `--commit` 一致；输出仍逐文件记录 SHA-256。默认网络路径会固定 Git SHA 后下载 GitHub codeload 归档，检查路径范围，在临时目录中解析后清理。

更新后的数据要保留原有用户报告和人工审核状态。上游目录应该通过独立的 compatibility 表导入，并按来源＋记录 ID 更新；不能填充或伪造用户上报数量、测试证据或 Driverless 适配成功状态。

## 关键字段

```json
{
  "id": "openmouse-稳定的来源记录哈希",
  "brand": "CRDRAKO",
  "model": "KO-ONE",
  "protocol": "lamzu",
  "identifiers": [{ "vendorId": 14142, "productId": 106 }],
  "identityKind": "usb-product",
  "upstreamStatus": "not-stated",
  "upstreamVerified": null,
  "upstreamVerifiedField": null,
  "verificationBasis": "not-stated",
  "mouseLabStatus": "catalog-only",
  "capabilities": { "wireless": false },
  "sourceUrl": "固定版本的源文件链接",
  "source": { "path": "src/lamzu/index.ts", "symbol": "LAMZU_PRODUCTS", "key": "106" },
  "evidence": [{ "kind": "upstream-catalog", "url": "固定版本链接" }]
}
```

- `upstreamVerifiedField` 保留数据表原始布尔值；没有字段就是 `null`。
- `upstreamVerified` 可以额外反映源代码注释中对**确切条目**的验证声明，`verificationBasis` 区分字段与注释。当前 ATK ZERO 两项、Lamzu Inca 两项按确切注释标记；没有扩大到同品牌其他型号。
- `capabilities` 是上游声明的数据，不是 Driverless 已开放的控制项，也不是可直接发送的命令。
- `identityKind: protocol-identity` 的 8 项包括 ATK CID/MID、Teevolution CID、MCHOSE 协议内型号 ID。它们没有可直接用于 USB 匹配的 PID。
- Glorious classic 的四组 VID 是上游匹配器候选，使用 `identifierRelationship: upstream-matcher-candidates`；不能把候选组合当成实测 USB 身份。上游还注明 PID `0x2011` 的 Model O / Model D 命名存在来源分歧。
- MCHOSE 的 `0x4018` 等型号 ID 来自协议回复；USB 端实际可能是共享的 `0x100b` / `0x100a` / `0x1020` 链路。二者分别保存。
- Endgame Gear 的部分 OP1we、OP1w、XM2w 接收器复用 PID，仍需设备名和 HID Report 结构消歧。
- WALLHACK 的 `0x0807` 是上游演示 PID，明确标为 `upstream-demo`。
- `source` 稳定到文件＋符号＋原始键值。`id` 不含提交号，便于更新同一来源记录。

## 授权边界

本次固定版本的独立 `mouse-protocol` 仓库根目录未提供 LICENSE/COPYING 文件，`package.json` 也未声明 `license`。因此记录为 `license.status: "not-declared"`，没有把另一个 OpenMouse 应用仓库的 AGPL 自动套用到它。

这次交付为本地/私有项目中的公开身份资料与来源索引，不包含上游驱动实现、命令编码器或其完整源码。后续要把上游实现作为公开网站的驱动包再分发，需要核实所使用代码版本的授权；不能因为 GitHub 页面可读就声称全部代码可自由商用。

## 已做检查

- 所有生成记录的 ID 唯一，USB 数值均为有效的 16 位整数。
- 固定提交的网络导入与本地源码导入比较一致（忽略抓取时间等元数据）。
- `verified` 缺失、共享 USB PID、协议内 ID、键盘与演示 PID 分别检查，没有提升为 Driverless 已验证。
- 导出来源文件 SHA-256，可复核本次提取对应的内容。
- 未运行上游驱动、未对真实鼠标进行读写或设置测试。

## 厂商网页目录的独立导入

同批研究还从六个厂商公开网页包或 JSON 中提取了 249 条传输身份候选。原始研究结果在 `data/vendor-device-candidates.json`，详细方法见 [vendor-sources.md](vendor-sources.md)。

```sh
node scripts/research/import-vendor-catalog.mjs
```

该命令只读取已保存的研究 JSON，不访问网络，也不运行厂商 JavaScript。输出 `data/upstream/vendor-catalog.json`，可使用同一个 compatibility 数据库导入入口。它使用独立来源 `vendor-public-catalog`，避免覆盖 OpenMouse 的目录记录。

- 249 条厂商传输声明，涉及 6 个品牌、98 个不同品牌＋型号标签、205 组不同 VID/PID。
- 3 组 USB 身份对应多个型号：`33e4:3854`、`37b0:0036`、`37b0:0048`。保留所有候选和 `matchingAmbiguity`，不自动取第一条。
- 所有厂商候选均为 `upstreamVerified: null`、`upstreamStatus: "not-stated"`、`mouseLabStatus: "catalog-only"`。厂商产品表不是硬件验证记录。
- `protocol` 保持 `not-declared`。厂商内部控制器名称、`IsNewProtocol` 标志和报文代际保存于原始声明，不冒充 Driverless 已实现的协议标识。
- 每条记录有厂商配置/脚本的确切 URL、SHA-256 与原始提取位置；部分型号名称引用 OpenMouse 时另列证据。
- 该来源不是 Git 仓库，因此 `repository` 与 `commit` 为 `null`；使用输入文件真实字节的 `revision: "sha256:…"`，没有伪造提交号。
- 大小写品牌名仅对 `LAMZU → Lamzu`、`KSnake → K-snake` 统一，原厂商标签保留在 `source.declaredBrand`。

合并导入后是 **589 条来源记录**，其中存在不同来源描述相同设备的情况，不能把总行数当成不同鼠标型号数。用户上报和人工适配状态继续独立保存。
