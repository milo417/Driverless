import assert from 'node:assert/strict';

const checksum = bytes => 255 - (bytes.slice(0, 7).reduce((a, b) => a + b, 0) & 255);
const u16 = (bytes, offset, value) => { bytes[offset] = value & 255; bytes[offset + 1] = value >> 8; };

export class SyntheticPan1080 {
  source = 'synthetic';
  connection = 'usb';
  epoch = 'synthetic-connection-1';
  descriptor = { vendorId: 0x3151, productId: 0x4026, usagePage: 0xffff, usage: 2 };
  commands = [];
  writes = [];
  readCount = 0;
  active = 0;
  maxActive = 0;
  beforeRead;
  transformReply;
  beforeWrite;
  afterWrite;
  settleHook;
  ackOnly = false;

  constructor(deviceId = 1893) {
    this.identity = new Uint8Array(64);
    this.identity[0] = 0x8f;
    new DataView(this.identity.buffer).setUint32(1, deviceId, true);
    this.identity[5] = 0x34;
    this.identity[6] = 0x12;
    this.version = new Uint8Array(64);
    this.version.set([0x80, 0x34, 0x12]);
    this.options = Uint8Array.from({ length: 64 }, (_, i) => (i * 13 + 11) & 255);
    this.options[0] = 0xd3;
    this.options[8] = 2;
    this.options[9] = 1;
    this.options[10] = 4;
    this.options[50] = 100;
    this.options[51] = 100;
    this.options[52] = 1;
    this.options[53] = 0;
    u16(this.options, 40, 120);
    u16(this.options, 42, 1680);
    u16(this.options, 44, 120);
    u16(this.options, 46, 1680);
    this.dpis = Array.from({ length: 8 }, (_, profile) => {
      const raw = Uint8Array.from({ length: 64 }, (_, i) => (i * 17 + profile * 3) & 255);
      raw.set([0xd4, profile, 1, 6]);
      for (let i = 0; i < 6; i++) {
        u16(raw, 8 + i * 2, 800 + i * 400 + profile * 50);
        u16(raw, 24 + i * 2, 850 + i * 400 + profile * 50);
      }
      raw[7] = checksum(raw);
      return raw;
    });
    this.keys = Array.from({ length: 8 }, (_, profile) => {
      const raw = Uint8Array.from({ length: 64 }, (_, i) => (i * 7 + profile * 5) & 255);
      raw.set([1, 0, 240, 0, 1, 0, 241, 0, 1, 0, 242, 0, 1, 0, 244, 0, 1, 0, 243, 0]);
      return raw;
    });
  }

  async read(request, signal) {
    this.active++;
    this.maxActive = Math.max(this.active, this.maxActive);
    try {
      signal?.throwIfAborted();
      assert.equal(request.length, 64);
      assert.equal(request[7], checksum(request));
      this.commands.push({ kind: 'read', request: request.slice() });
      this.readCount++;
      await this.beforeRead?.(request, this, signal);
      signal?.throwIfAborted();
      let reply;
      switch (request[0]) {
        case 0x8f: reply = this.identity; break;
        case 0x80: reply = this.version; break;
        case 0xd3: reply = this.options; break;
        case 0xd4: reply = this.dpis[request[1]]; break;
        case 0xd0: reply = this.keys[request[1]]; break;
        default: throw new Error('Unexpected synthetic read opcode');
      }
      reply = reply.slice();
      return this.transformReply ? await this.transformReply(reply, request, this) : reply;
    } finally { this.active--; }
  }

  async write(request, signal) {
    this.active++;
    this.maxActive = Math.max(this.active, this.maxActive);
    try {
      signal?.throwIfAborted();
      assert.equal(request.length, 64);
      assert.equal(request[7], checksum(request));
      this.writes.push(request.slice());
      this.commands.push({ kind: 'write', request: request.slice() });
      await this.beforeWrite?.(request, this, signal);
      signal?.throwIfAborted();
      if (this.ackOnly) return { ack: true, requested: request.slice() };
      switch (request[0]) {
        case 0x04:
          assert.equal(request[1], this.options[8]);
          assert.ok([1, 2, 4, 8].includes(request[2]));
          this.options[9] = request[2];
          break;
        case 0x54: {
          const responseChecksum = this.dpis[request[1]][7];
          this.dpis[request[1]] = request.slice();
          this.dpis[request[1]][0] = 0xd4;
          this.dpis[request[1]][7] = responseChecksum;
          break;
        }
        case 0x50:
          this.keys[request[1]].set(request.slice(8, 12), request[2] * 4);
          break;
        default: throw new Error('Unexpected synthetic write opcode');
      }
      await this.afterWrite?.(request, this, signal);
      signal?.throwIfAborted();
    } finally { this.active--; }
  }

  async settle(signal) {
    signal?.throwIfAborted();
    await this.settleHook?.(this, signal);
    signal?.throwIfAborted();
  }
}
