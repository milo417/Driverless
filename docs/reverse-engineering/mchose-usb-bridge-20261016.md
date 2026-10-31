# MCHOSE A5 V3 Pro USB/SPI bridge — 2026-10-16

The original V0004 `Mouse_Sub` image supplies the missing static USB side of the [main-controller command analysis](mchose-native-command-path-20261015.md). Its native descriptors expose command report ID `0x4d` on interface 2, with 63 payload bytes. Native code queues USB commands, sends 64-byte SPI transfers, matches responses, and submits responses to USB endpoint 3. This is a recovered bridge path, not a physical end-to-end validation or a new implementation of mouse controls.

Machine evidence: [mchose-usb-bridge-20261016.json](../../research/artifacts/mchose-usb-bridge-20261016.json). Local original-byte checks, disassembly, and two independent reviews are under `.mouselab-local/firmware-mining-round4-20261016/mchose-bridge/`.

## Original source and decoder boundary

The [official original](https://cdn.mchose.com.cn/configCenter/static/binaries/A5V3Pro_Mouse_Sub_V0004_xq75fwohn19u80o8.bin) contains 30,880 bytes, SHA-256 `dde3d0ffaf7349ce91a07f5d6b9838ea47a1abbe4b47d86ac92d693f86da56d2`. A fresh HTTP 200 retrieval exactly matches the retained September download. The retained decoded official configuration pairs this `Mouse_Sub` with the previously analyzed A5 V3 Pro V0004 `Mouse_Main`. The historical successful manifest row retains stale error text from an earlier failed retrieval; its successful status, source hash and fresh matching bytes are separately checked.

A byte-preserving ELF analysis container maps the entire original at `0x5000`; its single entry symbol is an analyst annotation. The first instruction jumps to reset `0x8d52`. Reset sets `gp = 0x200008e0`, SP to `0x20008000`, copies initialized data from `0xc7a0` into `0x20000000..0x200000ff`, clears BSS through `0x20000ecb`, and transfers through `mepc = 0x6c8e`. Original offsets throughout this report equal runtime address minus `0x5000`.

REA rejected the RISC-V ELF at architecture admission. Direct Ghidra 12.1.2 with generic `RISCV:LE:32:default` recovered startup structure but misdecoded WCH XW compressed operations as floating loads/stores and produced misleading pseudocode. That output remains in the audit material; it is not the basis for bridge semantics.

The final instruction evidence uses installed LLVM 22.1.8 `llvm-objdump -d --mattr=+m,+c,+xwchc,-d,-f`. LLVM documents its [WCH compressed-opcode support](https://github.com/llvm/llvm-project/blob/llvmorg-22.1.8/llvm/docs/RISCVUsage.rst). For example, original bytes `8c 21` at `0x7b12` decode as a byte load, and `ac a3` at `0x7b1a` as a byte store at offset 2. They complete the UTF-16 product-string construction for `MCHOSE A5 V3 Pro`; generic Ghidra instead displayed floating operations. No source bytes were patched and no complete correct decompilation is claimed.

## USB identity and command report

The native GET_DESCRIPTOR handler at `0x66a2..0x683e` selects these actual source records; their identity is not inferred only from nearby strings.

| Record | Address | Result |
|---|---|---|
| Device descriptor | `0xba00`, 18 bytes | VID `0x3837`, PID `0x4035`, USB 2.00, device release `0x0004`, EP0 maximum 64 bytes |
| Configuration | `0xb98c`, 116 bytes | Four HID interfaces |
| Interface 0 report | `0xb938`, 81 bytes | Mouse report ID 1 |
| Interface 1 report | `0xb8e0`, 85 bytes | Keyboard ID 7 and consumer ID 12 |
| Interface 2 report | `0xb83c`, 164 bytes | Includes ID `0x4d`, 63-byte input/output/feature payloads; interrupt OUT `0x03` and IN `0x83`, maximum packet 64 bytes |
| Interface 3 report | `0xba48`, 23 bytes | ID `0x4d` input, 63 payload bytes, endpoint `0x84` |

Interface 2 also declares other reports; `0x4d` is not its only ID. A 63-byte payload plus the report ID produces a 64-byte wire report. The recovered command route is interrupt OUT/IN. The feature declaration does not by itself prove that EP0 SET_REPORT reaches the same command path.

## Native forwarding and response chain

1. **USB admission and queue.** The USB interrupt path at `0x61f0` selects endpoint 3 OUT with the observed status-bit conditions. After alternate OTA routing checks, `0x645e..0x6486` calls the opcode classifier `0x7dca`, checks command state, copies 64 bytes from `0x20000a38` into `0x20000bc8`, and sets the pending flag at `0x20000149`. The classifier reads little-endian opcode bytes 4 and 5. This reviewed segment does not itself validate report ID `0x4d` or assert received length equals 64.
2. **Main-loop handoff.** Main holds the queued-buffer pointer in `s1`; `0x7576..0x7586` tests the pending flag. The local-command predicate `0x7e28` is a constant-zero stub in this image. The forwarding branch at `0x76b8..0x76c8` calls `0x7e30` and clears the pending flag. State checks and alternate routes mean not every USB packet is forwarded.
3. **Asymmetric staging.** `0x7e30` copies **63 bytes from the start of the queued report** into the last-command buffer at `0x20000b48`, then calls `0x58b0`. This is not a report-ID removal: the source pointer is not incremented. The transport subsequently reads 64 bytes. Consequently byte 63 is not refreshed by this particular copy; exact preservation of all 64 bytes must not be claimed.
4. **SPI DMA.** `0x58b0` uses a single deferred 64-byte slot at `0x2000022c` when its GPIO condition blocks immediate transmission, or calls `0x55da`. That routine stages 64 bytes at `0x200002ec` and programs both TX and RX DMA counts to 64; RX buffer is `0x200002ac`. DMA registers are at `0x40020030` and `0x4002001c`, with peripheral address `0x4001300c` established by initialization at `0x56d8`. These are native register writes, not observed bus traffic.
5. **Response staging and match.** The original vector entry at source offset `0x6c` targets `0x5b2e`, which reaches service `0x5922`. On the incoming receive route, a leading `0x4d` selects a 64-byte copy to `0x20000534` and a pending flag at `0x20000114`. Main's service path through `0x5df2` reaches matcher `0x7e6e` while command state is 1. The matcher requires bytes `4d 01` and equality of opcode bytes 4–5 with the last command. It copies 64 bytes to response buffer `0x20000cc8`, sets state 2, and normally sets the response-ready flag. Opcode `0x0106` has a special suppression condition. This matcher does not establish checksum, length, or unique-sequence validation.
6. **USB response.** `0x6de4..0x6e22` polls ready state, obtains the response pointer, copies 64 bytes to the USB staging buffer, and invokes `0x6094` with endpoint 3 and length 64. Ready is cleared on the routine's success result. The descriptor associates endpoint 3 IN with `0x83`; successful return is not proof of host receipt.

The same-model manifest pairing, shared framing, and native bridge behavior connect this image logically with the previous main-controller parser and DPI command table. Exact electrical peer identity and real hardware operation remain untested. No sensor-setting semantics or durable persistence are attributed to this bridge image, and its transport is not conflated with the older inverted M HUB protocol.

## Verification and limits

`build_findings.py` checks original/fresh identity, exact ELF payload bytes, source-manifest/configuration hashes, all four HID descriptors, and 10,944 decoded instruction encodings against original bytes. The latter is byte-integrity checking across a linear disassembly, not a claim that all decoded locations are reachable code. Ten selected native spans retain their exact source bytes and assembly. Independent USB and SPI reviews checked 372 and 660 instruction encodings respectively and both identified the 63/64-byte boundary; their structured reports are retained and hashed by the machine artifact.

Only research documents and evidence were created. No vendor program or firmware was executed, no HID/SPI traffic or flashing was performed, and no production code, tests, commit or deployment was changed. The rejected REA session was closed and the direct headless analysis processes exited.
