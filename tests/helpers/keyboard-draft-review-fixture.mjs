// Synthetic VIA device for the keyboard component regression and local browser inspection.
export const keyboardDefinition = {
  name: 'Synthetic review keypad',
  vendorId: 0x1209,
  productId: 0xabcd,
  matrix: { rows: 2, cols: 2 },
  layouts: {
    keymap: [
      ['0,0', '0,1'],
      ['1,0', '1,1']
    ]
  }
};

export class ReviewKeyboard extends EventTarget {
  vendorId = keyboardDefinition.vendorId;
  productId = keyboardDefinition.productId;
  productName = keyboardDefinition.name;
  opened = false;
  keymap = [
    [
      [4, 5],
      [40, 41]
    ],
    [
      [1, 1],
      [0, 0]
    ]
  ];
  sent = [];
  holdNext = false;
  reply = null;
  closeFailure = false;
  rejectWrite = false;
  collections = [
    {
      usagePage: 0xff60,
      usage: 0x61,
      children: [],
      featureReports: [],
      inputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] }],
      outputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] }]
    }
  ];

  async open() {
    this.opened = true;
  }
  async close() {
    if (this.closeFailure) throw new Error('Synthetic close failure');
    this.opened = false;
  }
  async sendReport(reportId, bytes) {
    if (!this.opened || reportId !== 0 || bytes.length !== 32) throw new Error('Invalid synthetic report');
    this.sent.push([...bytes]);
    const reply = new Uint8Array(bytes);
    switch (bytes[0]) {
      case 1:
        reply[1] = 0;
        reply[2] = 13;
        break;
      case 0x11:
        reply[1] = this.keymap.length;
        break;
      case 4: {
        const code = this.keymap[bytes[1]][bytes[2]][bytes[3]];
        reply[4] = code >> 8;
        reply[5] = code & 0xff;
        break;
      }
      case 5:
        if (!this.rejectWrite) this.keymap[bytes[1]][bytes[2]][bytes[3]] = (bytes[4] << 8) | bytes[5];
        break;
      default:
        throw new Error(`Unexpected VIA command ${bytes[0]}`);
    }
    const emit = () =>
      this.dispatchEvent(
        Object.assign(new Event('inputreport'), {
          reportId,
          data: new DataView(reply.buffer)
        })
      );
    if (this.holdNext) {
      this.holdNext = false;
      this.reply = emit;
    } else emit();
  }
}
