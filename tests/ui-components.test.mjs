import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import React, { act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';

import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
  configFile: false,
  root,
  resolve: { alias: { '@': root } },
  server: { middlewareMode: true }
});

after(async () => {
  await vite.close();
});

test('translations preserve device identifiers and translate compound status and errors', async () => {
  const { translate } = await vite.ssrLoadModule('/lib/i18n.tsx');
  assert.equal(translate('连接你的鼠标', 'en'), 'Connect your mouse');
  assert.equal(translate('连接你的鼠标', 'zh'), '连接你的鼠标');
  assert.equal(translate('ATK ZERO 361D:0100', 'en'), 'ATK ZERO 361D:0100');
  assert.equal(translate('USB 标识 · 型号目录', 'en'), 'USB IDs, Models');
  assert.equal(
    translate('请求超时，输入已保留，可以安全重试。', 'en'),
    'Request timed out. Your entries are saved; you can retry safely.'
  );
});

test('document route titles survive language hydration and switching', async () => {
  const { I18nProvider, useI18n } = await vite.ssrLoadModule('/lib/i18n.tsx');
  function LanguageSwitch() {
    const { locale, setLocale } = useI18n();
    return React.createElement('button', { onClick: () => setLocale(locale === 'en' ? 'zh' : 'en') }, locale);
  }
  const content = React.createElement(I18nProvider, null, React.createElement(LanguageSwitch));
  const dom = new JSDOM(
    `<!doctype html><html><head><title>使用文档 / Driverless</title></head><body><main>${renderToString(content)}</main></body></html>`,
    { url: 'https://driverless.test/docs' }
  );
  dom.window.localStorage.setItem('driverless-language', 'en');
  const globals = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    localStorage: dom.window.localStorage,
    Event: dom.window.Event,
    IS_REACT_ACT_ENVIRONMENT: true
  };
  const previous = new Map(
    Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  let mounted;
  try {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    await act(async () => {
      mounted = hydrateRoot(document.querySelector('main'), content);
    });
    assert.equal(document.documentElement.lang, 'en');
    assert.equal(document.title, '使用文档 / Driverless');
    for (const title of ['工作原理 / How it works / Driverless', '隐私说明 / Privacy / Driverless']) {
      document.title = title;
      await act(async () => {
        document.querySelector('button').click();
      });
      assert.equal(document.title, title);
      assert.equal(
        document.documentElement.lang,
        document.querySelector('button').textContent === 'zh' ? 'zh-CN' : 'en'
      );
    }
  } finally {
    if (mounted)
      await act(async () => {
        mounted.unmount();
      });
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    dom.window.close();
  }
});
