# G-Wolves 2024 native driver follow-up

The actual official Windows package `Driver_Software20240320.zip` was statically inspected to check whether it resolves the newer `33e4:3854` receiver ambiguity. **It does not: this driver implements a different protocol generation.** The downloaded EXE is a mixed native/C++ CLI .NET Framework 4.5 assembly, SHA256 `661c2d2f1ceb16ae343091bf53447b516533c05fa72d9f4a62f3f2670ff7c477`.

The examined product tables pair these wired/wireless PIDs under VID `33e4`:

| Wired | Wireless |
| --- | --- |
| `7204` | `7203` |
| `5408` | `5407` |
| `5404` | `5403` |
| `5804` | `5803` |
| `5808` | `5807` |
| `5908` | `5907` |
| `5704` | `5703` |
| `5708` | `5707` |

Neither `3854` nor `5618` occurs in these tables. The older initialization routine also enumerates `0012` and `0014`; its path filter looks for `mi_02`, which does not establish a WebHID usage page.

This implementation exchanges 65 native bytes with Feature report ID zero and checks status `a1` at native offset 1. Polling uses SET command `02` and GET `82` at native offset 3. The version query `81` returns six bytes at native offsets 5–10; a UI method uses bytes 9–10 as a model identity for the older PID families. This is not evidence that the newer shared receiver provides the same identity query.

The newer of this driver's two DPI functions uses SET `03` / GET `83`, route at native offset 4, metadata bytes at 5–6, and seven records starting at 7 with stride 7: big-endian 16-bit X, big-endian 16-bit Y, then RGB. Field scaling and metadata labels remain unaudited. This layout differs materially from the current `mouse.fit` four-byte DPI/checksum records.

No runtime code was changed. Do not transfer these commands or model checks into the newer report-8 session. Full provenance, exact method tokens/RVAs/body hashes and six static command/PID table hashes are in [the evidence manifest](../../research/artifacts/gwolves-native-round2.json). A static checker independently decoded and verified **10 methods and 6 tables**:

```sh
python scripts/research/check-gwolves-native-evidence.py \
  '.mouselab-local/pipelines/brand-round2-20260908/root/gwolves-native/Driver Software/G-Wolves_Software_V1.0.20.07( Date 03-20-2024 ).exe'
```

The checker requires `dnfile==0.18.0`, `dncil==1.0.2` and `pefile==2024.8.26`. `monodis` initially produced a partial listing and failed on a compiler-generated native type; the recorded methods were separately verified with the parser. No vendor code or HID operation was executed.
