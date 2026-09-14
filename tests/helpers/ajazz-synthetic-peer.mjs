import assert from 'node:assert/strict';
import { xcBlocks, xcCommands } from '../fixtures/ajazz-xcgaming-r01.mjs';

export class AjazzMemoryPeer {
  kind = 'synthetic';
  generation = 'fake-device/P630/firmware0321/profile0/connection1';
  blocks;
  history = [];
  active = 0;
  maxActive = 0;
  writes = 0;
  dropWrites = false;
  before = null;
  afterWrite = null;
  reply = null;
  constructor(deviceId = 'P630') { this.blocks = xcBlocks(deviceId); }
  context() { return this.generation; }
  async exchange(request, signal) {
    this.active++; this.maxActive = Math.max(this.maxActive, this.active);
    this.history.push({ ...request, data: request.data.slice() });
    try {
      await this.before?.(request, signal, this);
      assert.equal(request.reportId, 0);
      assert.equal(request.data.length, 32);
      assert.equal(request.data[31], request.data.slice(4, 31).reduce((a, b) => a + b, 0) & 255);
      if (request.kind === 'write') {
        assert.equal(request.data[2], 1);
        assert.ok(['rate', 'sleep'].includes(request.block));
        assert.equal(request.data[0], request.block === 'rate' ? 2 : 7);
        assert.equal(request.data[3], request.block === 'rate' ? 1 : 4);
        this.writes++;
        if (!this.dropWrites) this.blocks[request.block].set(request.data.slice(4, 4 + request.data[3]), 4);
        await this.afterWrite?.(request, signal, this);
      } else {
        assert.equal(request.data[0], xcCommands[request.block]);
        assert.ok(request.data.slice(1).every(v => v === 0));
      }
      const result = { sessionToken: request.sessionToken, requestId: request.requestId, context: request.context, block: request.block,
        kind: request.kind === 'read' ? 'read' : 'ack',
        data: request.kind === 'read' ? this.blocks[request.block].slice() : Uint8Array.of(0x06) };
      return this.reply ? this.reply(result, request, this) : result;
    } finally { this.active--; }
  }
}
