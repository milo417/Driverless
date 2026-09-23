import assert from 'node:assert/strict';
import { yjxBytes } from '../fixtures/ajazz-xcgaming-r01.mjs';

export class AjazzYjxMemoryPeer {
  kind = 'synthetic';
  generation = 'synthetic-yjx/source-layout/instance-context';
  raw = yjxBytes();
  history = [];
  active = 0;
  maxActive = 0;
  before = null;
  reply = null;
  context() { return this.generation; }
  async exchange(request, signal) {
    this.active++; this.maxActive = Math.max(this.maxActive, this.active);
    this.history.push({ ...request, data: request.data.slice() });
    try {
      await this.before?.(request, signal, this);
      assert.equal(request.kind, 'configuration-read');
      assert.equal(request.reportId, 0);
      const expected = new Uint8Array(64);
      expected.set(request.layout === 'l0a91-carbon' ? [85, 14, 165, 11, 48, 1, 1, 1] : [85, 14, 165, 11, 47, 1, 1, 0]);
      assert.deepEqual(request.data, expected);
      const result = { sessionToken: request.sessionToken, requestId: request.requestId, context: request.context,
        layout: request.layout, kind: 'configuration', data: this.raw.slice() };
      return this.reply ? this.reply(result, request, this) : result;
    } finally { this.active--; }
  }
}
