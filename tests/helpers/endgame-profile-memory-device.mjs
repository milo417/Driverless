const lengths = { 0: 50, 1: 25, 2: 36, 3: 12, 4: 5, 6: 10 };
export const endgameProfileChannel = () => ({
  usagePage: 0xffa1,
  usage: 0xa5,
  children: [],
  inputReports: [],
  outputReports: [],
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }]
});

export function endgameProfilePages(profile = 2, count = 3) {
  const pages = Object.fromEntries(
    Object.entries(lengths).map(([page, length]) => {
      const bytes = new Uint8Array(length);
      bytes.set([Number(page), profile, profile, count]);
      return [page, bytes];
    })
  );
  const base = pages[0],
    word = new DataView(base.buffer);
  [401, 801, 1600, 3201].forEach((value, index) => word.setUint16(4 + index * 2, value, true));
  word.setUint32(12, 0x40003000, true);
  base[16] = 1;
  base[17] = 0;
  base.set([0, 1, 7], 18);
  base[21] = 17;
  base[22] = 19;
  base[23] = 1;
  base.set([23, 27, 33], 24);
  base.set([11, 22, 33, 44, 55, 66, 77, 88, 99, 110, 121, 132], 27);
  base.set([0, 1, 2, 3, 4, 5, 6, 17, 18, 19, 20], 39);
  const y = new DataView(pages[3].buffer);
  [400, 901, 1600, 3200].forEach((value, index) => y.setUint16(4 + index * 2, value, true));
  const name = new DataView(pages[2].buffer);
  [...'Milo課表'].forEach((char, index) => name.setUint16(4 + index * 2, char.charCodeAt(0), true));
  pages[4][4] = 1;
  pages[6].set([2, 10, 20, 30, 40, 60], 4);
  return pages;
}

// Explicit native page fields; no runtime codec is used by this memory device.
export class EndgameProfileMemoryDevice extends EventTarget {
  vendorId = 0x3367;
  productId = 0x1905;
  productName = 'Synthetic Endgame OP1 RGB';
  collections = [endgameProfileChannel()];
  opened = false;
  closes = 0;
  opens = 0;
  activeProfile = 2;
  profileCount = 3;
  prefix = false;
  replyOffset = 0;
  profiles = Array.from({ length: 3 }, (_, index) => endgameProfilePages(index));
  sends = [];
  replies = [];
  receives = 0;
  writes = 0;
  volatileTick = 0;
  async open() {
    this.opens++;
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  response(status, data = []) {
    const bytes = new Uint8Array(64);
    bytes[1] = status;
    bytes.set(data, 3);
    return bytes;
  }
  async sendFeatureReport(id, data) {
    if (!this.opened || id !== 0 || data.length !== 64) throw new Error('Memory report framing failure.');
    const packet = Uint8Array.from(data);
    this.sends.push(packet);
    if (this.onSend && (await this.onSend(packet)) === false) return;
    const command = packet[1],
      page = packet[3],
      profile = packet[4];
    if (command === 19) {
      const text = new TextDecoder().decode(packet.slice(3, 35));
      if (text !== 'GEGJGYIKDCGBE9DWDKB27EAA7K9Z5J1P') throw new Error('Unexpected initialization command.');
      this.replies.push(this.response(20));
    } else if (command === 17) this.replies.push(this.response(20), this.response(21, [1, 6, 40, 2, 1]));
    else if (command === 51) {
      if (!Object.hasOwn(lengths, page) || profile >= this.profileCount)
        throw new Error('Unreviewed memory page request.');
      const bytes = this.profiles[profile][page].slice();
      bytes[2] = this.activeProfile;
      bytes[3] = this.profileCount;
      const response = this.response(21, bytes);
      if (page === 4) response.set([++this.volatileTick % 101, 21, 22, 23], 8);
      this.replies.push(response);
    } else if (command === 52) {
      this.writes++;
      if (!Object.hasOwn(lengths, page) || profile >= this.profileCount)
        throw new Error('Unreviewed memory page write.');
      if (!this.ignoreWrites) this.profiles[profile][page] = packet.slice(3, 3 + lengths[page]);
      this.replies.push(this.response(20));
      await this.afterWrite?.(packet);
    } else throw new Error(`Unreviewed memory command ${command}`);
  }
  async receiveFeatureReport(id) {
    this.receives++;
    if (!this.opened || id !== 0) throw new Error('Memory read framing failure.');
    if (this.onReceive) {
      const reply = await this.onReceive();
      if (reply) return reply;
    }
    const bytes = this.replies.shift() ?? this.response(0);
    const buffer = new Uint8Array(this.replyOffset + 64 + Number(this.prefix));
    buffer.set(bytes, this.replyOffset + Number(this.prefix));
    return new DataView(buffer.buffer, this.replyOffset, 64 + Number(this.prefix));
  }
  get activePages() {
    return this.profiles[this.activeProfile];
  }
  get writePackets() {
    return this.sends.filter(packet => packet[1] === 52);
  }
}
