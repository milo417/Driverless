import datetime
import hashlib
import json
import pathlib
import re
import shutil
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/inzone-r01/native-static'


def main():
    source = OUT / 'inner-hub-setup.bin'
    assert hashlib.sha256(source.read_bytes()).hexdigest() == '43544ab1c9af7175b5a76cefe849fecf0e898c4cd3cc83653828f39e0ebe2c0d'
    target = OUT / 'Data1.cab'
    command = [shutil.which('7z'), 'x', '-so', str(source), 'Data1.cab']
    with target.open('wb') as stream:
        result = subprocess.run(command, stdout=stream, stderr=subprocess.PIPE, timeout=60)
    (OUT / 'cab-extraction.stderr.log').write_bytes(result.stderr)
    data = target.read_bytes()
    assert result.returncode == 0 and len(data) == 123446936 and data[:4] == b'MSCF'
    listing_command = [shutil.which('7z'), 'l', '-slt', str(target)]
    listing = subprocess.run(listing_command, capture_output=True, text=True, timeout=60)
    (OUT / 'cab-listing.txt').write_text(listing.stdout)
    (OUT / 'cab-listing.stderr.log').write_text(listing.stderr)
    members = []
    for block in listing.stdout.split('\n\n'):
        match = re.search(r'^Path = (.+)$', block, re.MULTILINE)
        size = re.search(r'^Size = (\d+)$', block, re.MULTILINE)
        if match and size:
            members.append({'name': match.group(1), 'bytes': int(size.group(1))})
    record = {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'source': str(source.relative_to(ROOT)), 'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
              'extraction_command': command, 'extraction_exit_code': result.returncode,
              'cab_bytes': len(data), 'cab_sha256': hashlib.sha256(data).hexdigest(),
              'listing_command': listing_command, 'listing_exit_code': listing.returncode,
              'members': members, 'vendor_executed': False, 'installer_actions_executed': False}
    (OUT / 'CAB_INVENTORY.json').write_text(json.dumps(record, indent=2) + '\n')
    print(json.dumps({k: v for k, v in record.items() if k != 'members'}))
    print('MEMBER_COUNT', len(members))
    for member in members:
        if any(term in member['name'].lower() for term in ['mouse', 'inzone', 'device', 'hid', 'profile', 'config', 'hub', 'sony']):
            print(json.dumps(member))
    assert listing.returncode == 0


if __name__ == '__main__':
    main()
