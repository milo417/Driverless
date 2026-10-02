# Glorious pairing protocol follow-up

The 2026-09-07 follow-up rechecked the original Pairing Utility 3.0.0.7 with static .NET metadata and IL parsing. It adds no runtime adapter or pairing operation. The source files remain local; no manufacturer assembly, decryption routine, executable or HID operation was executed.

The [machine-readable evidence](../../research/artifacts/glorious-protocol-audit.json) records two original SHA-256 hashes, seven method bodies and 31 hashed evidence spans. It supplements the [earlier Endgame/Glorious investigation](endgame-glorious.md) and its model/receiver tables. The exact source is the utility linked from [Glorious software](https://www.gloriousgaming.com/pages/software).

## Confirmed commands

Offsets below include the Windows native report-ID prefix. The utility uses zero-initialized buffers. A 65-byte native Feature buffer suggests report ID 0 and 64 WebHID payload bytes, but the collection usage and a physical descriptor remain unverified.

| Operation | Native request fields | Native response | Actual transport |
| --- | --- | --- | --- |
| Read RF address | `[4]=04`, `[6]=8a` | RF bytes `[7..10]`; caller accepts status `[1]=a1` or `a0` | SetFeature, wait 200 ms, GetFeature |
| Set pairing state | `[3]=01`, `[4]=01`, `[6]=0c`, `[7]=state` | No acknowledgment read | SetFeature only |
| Read pairing state | `[3]=01`, `[4]=00`, `[6]=8c` | State at `[7]`; caller ignores transport success | SetFeature, wait 200 ms, GetFeature |
| Copy RF address | `[4]=04`, `[6]=0a`, address at `[7..10]` | Caller requires `[1]=a1` | SetFeature, wait 200 ms, GetFeature |

`SetPairStatus` passes a 200 ms argument to the wrapper, but its send-only branch does not use that delay. All these callers disable the optional checksum branch. The shared transport also contains a 91-byte protocol branch; its status value `02` must not be transferred to the 65-byte pairing protocol. No automatic retransmission is established by the reachable Feature call path.

## Response validation gap

`GetRFAddress` deliberately performs its own `a1` **or** `a0` test after ignoring the wrapper's boolean result. That is evidence about this specific caller, not permission to accept `a0` universally.

More significantly, `GetPairStatus` discards the transport result and returns response byte 7 without its own status check. A non-`a1` response containing state 2 can therefore reach the UI success branch in this code. This is a static control-flow observation; no hardware failure or exploit was demonstrated. A future Driverless adapter needs independent checks of response status, command identity and freshness before interpreting pairing state.

## Scan and binding flows

The scan branch sets state 0, waits 500 ms, sets state 1, then starts a 500 ms timer with a 30-tick countdown. State 2 resets state 0 and invokes the named `ShowScanPairSuccessUI` method. State 3 also resets state 0 on the failure path. A nonpositive countdown stops the timer and resets state 0. The work done on each tick makes this a nominal tick limit, not a guaranteed 15-second wall-clock deadline.

Internal model indices 9 and 11 select this scan branch; their exact mapping to the INI's model names is still unresolved. The alternate flow copies an RF address into the receiver. Golden receiver PID `2037` additionally changes receiver identity through command `0b` and waits up to 10,000 ms for re-enumeration. These operations change receiver binding or identity and remain research evidence.

Physical descriptor checks, independent RF readback, wrong-model rejection, cancellation, timeout and re-enumeration captures are still needed before runtime pairing can be implemented. RF addresses must remain local.

## Reproduce the evidence check

Use a local analysis environment with `dnfile==0.18.0`, `dncil==1.0.2` and `pefile==2024.8.26`. From the repository root:

```sh
python scripts/research/check-glorious-protocol-evidence.py \
  --source-dir .mouselab-local/pipelines/eloshapes-20260907/native/extracted/glorious-pairing.zip-128716.7z
```

The check verifies source sizes/hashes, method names/tokens/RVAs, method-body hashes, decoded instruction boundaries and every recorded span hash. It does not execute target methods or prove the prose's hardware semantics. Expected result: two sources, seven methods, 31 spans, zero hardware commands.

The assembly has deliberately invalid tokens in dead entry code. The parser may report metadata warnings (`stream is too small`, `invalid compressed int`); the entry branch skips the invalid calls, and all recorded methods and spans parse and match their hashes. Method-relative offsets in the JSON include the 12-byte method header; the JSON records corresponding file offsets to remove ambiguity.
