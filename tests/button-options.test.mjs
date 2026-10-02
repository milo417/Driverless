import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const { buttonActionRow, basicButtonRow } = await vite.ssrLoadModule('/lib/protocols/button-options.ts');

test('button action choices retain a last left binding and allow zero-left repair', () => {
  const actions = [{ id: 'mouse.left' }, { id: 'mouse.right' }, { id: 'keyboard.combo' }];
  const row = { id: 4, current: 'keyboard.combo', keyboard: { usage: 4, modifiers: 1 } };
  assert.deepEqual(buttonActionRow(row, 0, actions), { ...row, options: ['keyboard.combo', 'mouse.left'] });
  assert.deepEqual(buttonActionRow({ current: 'mouse.left' }, 0, actions).options, ['mouse.left']);
  assert.deepEqual(buttonActionRow({ current: 'mouse.left' }, 1, actions).options, ['mouse.left']);
  assert.deepEqual(
    buttonActionRow(row, 1, actions).options,
    actions.map(action => action.id)
  );
  assert.deepEqual(
    buttonActionRow({ current: 'mouse.left' }, 2, actions).options,
    actions.map(action => action.id)
  );
  assert.equal(Object.hasOwn(row, 'options'), false);
});

test('basic button choices preserve repair order and the last left binding', () => {
  assert.deepEqual(basicButtonRow({ id: 4, data: [4] }, 0), { id: 4, current: 4, options: [4, 1] });
  assert.deepEqual(basicButtonRow({ id: 1, data: [1] }, 0).options, [1]);
  assert.deepEqual(basicButtonRow({ id: 1, data: [1] }, 1).options, [1]);
  assert.deepEqual(basicButtonRow({ id: 1, data: [1] }, 2).options, [1, 2, 3, 4, 5]);
});

test('row projection retains live reads and does not enumerate blocked action choices', () => {
  const log = [];
  let reads = 0;
  const row = {
    get current() {
      log.push('current');
      return ++reads === 1 ? 'mouse.right' : 'mouse.left';
    }
  };
  const actions = {
    get map() {
      throw new Error('unavailable choices');
    }
  };
  assert.deepEqual(buttonActionRow(row, 1, actions), { current: 'mouse.right', options: ['mouse.left'] });
  assert.deepEqual(log, ['current', 'current']);
  let dataReads = 0;
  assert.deepEqual(
    basicButtonRow(
      {
        id: 4,
        get data() {
          return [++dataReads];
        }
      },
      0
    ),
    {
      id: 4,
      current: 1,
      options: [2, 1]
    }
  );
  assert.equal(dataReads, 2);
});
