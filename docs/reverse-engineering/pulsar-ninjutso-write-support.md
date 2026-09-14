# Pulsar and Ninjutso settings sessions

Implemented on 2026-09-08 from official browser-driver protocol facts. Both sessions expose experimental device settings writes and retain `hardwareVerified: false`. These are executable adapters with synthetic transport tests, not claims of successful physical-device testing. No manufacturer program was executed, no HID device was opened, and no third-party driver implementation was copied.

This document supersedes the earlier *runtime scope decisions* in `pulsar.md` and `ninjutso-protocol-audit.md`; their historical source observations remain useful. Ninjutso's original offline inspector still returns `offlineOnly: true` and `correlationVerified: false`: its raw-byte parsing alone does not prove a live transaction.

## Official sources and reproducible locators

Pulsar's historical `index-CxlQeYOV.js` URL returned HTTP 404 during this work. The current [official vMouse page](https://bbb.pulsar.gg/vMouse/) supplied `index--Ohq-9Y9.js`, which was downloaded and inspected without execution. Its local acquisition is `.mouselab-local/pulsar-ninjutso-write-support/pulsar-vmouse.js`. Ninjutso files were reused from the existing official acquisition under `.mouselab-local/pipelines/eloshapes-20260907/web/ninjutso/javascript/`; all four listed original-file hashes were checked again.

| Source | SHA-256 | UTF-8 byte offsets / facts inspected |
| --- | --- | --- |
| [Pulsar vMouse JavaScript](https://bbb.pulsar.gg/vMouse/assets/index--Ohq-9Y9.js) | `a27c8ce5976e7a4e7b386caf9f32035f8134d3e6c7bbbca941c926c78ba190bc` | 88565 packet builder; 90321 queued SET; 92659 DPI SET and selection; 94316 rate SET; 100521 eS Xlite PID record |
| [Ninjutso control helpers](https://www.ninjaforce.co/_nuxt/BiYPX5p0.js) | `cd9cf8fdfb6f96e62d9bef64e6bce179364fa4e0f9b37f23a74f4b2f7e296da3` | 380 DPI table SET; 661 / 712 active-stage SET; 1137 rate SET; 2536 LE16 DPI encoding |
| [Ninjutso configuration initializer](https://www.ninjaforce.co/_nuxt/C1GOt8qE.js) | `0ce0d958864149cc7d77c40ba728a0d4f1d6c5d5a4bcf02dbff8edb9e2b51b8c` | 816 profile GET; 1098 configuration GET / source checksum |
| [Ninjutso performance UI](https://www.ninjaforce.co/_nuxt/wgi1tQam.js) | `acfebcf4b26f7fe9cd00dc361d1a1554fd187d05e9614c0f1eb1fa8321aa3f07` | 4333 active-stage helper call; 4647 variant DPI ceiling; 4882 minimum / rounding; 5071 rate handler; existing audit records receiver-specific rate gating |
| [Ninjutso device store](https://www.ninjaforce.co/_nuxt/DnKJfvde.js) | `9090ae81702564a0b3bf0f4361a6b8a9b3ec991f94b71dfc12cf85aeb81bb738` | 5431 exact candidate filters; existing audit records receiver and sensor variant lists |

The original manufacturer files stay in local acquisition storage. This delivery includes independently written protocol encoders, sessions, tests and this evidence summary.

## Admission and capabilities

| Adapter | Exact candidate identities | Descriptor requirements | DPI writes | Polling options |
| --- | --- | --- | --- | --- |
| `pulsar-vmouse-config` | `3710:9604` wired; `3710:5602` receiver | One unambiguous Feature `0E`, 63 payload bytes, usage page `FF05` / usage `0001`; no protected ancestor | 50–42,000, integer step 1 | 125, 500, 1000, 2000, 4000, 8000 Hz |
| `ninjutso-sora-v2` ordinary mouse | `1915:AE11`, `AE12`, `AE13` | One vendor collection with unique Feature `05` / 31 bytes and Feature `04` / 73 or 703 bytes | 100–26,000, step 50 | 1000 Hz |
| `ninjutso-sora-v2` 3950 mouse | `1915:AE14`, `AE15`, `AE16` | Same | 100–30,000, step 50 | 1000 Hz |
| `ninjutso-sora-v2` ordinary receivers | `1915:AE1C`, `AE8C` | Same, plus attached ordinary mouse PID and online GETs | 100–26,000, step 50 | AE1C: 1000; AE8C: 1000, 2000, 4000, 8000 Hz |
| `ninjutso-sora-v2` 3950 receiver | `1915:AE8A` | Same, plus attached AE14–AE16 PID and online GETs | 100–30,000, step 50 | 1000, 2000, 4000, 8000 Hz |

Ninjutso's collection usage is not established by the source. The matcher consequently requires the actual descriptor to declare a vendor page (`FF00`–`FFFF`), with both exact report lengths in the same collection. It rejects duplicate IDs, standard/protected ancestors, missing reports and mixed layouts. It chooses 73 versus 703 from that descriptor, never from a product-name substring. This is a conservative supported channel shape, not a claim that every listed retail device exposes it.

Pulsar also queries attached mouse PID `9604`; its receiver must report a live wireless link. The Ninjutso receiver-to-sensor pairings above are deliberately narrower than the official generic chooser. Unknown, offline or mismatched attachments stop before settings can be written. PIDs and firmware prefixes are compatibility checks, not authenticated identities.

Ninjutso's official UI treats non-8K endpoints as fixed 1K; the adapter follows that mode rule rather than interpreting an old stored 8K code as an additional capability. Source DPI writes zero disabled slots. If a read returns nonzero dormant slots, DPI value editing stays telemetry-only so it cannot erase those dormant values. The separate stage selector and polling writes remain available.

## Setting frames and verification

Pulsar sends Feature report 14 with 63 payload bytes:

| Operation | Payload prefix; remaining bytes zero |
| --- | --- |
| DPI stage value | `A5 04 02 06 stage bound xLo xHi yLo yHi` |
| Active-stage selection, also re-sent after a DPI edit | `A5 02 02 02 count active` |
| Polling | `A5 07 02 01 code`, code 0–5 in table order above |

The scalar DPI setter edits the active stage; the shared stage setter can edit any returned stage without selecting it. Both change X. If the target stage is XY-bound, they change Y to the same value; otherwise they preserve Y and the independent-axis flag. Other stages remain unchanged. The shared selector changes only `active`, preserving the count and every DPI value. Between a DPI edit and the selection re-submit, the adapter rechecks profile, active selection and attached identity, aborting the second command if the context changed.

Ninjutso sends Feature report 5 with 31 payload bytes:

| Operation | Payload prefix; remaining bytes zero |
| --- | --- |
| DPI table | `05 00 00 01 00 profile 16 00 count word0Lo word0Hi … word3Lo word3Hi` |
| Active-stage selection | `0E 00 00 01 00 profile 16 00 zeroBasedStage` |
| Polling | `06 00 00 01 00 profile 16 00 code`, code 0=1K, 1=2K, 2=4K, 3=8K |

Ninjutso DPI words are `DPI / 50 - 1`. The scalar setter edits the active slot, while the shared stage setter edits a selected enabled slot; both retain the other enabled values, stage count, active selection and profile. The separate opcode `0E` selector uses the source's zero-based stage and preserves the table. If nonzero dormant slots make a table write unsafe, DPI editing remains disabled while the independent selector stays available because it does not rewrite or clear the table. The adapter sends no profile switch, reset, pairing or firmware command.

Neither reviewed SET helper reads a write acknowledgment. The implementations therefore do not interpret a successful `sendFeatureReport` as a device acknowledgment. Each operation instead:

1. Requires explicit write consent and validates the value against the shown capability before any I/O.
2. Clones the displayed settings at invocation before queueing. Both the subsequently published configuration and a fresh hardware snapshot must still match that captured baseline before SET; an earlier queued refresh or edit cannot authorize another queued edit. Battery/charging-only changes are excluded from configuration comparison. Silent preflight/readback does not replace the published baseline, while a validated no-op publishes its fresh telemetry without SET.
3. Sends the source-derived SET, allowing the source's settling interval.
4. Issues independent GET requests and verifies the requested value plus the other observed settings.
5. Publishes the new state only after comparison succeeds. A failure closes the session without retrying the SET or attempting a blind rollback.

Pulsar preserves the existing checked response layouts, command echo, declared payload length and finite pending-response polling. Its status values 0–2 are candidate data responses, not proof that SET succeeded.

Ninjutso normalizes only exact prefixed/unprefixed Feature layouts, checks the known firmware opcode and `AE` version marker, validates known ranges and reproduces the source configuration checksum. Each snapshot reads configuration twice and rejects differing settings; profile and attachment/firmware are checked around those reads. Write verification includes all configuration-body bytes except battery/link telemetry and the stored checksum, including unknown button/macro bytes and the source checksum gap byte.

The source checksum includes the report ID, omits the byte before its stored LE16 checksum, and compares an unmasked sum. This implementation does not silently repair that algorithm. Legitimate large-sum frames may therefore be rejected, matching the existing source inspector's limitation.

Ninjutso has no established configuration opcode/profile/status echo contract in these sources. Those unknown fields are not invented as mandatory success conditions. Repeated GETs, checksums and stable identity/profile reduce practical race exposure but cannot prove freshness of an otherwise identical stale response or detect every unrelated process racing the selected HID endpoint. These limitations remain visible here and `hardwareVerified` remains false.

## Validation and integration

Run:

```sh
node --test tests/hid-pulsar.test.mjs tests/hid-ninjutso.test.mjs
npm run check:types
```

The suites cover both Ninjutso report formats, exact candidate/descriptor rejection, independently specified SET vectors, stored-stage editing and active-stage switching, zero-I/O invalid input and consent failures, separate GET verification, preserved stages/bindings/settings, no-op writes, changed profiles/attachments, wrong known reply fields, checksum failures, ignored writes, unrelated drift, transaction serialization, delayed open, competing owners, timeout, cancellation and unplug. Fixtures are synthetic; none are mislabeled as hardware captures.

Integration exports are `matchPulsarVAdapter` / `createPulsarVSession` from `pulsar-vmouse-session.ts`, and `matchNinjutsoAdapter` / `createNinjutsoSession` from `ninjutso-session.ts`. Their states structurally satisfy `DeviceRuntimeState`, with `writeMode: 'experimental-device'`. Shared registry, chooser metadata and UI integration are handled separately from this change.
