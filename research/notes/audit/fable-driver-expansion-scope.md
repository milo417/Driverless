# Fable 5.1 Workflow 审计范围

用户指定 Claude Fable 5.1 与 Claude Code Workflow。审计对象为本轮九品牌配置代码、配套合成测试和协议说明；目的地为本机 Claude Code CLI 使用的外部 Claude 服务。

隔离快照只包含下列文件，不含凭据、数据库、日志、实机录制或厂商原件。路径、字节数和 SHA-256 见 [JSON 清单](fable-driver-expansion-scope.json)。

- `components/compatibility-catalog.tsx`
- `components/hardware-session.tsx`
- `components/mouse-controls/hardware-controls.tsx`
- `docs/reverse-engineering/atk-vgn-write-support.md`
- `docs/reverse-engineering/compx-write-support.md`
- `docs/reverse-engineering/endgame-write-support.md`
- `docs/reverse-engineering/finalmouse-razer-write-support.md`
- `docs/reverse-engineering/pulsar-ninjutso-write-support.md`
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
- `lib/protocols/ninjutso-codec.ts`
- `lib/protocols/ninjutso-session.ts`
- `lib/protocols/pulsar-vmouse-codec.ts`
- `lib/protocols/pulsar-vmouse-session.ts`
- `lib/protocols/razer-codec.ts`
- `lib/protocols/razer-session.ts`
- `lib/protocols/registry.ts`
- `lib/protocols/runtime.ts`
- `lib/protocols/vgn-candidates.ts`
- `tests/catalog-support.test.mjs`
- `tests/hardware-session-ui.test.mjs`
- `tests/hid-compx.test.mjs`
- `tests/hid-eeprom16.test.mjs`
- `tests/hid-endgame.test.mjs`
- `tests/hid-finalmouse.test.mjs`
- `tests/hid-ninjutso.test.mjs`
- `tests/hid-pulsar.test.mjs`
- `tests/hid-razer.test.mjs`
