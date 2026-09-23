import argparse
import datetime
import hashlib
import json
import pathlib
import shutil
import subprocess

root = pathlib.Path.cwd()
out = root / 'output/reviews/brand-parallel-20260912/pro/aqirys-r01/validation'
out.mkdir(parents=True, exist_ok=True)
parser = argparse.ArgumentParser()
parser.add_argument('--label', required=True)
parser.add_argument('--mode', choices=['all', 'tests', 'types'], default='all')
parser.add_argument('--batch', choices=['core', 'profile'], default='core')
parser.add_argument('--pattern')
args = parser.parse_args()
if not args.label.replace('-', '').isalnum(): raise ValueError('Invalid label')
node = shutil.which('node')
files = sorted([*root.glob('research/protocols/aqirys-r01-*.ts'), *root.glob('research/tests/hid-aqirys-r01*.test.mjs'),
                *root.glob('research/tests/fixtures/aqirys-r01-*'), pathlib.Path(__file__).resolve()])

def hashes():
    return {str(path.relative_to(root)): hashlib.sha256(path.read_bytes()).hexdigest() for path in files}

def now(): return datetime.datetime.now(datetime.timezone.utc).isoformat()

commands = []
test_files = ['research/tests/hid-aqirys-r01-tga.test.mjs', 'research/tests/hid-aqirys-r01-450.test.mjs'] if args.batch == 'core' else ['research/tests/hid-aqirys-r01-tga-profile.test.mjs']
type_files = ['research/protocols/aqirys-r01-tga-config.ts', 'research/protocols/aqirys-r01-450-models.ts', 'research/protocols/aqirys-r01-450-codec.ts'] if args.batch == 'core' else ['research/protocols/aqirys-r01-tga-profile.ts']
if args.mode in ['all', 'tests']:
    command = [node, '--experimental-strip-types', '--test', '--test-concurrency=1']
    if args.pattern: command += ['--test-name-pattern=' + args.pattern]
    command += test_files
    commands.append(('tests', command))
if args.mode in ['all', 'types']:
    commands.append(('types', [node, 'node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false',
        '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext',
        '--allowImportingTsExtensions', '--types', 'node', *type_files]))
records = []
for kind, command in commands:
    before = hashes()
    started = now()
    result = subprocess.run(command, cwd=root, capture_output=True, text=True, timeout=120)
    stdout = out / (args.label + '-' + kind + '.stdout.log')
    stderr = out / (args.label + '-' + kind + '.stderr.log')
    stdout.write_text(result.stdout)
    stderr.write_text(result.stderr)
    after = hashes()
    record = {'label': args.label, 'kind': kind, 'command': command, 'cwd': str(root), 'startedAtUtc': started,
              'finishedAtUtc': now(), 'exitCode': result.returncode, 'inputSha256Before': before,
              'inputSha256After': after, 'inputsUnchanged': before == after,
              'stdout': str(stdout.relative_to(root)), 'stderr': str(stderr.relative_to(root)),
              'stdoutSha256': hashlib.sha256(stdout.read_bytes()).hexdigest(),
              'stderrSha256': hashlib.sha256(stderr.read_bytes()).hexdigest()}
    records.append(record)
    print(kind, 'exitCode=', result.returncode, 'inputsUnchanged=', before == after)
    print('\n'.join(result.stdout.splitlines()[-12:]))
    if result.stderr: print(result.stderr[-3000:])
report = {'schemaVersion': 1, 'label': args.label,
          'nodeVersion': subprocess.check_output([node, '--version'], text=True).strip(), 'executions': records}
(out / (args.label + '.json')).write_text(json.dumps(report, indent=2) + '\n')
raise SystemExit(1 if any(record['exitCode'] != 0 or not record['inputsUnchanged'] for record in records) else 0)
