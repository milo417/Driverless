# 待批准的 Fable 核心代码复查范围

这份范围尚未发送。目的地为本机 Claude Code CLI 使用的外部 Claude 服务，指定模型 `claude-fable-5-1`。运行时将关闭所有工具与项目自动发现，只发送已经固定的输入文件。

共30个源码、测试和迁移文件；不含实机录制、厂商源码、凭据、数据库或日志。具体路径和SHA见[范围清单](fable-review-scope.json)。可直接检查[完整待发送文本](../../../.mouselab-local/fable-core-review-input.txt)。

输入 358720 字节，SHA-256：`7e4d1415e5fe11ca86ca7d14b0ee4e02aa72baf20e4a83f9dfc1af40d1006b7e`。

- [lib/protocols/runtime.ts](../../../lib/protocols/runtime.ts)
- [lib/protocols/koone-session.ts](../../../lib/protocols/koone-session.ts)
- [lib/protocols/compx-codec.ts](../../../lib/protocols/compx-codec.ts)
- [lib/protocols/compx-session.ts](../../../lib/protocols/compx-session.ts)
- [lib/protocols/hidpp-discovery.ts](../../../lib/protocols/hidpp-discovery.ts)
- [lib/protocols/hidpp-codec.ts](../../../lib/protocols/hidpp-codec.ts)
- [lib/protocols/registry.ts](../../../lib/protocols/registry.ts)
- [lib/protocols/adapter-metadata.ts](../../../lib/protocols/adapter-metadata.ts)
- [components/hardware-session.tsx](../../../components/hardware-session.tsx)
- [components/mouse-controls/hardware-controls.tsx](../../../components/mouse-controls/hardware-controls.tsx)
- [components/device-panel.tsx](../../../components/device-panel.tsx)
- [components/protocol-capture.tsx](../../../components/protocol-capture.tsx)
- [lib/hid.ts](../../../lib/hid.ts)
- [lib/protocol-capture.mjs](../../../lib/protocol-capture.mjs)
- [lib/protocol-capture-draft.mjs](../../../lib/protocol-capture-draft.mjs)
- [shared/protocol-capture-schema.mjs](../../../shared/protocol-capture-schema.mjs)
- [server/api.mjs](../../../server/api.mjs)
- [server/vps.mjs](../../../server/vps.mjs)
- [server/support.mjs](../../../server/support.mjs)
- [db/schema.ts](../../../db/schema.ts)
- [drizzle/0003_protocol_captures.sql](../../../drizzle/0003_protocol_captures.sql)
- [server/migrations/postgres/0004_protocol_captures.sql](../../../server/migrations/postgres/0004_protocol_captures.sql)
- [scripts/research/build-capture-hook.mjs](../../../scripts/research/build-capture-hook.mjs)
- [tests/hid-koone.test.mjs](../../../tests/hid-koone.test.mjs)
- [tests/hid-runtime.test.mjs](../../../tests/hid-runtime.test.mjs)
- [tests/hardware-session-ui.test.mjs](../../../tests/hardware-session-ui.test.mjs)
- [tests/protocol-capture.test.mjs](../../../tests/protocol-capture.test.mjs)
- [tests/protocol-capture-draft.test.mjs](../../../tests/protocol-capture-draft.test.mjs)
- [server/protocol-capture.test.mjs](../../../server/protocol-capture.test.mjs)
- [server/vps.test.mjs](../../../server/vps.test.mjs)
