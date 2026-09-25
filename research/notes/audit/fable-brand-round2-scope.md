# Fable 5.1 Workflow 精确审计范围

本地实现、复审与完整验证已完成。用户已明确授权将下列 **65 个文件，共 805,114 字节**发送给本机 Claude Code CLI 使用的**外部 Claude 服务**，由 Fable 5.1 的实际 Workflow 做三组独立审计及交叉复核。当前状态：审计及修复复查均已完成，见[结果归档](fable-brand-round2-workflow-2026-09-08.md)。下列字节数与哈希保留最初批准快照的版本。

范围包括前一轮驱动扩展、本轮 Rival 3/Nape Pro/EEPROM16 修复、共享界面接入、合成测试和协议说明。不含凭据、数据库、单独的实机录制、运行日志或厂商原安装包；测试和说明中的协议字节示例会包含在内。

审计只能读取这一份复制快照；禁用 Shell、文件修改、网络抓取、外部 MCP 和设备操作。来源事实与合成测试不得写成实机验证。文件字节数与 SHA-256 见 [JSON 清单](fable-brand-round2-scope.json)。

此前自动审批拒绝私有仓库文件向外部 Claude 服务传送，要求用户确认具体披露范围；这份清单是该最终确认的对象。

## 文件清单

- `components/compatibility-catalog.tsx`
- `components/hardware-session.tsx`
- `components/mouse-controls/hardware-controls.tsx`
- `docs/reverse-engineering/atk-vgn-write-support.md`
- `docs/reverse-engineering/attackshark-round2.md`
- `docs/reverse-engineering/compx-write-support.md`
- `docs/reverse-engineering/endgame-write-support.md`
- `docs/reverse-engineering/finalmouse-razer-write-support.md`
- `docs/reverse-engineering/glorious-core-round2.md`
- `docs/reverse-engineering/gwolves-native-round2.md`
- `docs/reverse-engineering/keychron-atk-vgn-round2.md`
- `docs/reverse-engineering/mchose-round2.md`
- `docs/reverse-engineering/pulsar-ninjutso-write-support.md`
- `docs/reverse-engineering/steelseries-round2.md`
- `lib/catalog-view.ts`
- `lib/hid.ts`
- `lib/protocols/adapter-metadata.ts`
- `lib/protocols/atk-eeprom-candidates.ts`
- `lib/protocols/compx-candidates.ts`
- `lib/protocols/compx-codec.ts`
- `lib/protocols/compx-session.ts`
- `lib/protocols/eeprom16-codec.ts`
- `lib/protocols/eeprom16-session.ts`
- `lib/protocols/endgame-candidates.ts`
- `lib/protocols/endgame-codec.ts`
- `lib/protocols/endgame-session.ts`
- `lib/protocols/finalmouse-codec.ts`
- `lib/protocols/finalmouse-session.ts`
- `lib/protocols/glorious-candidates.ts`
- `lib/protocols/glorious-codec.ts`
- `lib/protocols/gwolves-candidates.ts`
- `lib/protocols/gwolves-codec.ts`
- `lib/protocols/gwolves-session.ts`
- `lib/protocols/keychron-candidates.ts`
- `lib/protocols/keychron-codec.ts`
- `lib/protocols/keychron-session.ts`
- `lib/protocols/nape-candidates.ts`
- `lib/protocols/nape-codec.ts`
- `lib/protocols/nape-session.ts`
- `lib/protocols/ninjutso-codec.ts`
- `lib/protocols/ninjutso-session.ts`
- `lib/protocols/pulsar-vmouse-codec.ts`
- `lib/protocols/pulsar-vmouse-session.ts`
- `lib/protocols/razer-codec.ts`
- `lib/protocols/razer-session.ts`
- `lib/protocols/registry.ts`
- `lib/protocols/runtime.ts`
- `lib/protocols/steelseries-candidates.ts`
- `lib/protocols/steelseries-codec.ts`
- `lib/protocols/steelseries-session.ts`
- `lib/protocols/vgn-candidates.ts`
- `tests/catalog-support.test.mjs`
- `tests/hardware-session-ui.test.mjs`
- `tests/hid-compx.test.mjs`
- `tests/hid-eeprom16.test.mjs`
- `tests/hid-endgame.test.mjs`
- `tests/hid-finalmouse.test.mjs`
- `tests/hid-glorious.test.mjs`
- `tests/hid-gwolves.test.mjs`
- `tests/hid-keychron.test.mjs`
- `tests/hid-nape.test.mjs`
- `tests/hid-ninjutso.test.mjs`
- `tests/hid-pulsar.test.mjs`
- `tests/hid-razer.test.mjs`
- `tests/hid-steelseries.test.mjs`
