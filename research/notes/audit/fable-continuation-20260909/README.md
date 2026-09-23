# Fable continuation — 2026-09-09

实际模型为 `claude-fable-5-1`，两路独立研究后由第三路综合；进程退出码 0。下列原始报告完整保留，包括其当时未确认、后来修正的判断。

- [A：前四份报告逐项复核](node-a-prior-report-crosscheck.md)
- [B：Razer 原生包追踪](node-b-razer-native-trace.md)
- [综合报告](synthesis.md)
- [协调者原始结果](coordinator.md)

输入是冻结的官网源码和原生补充包；没有本轮新增的 GW056 0.0.9.4 固件。因此报告中的宏设备端未知项，需结合后续[固件证据与实现](../../../../docs/reverse-engineering/gwolves-gw056-macro-lifecycle.md)阅读，不能用于否定或背书后续实现。所有判断均为源码研究，未进行实机验证。

本次新增的重要线索：Razer WEB229 确实绑定并调用 lift-setting GET，而对应原生模块采用缓存；非对称设置的读写偏移仍有冲突。

[执行与校验清单](../../../artifacts/fable-continuation-20260909.json)记录原始 JSONL、三个节点 transcript 和保存文件的 SHA-256。已再次从 transcript 独立提取最终文本，与四份保存报告逐字核对；保存文件只追加一个末尾换行。协调者与三个研究节点的正文模型均为 `claude-fable-5-1`；CLI 汇总用量另列 Haiku，该记账字段单独保留，不据此改写报告作者。
