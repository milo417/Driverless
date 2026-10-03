// The exact SET frames an openrazer-family session sends for a DPI edit: the
// current-DPI SET from setDpi(), and the stage-table SET from setDpiStage().
//
// hid-razer-current-dpi.test.mjs pins the encoder on its own, and hid-razer.test.mjs
// checks the DPI the fake device ends up with, but no test pinned the frame the
// session builds. A session that passed storage 0 instead of 1 still passed every
// Razer test, and no test ran an openrazer stage edit at all. The frames below
// are written out byte for byte, with the checksum worked out by hand, not by
// the production code.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createAliasedTestServer } from './helpers/vite.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { createRazerSession } = await vite.ssrLoadModule('/lib/protocols/razer-session.ts');
const { DpiControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-dpi.tsx');
const { createDpiDraftStore } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
const renderDpi = state =>
  renderToStaticMarkup(
    React.createElement(DpiControls, {
      state,
      enabled: true,
      fresh: true,
      sessionId: 'razer-fixture',
      store: createDpiDraftStore(),
      onApply() {
        throw Error('SSR must not write');
      },
      onApplyDpi() {
        throw Error('SSR must not write');
      }
    })
  );

/** XOR of bytes 2 to 87, as the Razer report defines it. */
const checksum = frame => frame.subarray(2, 88).reduce((a, b) => a ^ b, 0);
const hex = frame => Buffer.from(frame).toString('hex');
/** A 90-byte frame: the given leading bytes, zeros, the checksum at byte 88 and a zero at 89. */
const expectedFrame = (head, sum) => head.padEnd(176, '0') + sum + '00';

/** The one 90-byte Feature report every Razer configuration channel declares. */
const channel = () => ({
  usagePage: 12,
  usage: 1,
  inputReports: [],
  outputReports: [],
  children: [],
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90, usages: [0xff000002] }] }]
});

/**
 * Answers the GETs an openrazer session makes on connect and around a DPI edit.
 * The charging state answers "not supported". So does the optional DPI table,
 * unless the test gives the mouse one; then the table SET replaces it, and the
 * current DPI follows the active stage.
 */
class OpenrazerMouse {
  collections = [channel()];
  opened = false;
  sends = [];
  current = { x: 800, y: 800 };
  /** {active, stages:[{x,y,reserved:[a,b]}]}, or undefined for a mouse without a stage table. */
  table;
  constructor(productId) {
    this.vendorId = 0x1532;
    this.productId = productId;
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id, bytes) {
    assert.equal(id, 0);
    this.sends.push(Uint8Array.from(bytes));
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0);
    return this.respond(this.sends.at(-1));
  }
  reply(query, payload, status = 2) {
    const frame = Uint8Array.from(query);
    frame[0] = status;
    frame.fill(0, 8, 88);
    frame.set(payload, 8);
    if (status === 5) frame[5] = 0;
    frame[88] = checksum(frame);
    return new DataView(frame.buffer);
  }
  /** The stage-table GET payload: storage 1, active stage, count, then per stage its number from 1, X, Y and the reserved bytes. */
  tablePayload() {
    const rows = this.table.stages.flatMap((stage, index) => [
      index + 1,
      stage.x >> 8,
      stage.x & 255,
      stage.y >> 8,
      stage.y & 255,
      ...stage.reserved
    ]);
    return [1, this.table.active, this.table.stages.length, ...rows];
  }
  /** The stage-table SET carries each stage's index from 0; the stored table keeps what it wrote. */
  applyTable(q) {
    const stages = Array.from({ length: q[10] }, (_, index) => {
      const offset = 11 + index * 7;
      return {
        x: (q[offset + 1] << 8) | q[offset + 2],
        y: (q[offset + 3] << 8) | q[offset + 4],
        reserved: [q[offset + 5], q[offset + 6]]
      };
    });
    this.table = { active: q[9], stages };
    this.current = { x: stages[q[9] - 1].x, y: stages[q[9] - 1].y };
  }
  respond(q) {
    const key = `${q[6]}:${q[7]}`;
    if (key === '4:133')
      return this.reply(q, [
        q[8],
        this.current.x >> 8,
        this.current.x & 255,
        this.current.y >> 8,
        this.current.y & 255,
        0,
        0
      ]);
    if (key === '4:5') {
      this.current = { x: (q[9] << 8) | q[10], y: (q[11] << 8) | q[12] };
      return this.reply(q, [0, 0, 0, 0, 0, 0, 0]);
    }
    if (key === '4:134' && this.table) return this.reply(q, this.tablePayload());
    if (key === '4:6' && this.table) {
      this.applyTable(q);
      return this.reply(q, []);
    }
    if (key === '4:134' || key === '7:132') return this.reply(q, [], 5);
    if (key === '0:133') return this.reply(q, [1]);
    if (key === '0:192') return this.reply(q, [0, 8]);
    if (key === '7:128') return this.reply(q, [0, 128]);
    throw new Error(`Unexpected Razer command ${key}`);
  }
}

const currentDpiSets = mouse => mouse.sends.filter(q => q[6] === 4 && q[7] === 5).map(hex);

test('actual Razer observations disclose unequal scalar axes and current DPI independent of saved stages', async () => {
  const scalarMouse = new OpenrazerMouse(0x00c1);
  scalarMouse.current = { x: 800, y: 1600 };
  const scalarSession = createRazerSession(scalarMouse, { timeoutMs: 1000 });
  try {
    const scalar = await scalarSession.connect();
    assert.equal(scalar.telemetry.dpiStages, undefined);
    const html = renderDpi(scalar);
    assert.match(html, />当前 DPI · 双轴<\/label>/);
    assert.match(html, /aria-label="当前 DPI"[^>]*value="800"/);
    assert.match(html, /读取值: X 800 · Y 1,600<\/span>/);
    assert.match(html, /保存将 X、Y 轴同时设为输入值/);
    assert.match(html, /<button type="button" class="mc-button mc-button-primary">保存<\/button>/);
    assert.deepEqual(currentDpiSets(scalarMouse), []);
  } finally {
    await scalarSession.disconnect();
  }
  const stagedMouse = new OpenrazerMouse(0x00c1);
  stagedMouse.table = {
    active: 2,
    stages: [
      { x: 400, y: 400, reserved: [0, 0] },
      { x: 800, y: 800, reserved: [0, 0] }
    ]
  };
  const stagedSession = createRazerSession(stagedMouse, { timeoutMs: 1000 });
  try {
    await stagedSession.connect();
    const independent = (await stagedSession.setDpi(1800, { confirm: true })).state;
    assert.equal(independent.dpi.current, 1800);
    assert.equal(independent.telemetry.dpiStages[1].x, 800);
    const html = renderDpi(independent);
    assert.match(html, />档位 2 DPI · 双轴<\/label>/);
    assert.match(html, /aria-label="档位 2 DPI"[^>]*value="800"/);
    assert.match(html, /当前 DPI: 1,800/);
    assert.equal((html.match(/<input\b/g) || []).length, 1);
  } finally {
    await stagedSession.disconnect();
  }
});

test('openrazer setDpi sends one current-DPI SET with storage 1 and its checksum', async () => {
  const cases = [
    // Viper V3 Pro: transaction 0x1f, extended polling, battery.
    { productId: 0x00c1, frame: expectedFrame('001f00000007040501070807080000', '07') },
    // Viper Mini: transaction 0xff, legacy polling. It reads its current DPI
    // from storage 0 but writes it to storage 1.
    { productId: 0x008a, frame: expectedFrame('00ff00000007040501070807080000', '07') }
  ];
  await Promise.all(
    cases.map(async ({ productId, frame }) => {
      const mouse = new OpenrazerMouse(productId);
      const session = createRazerSession(mouse, { timeoutMs: 1000 });
      try {
        assert.equal((await session.connect()).dpi.current, 800);
        assert.deepEqual(currentDpiSets(mouse), []);
        assert.equal((await session.setDpi(1800, { confirm: true })).state.dpi.current, 1800);
        assert.deepEqual(currentDpiSets(mouse), [frame]);
      } finally {
        await session.disconnect();
      }
    })
  );
});

const stageTableSets = mouse => mouse.sends.filter(q => q[6] === 4 && q[7] === 6).map(hex);

test('openrazer setDpiStage sends the whole stage table with only the edited row changed, active stage or not', async () => {
  // Size 38, class 4, command 6, storage 1, active stage 2, 3 stages; then per
  // stage its index from 0, X and Y big-endian, and its two reserved bytes.
  const header = transaction => `00${transaction}000000260406010203`;
  const stage1 = '00' + '0190' + '0190' + '0000'; // 400
  const stage2 = '01' + '0320' + '0320' + '0000'; // 800
  const stage2At1200 = '01' + '04b0' + '04b0' + '0000';
  const stage3At3200 = '02' + '0c80' + '0c80' + '1234'; // its reserved bytes 12 34 are kept
  // XOR of bytes 2 to 87 is 01 for both frames: each stage row's X and Y bytes
  // cancel, which leaves 26^04^06^01^02^03 ^ 00^01^02 ^ 12^34.
  const cases = [
    { productId: 0x00c1, transaction: '1f' },
    { productId: 0x008a, transaction: 'ff' }
  ];
  await Promise.all(
    cases.map(async ({ productId, transaction }) => {
      const mouse = new OpenrazerMouse(productId);
      mouse.table = {
        active: 2,
        stages: [
          { x: 400, y: 400, reserved: [0, 0] },
          { x: 800, y: 800, reserved: [0, 0] },
          { x: 1600, y: 1600, reserved: [0x12, 0x34] }
        ]
      };
      const session = createRazerSession(mouse, { timeoutMs: 1000 });
      try {
        assert.deepEqual((await session.connect()).activeDpiStage, { current: 2, options: [1, 2, 3] });
        assert.deepEqual(stageTableSets(mouse), []);
        // Stage 3 is not the active stage: the current DPI stays 800.
        const inactive = (await session.setDpiStage(3, 3200, { confirm: true })).state;
        assert.equal(inactive.dpi.current, 800);
        assert.deepEqual(inactive.telemetry.dpiStages, [
          { x: 400, y: 400 },
          { x: 800, y: 800 },
          { x: 3200, y: 3200, reserved: [0x12, 0x34] }
        ]);
        // Stage 2 is the active stage: the current DPI follows it.
        assert.equal((await session.setDpiStage(2, 1200, { confirm: true })).state.dpi.current, 1200);
        assert.deepEqual(stageTableSets(mouse), [
          expectedFrame(header(transaction) + stage1 + stage2 + stage3At3200, '01'),
          expectedFrame(header(transaction) + stage1 + stage2At1200 + stage3At3200, '01')
        ]);
        assert.deepEqual(currentDpiSets(mouse), []);
      } finally {
        await session.disconnect();
      }
    })
  );
});
