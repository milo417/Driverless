"""Run one scoped verification and keep its actual result."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'output/reviews/brand-parallel-20260912/pro/acer-r01/validation'
COMMANDS = {
    'source-vectors': [sys.executable, 'research/tests/helpers/acer-r01-records.py'],
    'tests': ['node', '--test', '--test-concurrency=1', 'research/tests/hid-acer-r01.test.mjs'],
    'types': ['node', 'node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false', '--strict', '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'Bundler', '--skipLibCheck', 'research/protocols/acer-r01-quartermaster-record.ts'],
}
name = sys.argv[1]
assert name in COMMANDS
OUT.mkdir(parents=True, exist_ok=True)
inputs = []
paths = ['research/protocols/acer-r01-quartermaster-record.ts', 'research/tests/hid-acer-r01.test.mjs', 'research/tests/helpers/acer-r01-records.py', 'research/tests/helpers/acer-r01-validate.py', 'research/tests/fixtures/acer-r01-default-game.json', 'research/tests/fixtures/acer-r01-native-evidence.json', 'output/reviews/brand-parallel-20260912/two-hour-195816/requests/acer-r01/SOURCES.json']
for name_path in paths:
    path = ROOT / name_path
    if path.is_file():
        data = path.read_bytes()
        inputs.append({'path': name_path, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
start = datetime.datetime.now(datetime.timezone.utc).isoformat()
env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1')
result = subprocess.run(COMMANDS[name], cwd=ROOT, env=env, text=True, capture_output=True)
(OUT / (name + '.stdout.log')).write_text(result.stdout)
(OUT / (name + '.stderr.log')).write_text(result.stderr)
metadata = {'sessionId': 'wc_sess_1418e2d5fa5b4f7b80a825fb3de294b8', 'command': COMMANDS[name], 'cwd': str(ROOT), 'startedAtUtc': start, 'finishedAtUtc': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'exitCode': result.returncode, 'inputs': inputs, 'stdout': name + '.stdout.log', 'stderr': name + '.stderr.log'}
(OUT / (name + '.json')).write_text(json.dumps(metadata, indent=2) + '\n')
print(json.dumps({'command': COMMANDS[name], 'exitCode': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr}))
sys.exit(result.returncode)
