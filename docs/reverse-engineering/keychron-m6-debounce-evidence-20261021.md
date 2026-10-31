# Keychron M6 debounce evidence and remaining boundary

The exact M6 default8k branch is now resolved, but debounce writes remain unavailable because the complete postwrite effect on global and per-key settings is unknown. This audit adds no runtime setter.

The retained original Launcher (`1156d960dc55e42b475615a0e48ab40b1f7f56b21fe06edac94140121f1715d8`), exact M6 definition (`73239614f3c3c8429f889440f1e4d0924dd69104a069daa1e680bc4702d330f0`) and advanced UI (`76d282d8a8b77524b0ebd8e47f640be03e996a1b5a20a9f1ab0d6913324c59c5`) establish the host contract. Seven exact source spans are pinned in the local evidence package.

The default setter sends report B5 with 20 bytes. A global request begins `[0x43, value, 0, 0, 0]`; an indexed request begins `[0x43, value, 0x11, index, value]`. Remaining bytes are zero. Its original reply predicate requires E4 with byte 2 equal to 0x43. This explicit debounce predicate differs from SET40, whose E4 body is opaque.

The original UI and tool constrain values to integers 0–20. The per-key UI displays the first five model keys in native order `[0, 2, 1, 4, 3]`; the tool accepts indices 0–4. Version-aware feature1 mask 2 controls the advanced per-key section. The basic global slider is rendered independently, so this flag alone must not be treated as a global-write gate.

GET06 exposes global debounce at byte 17 and ten per-key values at bytes 30–39. The host wrapper writes and refreshes base info but supplies no expected mutation mask. A global write might affect per-key values, and the indexed packet repeats the value in both global and indexed positions. No recovered firmware handler or physical before/after capture establishes which status bytes must change. Assuming an effect map would weaken preservation checks.

The parent executed the exact selected pure setter and dispatcher in a restricted in-memory VM and checked all 126 packets (21 values × global plus five indexed modes) against independent literal bytes. Three originals and seven source spans passed hash checks. The source, verifier, packet results and report are retained at `.mouselab-local/strengthen-goal-20261021/keychron-debounce-source-parent/`. These are host-source results, with no vendor application, firmware or physical device execution and no claim of device acceptance or persistence.
