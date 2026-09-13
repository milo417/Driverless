#!/usr/bin/env python3
"""Verify Ninjutso source hashes, byte anchors and research-only flags without executing vendor code."""
import sys

sys.dont_write_bytecode = True

import argparse
import hashlib
import json
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(web, artifact):
    web = web.resolve()
    audit = json.loads(artifact.read_text(encoding='utf-8'))
    manifest = json.loads((web / 'manifest.json').read_text(encoding='utf-8'))
    originals = {entry['path']: entry for entry in manifest['artifacts']
                 if entry.get('status') == 'downloaded' and entry.get('path')}
    cache = {}
    for entry in audit['artifacts']:
        name = entry['id']
        require(name not in cache, f'Duplicate artifact ID: {name}')
        prefix, separator, relative = entry['localPath'].partition('/web/')
        require(separator and prefix and relative, f'Invalid acquisition path: {name}')
        source_path = (web / relative).resolve()
        require(source_path.is_relative_to(web), f'Artifact escapes the web directory: {name}')
        source = source_path.read_bytes()
        original = originals[relative]
        require(original['url'] == entry['url'], f'Source URL differs from manifest: {name}')
        require(len(source) == entry['bytes'] == original['bytes'], f'Source size mismatch: {name}')
        digest = hashlib.sha256(source).hexdigest()
        require(digest == entry['sha256'] == original['sha256'], f'Source SHA-256 mismatch: {name}')
        require(entry['executed'] is False, f'Artifact executed flag is not false: {name}')
        require(entry['redistributed'] is False, f'Artifact redistributed flag is not false: {name}')
        cache[name] = source

    ids = set()
    for locator in audit['locators']:
        name = locator['id']
        require(name not in ids, f'Duplicate locator ID: {name}')
        ids.add(name)
        source = cache[locator['artifact']]
        offset, length = locator['utf8ByteOffset'], locator['utf8ByteLength']
        require(type(offset) is int and offset >= 0, f'Invalid byte offset: {name}')
        require(type(length) is int and length > 0, f'Invalid byte length: {name}')
        require(offset + length <= len(source), f'Locator exceeds source: {name}')
        anchor = locator['anchor'].encode('utf-8')
        require(len(anchor) == length, f'Anchor byte length mismatch: {name}')
        require(source[offset:offset + length] == anchor, f'Exact byte anchor mismatch: {name}')

    def verify_evidence(value):
        if isinstance(value, dict):
            for key, item in value.items():
                if key == 'evidence':
                    require(isinstance(item, list) and all(ref in ids for ref in item),
                            f'Unknown evidence locator: {item}')
                verify_evidence(item)
        elif isinstance(value, list):
            for item in value:
                verify_evidence(item)

    verify_evidence(audit)
    flags = ['sourceCopy', 'hardwareVerified', 'runtimeReadEnabled',
             'runtimeWriteEnabled', 'runtimePairingEnabled', 'firmwareWriteEnabled']
    for flag in flags:
        require(audit[flag] is False, f'Research-only boundary is not false: {flag}')
    require(audit['pairing']['implemented'] is False, 'Pairing implemented flag is not false')
    validation = audit['validation']
    require(validation['vendorCodeExecuted'] is False, 'Vendor-code execution flag is not false')
    require(validation['registeredRuntimeFilesChanged'] is False, 'Runtime registration flag is not false')
    require(validation['hardwareReportsCaptured'] == 0, 'Audit declares hardware captures')
    require(len(cache) == validation['artifactSha256Verified'], 'Verified artifact count mismatch')
    require(len(ids) == validation['byteAnchorsVerified'], 'Verified byte-anchor count mismatch')
    return {
        'verifiedAssets': len(cache),
        'verifiedBytes': sum(map(len, cache.values())),
        'locators': len(ids),
        'researchOnlyFlagsChecked': len(flags) + 3,
        'vendorCodeExecuted': False,
        'hardwareAccessed': False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--web', type=Path, required=True,
                        help='Acquisition web directory containing manifest.json and raw assets')
    parser.add_argument('--artifact', type=Path,
                        default=Path(__file__).resolve().parents[2] / 'research/artifacts/ninjutso-protocol-audit.json')
    options = parser.parse_args()
    try:
        result = verify(options.web, options.artifact)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f'Ninjutso audit verification failed: {error}\n')
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
