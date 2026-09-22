# OpenMouse 全量覆盖账本

当前统一入口见 [openmouse-current.md](openmouse-current.md)。本文件的 345/1,239 是本地保存快照 `3e044d06` 的账本维度，不是当前上游源码完整导入；当前上游 `001ade5b`、网页固定协议 `0.4.1` (`de3f94eb`) 与 Driverless 交付计数请以该入口为准。

账本逐行保留当前项目保存的全部 OpenMouse 记录，并把目录核对、下载检查、协议检查与实机验证分开计数。它用于发现遗漏和安排后续驱动研究，不参与浏览器运行时的适配器授权。

输入范围：

| 来源 | 保存行数 | 定位方式 |
| --- | ---: | --- |
| OpenMouse 公开支持页面快照 | 668 | 页面 URL、观察时间、原始行序号 |
| OpenMouse 静态支持列表 | 226 | commit、源文件 URL、原始代码行号 |
| mouse-protocol 保存目录（`3e044d06`） | 345 | commit、源文件 URL、record ID、原始行序号 |
| 合计 | 1,239 | 每个来源行独立保留 |

1,239 行有来源重叠，不能解释为 1,239 个独立型号。按大小写、Unicode 和空白规范化后有 832 个品牌加型号标签、166 个品牌字段。原始拼写完全保留，`+`、版本号和连接方式不会删除。2 个上游键盘记录保留为独立例外，不计入鼠标待验证行。

生成文件：

- `research/generated/driver-coverage.json` 包含每行完整证据状态、来源、USB 声明、协议线索和下一步。
- `research/generated/DRIVER-COVERAGE.md` 包含品牌汇总和全部 1,239 行表格。

## 怎样判断能否直接适配

`localAdapterCandidates` 只在该来源行明确提供完整 VID/PID，且恰好命中经过代码审查的本地清单时产生。它还会列出适配器要求的 collection、report ID、长度、连接方式和回包检查。描述符、固件和实机回复依然待验证。

当前清单包括 **449 个 USB 候选身份、36 个 adapter ID、31 个 driver component**，由 `research/generated/driver-coverage.json` 的 `localAdapterManifest` 与代码注册表核对。它们是不同计数维度，不代表 449 个已验证型号。KO-ONE 的有线/接收器分别使用 `koone-wired-config` / `koone-receiver-config`；会话仍需另查固件与 profile。候选元数据不会证明设备固件符合写入条件。接收器 PID 可对应多个商业型号，测试通过与实机可用分别报告。

只提供 PID 的静态列表不会被补上猜测的 VID。同名来源行、同品牌页面及共享 VID/PID 都作为研究关联保留，不会自动取得另一个来源行的驱动授权。固件、内部型号 ID、有线、接收器和蓝牙需要分别确认。`wireless: true` 只表示能力声明。

`Firefox browser please` 等疑似功能请求和 `GLODIOUS`、`razor` 等未经确认的品牌拼写会进入人工身份整理项。系统保留原文，不会自动改成其他品牌。

上游 `Supported` / `verified` 只计为上游声称支持。品牌网页入口只计为品牌线索。历史厂商目录中恰好同名的条目只计为同标签声明。

默认导入 `research/protocol-extraction/openmouse/current-driver-reviews.json` 的 8 条人工来源审核记录，明确关联 22 个来源行，涵盖 Razer、Finalmouse、Endgame Gear、Glorious、Pulsar 和 Lamzu 的具体记录。每条 notes 保留实际下载哈希、静态检查结论和排除的版本。这里的 22 行含不同来源对同型号的重复记录，不代表 22 个独立型号均已完成驱动逆向。

原审核文件 `research/artifacts/verified-driver-reviews.json` 保持不变；其 13 个旧 commit/行号引用仅在稳定 record ID、品牌型号、USB身份与目录语义未改变时迁移，见 `research/protocol-extraction/openmouse/review-migration.json`。未改变审核定位、notes 或阶段。历史340条目录保存在 `research/protocol-extraction/openmouse/locked-catalog`，历史1,234行断言仍单独通过。

这些记录阶段为 `source-located`。厂商原始文件留在研究工作区，未随项目分发，因此 `inspectedArtifactSourceRows` 为 0，表示当前导入没有重新验证这些原始文件字节。事实记录文件的 SHA 不会代替厂商原件 SHA。所有来源行的 `hardwareVerified` 和 `runtimeEnabledByCoverage` 继续为 false。

## 离线运行

在项目根目录运行：

```sh
node scripts/driver-coverage.mjs
node scripts/driver-coverage.mjs --check
node --test tests/driver-coverage.test.mjs
```

脚本不访问网络，不执行第三方包或下载的驱动，不修改已有 `research-run.mjs` 的生成结果。它检查全部输入来源行和默认审核 sidecar，输出可重复的 JSON 和 Markdown。sidecar 本身的 SHA 纳入输入摘要；`--check` 与测试都使用同一个默认文件，发现未更新的输出即失败。

## 补充逐型号审核事实

额外研究结果需要显式转换为 `driver-coverage-review` 文档后导入。`research/artifacts` 中任意 JSON 不会被自动解释为已经验证。`--reviews` 可以替换默认 sidecar；下面使用独立输出目录保存不同审核集合的结果。

```sh
node scripts/driver-coverage.mjs --reviews research/artifacts/model-reviews.json --out research/generated/reviewed
```

文档只允许以下字段；多余字段直接拒绝。代码中的 `validateReviews()` 是导入验证器。

| 对象 | 必填字段和取值 |
| --- | --- |
| 根对象 | `schemaVersion: 1`、`kind: "driver-coverage-review"`、`reviews` 数组 |
| 每条 review | `id`、`stage`、`outcome`、`source`、`models`、`observedAt`、`notes` |
| `stage` | `source-located`、`artifact-inspected`、`protocol-reviewed`、`blocked` |
| `outcome` | `candidate`、`requires-native-bridge`、`not-enough-evidence`、`source-unavailable` |
| `source` | `kind`、`url`、`language: "en"`、`sha256`、`localPath` |
| `source.kind` | `official-web-driver`、`official-offline-driver`、`official-support`、`upstream-protocol` |
| 每个 `models` 条目 | `sourceRowId`、原始 `brand`、原始 `model`、精确证据位置 `locator` |

每个型号必须显式填写账本行 ID，并与原始品牌和型号逐字相同。一个共用驱动可以关联多个来源行，但需要为每个行写清该型号的证据位置。没有型号证据的品牌页面应继续作为品牌线索。

`artifact-inspected` 与 `protocol-reviewed` 必须提供 `research/artifacts/` 下的实际文件，以及对应 SHA256。导入时重新读文件并核对哈希。其他阶段的 `sha256` 和 `localPath` 必须为 `null`。URL 只允许已人工审查的英文官方站点或上游源码主机；新增主机需要修改并审查白名单。

协议研究文件只保留独立整理的事实、必要的小段证据与哈希。不要把许可尚未确认的整个厂商实现打包分发。审核记录没有 `writeEnabled`、`hardwareVerified` 或运行时注册字段，也无法开启写入或对码。

## 明确的版本缺口（历史记录）

旧快照 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` 使用当时的 AST 导入器时曾在缺失的 `src/drivers/lingbao/hid.ts` 处报 `ENOENT`；该段是历史事实，不描述当前工具状态。

后续导入已解决该缺口：`data/upstream` 目前固定为 `3e044d06` 的 345 条记录。更早 `eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf` 的 340 条目录仍保存在 `locked-catalog`，用于历史断言；它与当前账本不可互换。668 行网页观察和 226 行静态列表也分别保留自己的日期与 commit。

2026-09-22 对 `001ade5b` 的首次 importer probe 另因外部 `controller-protocol` 的 `DUALSENSE_VENDOR_ID` 声明无法定位而失败，未写入生产目录。本轮导入器修复、独立新版快照及逐条差异见[当前入口](openmouse-current.md)。新版研究快照不替换本账本输入，也不自动迁移人工审核或扩大运行时授权。

## 验收边界

未逐型号下载核验。目前 1,237 个鼠标来源行都缺独立实机验证。完整目录覆盖意味着没有跳过困难品牌；它不意味着所有鼠标已经可用。原生无线对码的支持证据和实现需要另外检查。

回归测试覆盖全部来源行计数、重复/版本/连接保留、PID 不自动补 VID、共享 USB 歧义、表单噪音、来源政策、审核字段白名单、精确行身份、文件哈希、禁止权限升级及生成结果一致性。
