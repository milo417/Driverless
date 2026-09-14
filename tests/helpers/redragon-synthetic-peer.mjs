import assert from 'node:assert/strict';
import { hubxBlocks, hubxSensorReply } from '../fixtures/redragon-hubx-r01.mjs';

export class RedragonMemoryPeer {
  kind = 'synthetic';
  generation = 'fake-unbound-hubx/firmware-fixture/profile0/connection1';
  identity;
  sensor;
  history = [];
  writes = 0;
  active = 0;
  maxActive = 0;
  dropWrites = false;
  before = null;
  afterWrite = null;
  reply = null;
  constructor() { Object.assign(this, hubxBlocks()); }
  context() { return this.generation; }
  async exchange(request, signal) {
    this.active++; this.maxActive = Math.max(this.maxActive, this.active);
    this.history.push({ ...request, data: request.data.slice() });
    try {
      await this.before?.(request, signal, this);
      assert.equal(request.data.length, 63);
      if (request.kind === 'write') {
        assert.equal(request.block, 'sensor');
        assert.deepEqual([...request.data.slice(1, 7)], [34, 0, 1, 0, 55, 0]);
        assert.equal(request.data[0], request.data.slice(1).reduce((a, b) => a + b, 0) & 255);
        assert.equal(request.data[62], 0);
        this.writes++;
        if (!this.dropWrites) this.sensor = request.data.slice(7, 62);
        await this.afterWrite?.(request, signal, this);
      } else {
        assert.deepEqual([...request.data.slice(0, 4)], request.block === 'identity' ? [2, 1, 0, 1] : [34, 33, 0, 1]);
        assert.ok(request.data.slice(4).every(v => v === 0));
      }
      const result = { requestId: request.requestId, context: request.context, block: request.block,
        kind: request.kind === 'read' ? 'read' : 'ack', data: request.kind === 'write' ? Uint8Array.of(0x22)
          : request.block === 'identity' ? this.identity.slice() : hubxSensorReply(this.sensor) };
      return this.reply ? this.reply(result, request, this) : result;
    } finally { this.active--; }
  }
}
