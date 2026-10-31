# Keychron M6 configuration candidate

Current protocol and qualification details are maintained in the [2026-10-21 status/control repair](keychron-m6-status-repair-20261021.md). This supersedes the earlier description of GET06 byte1 as active DPI and of M6 using the kc_lite B3/63 system setter. Original source evidence and the historical fixture are retained rather than relabeled as current validation.

Scope remains wired3434:D060 and the unique FFC1 control interface of D029 identifying exactly one active3434:D060 child. The exact M6 JSON selects the default8k branch. Qualified linked five-stage DPI, active selection, polling, LOD, Motion Sync, angle snapping, ripple control and1–240-minute sleep use complete independent readback. Metadata availability, feature flags, enabled count, grid and mode selection determine which controls are writable; unavailable branches are omitted. Buttons and107 single-key actions use their separately qualified GET62/SET52 path.

| Message | Payload excluding report ID |
| --- | --- |
| B3 GET06 → B4 |63-byte status; profile1; mode selections low/high nibbles2/3/4; five LE16 DPI words5–14; count16 |
| B5 GET02 → B6 |20-byte request `[02,mode,...]`; declared-length metadata reply, minimum16 for control qualification |
| B5 GET03 → B6 |Receiver slots; exactly one active3434:D060, bracketed around each complete status read |
| B5 SET40 |20 bytes; three DPI selections1–3; five LE16 values4–13; count5 at14 |
| B5 SET41 |20 bytes; two polling selections1–2; all six stored codes3–8; count9 |
| B5 GET/SET0A |20 bytes; GET `[0a,02]`; SET `[0a,01,minutes]`; direct getter must agree with status18 |
| B5 SET42 |20 bytes; LOD1; sensor flags2–4; scroll6; fps8; preserved LOD-level11 |

The descriptor still requires unique B3/B4 63-byte reports and B5 capacity20–63, with exact declared B6 input length3–63 (receiver17–63). Short metadata capacity retains independent button support but withholds dependent controls. All report IDs must belong to one unique FFC1:0001 collection. Ownership, bounded operations, cancellation, receiver identity and complete private snapshot checks apply throughout.

Every changed transaction sends at most one SET, then independently reads the expected complete configuration. Unknown status bytes and metadata participate in comparison; only battery/charging byte19 is excluded. Failed or ignored writes never retry or publish success. There is no nonce guarantee against arbitrary delayed identical replies. Hardware acceptance and persistence remain unverified. Historical upstream author observations and original evidence remain in [the original sidecar](../../research/artifacts/keychron-m6-write-support.json); they are separate from local synthetic tests.
