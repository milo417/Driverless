import datetime
import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path('/Users/milo/Projects/Repos/Driverless')
BASE = ROOT / 'output/reviews/brand-parallel-20260912/pro/dareu'
run_id = sys.argv[1]
if not re.fullmatch(r'RUN[0-9]{2}', run_id):
    raise RuntimeError('Invalid run ID')
if pathlib.Path.cwd().resolve() != ROOT:
    raise RuntimeError('Unexpected cwd')
out = BASE / run_id
out.mkdir(exist_ok=False)
own = [
    'research/protocols/dareu-common-codec.ts',
    'research/protocols/dareu-common-session.ts',
    'research/tests/hid-dareu-common.test.mjs',
    'research/tests/helpers/dareu-common-fixture.mjs',
    'research/tests/helpers/dareu-run-validation.py',
]
tool_inputs = [
    'package.json',
    'node_modules/typescript/package.json',
    'node_modules/typescript/bin/tsc',
    'node_modules/typescript/lib/tsc.js',
    'node_modules/typescript/lib/_tsc.js',
    'node_modules/@types/node/package.json',
]
def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()

def fingerprints():
    return [{'path': name, 'bytes': (ROOT / name).stat().st_size, 'sha256': digest(ROOT / name)}
            for name in own + tool_inputs]

before = fingerprints()
for name in own:
    destination = out / 'inputs' / name
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT / name, destination)
node = pathlib.Path(shutil.which('node')).resolve()
commands = [
    ('test', [str(node), '--experimental-strip-types', '--test', '--test-concurrency=1',
              '--test-reporter=tap', 'research/tests/hid-dareu-common.test.mjs']),
    ('typecheck', [str(node), 'node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false',
                   '--strict', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext',
                   '--allowImportingTsExtensions', '--skipLibCheck', '--types', 'node',
                   'research/protocols/dareu-common-codec.ts', 'research/protocols/dareu-common-session.ts']),
]
records = []
for label, command in commands:
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=180)
    (out / f'{label}.stdout.txt').write_text(result.stdout)
    (out / f'{label}.stderr.txt').write_text(result.stderr)
    records.append({'name': label, 'startedAt': started, 'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    'command': command, 'cwd': str(ROOT), 'exitCode': result.returncode,
                    'stdoutSha256': digest(out / f'{label}.stdout.txt'), 'stderrSha256': digest(out / f'{label}.stderr.txt')})
    print(label, 'exit', result.returncode)
    print(result.stdout[-6000:])
    print(result.stderr[-3000:])
after = fingerprints()
text = (out / 'test.stdout.txt').read_text()
counts = {key: int(match.group(1)) for key in ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo']
          if (match := re.search(r'^# ' + key + r' (\d+)$', text, re.M))}
record = {'run': run_id, 'scope': 'own common API code and synthetic memory transport only',
          'nodeExecutable': str(node), 'nodeSha256': digest(node), 'commands': records,
          'inputsBefore': before, 'inputsAfter': after, 'inputsMatch': before == after,
          'counts': counts, 'hardwareTests': 0, 'uiTests': 0, 'wireFrameTests': 0,
          'typeScriptEntries': own[:2]}
(out / 'RESULT.json').write_text(json.dumps(record, indent=2) + '\n')
print(json.dumps({'run': run_id, 'counts': counts, 'inputsMatch': before == after,
                  'exitCodes': [item['exitCode'] for item in records]}))
raise SystemExit(0 if before == after and counts.get('pass', 0) > 0 and counts.get('fail') == 0 and
                 all(item['exitCode'] == 0 for item in records) else 1)
