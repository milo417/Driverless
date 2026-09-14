import datetime
import hashlib
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/inzone-r01'
MANIFEST = ROOT / 'output/reviews/brand-parallel-20260912/two-hour-195816/requests/inzone-r01/SOURCES.json'
EXPECTED = '267ca6cfecd63acbae05c5841136a1bdb2040be869718bbfa6a20c771fc41b04'


def main():
    manifest_bytes = MANIFEST.read_bytes()
    assert hashlib.sha256(manifest_bytes).hexdigest() == EXPECTED
    manifest = json.loads(manifest_bytes)
    records = manifest['new_records'] + manifest['reused_records']
    components = []
    for record in records:
        path = pathlib.Path(record['path'])
        data = path.read_bytes()
        assert len(data) == record['bytes'] and hashlib.sha256(data).hexdigest() == record['sha256']
        components.append({'path': str(path.relative_to(ROOT)), 'sha256': record['sha256'],
                           'bytes': len(data), 'role': record.get('kind', 'native-package'),
                           'status': record['status'], 'url': record.get('url')})
    main_record = next(r for r in records if r['path'].endswith('-main.b792e1a8.js'))
    source = pathlib.Path(main_record['path']).read_text()
    snippets = []

    def add(identifier, start, end, claim):
        assert 0 <= start < end <= len(source)
        text = source[start:end]
        snippets.append({'id': identifier, 'claim': claim, 'python_character_range': [start, end],
                         'utf8_byte_range': [len(source[:start].encode()), len(source[:end].encode())],
                         'utf16_code_unit_range': [len(source[:start].encode('utf-16-le')) // 2,
                                                   len(source[:end].encode('utf-16-le')) // 2],
                         'sha256': hashlib.sha256(text.encode()).hexdigest(), 'text': text})

    for symbol in ['Kr', 'Hr', 'zr', 'eo', 'zo', 'El', 'Al', 'Ul', 'Gl', 'zl', 'Yl', 'ql', '$l',
                   'tc', 'nc', 'ic', 'rc', 'sc', 'dc', 'pc', 'Ec', 'Ac', 'Pc', 'Fc', 'jo', 'Wo',
                   'Do', 'Uo', 'Po', 'Wc', 'Kc', 'so']:
        start = source.index('class ' + symbol + ('{' if symbol in ['Kr', 'zr'] else ' '))
        end = source.index('Kc.EVENTS=', start) if symbol == 'Kc' else source.index('class ', start + 6)
        add('class-' + symbol, start, end, 'Exact static class slice; never evaluated')

    for identifier, needle, before, after, claim in [
        ('mouse-constants', 'const gt=1356', 0, 3700, 'Sony VID, Mouse-A PIDs, four profiles, command and setting enums'),
        ('binding-enums', 'Qt=function(e)', 0, 5100, 'Default/off/redefined, package kinds and supported keyboard/media values'),
        ('led-validation', 'wn=e=>xn(e)', 160, 95, 'RGB byte ranges and alpha 0..100'),
        ('fnatic-label', 'f=e===Ht.o,p=f?"FNATIC model"', 100, 140, 'SKU 1 is rendered as FNATIC model'),
        ('interface-predicate', '=e=>{var t,n;if(1===e.collections.length', 0, 330, 'One collection with one input and one output report; no usage page or report descriptor'),
        ('preview-save-ui', 'function Hh(){', 0, 3250, 'UI previews individual setters; save separately reads settings and calls saveToProfile'),
    ]:
        found = source.index(needle)
        add(identifier, found - before, found + after, claim)

    for match in re.finditer(r'"STR_HELP_POLLING_RATE":"([^"\n]+)"', source):
        if 'wired' in match.group(1).lower():
            add('wired-polling-help', match.start(), match.end(), 'Saved English UI text describes wired fallback to 1000 Hz for higher selected rates')
    config_record = next(r for r in records if r['path'].endswith('-config.json'))
    config = json.loads(pathlib.Path(config_record['path']).read_text())
    assert config['version'] == '1.2.1.0'
    OUT.mkdir(parents=True, exist_ok=True)
    result = {'created_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'manifest': str(MANIFEST.relative_to(ROOT)), 'manifest_sha256': EXPECTED,
              'source_path': main_record['path'], 'source_sha256': main_record['sha256'],
              'web_version': config['version'], 'components': components, 'snippets': snippets,
              'vendor_executed': False, 'raw_sources_modified': False}
    (OUT / 'SOURCE_EVIDENCE.json').write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps({'verified_components': len(components), 'snippets': len(snippets),
                      'wired_help': [s['text'] for s in snippets if s['id'] == 'wired-polling-help'],
                      'output': str((OUT / 'SOURCE_EVIDENCE.json').relative_to(ROOT))}))


if __name__ == '__main__':
    main()
