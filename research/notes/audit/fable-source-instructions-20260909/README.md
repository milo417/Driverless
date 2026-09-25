# Official-source Fable research execution record

Actual requested model: `claude-fable-5-1`. The frozen main snapshot contained 1,177 files, 853 official source entries and 143,140,555 bytes. Its [manifest](snapshot-manifest.json) and [execution record](execution.json) identify inputs, hashes, session and group IDs.

Four source-research groups completed and returned these original reports:

- [Native and component families](native-components.md)
- [Finalmouse, Ninjutso, Pulsar and Keychron](model-specific.md)
- [CompX, KO-ONE, G-Wolves and EEPROM16](structured.md)
- [Expanded official web brands](expanded.md)

The fifth verification group started but failed with **API 429 session quota** and produced no completed report. The separate fresh-native/late-web snapshot contained 339 files and 70,845,624 bytes; its Fable process initialized with the requested model, then its first request failed with the same error before reviewing anything. The service message was: `You've hit your session limit · resets 4:50am (America/Chicago)`. No alternate model was substituted, and neither failed review is represented as completed.

This failure concerns the new official-source research. The earlier [13-driver code audit](../fable-full-drivers-20260909.md), its independent cross-check and the KO-ONE evidence supplement had already completed.

Codex/peer source checks and code implementations are distinct from these raw Fable outputs. In particular, Finalmouse Bhop's firmware gate was independently completed and implemented; Razer product229 Smart Tracking remains [not ready for runtime writes](../../../../docs/reverse-engineering/razer-product229-smart-tracking.md) because its independent lift-setting GET is unestablished.

The original frozen inputs have also been copied to `.mouselab-local/audit-snapshots-20260909/official-source/` and `native-supplement/`. Every manifest entry was rehashed before and after copying: 1,177 and 339 files respectively, all matched. The execution record retains both original locations and these local archive locations. No credential or tool-connection settings were copied.
