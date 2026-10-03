# G-Wolves wired active DPI stage selection

The existing `gwolves-htx-config` session offers selection of an already configured
DPI stage for wired HTX Ultra `33e4:5618`. This is source reviewed and synthetic
tested. `hardwareVerified` and `identityVerified` remain false. The capability
adds no receiver, native Bridge, firmware, persistence or identity admission.

The official mouse.fit Compx class `Die` selects this wired VID/PID through
`XVI=0`, MID `05`, `JM_056_3950`. Its `setActiveDPI` invokes
`Set_Device_Eeprom_Value(CurrentDPI, stage - 1, 2)`; CurrentDPI is address 4.
`getActiveDPI` independently issues `Get_Device_Eeprom_Buffer(CurrentDPI, 2)` and
returns the incoming scalar plus one. The vendor cache update and SET ACK are
not confirmation. Source hashes and exact byte spans are pinned in
[the source review](../../research/protocol-extraction/gwolves/active-dpi-stage-source-review.json).

For one-based stage `s`, the exact Output report 8 payload is:

```text
07 00 00 04 02 (s-1) (86-s) 00 00 00 00 00 00 00 00 EB
```

The scalar pair sums to `55`; the report-inclusive packet checksum is always
`EB`. Stage 2 uses `07 00 00 04 02 01 54 00 00 00 00 00 00 00 00 EB`.
The separately evidenced direct GET is
`08 00 00 04 02 00 00 00 00 00 00 00 00 00 00 00 3F`; production reuses the
existing complete 44-byte profile reads instead of introducing another read path.

A healthy independently read profile publishes `activeDpiStage.current` and
options `1..enabledCount`. Every interpreted field must be readable: an unknown
polling code or any malformed enabled record withholds selection and leaves the
profile read-only. An unreadable active record remains fatal. Disabled record
slots and opaque bytes remain preservation data.

Selection uses the existing consent, descriptor, ownership and serial transaction
boundaries. Invalid, missing, fractional, NaN or disabled stages send no I/O.
The requested primitive and shown profile bytes are captured before queue entry;
a queued edit cannot overwrite a prior edit's refreshed state. Preflight reads
the complete profile twice, at addresses 0/10/20/30/40 with lengths 10/10/10/10/4.
Both images must agree and equal the captured display. The strict codec changes
only expected bytes 4/5. A same-stage no-op still performs ten fresh GETs.

A changed selection sends one SET, accepts only a correctly framed successful
status ACK, then observes two complete profiles again. Both must equal the entire
44-byte expected image before publication. Selection, current X/Y and telemetry
come from those observations. All 42 other bytes, including polling/count, every
stored DPI record, unused slots and bytes 40–43, must remain equal. Failure closes
the existing session; it does not retry, compensate or claim success. A permitted
SET followed by failure retains `mayHaveChanged`. Existing command spacing is
20 ms. Successful connect plus selection sends 31 frames.

Stored-stage DPI edits still preserve selection. Scalar DPI edits change X while
preserving the freshly read Y; explicit pairs set both axes. Shared dispatch and
the existing scalar DPI editor consume the offered capability. The selected local
editor row is separate from confirmed device selection; the active marker and
current DPI use published observations.

Synthetic tests verify software control flow, literal frames, immutable capture,
full-profile preservation, no-op/stale/degraded cases, reply faults and lifecycle
failures. They do not verify physical switching, macOS transport or persistence
across reconnect/reboot. Address 44 onward, including DPIColor at 44, lies outside
the current oracle. The protocol has no nonce: identical stale replies are
indistinguishable, and repeated chunk reads do not constitute an atomic hardware
snapshot. Receiver PID `3854` and other identities, including `5619` and `5608`, remain excluded.
