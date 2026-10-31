# AULA native DPI controls — 2026-10-21

The existing AULA native EEPROM adapter now reads and edits current DPI, an explicitly selected stored stage, and the active stage within a conservative source-backed subset. It requires complete independent readback and preserves every other byte. This extends the registered adapter; it does not establish physical acceptance or power-cycle persistence.

The [evidence artifact](../../research/artifacts/aula-dpi-controls-20261021.json) records original manufacturer package identity, exact source hashes and UTF-8 byte spans, address/encoding facts, admitted identity combinations and independent expected packet vectors. The repeatable static verifier and pre-change source/test snapshots are under `.mouselab-local/strengthen-goal-20261021/aula/`. No manufacturer JavaScript, application, firmware or hardware operation was executed during this work. TypeScript parsed the original JavaScript as text; it was never evaluated.

## Original sources

The retained official distribution is `https://www.aulastar.com/AULA%20HUB.zip`, package SHA-256 `f18f4bfa2a6d66f24bed8d2c17b61eff8530ebc9ad0615344f72003f5bf9db08`, containing **Aula Hub Setup 1.1.22**. Its extracted original assets remain under:

```text
output/reviews/pro-protocol-execution-20260910/native-b/packages/
  f18f4bfa2a6d66f2/container-04.asar-extracted/dist/assets/
```

| Original asset | SHA-256 | Relevant source |
|---|---|---|
| `index-npIkQlTa.js` | `0b97fd16dc42ad77da883c318af8924318aeebd759270c944518c8afe7278090` | `FH` exact USB candidates, `b3` CID/MID/type handshake, `bl` native module routing |
| `Mouse-Btys7r-O.js` | `68674b3b52da0c9c1de7b24f1c7918e7bdac1dfa51cb077c408e7926cb1fbce6` | Original transport, flash reads/writes, sensor tables, DPI decoder and setters |
| `dpi-aqerznqq.js` | `61cf71c30996cb94cf5c21edd32c000104b3f1a2ed7ffc0897a864a5a7249d46` | Actual native DPI page and target grid |
| `info-D6QzriqS.js` | `54e4a1f5f81278b7cbf27d722bb22f39a2954a6830c774356c2044cbdeb7cec8` | Constructs the native service and invokes `Read_Mouse_Flash` |

The similarly named retained `desktop-index-npIkQlTa.js` has a different hash. This review uses the exact original asset matching the adapter's existing source identity and records its path explicitly. OpenMouse code is not an authority for these conclusions.

## Admission and firmware limits

The existing descriptor gate remains VID `3554`, native top-level vendor usage `ff02/0002`, report ID `8`, 16-byte Input/Output capacity, with exactly one unprotected matching channel. The actual handshake must identify CID `132`, a reviewed MID/type, and an online mouse when using a receiver. The current profile query must succeed before any write.

DPI is enabled only for these combinations:

| PID | Actual MID | Actual type | Model / connection |
|---|---|---|---|
| `f511` / 62737 | 5 or 8 | 2 | V1 or V3, wired |
| `f5d5` / 62933 | 5 or 8 | 0 | V1 or V3, receiver |
| `fb36` / 64310 | 4 or 7 | 3 | V1 Pro or V3 Pro, wired |

The native service's `init` explicitly assigns its `3395` transport sensor label to these USB branches. The original DPI writer consults the separate mouse-configuration sensor field, whose constructor defaults to `3950`; this discrepancy does **not** justify treating all sensor modes as equivalent. The implementation admits only the shared base encoding and the range where the two explicit tables agree. Its six identity lanes are deliberately narrower than the original generic native class.

PID `fb35` / 64309 lacks that explicit sensor branch in this asset, and MID 9 / V3 SE lacks a sufficiently resolved sensor mapping for this DPI review. They retain the adapter's existing independent controls. Other PID/MID/type combinations do not inherit DPI eligibility. No firmware build allowlist is established by this original host source; this implementation does not invent one or identify a firmware version from defaults. These are experimental host-source and live-data gates, not firmware-dispatch or hardware-verification claims.

## Read and write contract

All offsets below refer to the device's current-profile EEPROM view. Commands use a 16-byte payload excluding the API's report-ID parameter. Address bytes 2/3 are big endian, length is byte 4, and data begins at byte 5.

| Field | Address / length | Native method |
|---|---|---|
| Enabled stage count | 2 / 2 | `Set_MS_MaxDPI_Stage`; read through actual flash GET |
| Current active index | 4 / 2 | `Get_MS_CurrentDPI`, `Set_MS_CurrentDPI` |
| Stored DPI slot `i` | `12 + 4*i` / 4, `i=0..7` | `Set_MS_DPIValue`, `Update_Mouse_Dpi` |
| Stage colors | `44 + 4*i` / 4 | Preserved; no color write in this change |

Read opcode `08` fetches an explicitly addressed range. Write opcode `07` writes the addressed bytes. `Read_Mouse_Flash` obtains ten bytes at a time starting at address zero, including the final request at 250; the implemented snapshot therefore contains 260 bytes. `Get_Device_Eeprom_Buffer` independently issues the addressed `08` command. The native convenience function `getDPIArray` only returns cached objects and is **not** an independent readback contract.

The stored count and active index each use a checksum companion byte: the pair sums to `55` hex modulo 256. Count must be 1–8 and active must be smaller than count. The count is read but never changed by these new controls. Runtime stage numbers are one based; wire indices are zero based.

For the admitted base range, the original writer computes:

```text
raw = DPI / 50 - 1
low = raw & ff
high = raw >> 8
flags = (high << 2) | (high << 6)
record = [low, low, flags, (55 - low - low - flags) & ff]
```

The two low bytes and the two high-bit nibbles are identical in the original scalar writer. The record's four bytes sum to `55` hex modulo 256. The implementation only accepts enabled records with that symmetric base layout, a valid record checksum and a reviewed target value. It does not normalize differing X/Y bytes, discard extension bits, apply the original decoder's fallback branches, or infer unread values. Unknown or asymmetric enabled records hide all new DPI controls while preserving the raw state. Disabled slots remain opaque and are preserved regardless of their bytes or checksums.

Targets are **100–26,000 DPI in steps of 100**. This is the conservative intersection of the native `3395` base range (50–26,000 in steps of 50), the native `3950` base range (50–30,000 in steps of 50), and the actual native DPI page's 100-DPI grid. Higher sensor modes are excluded. The UI page's default-table initialization and its paired X/Y overwrite behavior are not imported.

Each target stage write is exactly four bytes at its own address; it does not replace a page, another stage, the count, colors or button/sensor settings. Active-stage selection writes exactly the two-byte scalar at address 4. Transport checksum is separately defined by the original `get_Crc` and report-ID subtraction: **report ID 8 plus all 16 payload bytes sums to `55` hex modulo 256**. Examples independently retained in the artifact include:

```text
# stage0 = 400 DPI; payload16, reportID8 supplied separately
07 00 00 0c 04 07 07 00 47 00 00 00 00 00 00 e1
# stage0 = 26000 DPI
07 00 00 0c 04 07 07 88 bf 00 00 00 00 00 00 e1
# active stage wire index2, checksum companion53
07 00 00 04 02 02 53 00 00 00 00 00 00 00 00 eb
```

## Preservation, freshness and uncertain writes

Every DPI snapshot requires all 260 bytes to have been read successfully. Two complete independent samples must agree; each sample brackets its reads with current-profile and actual identity checks. The new DPI methods capture the displayed snapshot at invocation, validate consent and values before I/O, and compare a fresh complete snapshot before sending one SET. A queued edit cannot silently adopt another edit's new state. A no-op sends no SET.

After the single write, two further independently fetched full samples must match the requested bytes and **all preserved bytes**, including disabled slots, colors, button records and sensor settings. A same-command or success-shaped SET response cannot substitute for that comparison. No optimistic success is published on disagreement. The protocol path has no separately inferred SAVE command or power-cycle persistence assertion.

This work also fixes the adapter's snapshot comparison: previously it compared only the intersection of known pages, so an unrelated page lost between display/preflight/readback could be treated as preserved. Known-byte masks must now match exactly before comparing the corresponding bytes. This stronger comparison applies to the existing AULA scalar controls as well. Reads that consistently lack an optional page still permit their independently observed controls; a change in availability during an edit requires a refresh.

An ignored write, drift in any preserved byte, profile/identity movement or missing independent readback prevents success and requires an explicit fresh read. The session never repeats an uncertain SET or sends a guessed rollback. A rejected/hanging send, timeout or cancellation terminates and closes the transport. Existing shared ownership and delayed-close safeguards remain in effect.

The new independent synthetic DPI device imports no production codec; it extends the existing memory transport with the original one-record/scalar write shapes. Tests exercise all six admitted lanes and the excluded combinations, exact packet vectors, read-only degradation for malformed/opaque records, independent current/stored stages, all-byte preservation, stale/queued edits, ignored writes, lost pages, uncertain transport and cancellation. These tests establish software behavior only. Firmware variation, physical sensor behavior, actual report timing and persistence across reconnect remain unverified.
