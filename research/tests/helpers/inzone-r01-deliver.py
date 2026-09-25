import datetime
import hashlib
import json
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/inzone-r01'
MANIFEST = ROOT / 'output/reviews/brand-parallel-20260912/two-hour-195816/requests/inzone-r01/SOURCES.json'
PATTERNS = [('research/protocols', 'inzone-r01-*.ts'), ('research/tests', 'hid-inzone-r01*.test.mjs'),
            ('research/tests/helpers', 'inzone-r01-*'), ('research/tests/fixtures', 'inzone-r01-*'),
            ('docs/reverse-engineering', 'inzone-r01*')]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def load(relative):
    return json.loads((OUT / relative).read_text())


def save(relative, value):
    (OUT / relative).write_text(json.dumps(value, indent=2) + '\n')


def main():
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    manifest_data = MANIFEST.read_bytes()
    assert sha(manifest_data) == '267ca6cfecd63acbae05c5841136a1bdb2040be869718bbfa6a20c771fc41b04'
    manifest = json.loads(manifest_data)
    records = manifest['new_records'] + manifest['reused_records']
    sources = []
    for record in records:
        path = pathlib.Path(record['path'])
        data = path.read_bytes()
        assert len(data) == record['bytes'] and sha(data) == record['sha256']
        sources.append({'path': str(path.relative_to(ROOT)), 'bytes': len(data), 'sha256': sha(data)})
    web = load('validation/tests-01.json')
    native = load('validation/native-tests-01.json')
    types = load('validation/types-02.json')
    equivalence = load('validation/TYPE_ONLY_EQUIVALENCE.json')
    assert web['exit_code'] == native['exit_code'] == types['exit_code'] == 0
    assert web['counts']['pass'] == 50 and native['counts']['pass'] == 7
    assert all(result['inputs_unchanged'] for result in [web, native, types])
    assert all(result['counts'][key] == 0 for result in [web, native]
               for key in ['fail', 'cancelled', 'skipped', 'todo'])
    checks = []

    def verify_input(relative, reference, label):
        current = sha((ROOT / relative).read_bytes())
        expected = reference['inputs_after'][relative]['sha256']
        assert current == expected, (label, relative)
        checks.append({'path': relative, 'sha256': current, 'validation': label})

    for name in ['inzone-r01-codec', 'inzone-r01-profile', 'inzone-r01-session']:
        path = f'research/protocols/{name}.ts'
        verify_input(path, types, 'types-02')
        verify_input(path, native, 'native-tests-01')
        proof = next(record for record in equivalence['records'] if record['path'] == path)
        assert sha((ROOT / path).read_bytes()) == proof['current_source_sha256']
        assert sha((OUT / f'compiled/{name}.js').read_bytes()) == proof['tested_compiled_sha256']
    for path in ['research/tests/hid-inzone-r01.test.mjs', 'research/tests/helpers/inzone-r01-load.mjs',
                 'research/tests/helpers/inzone-r01-mock.mjs', 'research/tests/fixtures/inzone-r01-vectors.mjs']:
        verify_input(path, web, 'tests-01')
    for path in ['research/tests/hid-inzone-r01-native-evidence.test.mjs', 'research/tests/fixtures/inzone-r01-native-proof.json']:
        verify_input(path, native, 'native-tests-01')
    verify_input('research/tests/helpers/inzone-r01-tsconfig.json', types, 'types-02')
    authored = sorted({p for folder, pattern in PATTERNS for p in (ROOT / folder).glob(pattern) if p.is_file()})
    whitespace_issues = []
    for path in authored:
        for line_number, line in enumerate(path.read_text().splitlines(), 1):
            if line != line.rstrip():
                whitespace_issues.append({'path': str(path.relative_to(ROOT)), 'line': line_number})
    assert not whitespace_issues
    scoped_paths = [str(path.relative_to(ROOT)) for path in authored] + [str(OUT.relative_to(ROOT))]
    status_command = ['git', 'status', '--short', '--untracked-files=all', '--', *scoped_paths]
    status = subprocess.run(status_command, cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert status.returncode == 0
    (OUT / 'SCOPED_GIT_STATUS.txt').write_text(status.stdout)
    (OUT / 'SCOPED_GIT_STATUS.stderr.log').write_text(status.stderr)
    cabinet = load('native-static/CAB_INVENTORY.json')
    excluded = [record for record in cabinet['members'] if any(term in record['name'].lower()
                for term in ['fwupdate', 'updatehub.bat', 'glhubupdatetool', 'inzoneheadset'])]
    save('SOURCE_COMPONENTS.json', {
        'web_core_objects': 6, 'saved_support_error_bodies': 2, 'outer_desktop_installers': 1,
        'firmware_images_extracted': False, 'updater_execution': False,
        'excluded_inventory_members': excluded,
        'fonts_images_policy_documents_are_configuration_code': False,
        'native_extraction_chain': ['native-static/NATIVE_STATIC.json', 'native-static/PACKMAN_EXTRACTION.json',
                                    'native-static/CAB_INVENTORY.json', 'native-static/MOUSE_COMPONENT_EXTRACTION.json'],
        'note': 'Inventory labels do not imply supported mouse features. Excluded binaries/scripts were not run.'})
    save('FINAL_AUDIT.json', {
        'at': now, 'command': ['python3', 'research/tests/helpers/inzone-r01-deliver.py'],
        'sources': sources, 'manifest_sha256': sha(manifest_data), 'sources_unchanged': True,
        'validated_runtime_input_checks': checks, 'three_compiled_modules_match_tests_01': True,
        'scoped_git_command': status_command, 'scoped_git_exit_code': status.returncode,
        'authored_file_count': len(authored), 'whitespace_issues': whitespace_issues,
        'scope': 'Only assigned inzone-r01 prefixes and owned review directory were written by this lane',
        'job_state': load('JOB_STATE.json'), 'real_hid': False, 'vendor_execution': False,
        'other_brand_history_read': False, 'shared_registry_ui_runtime_types_dependencies_edited': False})
    entrypoints = ['research/protocols/inzone-r01-codec.ts', 'research/protocols/inzone-r01-profile.ts', 'research/protocols/inzone-r01-session.ts']
    save('DELIVERY.json', {
        'schema_version': 1, 'created_at': now, 'brand': 'Sony INZONE', 'batch': 'inzone-r01',
        'session_id': 'wc_sess_7745529a1b1b4c6e8f399a89970a81cc',
        'project': 'agent:device-d55e0752ba3c4726:driverless-4accce21',
        'status': 'offline-and-unregistered-experimental-delivery; desktop-transport-partial',
        'production_registered': False, 'hardware_verified': False, 'persistence_verified': False,
        'source_manifest': str(MANIFEST.relative_to(ROOT)), 'source_manifest_sha256': sha(manifest_data),
        'verified_source_count': len(sources), 'source_evidence': 'SOURCE_EVIDENCE.json',
        'protocol_files': entrypoints,
        'tests': ['research/tests/hid-inzone-r01.test.mjs', 'research/tests/hid-inzone-r01-native-evidence.test.mjs'],
        'documentation': 'docs/reverse-engineering/inzone-r01.md',
        'web': {'version': '1.2.1.0', 'family': 'Mouse-A including FNATIC Edition',
                'status': 'source-backed offline codecs and complete known ordinary GET/preview experiment',
                'writes_with_independent_get': ['DPI', 'polling rate', 'LOD', 'sensor snap', 'motion sync', 'LED'],
                'offline_only_writes': ['button bindings', 'profile selection', 'profile enables', 'profile names', 'save blocks'],
                'dpi_stage_array': 'not established'},
        'desktop': {'version': '1.0.19.0', 'packman_extracted': True, 'msi_cab_statically_extracted': True,
                    'mouse_assembly_sha256': '77082a578f25b2ef6722e256fd7f53de0d69678a8c852a7aaf4e8f569c542a5f',
                    'corroborated_type_boundaries': 1577, 'static_proofs': 7, 'matched_dll_ranges': 9,
                    'status': 'mouse metadata and selected payload IL corroborated; native transport/session incomplete',
                    'evidence': 'native-static/NATIVE_MOUSE_PROOFS.json'},
        'validation': {'web_codec_session': {'command': web['command'], 'exit_code': 0, 'passed': 50, 'record': 'validation/tests-01.json'},
                       'native_evidence': {'command': native['command'], 'exit_code': 0, 'passed': 7, 'record': 'validation/native-tests-01.json'},
                       'typescript': {'command': types['command'], 'exit_code': 0, 'record': 'validation/types-02.json',
                                      'prior_failure': 'validation/types-01.json'},
                       'type_only_equivalence': 'validation/TYPE_ONLY_EQUIVALENCE.json',
                       'native_source_bytes': 'native-static/NATIVE_PROOF_RUN.json',
                       'total_tests_passed': 57, 'synthetic_not_hardware': True, 'unchanged_passed_suite_repeated': False},
        'known_failures_preserved': ['validation/types-01.json', 'native-static/METHOD_METADATA_RUN.json',
                                    'native-static/MOUSE_METADATA_RUN.json'],
        'open_gaps': ['actual HID identity/descriptor and full GET captures', 'physical preview/readback',
                      'save atomicity and power-cycle durability', 'desktop usage values, host framing and queue/error routing',
                      'independent DPI-stage array', 'lossless non-BMP name semantics'],
        'feature_model_matrix': 'FEATURE_MODEL_MATRIX.json', 'gaps': 'GAPS.md',
        'acquisition_requests': 'ACQUISITION_REQUESTS.md', 'integration_recommendations': 'INTEGRATION_RECOMMENDATIONS.md',
        'handoff': 'HANDOFF.md', 'tool_outcomes': 'TOOL_OUTCOMES.md', 'scope_audit': 'FINAL_AUDIT.json',
        'artifact_inventory': 'ARTIFACTS.json', 'jobs': load('JOB_STATE.json'),
        'new_work_cutoff': '2026-09-12T21:58:16Z', 'next_brand_dispatched': False})
    files = sorted(set(authored) | {p for p in OUT.rglob('*') if p.is_file() and p.name != 'ARTIFACTS.json'})
    inventory = [{'path': str(path.relative_to(ROOT)), 'bytes': path.stat().st_size, 'sha256': sha(path.read_bytes())} for path in files]
    save('ARTIFACTS.json', {'at': now, 'self_excluded': True, 'files': inventory, 'count': len(inventory),
                            'total_bytes': sum(item['bytes'] for item in inventory),
                            'large_native_files': [item['path'] for item in inventory if item['bytes'] > 10000000]})
    print(json.dumps({'delivery': str((OUT / 'DELIVERY.json').relative_to(ROOT)), 'artifacts': len(inventory),
                      'authored_files': len(authored), 'verified_sources': len(sources), 'tests_passed': 57,
                      'typescript_exit_code': types['exit_code'], 'job_count': load('JOB_STATE.json')['count'],
                      'at': now}))


if __name__ == '__main__':
    main()
