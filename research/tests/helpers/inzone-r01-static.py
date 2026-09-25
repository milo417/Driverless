import datetime
import hashlib
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/inzone-r01'
MANIFEST = ROOT / 'output/reviews/brand-parallel-20260912/two-hour-195816/requests/inzone-r01/SOURCES.json'
EXPECTED = '267ca6cfecd63acbae05c5841136a1bdb2040be869718bbfa6a20c771fc41b04'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def write_json(name, data):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text(json.dumps(data, indent=2) + '\n')


def main():
    raw = MANIFEST.read_bytes()
    if sha(raw) != EXPECTED:
        raise ValueError('source manifest hash mismatch')
    manifest = json.loads(raw)
    sources = manifest['new_records'] + manifest['reused_records']
    records = []
    for record in sources:
        path = pathlib.Path(record['path'])
        data = path.read_bytes()
        item = {'path': str(path.relative_to(ROOT)), 'bytes': len(data), 'sha256': sha(data),
                'matches': len(data) == record['bytes'] and sha(data) == record['sha256'],
                'url': record.get('url'), 'status': record.get('status')}
        if not item['matches']:
            raise ValueError('source mismatch: ' + str(path))
        records.append(item)
    write_json('SOURCE_VERIFICATION.json', {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
               'manifest_sha256': EXPECTED, 'records': records})
    main_js = next(r for r in sources if r['path'].endswith('-main.b792e1a8.js'))
    data = pathlib.Path(main_js['path']).read_bytes()
    text = data.decode('utf-8')
    if len(sys.argv) > 1 and sys.argv[1] == 'range':
        start, end = int(sys.argv[2]), int(sys.argv[3])
        if not 0 <= start < end <= len(text):
            raise ValueError('invalid character range')
        excerpt = text[start:end]
        name = f'web-main-char-{start}-{end}'
        (OUT / (name + '.txt')).write_text(excerpt)
        write_json(name + '.json', {'source': main_js['path'], 'source_sha256': sha(data),
                   'python_character_range': [start, end],
                   'utf8_byte_range': [len(text[:start].encode()), len(text[:end].encode())],
                   'utf16_code_unit_range': [len(text[:start].encode('utf-16-le')) // 2,
                                             len(text[:end].encode('utf-16-le')) // 2],
                   'excerpt_sha256': sha(excerpt.encode()), 'vendor_execution': False})
        print(excerpt)
    elif len(sys.argv) > 1 and sys.argv[1] == 'terms':
        for term in sys.argv[2:]:
            hits = [m.start() for m in re.finditer(re.escape(term), text)]
            print(json.dumps({'term': term, 'count': len(hits), 'character_offsets': hits[:80]}))
            for start in hits[:2]:
                print(text[max(0, start - 150):start + 400])
    else:
        print(json.dumps({'verified': len(records), 'manifest_sha256': EXPECTED}))


if __name__ == '__main__':
    main()
