// Preload for scripts/session-coverage.mjs: records V8 block coverage of the
// .ts files named in $SESSION_COVERAGE_FILES (comma separated, repo relative)
// and writes one JSON file per loaded module into $SESSION_COVERAGE_DIR.
//
// `node --experimental-test-coverage` cannot see these files: the tests load
// them through vite, which evaluates the transformed code from a string. The
// inspector still sees each module as a script named by its absolute path,
// with vite's inline source map, so coverage is read from there.

import { Session } from 'node:inspector';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.env.SESSION_COVERAGE_DIR;
const wanted = (process.env.SESSION_COVERAGE_FILES ?? '').split(',').filter(Boolean);

function wantedFile(url) {
  return wanted.find(file => url.endsWith(`/${file}`));
}

if (outDir && wanted.length) {
  const session = new Session();
  session.connect();
  const scripts = new Map();
  session.on('Debugger.scriptParsed', ({ params }) => {
    const file = wantedFile(params.url);
    if (file) scripts.set(params.scriptId, file);
  });
  session.post('Debugger.enable');
  session.post('Profiler.enable');
  session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

  // The in-process inspector answers synchronously, so this works in 'exit'.
  process.on('exit', () => {
    session.post('Profiler.takePreciseCoverage', (error, coverage) => {
      if (error) throw error;
      mkdirSync(outDir, { recursive: true });
      for (const script of coverage.result) {
        const file = scripts.get(script.scriptId);
        if (!file) continue;
        session.post(
          'Debugger.getScriptSource',
          { scriptId: script.scriptId },
          (sourceError, { scriptSource }) => {
            if (sourceError) throw sourceError;
            const record = { file, source: scriptSource, functions: script.functions };
            writeFileSync(join(outDir, `${process.pid}-${script.scriptId}.json`), JSON.stringify(record));
          }
        );
      }
    });
  });
}
