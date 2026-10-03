import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { transform } from 'esbuild';

const require = createRequire(import.meta.url);
const jsx = require('react/jsx-runtime');
const sameDeps = (a, b) =>
  a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

// This deliberately is NOT a browser/React renderer. It executes the actual
// TSX event/effect bodies with a deterministic hook scheduler and mocked IO.
// DOM semantics, concurrent React scheduling and hardware need separate tests.
export async function mount(path, exportName, props, mocks = {}) {
  const slots = [];
  let cursor = 0,
    dirty = true,
    mounted = true,
    tree;
  const pendingEffects = [];
  const updatesAfterUnmount = [];
  const hooks = {
    Fragment: jsx.Fragment,
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [
        slots[index].value,
        next => {
          if (!mounted) updatesAfterUnmount.push(index);
          const value = typeof next === 'function' ? next(slots[index].value) : next;
          if (!Object.is(value, slots[index].value)) {
            slots[index].value = value;
            dirty = true;
          }
        }
      ];
    },
    useReducer(reducer, initial, initialize) {
      const index = cursor++;
      const slot = (slots[index] ??= { value: initialize ? initialize(initial) : initial });
      slot.dispatch ??= action => {
        if (!mounted) updatesAfterUnmount.push(index);
        const value = reducer(slot.value, action);
        if (!Object.is(value, slot.value)) {
          slot.value = value;
          dirty = true;
        }
      };
      return [slot.value, slot.dispatch];
    },
    useRef(initial) {
      const index = cursor++;
      return (slots[index] ??= { current: initial });
    },
    useMemo(factory, deps) {
      const index = cursor++;
      if (!sameDeps(slots[index]?.deps, deps)) slots[index] = { value: factory(), deps };
      return slots[index].value;
    },
    useCallback(callback, deps) {
      return hooks.useMemo(() => callback, deps);
    },
    useEffect(callback, deps) {
      const index = cursor++;
      if (!sameDeps(slots[index]?.deps, deps)) {
        const previous = slots[index];
        slots[index] = { deps, cleanup: previous?.cleanup };
        pendingEffects.push(() => {
          previous?.cleanup?.();
          slots[index].cleanup = callback();
        });
      }
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      cursor++;
      return getSnapshot();
    },
    useId() {
      return hooks.useMemo(() => `test-${cursor}`, []);
    }
  };
  const source = await readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
  const { code } = await transform(
    source + (exportName === 'KeyboardContent' ? '\nexport {KeyboardContent};' : ''),
    { loader: 'tsx', format: 'cjs', jsx: 'automatic' }
  );
  const compiled = { exports: {} };
  const ui = new Proxy({}, { get: (_target, name) => String(name) });
  const stubbedComponentImports = new Set();
  vm.runInNewContext(
    code,
    {
      module: compiled,
      exports: compiled.exports,
      console,
      Error,
      Event,
      EventTarget,
      CustomEvent,
      structuredClone,
      crypto,
      setTimeout,
      clearTimeout,
      window: { isSecureContext: true },
      require(id) {
        if (Object.hasOwn(mocks, id)) return mocks[id];
        if (id === 'react') return hooks;
        if (id === 'react/jsx-runtime') return jsx;
        if (id === '@/lib/i18n')
          return { useI18n: () => ({ locale: 'en', t: value => value }), I18nProvider: 'I18nProvider' };
        if (id.endsWith('.css')) return {};
        if (id === 'lucide-react') return ui;
        if (id.startsWith('@/components/')) {
          stubbedComponentImports.add(id);
          return ui;
        }
        throw new Error(`Unmocked boundary: ${id}`);
      }
    },
    { filename: path }
  );
  const flush = () => {
    let renders = 0;
    while (mounted && dirty) {
      assert.ok(++renders < 30, 'bounded render loop');
      dirty = false;
      cursor = 0;
      tree = compiled.exports[exportName](props);
      while (pendingEffects.length) pendingEffects.shift()();
    }
    return tree;
  };
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(item => nodes(item));
    if (!node || typeof node !== 'object') return [];
    return [node, ...nodes(node.props?.children)];
  }
  flush();
  return {
    flush,
    rerender(nextProps) {
      props = { ...props, ...nextProps };
      dirty = true;
      return flush();
    },
    stubbedComponentImports: [...stubbedComponentImports],
    updatesAfterUnmount: () => [...updatesAfterUnmount],
    nodes: () => nodes(tree),
    find(predicate) {
      flush();
      const node = nodes(tree).find(predicate);
      assert.ok(node, 'expected UI control');
      return node;
    },
    async settle() {
      for (let i = 0; i < 24; i++) {
        await Promise.resolve();
        flush();
      }
    },
    unmount() {
      mounted = false;
      for (const slot of slots) slot?.cleanup?.();
    }
  };
}
