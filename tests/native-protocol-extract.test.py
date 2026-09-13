"""Offline regression tests: no vendor bytes, hardware, or third-party modules."""
import hashlib
import importlib.util
import json
from pathlib import Path
import struct
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('native_extract', ROOT / 'scripts/research/native-protocol-extract.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class NativeExtractionTests(unittest.TestCase):
    def test_unsafe_archive_paths_and_option_injection(self):
        for name in ['../x', 'a/../../x', '/tmp/x', 'C:\\temp\\x', 'a\\..\\x', '@list', '-o/tmp', 'x\nPath = y']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                m.safe_member(name)
        self.assertEqual(m.safe_member('resources/app/@vendor/code.js'), 'resources/app/@vendor/code.js')

    def test_archive_listing_links_duplicates_sizes(self):
        good = '\n----------\nPath = app/code.js\nSize = 12\n\n'
        self.assertEqual(m.parse_listing(good)[0]['bytes'], 12)
        for listing in [good + 'Path = app/code.js\nSize = 12\n',
                        good + 'Path = link\nSize = 4\nSymbolic Link = target\n',
                        good.replace('12', '-1'),
                        good.replace('Size = 12', 'Size = 12\nSize = 13')]:
            with self.subTest(listing=listing), self.assertRaises(ValueError):
                m.parse_listing(listing)

    def test_original_utf8_byte_coordinates(self):
        raw = '鼠标设置:setDPI 参数'.encode()
        span = m.locate_evidence(raw, 'setDPI')
        self.assertEqual(span['byteOffset'], len('鼠标设置:'.encode()))
        self.assertEqual(span['byteLength'], 6)
        self.assertEqual(span['sha256'], hashlib.sha256(b'setDPI').hexdigest())
        with self.assertRaises(ValueError):
            m.locate_evidence(raw, 'missing')
        with self.assertRaises(ValueError):
            m.locate_evidence(raw, '')

    def test_asar_bounds_links_and_duplicate_keys(self):
        def archive(text, payload=b'abc'):
            header = text.encode()
            padding = (-len(header)) % 4
            size = 8 + len(header) + padding
            return struct.pack('<4I', 4, size, size-4, len(header)) + header + b'\0'*padding + payload
        good = archive('{"files":{"a.js":{"offset":"0","size":3}}}')
        row = m.asar_members(good)[0]
        self.assertEqual(good[row['byteOffset']:row['byteOffset']+row['byteLength']], b'abc')
        for raw in [b'bad', archive('{"files":{"../a":{"offset":"0","size":3}}}'),
                    archive('{"files":{"a":{"link":"x"}}}'),
                    archive('{"files":{"a":{"offset":"2","size":3}}}'),
                    archive('{"files":{},"files":{}}')]:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                m.asar_members(raw)

    def test_full_inventory_keeps_support_boundary(self):
        report = json.loads((ROOT / 'research/protocol-extraction/native/index.json').read_text())
        ledger = json.loads((ROOT / 'research/protocol-extraction/native/sources.json').read_text())
        sources = {s['id']: s for s in ledger['sources']}
        self.assertEqual(report['summary']['packages'], 18)
        self.assertEqual(len({p['id'] for p in report['packages']}), 18)
        self.assertEqual(len({p['brand'] for p in report['packages']}), 13)
        self.assertFalse(report['writeEnabled'])
        self.assertFalse(report['executedVendorCode'])
        for fact in report['facts']:
            self.assertFalse(fact['hardwareVerified'])
            self.assertFalse(fact['writeEnabled'])
            self.assertTrue(fact['evidence'])
            for span in fact['evidence']:
                source = sources[span['sourceId']]
                self.assertEqual(source['sha256'], span['sourceSha256'])
                self.assertGreaterEqual(span['byteOffset'], 0)
                self.assertGreater(span['byteLength'], 0)
                self.assertLessEqual(span['byteOffset'] + span['byteLength'], source['bytes'])
                self.assertRegex(span['sha256'], '^[a-f0-9]{64}$')
        for source in sources.values():
            if source.get('parentId'):
                self.assertEqual(sources[source['parentId']]['sha256'], source['parentSha256'])

    def test_protocol_variants_do_not_collapse(self):
        report = json.loads((ROOT / 'research/protocol-extraction/native/index.json').read_text())
        facts = {f['id']: f for f in report['facts']}
        self.assertEqual(facts['sh-ch585-dpi-write']['command'], 0x10)
        self.assertEqual(facts['sh-pan-dpi-write']['command'], 0x54)
        self.assertEqual(facts['aj-macro-write']['command'], 0x16)
        self.assertEqual(facts['sh-pan-macro-write']['command'], 0x16)
        self.assertIn('total used length', facts['aj-macro-write']['details'])
        self.assertIn('fixed56', facts['sh-pan-macro-write']['details'])


if __name__ == '__main__':
    unittest.main()
