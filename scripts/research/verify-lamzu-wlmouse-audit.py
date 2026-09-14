#!/usr/bin/env python3
"""Verify offline source hashes and byte locators; never import vendor JavaScript."""
import argparse
import hashlib
import json
from pathlib import Path


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def verify(web, artifact):
    audit = json.loads(artifact.read_text())
    manifest = json.loads((web / 'manifest.json').read_text())
    manifest_assets = {entry['path']: entry for entry in manifest['artifacts']
                       if entry.get('status') == 'downloaded'}
    cache = {}
    for entry in audit['hashVerification']['assets']:
        path = entry['path']
        source = (web / path).read_bytes()
        original = manifest_assets[path]
        assert len(source) == entry['bytes'] == original['bytes'], path
        assert sha256(source) == entry['sha256'] == original['sha256'], path
        cache[path] = source
    assert len(cache) == audit['hashVerification']['downloadedAssetsChecked']
    assert sum(map(len, cache.values())) == audit['hashVerification']['bytesChecked']
    ids = set()
    for locator in audit['locators']:
        assert locator['id'] not in ids, locator['id']
        ids.add(locator['id'])
        source = cache[locator['path']]
        assert sha256(source) == locator['sha256'], locator['id']
        offset, length = locator['byteOffset'], locator['byteLength']
        assert isinstance(offset, int) and offset >= 0
        assert isinstance(length, int) and length > 0
        assert offset + length <= len(source), locator['id']
        segment = source[offset:offset + length]
        assert sha256(segment) == locator['segmentSha256'], locator['id']
        assert segment.startswith(locator['anchor'].encode('utf-8')), locator['id']
        if 'jsonPointer' in locator:
            index = int(locator['jsonPointer'][1:])
            assert json.loads(segment) == json.loads(source)[index], locator['id']
    local_ids = set()
    workspace = artifact.resolve().parents[2]
    for entry in audit.get('localCodeEvidence', []):
        assert entry['id'] not in local_ids
        local_ids.add(entry['id'])
        source = (workspace / entry['path']).read_bytes()
        assert len(source) == entry['bytes'], entry['id']
        assert sha256(source) == entry['sha256'], entry['id']
        offset, length = entry['byteOffset'], entry['byteLength']
        assert offset >= 0 and length > 0 and offset + length <= len(source)
        segment = source[offset:offset + length]
        assert sha256(segment) == entry['segmentSha256'], entry['id']
        assert segment.startswith(entry['anchor'].encode('utf-8')), entry['id']
    for item in audit['facts']:
        assert all(ref in local_ids for ref in item.get('localEvidence', [])), item
    for group in ['facts', 'commands', 'vendorDeclaredIdentities']:
        for item in audit[group]:
            assert all(ref in ids for ref in item['evidence']), item
    assert audit['hardwareVerified'] is False
    assert audit['writeEnabled'] is False
    assert audit['pairingEnabled'] is False
    assert all(command['runtimeEnabledByAudit'] is False for command in audit['commands'])
    return {'verifiedAssets': len(cache), 'verifiedBytes': sum(map(len, cache.values())),
            'locators': len(ids), 'localCodeEvidence': len(local_ids), 'facts': len(audit['facts']),
            'commands': len(audit['commands']), 'vendorDeclaredIdentities': len(audit['vendorDeclaredIdentities']),
            'vendorCodeExecuted': False, 'hardwareAccessed': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--web', type=Path, required=True,
                        help='Acquisition web directory containing manifest.json and raw assets')
    parser.add_argument('--artifact', type=Path,
                        default=Path(__file__).resolve().parents[2] / 'research/artifacts/lamzu-wlmouse-protocol-audit.json')
    options = parser.parse_args()
    print(json.dumps(verify(options.web, options.artifact), indent=2))


if __name__ == '__main__':
    main()
