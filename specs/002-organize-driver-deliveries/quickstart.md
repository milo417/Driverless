# Quickstart: 交付整理与验收

## 当前可用资料

从 `specs/002-organize-driver-deliveries/delivery-index.md` 查看八品牌当前交付；`delivery-baseline.json` 为既有证据快照。Schema 位于同目录 `contracts/delivery-baseline.schema.json`。本次完成设计和索引，后文的 delivery-ledger CLI 尚未实现。

前提：在项目根目录操作；Python 3 可读取规划 JSON。下列命令只读取基线，不访问驱动文件，也不运行其测试：

```sh
python3 - <<'PY'
import json
from pathlib import Path
d = json.loads(Path('specs/002-organize-driver-deliveries/delivery-baseline.json').read_text())
modules = tests = groups = 0
for lane in d['lanes']:
    accepted = [m for m in lane['modules'] if m['disposition'] == 'accepted-offline']
    selected = {g for m in accepted for g in m['validationGroupIds']}
    modules += len(accepted)
    for group in lane['testGroups']:
        if group['id'] not in selected or group['currentRunId'] is None:
            continue
        run = next(r for r in group['runs'] if r['id'] == group['currentRunId'])
        assert run['result'] == 'passed' and run['currency'] == 'recorded-current'
        assert run['counts']['failed'] == 0
        groups += 1
        tests += run['counts']['passed']
assert (len(d['lanes']), modules, groups, tests) == (8, 5, 5, 113)
assert d['counts']['newProductionRegistrations'] == 0
assert d['counts']['newHardwareQualifiedMice'] == 0
print('8 brands; 5 accepted offline modules; 5 selected groups; 113 recorded passes')
PY
```

这是摘要计数复算，不代替完整的结构、版本关系或未来 CLI 验收。本次完整规划检查结果保存在 `planning-validation.json`，包括 Draft 2020-12 Schema、当前尝试、替代关系、元数据入口和计数一致性。

## 实施后才可运行的端到端步骤

前提：后续 tasks / implement 阶段已经创建 plan 中的脚本、完整输入 schema、合成测试夹具和维护指南。Node >=22.13.0；不添加新依赖。先在 `.mouselab-local/delivery-ledger/manifest.json` 准备明确输入，补齐既有身份核对结论、模块/测试版本及允许核验文件，不能把规划基线直接当成完整 manifest。

```sh
node --test tests/delivery-ledger.test.mjs
node scripts/delivery-ledger.mjs --manifest .mouselab-local/delivery-ledger/manifest.json
node scripts/delivery-ledger.mjs --manifest .mouselab-local/delivery-ledger/manifest.json --check
node scripts/delivery-ledger.mjs --manifest .mouselab-local/delivery-ledger/manifest.json --check --verify-inputs
node scripts/delivery-ledger.mjs --manifest .mouselab-local/delivery-ledger/manifest.json --shareable
```

预期：本地 `generated/ledger.json` 与 `REPORT.md` 为确定性输出；`--check` 一致时退出 0。明确字节核验通过时退出 0，stdout 单独输出核验结果，不把当前核验写回历史快照。共享摘要位于 `generated-shareable/`，没有本机路径或会话身份。

## 必须证明的场景

以下均使用合成 fixture、临时目录与台账定向测试；不执行实际驱动测试、访问厂商原件或重试停止项。契约与实体关系分别见 `contracts/delivery-ledger.md`、`data-model.md`。

| 场景 | 操作与预期 |
|---|---|
| 基线汇总 | 八品牌、5 模块、5 组、113 项；Hama 两份文件未接受；新增注册/实机均 0 |
| 当前尝试 | Ozone 同时有 initial 与 retry，只有显式当前回复有效；未知当前 ID、未核对身份或身份冲突退出 2 |
| 运行替代 | DECUS 18 被 24 替代，VELOX 25 保留，SPEEDLINK 得 49；重复相同引用仍是 49；循环/冲突退出 2 |
| 同名隔离 | 两个品牌有同名 moduleId/groupId、甚至相同 SHA，也保留不同身份与复核关联 |
| 未验证结果 | Hama 历史 19/20 且当前为空，当前接受计数 0，不读取其测试脚本 |
| 缺件 | 缺 DELIVERY 仍保留品牌行；缺必要验证依据不能计为通过，不自动创建缺失交付 |
| 哈希变化 | 仅修改合成 verify-bytes 文件，默认仍明确显示历史记录；显式核验退出 1，stdout 标记 changed，旧 SHA 不变 |
| 精确读取 | 给 reference-only 安装可记录读取的假文件接口；所有正常/失败模式均保持读取次数 0；嵌套路径不追读 |
| 路径与上限 | `../`、绝对路径、符号链接越界、未知字段或超过已定上限退出 2，未产生输出 |
| 可复现与只读 | 同一清单生成两次输出字节一致；删除或改动输出后 `--check` 退出 1，文件/目录快照前后不变 |
| 分享与转义 | 共享投影无内部路径/身份；普通品牌或缺口文本中的管道符、HTML 不能破坏表格或生成可执行内容 |

验收顺序：先纯数据选择与计数，再文件访问/输出，最后在本地真实元数据清单上执行 `--check`。保存命令、退出码与实际结果；没有成功执行的项目不能标为通过。

## 交接终点

当前完成的是规划资料及实际索引，尚没有生成器实施结果。后续由 `$speckit-tasks` 拆出 A–D 工作包，再进入实现。台账验证通过也不改变设备支持或发布状态。
