# OpenMouse 源码研究快照 · 2026-09-22

这是独立研究输入，不替换 `data/upstream` 的生产目录，不迁移旧审核，不新增运行时授权。说明入口见[当前源码与资料对照](../../../../../docs/reverse-engineering/openmouse-current.md)。

- 主源码：`001ade5b7ea4ebe615bac44cc21c3ab455ba40f7`。
- controller 依赖：主源码 lockfile 固定的 `52c7a36e133aa1c5b621fed6b388205f91eeeb26`。
- 生成时间：`2026-09-22T08:43:02.384Z`，两端均从精确 commit 归档静态提取。
- 410 条目录记录，包含两个键盘记录；它们不是 410 个已验证鼠标型号。
- 61 个注册项 = 58 mouse + 2 keyboard + 1 excluded controller。
- 424 个发现过滤器，其中两个 Sony 控制器过滤器明确排除。宽泛 VID 规则不是确切型号。
- 相比旧 `3e044d06` 的 345 条记录：新增 65、移除 0、声明变化 2、未变 343。新增数同时反映上游变化和导入器覆盖扩展。
- 两条变化是 DeathAdder V3 Pro / Wired 的上游 `verified` 声明。本地仍为 `catalog-only`。
- 62 个声明转换为记录；41 个声明候选未直接转换，含别名与常量，不等同于遗漏 41 款鼠标。

## 文件

- [openmouse-catalog.json](openmouse-catalog.json)：带稳定 ID、协议身份、来源定位与上游声明的记录。
- [openmouse-discovery.json](openmouse-discovery.json)：发现规则及完整注册表，显式区分 mouse、keyboard、controller。
- [openmouse-provenance.json](openmouse-provenance.json)：归档和源文件 SHA-256、依赖来源、覆盖范围与限制。
- [diff.json](diff.json)：旧/新逐条差异及六个原始输入文件的 SHA-256。

## 复现

在仓库根目录运行。先输出到独立临时目录，比较后再决定是否采用；不要把新目录覆盖到生产资料。

```sh
snapshot_dir=$(mktemp -d)
node scripts/import-openmouse-catalog.mjs \
  --commit 001ade5b7ea4ebe615bac44cc21c3ab455ba40f7 \
  --fetched-at 2026-09-22T08:43:02.384Z \
  --out "$snapshot_dir"
node scripts/research/openmouse-snapshot-diff.mjs \
  --before data/upstream \
  --after "$snapshot_dir" \
  --out "$snapshot_dir/diff.json"
diff -r --exclude=README.md research/protocol-extraction/openmouse/snapshots/2026-09-22 "$snapshot_dir"
```

导入器只下载与解析数据，不执行、安装或构建上游包。原始归档 SHA-256：

```text
mouse-protocol       f4746fcc8ac5acecb988bda11c814d15d10c39563841a7dceb0b428178a638ae
controller-protocol  e4db0ffba71b02aa5df9bab4e9fdcd6fb984b882b891620b0fa5e951cdd94fae
```

离线一致性检查：`node --test tests/openmouse-import.test.mjs tests/openmouse-snapshot-diff.test.mjs`。这能检查固定快照、差异和来源边界；不会声称某设备已实测可用。
