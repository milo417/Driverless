#!/usr/bin/env python3
"""Verify G-Wolves legacy native-driver metadata/IL evidence without executing it.
Dependencies: dnfile==0.18.0 dncil==1.0.2 pefile==2024.8.26.
"""
import argparse
import hashlib
import json
from pathlib import Path
import dnfile
from dncil.cil.body import CilMethodBody
from dncil.cil.body.reader import CilMethodBodyReaderBytes

def main():
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    args = parser.parse_args()
    evidence = json.loads((root / 'research/artifacts/gwolves-native-round2.json').read_text())
    data = args.source.read_bytes()
    if len(data) != evidence['source']['bytes'] or hashlib.sha256(data).hexdigest() != evidence['source']['sha256']:
        raise ValueError('Unexpected vendor source.')
    pe = dnfile.dnPE(str(args.source))
    for entry in evidence['methods']:
        row = pe.net.mdtables.MethodDef.rows[(int(entry['token'], 16) & 0xffffff) - 1]
        if str(row.Name) != entry['name'] or row.Rva != int(entry['rva'], 16):
            raise ValueError('Method metadata mismatch.')
        body = CilMethodBody(CilMethodBodyReaderBytes(pe.get_data(row.Rva)))
        offset = pe.get_offset_from_rva(row.Rva)
        if offset != entry['fileOffset'] or body.size != entry['bodyBytes'] or hashlib.sha256(body.raw_bytes).hexdigest() != entry['sha256']:
            raise ValueError('Method body mismatch.')
        if len(body.instructions) != entry['instructions']:
            raise ValueError('Instruction count mismatch.')
    for entry in evidence['dataSpans']:
        raw = pe.get_data(int(entry['rva'], 16), entry['bytes'])
        if hashlib.sha256(raw).hexdigest() != entry['sha256']:
            raise ValueError('Static table mismatch.')
    print(json.dumps({'methodsVerified':len(evidence['methods']), 'tablesVerified':len(evidence['dataSpans']), 'vendorCodeExecuted':False, 'hardwareCommands':0}))

if __name__ == '__main__':
    main()
