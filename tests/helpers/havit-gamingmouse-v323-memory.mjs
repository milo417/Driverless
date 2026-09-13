import { randomUUID } from 'node:crypto';

const commands = { identity: 143, parameters: 159, profile: 130, 'report-rate': 136, dpi: 144, keys: 129 };
const key = (kind, profile) => `${kind}:${profile ?? ''}`;
const pattern = seed => Uint8Array.from({ length: 64 }, (_, index) => (seed + index * 17) & 255);

export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// All state is invented test data. No vendor code or HID access.
export class HavitV323MemoryFixture {
  constructor(options = {}) {
    this.descriptor = {
      kind: 'havit-v323-synthetic', family: 'havit-gamingmouse-v323-commonmsch585',
      sourceSha256: '484cfe08a95c17f36e62bdbeb995673cdac441363fae707939944796b0aa6f3e',
      endpointId: randomUUID(), connectionEpoch: randomUUID(), connection: 'usb',
      vendorId: 12625, productId: 20538, expectedInternalId: 4090, reportId: 0,
      reportCount: 64, responseFormat: 'payload-only', ...options.identity,
    };
    this.hooks = {};
    this.images = new Map();
    this.sent = [];
    this.received = [];
    this.events = [];
    this.active = 0;
    this.maxActive = 0;
    this.pending = undefined;
    const identity = pattern(31);
    identity[0] = 143;
    const view = new DataView(identity.buffer);
    view.setUint32(1, options.internalId ?? 4090, true);
    view.setUint16(5, options.firmware ?? 0x2345, true);
    this.images.set(key('identity'), identity);
    const parameters = pattern(55);
    parameters[0] = 159;
    parameters[8] = 1;
    parameters[9] = 5;
    parameters[10] = 9;
    parameters[11] = 0x34;
    parameters[12] = 0x12;
    parameters[13] = 0x78;
    parameters[14] = 0x56;
    parameters[15] = 129;
    parameters[16] = 3;
    parameters[17] = 1;
    parameters[18] = 2;
    parameters[19] = 0;
    parameters.set([1, 129, 130, 132, 2, 4, 8, 238], 20);
    parameters[28] = 3;
    parameters[40] = 199;
    this.images.set(key('parameters'), parameters);
    const profile = pattern(77);
    profile[0] = 130;
    profile[1] = 1;
    this.images.set(key('profile'), profile);
    const rate = pattern(89);
    rate[0] = 136;
    rate[1] = 129;
    this.images.set(key('report-rate'), rate);
    for (let p = 0; p < 8; p++) {
      const dpi = pattern(100 + p);
      dpi[0] = 144;
      dpi[1] = p;
      dpi[2] = p;
      dpi[3] = 6;
      const words = new DataView(dpi.buffer);
      for (let index = 0; index < 8; index++) {
        words.setUint16(8 + index * 2, 50 + p * 1000 + index, true);
        words.setUint16(24 + index * 2, 100 + p * 1000 + index, true);
        dpi[40 + index * 3] = p;
        dpi[41 + index * 3] = index;
        dpi[42 + index * 3] = 255 - index;
      }
      this.images.set(key('dpi', p), dpi);
      const keys = pattern(150 + p);
      keys.set([1, 0, 240, 0, 1, 0, 241, 0], 0);
      this.images.set(key('keys', p), keys);
    }
  }

  describe() { return { ...this.descriptor }; }
  image(kind, profile) { return this.images.get(key(kind, profile)); }
  start(method, ticket) {
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    this.events.push({ method, sequence: ticket.sequence });
  }
  finish() { this.active--; }

  async sendRead(ticket, payload, signal) {
    this.start('send', ticket);
    try {
      if (signal.aborted) throw new Error('aborted');
      if (this.pending) throw new Error('overlapping transaction');
      const profiled = ticket.kind === 'dpi' || ticket.kind === 'keys';
      const expected = new Uint8Array(64);
      expected[0] = commands[ticket.kind];
      expected[1] = profiled ? ticket.profile : 0;
      expected[2] = ticket.kind === 'keys' ? 1 : 0;
      expected[7] = (255 - expected[0] - expected[1] - expected[2]) & 255;
      if (!expected[0] || payload.length !== 64 || !expected.every((value, index) => payload[index] === value))
        throw new Error('invalid read packet');
      if (ticket.reportId !== this.descriptor.reportId) throw new Error('invalid report');
      this.sent.push({ ticket, payload: payload.slice() });
      await this.hooks.beforeSend?.({ fixture: this, ticket, payload, signal });
      this.pending = { ticket, payload: payload.slice() };
    } finally { this.finish(); }
  }

  async receiveRead(ticket, signal) {
    this.start('receive', ticket);
    try {
      if (signal.aborted) throw new Error('aborted');
      if (this.pending?.ticket.requestToken !== ticket.requestToken) throw new Error('missing read request');
      this.received.push(ticket);
      await this.hooks.beforeReceive?.({ fixture: this, ticket, signal });
      const raw = this.image(ticket.kind, ticket.profile).slice();
      const data = this.descriptor.responseFormat === 'prefixed-report'
        ? Uint8Array.from([this.descriptor.reportId, ...raw]) : raw;
      let reply = { ticket, origin: 'independent-synthetic-get', data };
      this.pending = undefined;
      reply = await this.hooks.afterReceive?.({ fixture: this, ticket, reply, signal }) ?? reply;
      return reply;
    } finally { this.finish(); }
  }
}
