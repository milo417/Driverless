import datetime
import hashlib
import json
import pathlib
import re
import shutil
import subprocess

ROOT = pathlib.Path('/Users/milo/Projects/Repos/Driverless')
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/dareu/A918X_RUN01'
if pathlib.Path.cwd().resolve() != ROOT:
    raise RuntimeError('Unexpected cwd')
OUT.mkdir(exist_ok=False)
own = ['research/protocols/dareu-a918x-read-codec.ts', 'research/tests/hid-dareu-a918x-read.test.mjs',
       'research/tests/fixtures/dareu-a918x-read-requests.json', 'research/tests/helpers/dareu-a918x-validate.py']
tools = ['package.json', 'node_modules/typescript/package.json', 'node_modules/typescript/bin/tsc',
         'node_modules/typescript/lib/tsc.js', 'node_modules/typescript/lib/_tsc.js',
         'node_modules/@types/node/package.json']
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def inputs():
    return [{'path': name, 'sha256': digest(ROOT / name), 'bytes': (ROOT / name).stat().st_size}
            for name in own + tools]

before = inputs()
for name in own:
    destination = OUT / 'inputs' / name
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT / name, destination)
node = pathlib.Path(shutil.which('node')).resolve()
commands = [
    ('test', [str(node), '--experimental-strip-types', '--test', '--test-concurrency=1',
              '--test-reporter=tap', 'research/tests/hid-dareu-a918x-read.test.mjs']),
    ('typecheck', [str(node), 'node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false',
                   '--strict', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext',
                   '--skipLibCheck', '--types', 'node', 'research/protocols/dareu-a918x-read-codec.ts']),
]
records = []
for name, command in commands:
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=120)
    (OUT / f'{name}.stdout.txt').write_text(result.stdout)
    (OUT / f'{name}.stderr.txt').write_text(result.stderr)
    records.append({'name': name, 'command': command, 'cwd': str(ROOT), 'exitCode': result.returncode,
                    'startedAt': started, 'finishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    'stdoutSha256': digest(OUT / f'{name}.stdout.txt'), 'stderrSha256': digest(OUT / f'{name}.stderr.txt')})
    print(name, 'exit', result.returncode)
    print(result.stdout[-2500:])
    print(result.stderr[-2500:])
after = inputs()
tap = (OUT / 'test.stdout.txt').read_text()
counts = {key: int(match.group(1)) for key in ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo']
          if (match := re.search(r'^# ' + key + r' (\d+)$', tap, re.M))}
result = {'scope': 'A918 desktop 3.0 offline read request codec only', 'commands': records,
          'inputsBefore': before, 'inputsAfter': after, 'inputsMatch': before == after, 'counts': counts,
          'nodeExecutable': str(node), 'nodeSha256': digest(node), 'hardwareTests': 0, 'uiTests': 0,
          'inputReportTests': 0, 'setOperations': 0, 'commonTestsRerun': False}
(OUT / 'RESULT.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({'counts': counts, 'inputsMatch': before == after, 'exitCodes': [r['exitCode'] for r in records]}))
raise SystemExit(0 if before == after and counts.get('pass', 0) > 0 and counts.get('fail') == 0 and
                 all(r['exitCode'] == 0 for r in records) else 1)
