import assert from 'node:assert/strict';

export function checksumBlock(values) {
  const bytes = Uint8Array.from(values);
  let total = 0;
  for (let i = 0; i < bytes.length - 1; i++) total += bytes[i];
  bytes[bytes.length - 1] = (85 - total) & 255;
  return bytes;
}

// Independent native Windows HID framing: the 17-byte sum includes report ID8.
export function checksumReport(values) {
  const bytes = Uint8Array.from(values);
  assert.equal(bytes.length, 16);
  let total = 8;
  for (let i = 0; i < 15; i++) total += bytes[i];
  bytes[15] = (85 - total) & 255;
  return bytes;
}

export function seedImage() {
  const image = Uint8Array.from({ length: 0x1b00 }, (_, i) => (i * 17 + 43) & 255);
  for (const [address, value] of [[0, 1], [2, 4], [4, 1], [10, 1], [0x4c, 1], [0x4e, 60],
    [0x50, 6], [0x52, 1], [0xa9, 8], [0xab, 0], [0xad, 3], [0xaf, 0], [0xb1, 0],
    [0xb5, 0], [0xb7, 6], [0xb9, 0]]) image.set(checksumBlock([value, 0]), address);
  for (let i = 0; i < 8; i++) {
    const code = [7, 15, 31, 63, 127, 255, 15, 31][i];
    image.set(checksumBlock([code, code, 0, 0]), 12 + i * 4);
    image.set(checksumBlock([32 + i, 64, 128, 0]), 44 + i * 4);
  }
  for (let i = 0; i < 16; i++) {
    image.set(checksumBlock([1, 0, 1, 0]), 0x60 + i * 4);
    image.set(checksumBlock([2, 0x80, 4, 0, 0x40, 4, 0, 0]), 0x100 + i * 32);
    const base = 0x300 + i * 384;
    const name = Buffer.from(`Slot ${i}`);
    image[base] = name.length;
    image.set(name, base + 1);
    image.set(checksumBlock([2, 0x80, 4, 0, 0, 20, 0x40, 4, 0, 0, 20, 0]), base + 31);
  }
  return image;
}

export class MemoryPort {
  constructor(options = {}) {
    this.descriptor = { vendorId: 0x3554, productId: 0xf523, connectionKey: 'synthetic-terra-1', ...options.descriptor };
    this.cid = options.cid ?? 14;
    this.mid = options.mid ?? 2;
    this.connectionType = options.connectionType ?? 5;
    this.profile = 0;
    this.version = [0x02, 0x18];
    this.radioAddress = [11, 22, 33];
    this.online = true;
    this.image = seedImage();
    this.calls = [];
    this.quiesces = 0;
    this.pending = 0;
    this.maxPending = 0;
    this.persistWrites = true;
    this.before = null;
    this.after = null;
    this.onQuiesce = null;
  }

  async quiesce(signal) {
    this.quiesces++;
    if (this.onQuiesce) await this.onQuiesce(signal);
    assert.equal(signal.aborted, false);
    assert.equal(this.pending, 0, 'old exchange must settle before a new operation');
  }

  async exchange(reportId, request, signal) {
    assert.equal(signal.aborted, false);
    assert.equal(reportId, 8);
    assert.equal(request.length, 16);
    assert.equal((8 + request.reduce((a, b) => a + b, 0)) & 255, 85);
    assert.ok([1, 3, 4, 7, 8, 14, 18].includes(request[0]));
    const call = { index: this.calls.length, command: request[0], address: (request[2] << 8) | request[3],
      length: request[4], request: request.slice() };
    this.calls.push(call);
    this.pending++;
    this.maxPending = Math.max(this.maxPending, this.pending);
    try {
      if (this.before) await this.before(call, this, signal);
      assert.equal(signal.aborted, false);
      const data = new Uint8Array(16);
      data[0] = request[0];
      switch (request[0]) {
        case 1: data.set([this.cid, this.mid, this.connectionType], 9); break;
        case 3: data[5] = this.online ? 1 : 0; data.set(this.radioAddress, 6); break;
        case 4: data.set([75, 0, 0x0f, 0xa0], 5); break;
        case 14: data[5] = this.profile; break;
        case 18: data.set(this.version, 5); break;
        case 7:
        case 8: {
          assert.ok(call.length >= 1 && call.length <= 10);
          assert.ok(call.address + call.length <= this.image.length);
          data.set(request.subarray(2, 5), 2);
          if (call.command === 7) {
            const payload = request.slice(5, 5 + call.length);
            if (this.persistWrites) this.image.set(payload, call.address);
            data.set(payload, 5);
          } else data.set(this.image.subarray(call.address, call.address + call.length), 5);
          break;
        }
      }
      let response = { reportId: 8, data: checksumReport(data) };
      if (this.after) response = await this.after(call, response, this, signal) ?? response;
      return response;
    } finally {
      this.pending--;
    }
  }

  get writes() { return this.calls.filter(call => call.command === 7); }
  get reads() { return this.calls.filter(call => call.command === 8); }
}

export function waitForAbort(signal) {
  return new Promise((_, reject) => {
    if (signal.aborted) return reject(new Error('synthetic abort'));
    signal.addEventListener('abort', () => reject(new Error('synthetic abort')), { once: true });
  });
}
