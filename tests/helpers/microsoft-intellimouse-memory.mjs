// Independent native-report simulator. No Microsoft binary or HID execution.
const readOpcodes = [0x97, 0x87, 0x99, 0xb3, 0xb1, 0x84, 0xb6];
const writeToRead = new Map([[0x96, 0x97], [0x86, 0x87], [0x98, 0x99], [0xb2, 0xb3], [0xb0, 0xb1]]);

export function microsoftEndpoint(model = "pro-intellimouse") {
  const classic = model === "classic-intellimouse";
  return { model, source: "mkc-14.41.137.0-x64", vendorId: 0x045e,
    productId: classic ? 0x0823 : 0x082a, modelId: classic ? 5043 : 5046,
    connection: "usb-wired", key: "microsoft-synthetic-001", generation: 1,
    firmwareTag: "synthetic-unverified", configurationKey: "synthetic-config-A" };
}

function put16(bytes, offset, value) { bytes[offset] = value & 255; bytes[offset + 1] = value >>> 8; }

export class MicrosoftMemoryTransport {
  mode = "synthetic";
  endpoint;
  raw = new Map();
  sent = [];
  writes = [];
  inputReads = 0;
  hook = null;
  pending = null;

  constructor(endpoint = microsoftEndpoint()) {
    this.endpoint = { ...endpoint };
    for (const opcode of this.classic ? readOpcodes.slice(0, 2) : readOpcodes) {
      const bytes = Uint8Array.from({ length: this.inputBytes }, (_, index) => (index * 11 + opcode) & 255);
      bytes.set([0x27, opcode, 0, 0x55]);
      if (this.classic) bytes[4] = 0;
      this.raw.set(opcode, bytes);
    }
    put16(this.raw.get(0x97), this.offset, 1600);
    const stages = this.raw.get(0x87);
    stages[this.offset] = 0xa5;
    [400, 800, 1600, 2400, 3200].forEach((value, index) => put16(stages, this.offset + 1 + index * 2, value));
    if (!this.classic) {
      put16(this.raw.get(0x99), 4, 900);
      this.raw.get(0xb3).set([17, 34, 51], 4);
      this.raw.get(0xb1).set([1, 0xe7], 4);
      this.raw.get(0x84)[4] = 250;
      this.raw.get(0xb6)[4] = 7;
    }
  }
  get classic() { return this.endpoint.model === "classic-intellimouse"; }
  get inputBytes() { return this.classic ? 32 : 41; }
  get outputBytes() { return this.classic ? 32 : 73; }
  get offset() { return this.classic ? 5 : 4; }
  identity() { return { ...this.endpoint }; }

  async sendFeatureReport(reportId, data, signal) {
    signal.throwIfAborted();
    if (this.pending) throw new Error("Synthetic Microsoft response was not consumed");
    if (reportId !== 0x24 || data.length !== this.outputBytes - 1) throw new Error("Invalid synthetic Microsoft feature frame");
    const packet = Uint8Array.of(reportId, ...data);
    this.sent.push(packet);
    const fault = this.hook?.("send", packet, this) ?? {};
    if (fault.failBefore) throw new Error(fault.failBefore);
    if (fault.wait) await fault.wait;
    signal.throwIfAborted();
    const opcode = packet[1];
    if (readOpcodes.includes(opcode)) {
      if (!this.raw.has(opcode) || packet[2] !== (this.classic ? 1 : 0) || (this.classic && packet[3] !== 0)) {
        throw new Error("Invalid synthetic Microsoft read scope");
      }
    } else if (writeToRead.has(opcode)) {
      const target = this.raw.get(writeToRead.get(opcode));
      if (!target) throw new Error("Microsoft write crossed model scope");
      this.writes.push(packet);
      let count;
      if (opcode === 0x86) count = 11;
      else if (opcode === 0xb2) count = 3;
      else count = 2;
      if (packet[2] !== count + Number(this.classic)) throw new Error("Invalid Microsoft argument length");
      if (this.classic && packet[3] !== 0) throw new Error("Invalid Classic selector");
      if (!fault.ignoreWrite) target.set(packet.slice(this.classic ? 4 : 3, (this.classic ? 4 : 3) + count), this.offset);
    } else throw new Error("Unsupported synthetic Microsoft operation");
    this.pending = { packet, status: fault.status ?? 0 };
    fault.afterEffect?.(this);
    if (fault.failAfter) {
      this.pending = null;
      throw new Error(fault.failAfter);
    }
  }

  async getInputReport(reportId, dataBytes, signal) {
    signal.throwIfAborted();
    if (reportId !== 0x27 || dataBytes !== this.inputBytes - 1 || !this.pending) throw new Error("Invalid synthetic Microsoft input request");
    const pending = this.pending;
    this.pending = null;
    this.inputReads++;
    const fault = this.hook?.("input", pending.packet, this) ?? {};
    if (fault.failBefore) throw new Error(fault.failBefore);
    if (fault.wait) await fault.wait;
    if (fault.drop) await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    signal.throwIfAborted();
    let native = this.raw.has(pending.packet[1]) ? this.raw.get(pending.packet[1]).slice() : new Uint8Array(this.inputBytes);
    native.set([0x27, pending.packet[1], pending.status], 0);
    if (fault.transform) native = fault.transform(native);
    return { reportId: fault.reportId ?? native[0], data: native.slice(1) };
  }
}
