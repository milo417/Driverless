# MCHOSE independent stored Y DPI implementation — 2026-10-11

Implemented in `lib/protocols/mchose-session.ts`. The seven pending independent-Y assertions now pass. The historical STOP entry in `mchose-y-source-comparison.md` describes the previous attempt; this report records the newly authorized implementation and its actual validation.

The session publishes `mchose-dpi-N-y` number fields for a named, supported model only when the current GET67 body already contains `val=255`, the slot is enabled, and that slot's observed Y value is an integer on the 50-DPI grid from 200 through the model maximum. This is a conservative software eligibility boundary, not proof that other marker values or firmware lack independent axes. Unknown models, invalid observed Y slots, disabled slots and other markers remain unavailable. An unknown active index does not prevent editing an eligible stored slot. The existing DPI operation registry continues to describe its X-only edits.

Each Y request validates its exact single `y` field and confirmation before HID traffic and captures the numeric input immediately. It shares the existing serialized settings transaction and original displayed-snapshot fence. A fresh identity/settings/identity read must still match the entire displayed configuration. The implementation patches only the selected LE16 at body offset `51 + 2 * (N - 1)` and sends one inverted Feature12 SET57 with the complete 63-byte body. It preserves X, profile, both link indices, enabled count, marker, every other Y slot, buttons and opaque bytes. The independent post-write identity/settings/identity read must match the complete expected body before publishing success. No-op edits issue no SET; stale or queued edits cannot overwrite a changed display, while ignored writes, unrelated-byte changes and cancellation cannot publish a confirmed result.

Direct REA tools inspected the saved official M HUB artifact without executing it:

- Original `.mouselab-local/driver-downloads-20260910/web/mchose/434a522915213721.js`: 7,739,355 bytes, SHA-256 `434a52291521372186b8f78808999ef00f85efd7c1f1169f1a53ac3a60d25ed6`. `open_binary` and `inspect_artifact` authenticated its identity; inventory evidence is `ev_a01066feb60816386a6338579dc91155b83568d7ed00551af3a8ef99ff8d36b5`.
- Independently selected original declarations `Xat`, `Kat`, `Wo`, `xR` and `i2t` were copied as inert excerpts with only `const`/semicolon wrappers. The manifest records original UTF-16 character and UTF-8 byte ranges separately, plus each derived SHA. The Xat literal field projection totals 64 frame bytes, including the command, and locates `val` at body byte 50 and the six little-endian Y values at bytes 51–62. Kat binds Xat to `0x12 0x57`; Wo inverts bytes and pads Feature12 to 64 bytes. The full-save xR function assigns `val=255`. The DPI UI uses a local axisY preference and dedicated SET40 also changes both link indices and `diff`, so this implementation uses the complete-preserving SET57 path instead.
- REA `analyze_javascript_application` analyzed the five excerpts as inert text: all five parsed with no parse failures and complete application coverage. Evidence `ev_5a5eb9a701abc4af19e11ea97d698eb1e77dcd7edc38a3e487fffee148e699a7`; a direct semantic trace found `dpiVal0` in Xat (`ev_204cc52845944abf74d5d4f8bc3350d8fe89fc98232bd0d1a4570306621b5c6e`). Dynamic calls and runtime effects remain unknown. A preceding analysis of the entire downloaded directory exhausted its semantic result budget, so it is retained as partial evidence and is not used to claim complete source semantics.

Local evidence lives under `.mouselab-local/pending-features-20261011/mchose/`: `source-excerpts-manifest.json`, `source-excerpts/`, `source-layout.json`, canonical `rea-evidence-bundle.json`, and check logs. The REA bundle was exported before closing this task's target.

Validation completed:

- `node --test tests/hid-mchose.test.mjs`: **49/49 pass**, including all seven Y regressions covering both links, preservation, gate/input rejection, unknown active slot, stale/queued writes, ignored writes, unrelated-byte drift and cancellation.
- `node --test tests/hid-mchose-advanced.test.mjs`: **59/59 pass**.
- `npx eslint lib/protocols/mchose-session.ts`: pass.
- `npm run check:types`: pass.
- `git diff --check -- lib/protocols/mchose-session.ts`: pass.

No physical HID was used. Actual sensor Y response and persistence after power loss remain unverified; `hardwareVerified` remains false. No vendor installer was executed, no tests were weakened, and no commit or deployment was made. Full-repository validation is coordinated separately.
