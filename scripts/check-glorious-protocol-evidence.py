#!/usr/bin/env python3
"""Check the recorded Glorious IL evidence without loading or executing the assembly.

Optional analysis dependencies: dnfile==0.18.0, dncil==1.0.2, pefile==2024.8.26.
The manufacturer files stay local and are not part of the distribution.
"""
import argparse
import hashlib
import json
from pathlib import Path

import dnfile
from dncil.cil.body import CilMethodBody
from dncil.cil.body.reader import CilMethodBodyReaderBytes


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def main():
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-dir', type=Path, default=root / '.mouselab-local/pipelines/eloshapes-20260907/native/extracted/glorious-pairing.zip-128716.7z')
    args = parser.parse_args()
    evidence = json.loads((root / 'research/artifacts/glorious-protocol-audit.json').read_text())
    for source in evidence['sources']:
        data = (args.source_dir / source['file']).read_bytes()
        require(len(data) == source['bytes'], f"Size mismatch: {source['file']}")
        require(digest(data) == source['sha256'], f"SHA-256 mismatch: {source['file']}")
    pe = dnfile.dnPE(str(args.source_dir / evidence['sources'][0]['file']))
    checked = 0
    for method in evidence['methods']:
        row = pe.net.mdtables.MethodDef.rows[(int(method['token'], 16) & 0xffffff) - 1]
        require(str(row.Name) == method['name'], f"Name mismatch: {method['token']}")
        require(row.Rva == int(method['rva'], 16), f"RVA mismatch: {method['name']}")
        file_offset = pe.get_offset_from_rva(row.Rva)
        require(file_offset == int(method['fileOffset'], 16), f"File offset mismatch: {method['name']}")
        body = CilMethodBody(CilMethodBodyReaderBytes(pe.get_data(row.Rva, 16384)))
        require(digest(body.raw_bytes) == method['bodySha256'], f"Method body mismatch: {method['name']}")
        instructions = {ins.offset: ins for ins in body.instructions}
        # This exact sample branches over invalid dead-code tokens at the entry.
        require(str(instructions[0x0c].opcode) == 'br.s' and instructions[0x0c].operand == 0x17, 'Unexpected obfuscation entry')
        require(str(instructions[0x17].opcode) == 'ldc.i4.0' and str(instructions[0x18].opcode) == 'brtrue.s', 'Unexpected entry predicate')
        for span in method['evidenceSpans']:
            start, end = int(span['start'], 16), int(span['endExclusive'], 16)
            require(start in instructions and (end in instructions or end == body.header_size + body.code_size), f"Instruction boundary mismatch: {span['id']}")
            require(file_offset + start == int(span['fileOffset'], 16), f"Span offset mismatch: {span['id']}")
            require(digest(pe.get_data(row.Rva + start, end - start)) == span['sha256'], f"Span hash mismatch: {span['id']}")
            checked += 1
    print(json.dumps({'sourceFiles': len(evidence['sources']), 'methods': len(evidence['methods']), 'evidenceSpans': checked, 'manufacturerCodeExecuted': False, 'hardwareCommandsSent': 0}))


if __name__ == '__main__':
    main()
