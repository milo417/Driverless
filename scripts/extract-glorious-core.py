#!/usr/bin/env python3
"""Hash-gated static extraction of official CORE 2.1.21 Inno7 payload. Never loads vendor code."""
import argparse
import hashlib
import json
import lzma
import mmap
from pathlib import Path, PurePosixPath
import struct
import zlib

INSTALLER_SHA = '43a8146b8457b3c89cc1dfdb4b83422e66a436452f846455977394b339521ec2'
ASAR_SHA = '5a3fd42e820bfa5ee3a89d019b714816f970c9e42103a04364804bce96a5d1ea'
SOLID_BYTES = 1103539676
ASAR_OFFSET = 287186998
ASAR_BYTES = 524409067

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def extract(source, output):
    if source.stat().st_size != 391746424 or sha(source) != INSTALLER_SHA:
        raise ValueError('Unexpected installer; this extractor supports only the pinned build.')
    output.mkdir(parents=True, exist_ok=True)
    with source.open('rb') as f:
        f.seek(950648)
        table = f.read(64)
        if table[:12] != b'rDlPtS\xcd\xe6\xd7\x7b\x0b\x2a' or struct.unpack_from('<I', table, 12)[0] != 2:
            raise ValueError('Unexpected Inno loader table.')
        if zlib.crc32(table[:60]) != struct.unpack_from('<I', table, 60)[0]:
            raise ValueError('Inno loader CRC mismatch.')
        header_offset, data_offset = struct.unpack_from('<qq', table, 40)
        if (header_offset, data_offset) != (390483762, 954368):
            raise ValueError('Unexpected Inno data offsets.')
        f.seek(data_offset)
        if f.read(4) != b'zlb\x1a' or f.read(1) != b'\x16':
            raise ValueError('Unexpected raw LZMA2 framing.')
        decoder = lzma.LZMADecompressor(format=lzma.FORMAT_RAW, filters=[{'id':lzma.FILTER_LZMA2, 'dict_size':8388608}])
        solid = output / 'core-2.1.21-solid.bin'
        total = 0
        with solid.open('wb') as target:
            while not decoder.eof:
                data = f.read(min(1024 * 1024, header_offset - f.tell())) if decoder.needs_input else b''
                if decoder.needs_input and not data:
                    raise ValueError('Truncated compressed stream.')
                chunk = decoder.decompress(data, max_length=8 * 1024 * 1024)
                total += len(chunk)
                if total > SOLID_BYTES:
                    raise ValueError('Unexpected decompressed size.')
                target.write(chunk)
        if total != SOLID_BYTES or f.tell() - len(decoder.unused_data) != header_offset:
            raise ValueError('Unexpected solid stream boundary.')
    with solid.open('rb') as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        asar = data[ASAR_OFFSET:ASAR_OFFSET + ASAR_BYTES]
        if hashlib.sha256(asar).hexdigest() != ASAR_SHA:
            raise ValueError('Recovered ASAR hash mismatch.')
        (output / 'core-2.1.21-app.asar').write_bytes(asar)
        _, header_size, _, json_size = struct.unpack_from('<4I', asar)
        files = []
        def walk(entries, prefix=''):
            for name, entry in entries.items():
                path = prefix + name
                if 'files' in entry:
                    walk(entry['files'], path + '/')
                else:
                    files.append({'path':path, **entry})
        walk(json.loads(asar[16:16 + json_size])['files'])
        (output / 'core-2.1.21-asar-index.json').write_text(json.dumps(files, indent=2) + '\n')
        verified = 0
        for entry in files:
            if 'offset' not in entry:
                continue
            start = 8 + header_size + int(entry['offset'])
            end = start + entry['size']
            if start < 8 + header_size or end > len(asar):
                raise ValueError('ASAR entry outside archive.')
            contents = asar[start:end]
            integrity = entry.get('integrity', {})
            if integrity.get('algorithm') != 'SHA256' or hashlib.sha256(contents).hexdigest() != integrity['hash']:
                raise ValueError('ASAR entry integrity mismatch: ' + entry['path'])
            verified += 1
            name = PurePosixPath(entry['path'])
            if name.is_absolute() or '..' in name.parts or '\\' in str(name):
                raise ValueError('Unsafe archive path.')
            if str(name) in ('out/main/index.js', 'package.json') or str(name).startswith('out/main/chunks/'):
                destination = output / 'core-2.1.21-source' / str(name)
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(contents)
    print(json.dumps({'installerSha256':INSTALLER_SHA, 'asarSha256':ASAR_SHA, 'verifiedEntries':verified, 'vendorCodeExecuted':False}))

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('installer', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    extract(args.installer, args.output)
