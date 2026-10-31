# Legacy G-Wolves HTM native follow-up — 2026-10-21

Source review only. Product, registry, metadata and tests were not changed; the prior source report now carries the corrected offset. No vendor executable, DLL or firmware was executed; no physical HID was accessed. REA Ghidra opened only the fixed2024 original PE, analyzed five explicit selectors, and was closed. Original bytes were independently decoded with PE section mapping and Capstone. Decompiler output is supporting non-source pseudocode; assembly supplies exact byte offsets and return behavior.

The study closes two source ambiguities and identifies one prior report error. Full Apply/caller analysis is limited to the2024 application; both older applications were independently checked for transport, target query and outgoing header construction, not their complete Apply lifecycle. It does **not** justify adding writes, a response echo requirement, or3389 CPI conversion.

## 1. Correct the write header's fixed-byte offset

The statement in `docs/reverse-engineering/gwolves-htm-legacy-native.md` that the branch's fixed0x9f is at **native offset7** is incorrect. All three fixed original applications put it at **native offset3 = Feature6 payload offset2**. Profile data starts native8/payload7 as previously reported.

Exact source-derived original general-profile write template:

| Native byte index | WebHID payload index | Original value |
|---|---|---|
| 0 | reportId argument | 6 for MsFw low nibble4 |
| 1 | 0 | 11/21/31 hex for target profile1/2/3 |
| 2 | 1 | zero |
| 3 | 2 | fixed9f hex |
| 4..7 | 3..6 | zero |
| 8..165 | 7..164 | 158 merged general-profile bytes |
| 166..519 | 165..518 | zero in this original caller |

This is a reconstruction from original instructions, not a physical capture. The9f field remains unnamed: neither its resemblance to158+1 nor a prior report is proof of a checksum/length semantic.

In2024 SetProfile`4154e0`, the outgoing payload starts at local`[SP+8]`. At`415552` the code pushesESI; at`415556`, `lea edx,[SP+13h]` therefore selects payload+7 for data. Two further pushes at`41555d/41555e` changeSP again; `41555f mov [SP+16h],cl` therefore writes payload+2. It does not write payload+6. Ghidra independently recovered `local_20c` for command, `local_20a` for9f (difference2), and `local_205` for the data (difference7).

The two old executables independently show the same sequence in SetProfile`415330`, particularly`4153a2..4153b3`. Their relevant scoped code is identical, though the whole application hashes differ. `verify.py` pins the actual bytes in all three images.

SetProfile directly invokes the large-report SET wrapper (`415070` in2024, `414ec0` in old apps). It does **not** first send Feature5 selector11/21/31. The small selector transport belongs to the GET path. The big wrapper initializes519 payload bytes to zero, copies518 bytes from the constructed payload, sets reportID6, and submits native length520. The original general-profile caller chooses data length158 at`417e9b`.

Accordingly, “preserve500 returned bytes and send all500 back” is not the proven original application behavior. The caller reads500, merges fields, then sends158 in a zero-filled report. Although the generic SetProfile helper accepts lengths up to512, that bound is not evidence that arbitrary500-byte profile writes preserve hardware state or have supported semantics.

## 2. GET header/profile association remains unproved

2024 GetProfile`415420..4154de` sends Feature5 query11/21/31 for target1/2/3, waits the driver's delay (constructor sets20ms), then invokes GET data`415140..41522d`. Old equivalents are GetProfile`415270` and GET data`414f90`.

The GET data wrapper allocates a native520-byte buffer, initializes reportID6 and zeros before calling the lower device GET routine. On a successful return, it immediately copies500 bytes from native offset8 (Feature6 payload offset7). It does not inspect any returned header byte, compare a command/profile, or calculate/check a header checksum. The success path contains no conditional header validation. The initialization zeros are **input to GET**, not evidence that the returned header must be zero.

Therefore actual Feature6 response payload bytes0..6 remain unknown here. One cannot impose the outgoing SET header, fixed9f, or11/21/31 as an incoming echo contract. Native offset0 is the supplied report ID; this does not authenticate target or freshness. The separate500-byte response suffix beyond the known158-byte configuration prefix also remains opaque.

Current read-only behavior can truthfully describe query-target ordering plus repeated prefix/profile consistency. No nonce/cryptographic echo is required merely because another family has one. Conversely, repeated stable reads do not establish freshness or exclude a switch-away-and-back or another process. This task provides no new stronger on-wire association check.

## 3. Complete2024 save tail is SetMode, not an independent commit

Ghidra resolves the selector inside`417d60` to the full function`4179d0`, whose original logging name is `Apply_M_STD_8948_1`. For the general-settings flag, the path is:

1. GetProfile(target) at`417dca`, obtain its existing bytes.
2. Check the observed sensor tag against configured sensor, merge at`418b50`, pack at`418ed0`.
3. Select158 bytes at`417e9b`, SetProfile(target) at`417ecf`, then Sleep20ms at`417ef8`.
4. Other flags can write unrelated LOD, debounce, button/macro-related records; these are outside this task's admission scope.
5. After any profile loop, virtual call at`418246` uses vtable+1c. The constructor assigns exact vtable`5e3df8`, and its+1c entry is`415320`. That function logs/implements SetMode: command2 with the requested zero-based profile incremented by one. It is profile selection, not an independently established commit.

There is no same-target independent configuration verification after the general-profile SET in this reviewed path. A multi-profile apply loop can subsequently execute GetProfile for its **next target**; that is not verification of the previous target. The lexical direct-call inventory and full pseudocode are retained, with the virtual dispatch resolved explicitly rather than assumed absent.

Transport success,20ms delay, a GUI success notification or a final profile switch cannot prove persistence. Firmware behavior behind SET might persist automatically, but this host evidence does not establish that. No separate persistence command or power-cycle contract was found/proved by this bounded review. A future write implementation still needs exact bounded preservation rules, complete preflight, independently selected same-target GET after SET, uncertain-write handling without native automatic retries, and an accurately limited persistence claim. No writer is admitted by this report.

## 4.3389 distribution choice has a concrete identity collision

Both old applications' original Cfg.ini declare the same `PSD=56,31,36,31` underMS. Yet the ACE archive's SENSOR_2 uses `DPIRANGE=50,16000,50,1`, while the BY3360 archive has an explicit100..12000 table whose hardware values start at1. The range expansion remains unproved; this report does not assign the ACE range a guessed hardware formula.

The2024 identity path`415230` sends Feature5 command1, reads the small response and copies four bytes. Its consumer`41471d..414777` optionally compares all four bytes against configured PSD. The PSD reader at`47cbf9..47cc68` parses MS/PSD, using base16, requires four entries and clears the restriction on invalid parsing. The2024 configuration only has a commented PSD line, so that build does not supply a stricter distribution identity gate.

Thus the **already observed original identity scheme is insufficient to distinguish these divergent3389 configurations**. Same VID/PID, sensor tag15 and four identity bytes56/31/36/31 cannot select one of the two tables generally. App package name/version/hash is provenance of the host table, not identity supplied by the physical device. Do not choose a table by archive name or assume every3389 code has the same CPI meaning. No new3389 conversion is justified.

## Original identities and verification

All paths are under the retained `output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/gwolves-return04/<prefix>/app-0/app/`:

| Prefix | App | Full app SHA256 |
|---|---|---|
| 760c62a140ec1979 | OemDrv.exe |706fbbae3b51f14c07974ecc1d59e2304e90cb8f37527c260ebb28d195fa72f9|
| efcb6c2fca958c19 |G-Wolves HTM.exe|b9951d69ecb53c7952f7ccdf6ad1c20c33009591c0764b16354e5224f2bf46f5|
|29189b081a780211|G-Wolves HTM.exe|198216684bdd4884c7a414bd94ec0c976d946ec88430f71c63aa6b6ad86e20bd|

`evidence.json` records the three Cfg.ini hashes, common Lowerdev.dll hash,18 bounded original byte spans with PE-mapped file offsets and hashes, exact assertions, the scoped call inventory and remaining unknowns. `rea-decompile.json` retains the five selector results and canonical entries. Both non-entry selectors were explicitly recorded:415060 resolves414f90;417d60 resolves4179d0. Ghidra warns that type propagation did not settle in the large Apply function; exact argument storage/offset claims above use independently checked assembly.

Run from the repository root:

```text
/Users/milo/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3 .mouselab-local/strengthen-goal-20261021/htm-native-followup/verify.py
```

Result:72 original-source checks passed;18 raw spans. These are static-source checks, not72 device tests. No production/runtime tests were needed because this task made no product changes. The prior public source report has been corrected from native9f offset7 to3 (payload2). The incoming header remains unknown, and SetMode remains distinct from persistence. Existing read-only support remains the justified scope.

[Machine-readable original-byte evidence](../../research/artifacts/gwolves-htm-native-followup-20261021.json) records the checks and hashes.
