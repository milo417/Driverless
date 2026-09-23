import datetime
import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/inzone-r01/validation'


def snapshot():
    paths = []
    for folder, pattern in [('research/protocols', 'inzone-r01-*.ts'), ('research/tests', 'hid-inzone-r01*.test.mjs'),
                            ('research/tests/helpers', 'inzone-r01-*'), ('research/tests/fixtures', 'inzone-r01-*')]:
        paths.extend(p for p in (ROOT / folder).glob(pattern) if p.is_file())
    return {str(p.relative_to(ROOT)): {'bytes': p.stat().st_size,
            'sha256': hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(paths)}


def main():
    mode = sys.argv[1] if len(sys.argv) == 2 else ''
    node = shutil.which('node')
    if not node or mode not in ['tests', 'native-tests', 'types']:
        raise ValueError('usage: inzone-r01-validate.py tests|native-tests|types; node must exist')
    commands = {
        'tests': [node, '--test', 'research/tests/hid-inzone-r01.test.mjs'],
        'native-tests': [node, '--test', 'research/tests/hid-inzone-r01-native-evidence.test.mjs'],
        'types': [node, 'node_modules/typescript/bin/tsc', '--project', 'research/tests/helpers/inzone-r01-tsconfig.json'],
    }
    command = commands[mode]
    OUT.mkdir(parents=True, exist_ok=True)
    number = 1
    while (OUT / f'{mode}-{number:02}.json').exists():
        number += 1
    name = f'{mode}-{number:02}'
    before = snapshot()
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    tick = time.monotonic()
    timed_out = False
    try:
        result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=120)
        stdout, stderr, exit_code = result.stdout, result.stderr, result.returncode
    except subprocess.TimeoutExpired as error:
        timed_out = True
        stdout = error.stdout or ''
        stderr = error.stderr or ''
        stdout = stdout.decode(errors='replace') if isinstance(stdout, bytes) else stdout
        stderr = stderr.decode(errors='replace') if isinstance(stderr, bytes) else stderr
        exit_code = None
    (OUT / f'{name}.stdout.log').write_text(stdout)
    (OUT / f'{name}.stderr.log').write_text(stderr)
    after = snapshot()
    counts = {key: int(match.group(1)) for key in ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo']
              if (match := re.search(r'^# ' + key + r' (\d+)\s*$', stdout, re.MULTILINE))}
    success = exit_code == 0 and before == after and not timed_out
    if mode in ['tests', 'native-tests']:
        success = success and counts.get('tests', 0) > 0 and counts.get('fail') == 0 and counts.get('cancelled') == 0
    record = {'mode': mode, 'started_at': started,
              'completed_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'duration_seconds': time.monotonic() - tick, 'cwd': str(ROOT), 'command': command,
              'exit_code': exit_code, 'timed_out': timed_out, 'success': success, 'counts': counts,
              'stdout': str((OUT / f'{name}.stdout.log').relative_to(ROOT)),
              'stderr': str((OUT / f'{name}.stderr.log').relative_to(ROOT)),
              'inputs_before': before, 'inputs_after': after, 'inputs_unchanged': before == after,
              'vendor_executed': False, 'real_hid': False}
    (OUT / f'{name}.json').write_text(json.dumps(record, indent=2) + '\n')
    print(stdout, end='')
    print(stderr, end='', file=sys.stderr)
    print(json.dumps({'record': str((OUT / f'{name}.json').relative_to(ROOT)), 'exit_code': exit_code,
                      'success': success, 'counts': counts, 'inputs_unchanged': before == after}))
    sys.exit(0 if success else (exit_code if exit_code is not None and exit_code > 0 else 1))


if __name__ == '__main__':
    main()
