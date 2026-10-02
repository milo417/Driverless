type Stage = { x: number; y: number; rgb: [number, number, number] };
const requireValue = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

// In-memory transport only. It never requests or opens a real HID device.
export class CorsairR01Device extends EventTarget {
  vendorId = 0x1b1c;
  productId = 0x1b5c;
  productName = 'Synthetic Corsair NIGHTSWORD R01';
  collections = [
    {
      usagePage: 0xffc2,
      usage: 4,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }]
    }
  ];
  opened = false;
  opens = 0;
  closes = 0;
  mask = 15;
  active = 1;
  lift = 5;
  snap = 0;
  interval = 1;
  firmware = 0x341;
  bootloader = 0x308;
  stages: Stage[] = [
    { x: 400, y: 400, rgb: [255, 255, 0] },
    { x: 800, y: 800, rgb: [0, 191, 255] },
    { x: 2400, y: 2600, rgb: [61, 78, 99] },
    { x: 5700, y: 5700, rgb: [0, 40, 240] },
    { x: 0, y: 0, rgb: [0, 0, 0] },
    { x: 0, y: 0, rgb: [0, 0, 0] }
  ];
  sent: Uint8Array[] = [];
  gets: Uint8Array[] = [];
  writes: Uint8Array[] = [];
  ignoreWrites = false;
  prefixed = false;
  private last?: Uint8Array;
  onSend?: (request: Uint8Array) => void | Promise<void>;
  onRead?: (request: Uint8Array) => Uint8Array | Promise<Uint8Array>;
  async open(): Promise<void> {
    this.opened = true;
    this.opens++;
  }
  async close(): Promise<void> {
    this.opened = false;
    this.closes++;
  }
  async sendFeatureReport(id: number, data: BufferSource): Promise<void> {
    const request = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
      : new Uint8Array(data).slice();
    requireValue(this.opened && id === 0 && request.length === 64, 'Invalid synthetic Corsair transport');
    requireValue(request[3] === 0, 'Only live settings are permitted');
    this.sent.push(request);
    this.last = request;
    if (request[0] === 7) {
      this.writes.push(request);
      requireValue(request[1] === 0x13, 'No polling or onboard writes are permitted');
      if (!this.ignoreWrites) {
        const sub = request[2],
          view = new DataView(request.buffer);
        if (sub === 5) this.mask = request[4];
        else if (sub === 2) this.active = request[4];
        else if (sub === 3) this.lift = request[4];
        else if (sub === 4) this.snap = request[4];
        else {
          const slot = sub & 15;
          requireValue(
            sub >= 0xd1 && sub <= 0xd5 && !!(this.mask & (1 << slot)),
            'Stage write must target an enabled numbered slot'
          );
          this.stages[slot] = {
            x: view.getUint16(5, true),
            y: view.getUint16(7, true),
            rgb: [request[9], request[10], request[11]]
          };
          requireValue(
            request[4] === Number(this.stages[slot].x !== this.stages[slot].y),
            'Invalid independent-axis flag'
          );
        }
      }
    } else requireValue(request[0] === 14, 'Unrecognized request');
    await this.onSend?.(request);
  }
  reply(request: Uint8Array): Uint8Array {
    const bytes = new Uint8Array(64),
      view = new DataView(bytes.buffer);
    bytes.set(request.subarray(0, 4));
    if (request[1] === 1) {
      bytes.set([1, 1, 0, 1], 4);
      view.setUint16(8, this.firmware, true);
      view.setUint16(10, this.bootloader, true);
      view.setUint16(12, this.vendorId, true);
      view.setUint16(14, this.productId, true);
      bytes[16] = this.interval;
    } else {
      requireValue(request[1] === 0x13, 'Unknown synthetic GET field');
      const sub = request[2];
      if (sub === 5) bytes[4] = this.mask;
      else if (sub === 3) bytes[4] = this.lift;
      else if (sub === 4) bytes[4] = this.snap;
      else {
        requireValue(sub === 2 || (sub >= 0xd0 && sub <= 0xd5), 'Unknown synthetic GET subcommand');
        const slot = sub === 2 ? this.active : sub & 15,
          stage = this.stages[slot];
        bytes[4] = sub === 2 ? slot : 0;
        view.setUint16(5, stage.x);
        view.setUint16(7, stage.y);
        if (sub !== 2) bytes.set(stage.rgb, 9);
      }
    }
    return bytes;
  }
  async receiveFeatureReport(id: number): Promise<DataView> {
    requireValue(
      this.opened && id === 0 && this.last?.[0] === 14,
      'A SET acknowledgement cannot confirm a write'
    );
    const request = this.last!;
    this.gets.push(request);
    const bytes = await (this.onRead ? this.onRead(request) : this.reply(request));
    const payload = this.prefixed ? Uint8Array.from([0, ...bytes]) : bytes;
    const backing = new Uint8Array(payload.length + 9);
    backing.fill(0xa5);
    backing.set(payload, 5);
    return new DataView(backing.buffer, 5, payload.length);
  }
  observed() {
    return structuredClone({
      mask: this.mask,
      active: this.active,
      stages: this.stages,
      lift: this.lift,
      snap: this.snap,
      interval: this.interval,
      firmware: this.firmware,
      bootloader: this.bootloader
    });
  }
}

export const corsairR01Api = (device: CorsairR01Device) =>
  Object.assign(new EventTarget(), {
    requestDevice: async () => [device],
    getDevices: async () => [device]
  });
