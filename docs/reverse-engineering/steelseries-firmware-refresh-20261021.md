# SteelSeries firmware identity refresh, 2026-10-21

Prime Mini, wired Prime, Rival 5 and Rival 3 Gen 2 now recheck their exact reported firmware before and after every configuration-read round. Their complete snapshots retain the raw firmware reply. This covers initial and repeated connection, ordinary refresh, unchanged edits, write preflight, pre-SAVE verification and post-SAVE verification. Prime+ already had this structure and remains unchanged as a negative control.

Previously these four sessions checked firmware only during initial connection. Independent synthetic devices reproduced later version/build changes being ignored while writes and SAVE continued. This demonstrates a software observation gap; it does not establish that physical firmware can change without disconnection.

Each session uses its own reviewed request selector, ASCII offset, full build string, framing and decoder. No protocol command, model identity, allowed firmware or write capability was added. Two read rounds now contain four firmware GETs. A changing write's three observation windows contain twelve. Existing command delays still apply.

| Change becomes visible | Required outcome |
|---|---|
| Before a write or during its initial read round | Reject before SET or SAVE |
| After SET, before SAVE | Reject without SAVE; a SET may already have occurred |
| After SAVE | Reject without publishing success; SET and SAVE may already have occurred |
| During read, repeated connection or unchanged edit | Reject without a successful state publication |

The new matrix passed **123/123** tests, including all 27 setter entry points across five sessions, exact command cycles, wrong full hashes, version-only replies, malformed ASCII/padding/length, timeout, cancellation, late replies and non-firmware read failures. An independent review passed 64 raw parser checks and five actual-session malformed-configuration checks. The earlier 338-test combined run passed 336 tests; two old fixed-offset hooks were corrected for the added reads and passed a targeted rerun. TypeScript and lint passed. These are separate executions.

The reported version remains a device claim, not cryptographic authentication of its image. Repeated reads do not make USB transactions atomic or establish power-cycle persistence. All validation used original-source analysis and synthetic transports; no physical HID write, vendor program or firmware execution occurred.

The [artifact](../../research/artifacts/steelseries-firmware-refresh-20261021.json) records the baseline observations, independent review, logs and 19-file release hashes. The shared regression is `tests/hid-steelseries-firmware-refresh.test.mjs`; each affected research family fingerprints all five concrete sessions, codecs and fixtures used by that regression.
