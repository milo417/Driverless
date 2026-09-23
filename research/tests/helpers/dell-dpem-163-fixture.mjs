import assert from 'node:assert/strict';
import {
  SYNTHETIC_WIRED_IDENTITY,
  SYNTHETIC_BLUETOOTH_IDENTITY,
  SYNTHETIC_BLUETOOTH_DPI,
} from '../fixtures/dell-dpem-163.mjs';

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

export class DellDpemSyntheticDevice {
  constructor(connection = 'bluetooth') {
    this.endpointKey = {};
    this.binding = {
      vendorId: 0x413c,
      productId: connection === 'wired' ? 0x250e : 0x250c,
      connection,
      connectionId: 'synthetic-dell-epoch-1',
    };
    this.identity = Uint8Array.from(connection === 'wired'
      ? SYNTHETIC_WIRED_IDENTITY : SYNTHETIC_BLUETOOTH_IDENTITY);
    this.dpi = Uint8Array.from(SYNTHETIC_BLUETOOTH_DPI);
    this.trace = [];
    this.pending = null;
    this.sendCount = 0;
    this.receiveCount = 0;
    this.onSend = null;
    this.onReceive = null;
    this.describeHook = null;
  }

  describe() {
    this.describeHook?.(this);
    return { ...this.binding };
  }

  async sendFeatureQuery(report, signal) {
    const expectedLength = this.binding.connection === 'wired' ? 32 : 16;
    assert.equal(report.length, expectedLength);
    assert.equal(report[0], this.binding.connection === 'wired' ? 8 : 0x12);
    assert.ok(report[1] === 1 || (report[1] === 0x12 && this.binding.connection === 'bluetooth'));
    assert.ok(report.subarray(2).every(byte => byte === 0));
    assert.equal(this.pending, null);
    this.pending = report[1];
    this.sendCount += 1;
    this.trace.push({ operation: 'query', report: Array.from(report) });
    await this.onSend?.(this, report, signal);
  }

  async receiveFeatureReport(seed, signal) {
    assert.equal(seed.length, this.identity.length);
    assert.equal(seed[0], this.identity[0]);
    assert.ok(seed.subarray(1).every(byte => byte === 0));
    assert.notEqual(this.pending, null);
    const command = this.pending;
    this.pending = null;
    this.receiveCount += 1;
    let result = Uint8Array.from(command === 1 ? this.identity : this.dpi);
    const override = await this.onReceive?.(this, command, result, signal);
    if (override !== undefined) result = override;
    this.trace.push({ operation: 'receive', seed: Array.from(seed),
      report: result instanceof Uint8Array ? Array.from(result) : null });
    return result;
  }
}
