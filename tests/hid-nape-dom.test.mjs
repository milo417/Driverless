import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'vite';
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = resolve(process.env.NAPE_DOM_OUTPUT_DIR || join(root, 'outputs/verify-tests/nape-dom'));
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require('jsdom');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test(
  'actual Nape React setting controls preserve drafts and verify writes in an isolated DOM',
  { timeout: 120000 },
  async () => {
    await mkdir(out, { recursive: true });
    const run = await mkdtemp(join(out, 'dom-run-'));
    const evidence = {
      environment: 'jsdom 26.1.0',
      realBrowser: false,
      realHid: false,
      layoutVerified: false,
      excludedUiDependency:
        'Unexercised hardware-macros component replaced with a fail-closed fixture; no registry or macro UI coverage',
      assertions: [],
      inputs: [],
      console: []
    };
    let dom;
    const record = (name, data = {}) => evidence.assertions.push({ name, ...data });
    try {
      const boundary = {
        name: 'nape-dom-source-boundary',
        enforce: 'pre',
        load(id) {
          if (
            id.startsWith(root) &&
            (/\/lib\/hid\.ts$/.test(id) ||
              /\/lib\/protocols\/(registry|adapter-metadata|runtime)\.ts$/.test(id))
          )
            throw new Error(`Outside this Nape DOM test: ${id}`);
        }
      };
      const result = await build({
        configFile: false,
        root,
        logLevel: 'warn',
        plugins: [boundary],
        define: { 'process.env.NODE_ENV': JSON.stringify('development') },
        resolve: {
          alias: [
            {
              find: /^\.\/hardware-macros$/,
              replacement: join(root, 'tests/helpers/nape-ui-macro-unavailable.tsx')
            },
            { find: '@', replacement: root }
          ]
        },
        cacheDir: join(run, 'vite-cache'),
        optimizeDeps: { noDiscovery: true, include: [] },
        build: {
          outDir: join(run, 'bundle'),
          emptyOutDir: false,
          minify: false,
          sourcemap: false,
          lib: {
            entry: join(root, 'tests/helpers/nape-bindings-ui.tsx'),
            name: 'NapeUiFixture',
            formats: ['iife'],
            fileName: () => 'app.js',
            cssFileName: 'app'
          }
        }
      });
      for (const chunk of (Array.isArray(result) ? result : [result]).flatMap(item => item.output ?? [])) {
        if (chunk.type !== 'chunk') continue;
        for (const filename of Object.keys(chunk.modules ?? {})) {
          if (!filename.startsWith(root) || filename.includes('/node_modules/') || filename.includes('\0'))
            continue;
          evidence.inputs.push({ path: filename.slice(root.length), sha256: hash(await readFile(filename)) });
        }
      }
      const bundle = await readFile(join(run, 'bundle/app.js'), 'utf8');
      evidence.bundleSha256 = hash(bundle);
      const console = new VirtualConsole();
      for (const type of ['error', 'warn', 'jsdomError'])
        console.on(type, (...args) =>
          evidence.console.push({ type, messages: args.map(value => value?.stack ?? String(value)) })
        );
      dom = new JSDOM(
        '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="root"></main></body></html>',
        {
          url: 'https://nape-test.invalid/',
          runScripts: 'outside-only',
          pretendToBeVisual: true,
          virtualConsole: console
        }
      );
      const window = dom.window;
      Object.assign(window, { TextEncoder, TextDecoder, structuredClone });
      const block = () => {
        throw new Error('Network access is forbidden in the Nape DOM test.');
      };
      Object.assign(window, { fetch: block, WebSocket: block, XMLHttpRequest: block });
      window.eval(bundle);
      const evaluate = expression => window.eval(expression);
      const until = async expression => {
        for (let i = 0; i < 120; i++) {
          if (evaluate(expression)) return;
          await delay(25);
        }
        throw new Error(`DOM condition not reached: ${expression}`);
      };
      const snapshot = () => JSON.parse(JSON.stringify(window.napeUI.snapshot()));
      const selectFor = label => {
        const item = [...window.document.querySelectorAll('label')].find(x => x.textContent === label);
        return item && window.document.getElementById(item.htmlFor);
      };
      // Controls stay disabled while the page re-reads the device after a save,
      // so wait for the select to be usable instead of assuming it already is.
      window.selectFor = selectFor;
      const select = async (label, value) => {
        await until(`selectFor(${JSON.stringify(label)})?.disabled===false`);
        const control = selectFor(label);
        assert.equal(control?.tagName, 'SELECT', `Select exists: ${label}`);
        control.value = String(value);
        assert.equal(control.value, String(value), `Option exists: ${value}`);
        control.dispatchEvent(new window.Event('change', { bubbles: true }));
      };
      const saveButton = label => {
        const item = [...window.document.querySelectorAll('label')].find(x => x.textContent === label);
        const button =
          item && [...item.closest('section').querySelectorAll('button')].find(x => x.textContent === 'Save');
        assert.ok(button, `Save exists: ${label}`);
        return button;
      };
      const clickSave = label => {
        const button = saveButton(label);
        assert.equal(button.disabled, false, `Save is enabled: ${label}`);
        button.click();
      };
      const reset = async options => {
        await window.napeUI.reset(options ?? {});
        await until("!!document.querySelector('[data-section=buttons] select')");
      };
      await until("window.napeUiReady===true && !!document.querySelector('[data-section=buttons] select')");
      assert.equal(snapshot().mutations.length, 0);
      assert.equal(saveButton('Button 03 action').disabled, true);
      record('render shows observed settings and performs no writes');
      await select('Button 03 action', 213);
      await until("window.napeUI.snapshot().drafts.includes('group:nape-button-03')");
      assert.equal(snapshot().mutations.length, 0);
      clickSave('Button 03 action');
      await until("window.napeUI.snapshot().events.some(x=>x.type==='confirmed')");
      let snap = snapshot();
      assert.equal(snap.memory.keymaps[0][0], 213);
      assert.equal(snap.mutations.length, 1);
      assert.equal(snap.drafts.length, 0);
      record('button edit stays local until Save and clears only after GET verification', {
        packet: snap.mutations[0]
      });
      await reset({ receiver: true });
      await select('Knob clockwise', 220);
      await delay(0);
      clickSave('Knob clockwise');
      await until(
        "window.napeUI.snapshot().memory.encoders[0][1]===220 && window.napeUI.snapshot().events.some(x=>x.type==='confirmed')"
      );
      record('receiver clockwise action follows the actual command dispatcher', {
        packet: snapshot().mutations[0]
      });
      await select('Right', 219);
      await delay(0);
      clickSave('Right');
      await until(
        'window.napeUI.snapshot().memory.gestures[3]===219 && window.napeUI.snapshot().drafts.length===0'
      );
      snap = snapshot();
      assert.equal(snap.memory.gestures[0], 0x1204);
      record('gesture edit preserves opaque saved action', { packet: snap.mutations[1] });
      await reset();
      await select('Button 03 action', 213);
      await window.napeUI.switchLayer(2);
      await until(
        "document.querySelector('[data-section=buttons]').textContent.includes('Configuration changed')"
      );
      assert.equal(saveButton('Button 03 action').disabled, true);
      assert.ok(snapshot().drafts.includes('group:nape-button-03'));
      assert.equal(snapshot().memory.keymaps[1][0], 211);
      record('layer switch retains and blocks a draft for another layer');
      await reset({ drop: 'buttons' });
      assert.equal(
        [...window.document.querySelectorAll('label')].some(x => x.textContent === 'Button 03 action'),
        false
      );
      assert.match(
        window.document.querySelector('[data-section=buttons]').textContent,
        /Some settings could not be read/
      );
      await select('Knob clockwise', 220);
      await delay(0);
      clickSave('Knob clockwise');
      await until("window.napeUI.snapshot().events.some(x=>x.type==='confirmed')");
      assert.equal(snapshot().memory.encoders[0][1], 220);
      record('failed button reads leave independent encoder UI operational');
      await reset();
      await select('Button 03 action', 213);
      await delay(0);
      window.napeUI.ignoreWrites();
      clickSave('Button 03 action');
      await until('window.napeUI.snapshot().errors.length===1');
      snap = snapshot();
      assert.equal(snap.memory.keymaps[0][0], 211);
      assert.equal(snap.events.filter(x => x.type === 'confirmed').length, 0);
      assert.ok(snap.drafts.includes('group:nape-button-03'));
      record('ACK without stored change reports failure and retains draft', { error: snap.errors[0] });
      await reset();
      await select('Button 03 action', 213);
      await delay(0);
      window.napeUI.loseMappingReadback();
      clickSave('Button 03 action');
      await until(
        "window.napeUI.snapshot().errors.length===1 && ![...document.querySelectorAll('label')].some(x=>x.textContent==='Button 03 action')"
      );
      snap = snapshot();
      assert.equal(snap.mutations.length, 1);
      assert.equal(snap.events.filter(x => x.type === 'confirmed').length, 0);
      assert.equal(
        [...window.document.querySelectorAll('label')].some(x => x.textContent === 'Button 03 action'),
        false
      );
      assert.equal(snap.memory.keymaps[0][0], 213);
      record('uncertain write is never confirmed or automatically replayed', { error: snap.errors[0] });
      await window.napeUI.refresh();
      await until("!![...document.querySelectorAll('label')].find(x=>x.textContent==='Button 03 action')");
      assert.equal(snapshot().mutations.length, 1);
      record('explicit refresh restores readable controls without another SET');
      await reset();
      await select('Button 03 action', 213);
      await delay(0);
      await writeFile(join(run, 'unified-ui-dom.html'), dom.serialize());
      assert.equal(evidence.console.filter(x => x.type === 'jsdomError').length, 0);
      evidence.passed = true;
    } catch (error) {
      evidence.passed = false;
      evidence.error = error.stack;
      throw error;
    } finally {
      dom?.window.close();
      await writeFile(join(run, 'DOM_EVIDENCE.json'), JSON.stringify(evidence, null, 2) + '\n');
      console.log(
        JSON.stringify({
          domEvidence: join(run, 'DOM_EVIDENCE.json'),
          passed: evidence.passed,
          assertions: evidence.assertions.length
        })
      );
    }
  }
);
