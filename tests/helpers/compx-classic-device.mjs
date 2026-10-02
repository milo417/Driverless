import assert from 'node:assert/strict';
const channel = () => ({
  usagePage: 0xffff,
  usage: 0,
  inputReports: [],
  outputReports: [],
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }],
  children: []
});
const makeFrame = (q, p, status = 0xa1) => {
  const r = new Uint8Array(64);
  r.set([status, 0, q[2], p.length, q[4], q[5]]);
  r.set(p, 6);
  return new DataView(r.buffer);
};
export function classicDeviceFixture(COMPX_CONFIG_CANDIDATES) {
  class Receiver extends EventTarget {
    vendorId = 0x373e;
    productId = 0x001d;
    productName = 'Synthetic LAMZU Maya X';
    opened = false;
    closes = 0;
    opens = 0;
    collections = [channel()];
    sends = [];
    reads = 0;
    profile = 1;
    otherProfiles = {
      1: Array.from({ length: 5 }, (_, i) => ({ id: i + 1, type: 1, data: [i + 1] })),
      2: Array.from({ length: 5 }, (_, i) => ({ id: i + 1, type: 1, data: [i + 1] })),
      3: Array.from({ length: 5 }, (_, i) => ({ id: i + 1, type: 1, data: [i + 1] }))
    };
    settings = {
      buttonAssignments: Array.from({ length: 5 }, (_, i) => ({ id: i + 1, type: 1, data: [i + 1] })),
      hyperMode: 0,
      trackingMode: 0,
      lodCode: 1,
      lodMode: 0,
      sensorModel: 2,
      debounce: 4,
      motionSync: false,
      angleSnapping: false,
      rippleControl: 0,
      dpiXy: 0,
      angleTuning: 0,
      sleepSeconds: 300,
      dpiColors: Array.from({ length: 6 }, (_, i) => ({ r: i * 31, g: i * 19, b: 255 - i * 37 }))
    };
    async open() {
      this.opens++;
      this.opened = true;
    }
    async close() {
      this.closes++;
      this.opened = false;
    }
    async sendFeatureReport(reportId, bytes) {
      assert.equal(reportId, 0);
      assert.equal(bytes.length, 64);
      assert.equal(this.opened, true);
      this.sends.push([...bytes]);
      if (this.onSend) return this.onSend(bytes);
    }
    async receiveFeatureReport(reportId) {
      assert.equal(reportId, 0);
      this.reads++;
      const q = this.sends.at(-1);
      if (this.onRead) return this.onRead(q);
      return this.response(q);
    }
    advancedResponse(q) {
      const v = this.settings;
      if (q[4] === 3 && q[5] === 128) {
        const rows = q[6] === this.profile ? v.buttonAssignments : this.otherProfiles[q[6]];
        assert.ok(rows);
        const row = rows.find(r => r.id === q[7]);
        return makeFrame(q, [
          q[6],
          row.id,
          0,
          row.type,
          row.data.length,
          ...row.data,
          ...Array(10 - row.data.length).fill(0)
        ]);
      }
      const wl = this.vendorId === 0x36a7;
      const replies = {
        '1:143': [v.sensorModel],
        '1:136': [this.profile, v.lodCode, ...(wl ? [v.lodMode] : [])],
        '0:136': [this.profile, v.debounce],
        '1:137': [this.profile, Number(v.motionSync)],
        '1:132': [this.profile, Number(v.angleSnapping)],
        '1:138': [this.profile, v.rippleControl],
        '1:141': [this.profile, v.dpiXy],
        '1:139': [this.profile, v.hyperMode],
        '1:147': [this.profile, v.trackingMode],
        '1:148': [this.profile, v.angleTuning & 255],
        '0:135': [this.profile, v.sleepSeconds >> 8, v.sleepSeconds & 255],
        '2:129': [this.profile, ...v.dpiColors.flatMap(color => [color.r, color.g, color.b])]
      };
      const payload = replies[`${q[4]}:${q[5]}`];
      return payload ? makeFrame(q, payload) : undefined;
    }
    response(q) {
      const advanced = this.advancedResponse(q);
      if (advanced) return advanced;
      const p = this.profile;
      const key = `${q[4]}:${q[5]}`;
      const responses = {
        '0:129': [0, 0, 0, 18, 0, 9],
        '0:131': [0, 100],
        '0:133': [p],
        '1:129': [p, 2, 1, 144, 1, 144, 7, 208, 6, 64],
        '1:130': [p, 2],
        '1:128': [p, 64]
      };
      assert.ok(responses[key], `Unexpected command ${key}`);
      return makeFrame(q, responses[key]);
    }
  }
  class ConfigDevice extends Receiver {
    productId = 0x001e;
    firmware = [0, 0, 0, 18, 0, 30];
    stages = [
      { x: 400, y: 500 },
      { x: 2000, y: 1600 },
      { x: 6400, y: 6450 }
    ];
    activeStage = 2;
    rateCode = 64;
    ignoreWrites = false;
    mouseIdentity;
    get writes() {
      return this.sends.filter(
        q =>
          (q[4] === 1 && [0, 1, 2, 4, 8, 9, 10, 11, 13, 19, 20].includes(q[5])) ||
          (q[4] === 0 && [7, 8].includes(q[5])) ||
          (q[4] === 2 && q[5] === 1) ||
          (q[4] === 3 && q[5] === 0)
      );
    }
    async sendFeatureReport(reportId, bytes) {
      await super.sendFeatureReport(reportId, bytes);
      const settingWrite =
        (bytes[4] === 1 && [0, 1, 2, 4, 8, 9, 10, 11, 13, 19, 20].includes(bytes[5])) ||
        (bytes[4] === 0 && [7, 8].includes(bytes[5])) ||
        (bytes[4] === 2 && bytes[5] === 1) ||
        (bytes[4] === 3 && bytes[5] === 0);
      if (!settingWrite) return;
      if (!this.ignoreWrites) {
        assert.equal(bytes[6], this.profile);
        if (bytes[4] === 3 && bytes[5] === 0) {
          assert.equal(bytes[8], 0);
          assert.equal(bytes[3], 5 + bytes[10]);
          this.settings.buttonAssignments[bytes[7] - 1] = {
            id: bytes[7],
            type: bytes[9],
            data: [...bytes.slice(11, 11 + bytes[10])]
          };
        } else if (bytes[4] === 2 && bytes[5] === 1) {
          assert.equal(bytes[3], 19);
          this.settings.dpiColors = Array.from({ length: 6 }, (_, i) => ({
            r: bytes[7 + i * 3],
            g: bytes[8 + i * 3],
            b: bytes[9 + i * 3]
          }));
        } else if (bytes[4] === 0 && bytes[5] === 7) this.settings.sleepSeconds = (bytes[7] << 8) | bytes[8];
        else if (bytes[4] === 0 && bytes[5] === 8) this.settings.debounce = bytes[7];
        else if (bytes[5] === 8) {
          this.settings.lodCode = bytes[7];
          if (this.vendorId === 0x36a7) this.settings.lodMode = bytes[8];
        } else if (bytes[5] === 9) this.settings.motionSync = bytes[7] === 1;
        else if (bytes[5] === 11) this.settings.hyperMode = bytes[7];
        else if (bytes[5] === 19) this.settings.trackingMode = bytes[7];
        else if (bytes[5] === 13) this.settings.dpiXy = bytes[7];
        else if (bytes[5] === 10) this.settings.rippleControl = bytes[7];
        else if (bytes[5] === 4) this.settings.angleSnapping = bytes[7] === 1;
        else if (bytes[5] === 20) this.settings.angleTuning = bytes[7] < 128 ? bytes[7] : bytes[7] - 256;
        else if (bytes[5] === 0) this.rateCode = bytes[7];
        else if (bytes[5] === 2) this.activeStage = bytes[7];
        else
          this.stages = Array.from({ length: bytes[7] }, (_, i) => ({
            x: (bytes[8 + 4 * i] << 8) | bytes[9 + 4 * i],
            y: (bytes[10 + 4 * i] << 8) | bytes[11 + 4 * i]
          }));
      }
      await this.afterWrite?.(bytes);
    }
    response(q) {
      const advanced = this.advancedResponse(q);
      if (advanced) return advanced;
      if (
        (q[4] === 1 && [0, 1, 2, 4, 8, 9, 10, 11, 13, 19, 20].includes(q[5])) ||
        (q[4] === 0 && [7, 8].includes(q[5])) ||
        (q[4] === 2 && q[5] === 1) ||
        (q[4] === 3 && q[5] === 0)
      )
        return makeFrame(q, []);
      const candidate = COMPX_CONFIG_CANDIDATES.find(
        c => c.vendorId === this.vendorId && c.productId === this.productId
      );
      const wired = COMPX_CONFIG_CANDIDATES.find(
        c => c.model === candidate?.model && c.connection === 'wired'
      );
      const mouse = this.mouseIdentity ?? [wired?.vendorId ?? 0, wired?.productId ?? 0];
      const responses = {
        '0:139': [2, 1, mouse[0] >> 8, mouse[0] & 255, mouse[1] >> 8, mouse[1] & 255],
        '0:129': this.firmware,
        '0:131': [0, 99],
        '0:133': [this.profile],
        '1:129': [
          this.profile,
          this.stages.length,
          ...this.stages.flatMap(stage => [stage.x >> 8, stage.x & 255, stage.y >> 8, stage.y & 255])
        ],
        '1:130': [this.profile, this.activeStage],
        '1:128': [this.profile, this.rateCode]
      };
      assert.ok(responses[`${q[4]}:${q[5]}`], 'Only documented GET or two setters are used');
      return makeFrame(q, responses[`${q[4]}:${q[5]}`]);
    }
  }

  return class ClassicMacroDevice extends ConfigDevice {
    macros = new Map([[1, [2, 4, 32, 50, 3, 4]]]);
    macroFault;
    macroGetHook;
    get writes() {
      return this.sends.filter(q => (q[4] === 4 && q[5] < 128) || super.writes.includes(q));
    }
    async sendFeatureReport(id, bytes) {
      await super.sendFeatureReport(id, bytes);
      if (bytes[4] !== 4 || bytes[5] >= 128 || this.ignoreWrites) return;
      const slot = bytes[6] * 256 + bytes[7],
        u32 = bytes.slice(8, 12).reduce((a, b) => a * 256 + b, 0);
      if (bytes[5] === 1) this.macros.set(slot, Array(u32).fill(0));
      else if (bytes[5] === 2) this.macros.delete(slot);
      else if (bytes[5] === 3) {
        const data = this.macros.get(slot);
        assert.ok(data);
        for (let i = 0; i < bytes[12]; i++) data[u32 + i] = bytes[13 + i];
      }
    }
    response(q) {
      if (q[4] !== 4) return super.response(q);
      if (this.macroFault) return this.macroFault(q);
      const slot = q[6] * 256 + q[7],
        data = this.macros.get(slot) || [],
        offset = q.slice(8, 12).reduce((a, b) => a * 256 + b, 0);
      let payload = [];
      if (q[5] === 129)
        payload = [
          q[6],
          q[7],
          ...[
            (data.length >>> 24) & 255,
            (data.length >>> 16) & 255,
            (data.length >>> 8) & 255,
            data.length & 255
          ]
        ];
      else if (q[5] === 131) {
        assert.ok(offset + q[12] <= data.length);
        payload = [...q.slice(6, 13), ...data.slice(offset, offset + q[12])];
      }
      const reply = makeFrame(q, payload);
      this.macroGetHook?.(q, reply);
      return reply;
    }
  };
}
export { makeFrame };
