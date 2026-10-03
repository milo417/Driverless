import assert from 'node:assert/strict';
import { test } from 'node:test';
import { delay } from '../helpers/chrome.mjs';
import { startAppAndBrowser } from './helpers/mouse-page.mjs';

const setup = startAppAndBrowser();

test('built SSR pages permit WebAssembly while blocking JavaScript string compilation', async t => {
  const { cdp } = setup.browser;
  const { browserContextId } = await cdp.call('Target.createBrowserContext');
  t.after(() => cdp.call('Target.disposeBrowserContext', { browserContextId }));
  const { targetId } = await cdp.call('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.call('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      // CDP defaults this to true, which bypasses the restriction under test.
      allowUnsafeEvalBlockedByCSP: false
    });
    assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  let policy;
  const stop = cdp.onEvent(event => {
    if (
      event.sessionId === sessionId &&
      event.method === 'Network.responseReceived' &&
      event.params.type === 'Document'
    ) {
      const headers = event.params.response.headers;
      policy = Object.entries(headers).find(
        ([name]) => name.toLowerCase() === 'content-security-policy'
      )?.[1];
    }
  });
  t.after(stop);

  // The document policy also governs client navigation to /keyboard, so the
  // landing page must support the same decoder as a direct keyboard visit.
  for (const path of ['/', '/keyboard']) {
    policy = undefined;
    await send('Page.navigate', { url: `${setup.app.url}${path}` });
    const deadline = Date.now() + 8000;
    while (
      !(await evaluate(
        `location.pathname === ${JSON.stringify(path)} && document.readyState === 'complete' && !!document.querySelector('main')`
      ))
    ) {
      assert.ok(Date.now() < deadline, `The built ${path} page did not load`);
      await delay(20);
    }
    assert.match(policy, /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    const result = await evaluate(`(async () => {
      const blocked = operation => {
        try { operation(); return false; } catch (error) { return error instanceof EvalError; }
      };
      const evalBlocked = blocked(() => eval('1 + 1'));
      const functionBlocked = blocked(() => new Function('return 2')());
      let wasm, wasmError;
      try {
        // A minimal module exporting answer(): i32 = 42. Compile, instantiate
        // and execute bytes in the real document's enforcing CSP context.
        const bytes = new Uint8Array([
          0, 97, 115, 109, 1, 0, 0, 0,
          1, 5, 1, 96, 0, 1, 127,
          3, 2, 1, 0,
          7, 10, 1, 6, 97, 110, 115, 119, 101, 114, 0, 0,
          10, 6, 1, 4, 0, 65, 42, 11
        ]);
        const { instance } = await WebAssembly.instantiate(bytes);
        wasm = instance.exports.answer();
      } catch (error) { wasmError = String(error); }
      window.__unnoncedScriptRan = false;
      // strict-dynamic intentionally trusts scripts inserted by a trusted
      // script. Inline event handlers still require their own CSP allowance.
      const button = document.createElement('button');
      button.setAttribute('onclick', 'window.__unnoncedScriptRan = true');
      document.body.append(button);
      button.click();
      button.remove();
      return { evalBlocked, functionBlocked, inlineBlocked: !window.__unnoncedScriptRan, wasm, wasmError };
    })()`);
    t.diagnostic(JSON.stringify({ path, policy, ...result }));
    assert.equal(result.evalBlocked, true, `${path}: eval must stay blocked`);
    assert.equal(result.functionBlocked, true, `${path}: new Function must stay blocked`);
    assert.equal(result.inlineBlocked, true, `${path}: inline event handlers must stay blocked`);
    assert.equal(result.wasm, 42, `${path}: WebAssembly failed: ${result.wasmError}`);
  }
});
