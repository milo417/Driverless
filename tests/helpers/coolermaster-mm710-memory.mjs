// Synthetic state model; it deliberately does not import the production codec.
const COMMANDS = { 0x40: 'performance', 0x9b: 'order', 0xf0: 'polling', 0x10: 'buttons' };

function frame(command, seed) {
  const bytes = new Uint8Array(64);
  bytes.set([0x52, command]);
  for (let i = 2; i < 64; i++) bytes[i] = (command + i * 17 + seed * 11) & 255;
  return bytes;
}

export const MM710_SYNTHETIC_STAGES = [
  { index: 0, enabled: true, x: 400, y: 500 },
  { index: 1, enabled: false, x: 800, y: 900 },
  { index: 2, enabled: true, x: 1200, y: 1300 },
  { index: 3, enabled: false, x: 1600, y: 1800 },
  { index: 4, enabled: true, x: 32000, y: 16000 },
  { index: 5, enabled: false, x: 6400, y: 6000 },
  { index: 6, enabled: true, x: 16000, y: 32000 },
];

export class CoolerMasterMm710MemoryDevice {
  profile = 0;
  profileFrame = frame(0, 9);
  banks = Array.from({ length: 5 }, (_, seed) => {
    const performance = frame(0x40, seed);
    const order = frame(0x9b, seed);
    const polling = frame(0xf0, seed);
    const buttons = frame(0x10, seed);
    const indices = [0, 2, 4, 6, 1, 3, 5];
    const x = [3, 7, 11, 15, 159, 63, 159];
    const y = [4, 8, 12, 17, 159, 59, 159];
    const scale = [0, 0, 0, 0, 1, 0, 16];
    performance[4] = 1;
    performance[5] = 4;
    indices.forEach((id, packed) => {
      performance[6 + packed] = y[id];
      performance[13 + packed] = x[id];
      performance[20 + packed] = scale[id];
    });
    performance.set([0xf0 + seed, 0x82, 0, 0], 27);
    order.set(indices, 4);
    polling[4] = [1, 2, 4, 8, 1][seed];
    buttons[12] = 0xb0 + seed;
    buttons[16] = 3 + seed;
    return { performance, order, polling, buttons };
  });
  sends = [];
  replies = [];
  ignoreWrites = false;
  ignoredBlocks = new Set();
  ignoreAbort = false;
  before = null;
  onWrite = null;
  transformReply = null;
  closed = false;
  closeCalls = 0;
  pending = 0;
  maxPending = 0;

  frames() {
    const profile = this.profileFrame.slice();
    profile[4] = this.profile;
    return { profile, ...Object.fromEntries(Object.entries(this.banks[this.profile]).map(([key, value]) => [key, value.slice()])) };
  }

  writes() {
    return this.sends.filter(bytes => bytes[0] === 0x51);
  }

  close() {
    this.closed = true;
    this.closeCalls++;
  }

  async exchange(input, signal) {
    const request = input.slice();
    if (request.length !== 64) throw new Error('Synthetic payload must have 64 bytes');
    this.sends.push(request);
    this.pending++;
    this.maxPending = Math.max(this.pending, this.maxPending);
    try {
      await this.before?.(request, this, signal);
      if (!this.ignoreAbort && (signal.aborted || this.closed)) throw new Error('Synthetic connection closed');
      let reply;
      const command = request[1];
      const block = COMMANDS[command];
      if (request[0] === 0x41 && command === 0x80) {
        reply = Uint8Array.of(0x41, 0x80);
      } else if (request[0] === 0x52 && (command === 0 || block)) {
        reply = this.frames()[command === 0 ? 'profile' : block];
      } else if (request[0] === 0x51 && (command === 0 || block)) {
        if (!this.ignoreWrites && !this.ignoredBlocks.has(command)) {
          const state = request.slice();
          state[0] = 0x52;
          if (command === 0) {
            if (request[4] > 4) throw new Error('Synthetic profile out of range');
            this.profile = request[4];
            this.profileFrame = state;
          } else {
            this.banks[this.profile][block] = state;
          }
        }
        this.onWrite?.(request, this);
        reply = Uint8Array.of(0x51, command);
      } else {
        throw new Error('Unknown synthetic command');
      }
      reply = this.transformReply?.(request, reply, this) ?? reply;
      this.replies.push(new Uint8Array(reply.buffer, reply.byteOffset, reply.byteLength).slice());
      return reply;
    } finally {
      this.pending--;
    }
  }
}
