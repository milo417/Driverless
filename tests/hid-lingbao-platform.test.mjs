import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyLingbaoPlatform, lingbaoWebEvidence, LINGBAO_WEB_EVIDENCE } from '../lib/protocols/lingbao-platform-evidence.ts';

test('each collected Lingbao mouse portal stays separate', () => {
  assert.equal(classifyLingbaoPlatform('https://hud.lingbaoes.com/'), 'hud');
  assert.equal(classifyLingbaoPlatform('https://hua.lingbaoes.com/'), 'hua');
  assert.equal(classifyLingbaoPlatform('https://huc.lingbaoes.com/'), 'huc');
  assert.equal(classifyLingbaoPlatform('https://qmk.top/'), 'qmk-current');
  assert.equal(lingbaoWebEvidence('M5 Pro'), undefined);
  assert.equal(lingbaoWebEvidence('M5 Pro Max').platform, 'qmk-current');
  assert.equal(lingbaoWebEvidence('M9 Ultra').platform, 'huc');
});

test('legacy keyboard and dead portal do not become mouse admissions', () => {
  assert.equal(classifyLingbaoPlatform('https://hub.lingbaoes.com/'), 'legacy-keyboard');
  assert.equal(classifyLingbaoPlatform('https://official.lingbaoes.com/'), 'unknown');
  assert.ok(LINGBAO_WEB_EVIDENCE.every(x => x.hardwareValidated === false));
});

test('exact hosts exclude credentials, lookalikes, ports and prototype names', () => {
  for (const input of ['garbage', 'http://hua.lingbaoes.com/', 'https://hua.lingbaoes.com.evil.test/',
    'https://evil.test/hua.lingbaoes.com', 'https://x@hua.lingbaoes.com/', 'https://hua.lingbaoes.com:8080/',
    'file:///hua.lingbaoes.com', 'https://constructor/', 'https://toString/', 'https://gearhub.top/'])
    assert.equal(classifyLingbaoPlatform(input), 'unknown', input);
});
