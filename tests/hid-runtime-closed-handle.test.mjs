import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createMouseSession}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const report=(reportId=0x11,count=19)=>({reportId,items:[{reportSize:8,reportCount:count}]});
const channel=()=>({usagePage:0xff00,usage:2,inputReports:[report()],outputReports:[report()],featureReports:[],children:[]});
// Independent synthetic HID++ packet fixture transcribed from existing reviewed
// fields. No production codec, hardware capture or vendor execution is used.
const GOLDEN={dpiList:[0,0,50,0xe0,50,0x1f,0x40,0,0,0,0,0,0,0,0,0]};
class MouseMock extends EventTarget {
  vendorId = 0x046d; productId = 0xc092; productName = 'Synthetic G203 test fixture';
  collections = [channel()]; opened = false; closes = 0; sends = []; currentDpi = 800; interval = 1;
  dpiIndex = 10; rateIndex = 13; dpiVersion = 1; rateVersion = 0; protocolVersion = 4;
  sensorCount = 1; dpiList = GOLDEN.dpiList; rateMask = 0x8b;
  async open() { this.opened = true; }
  async close() { this.closes++; this.opened = false; }
  reply(packet, parameters, extras = {}) {
    const data = new Uint8Array(19); data.set(packet.slice(0, 3)); data.set(parameters, 3);
    const event = new Event('inputreport');
    Object.assign(event, {device:this, reportId:0x11, data:new DataView(data.buffer), ...extras});
    this.dispatchEvent(event);
  }
  async sendReport(id, data) {
    assert.equal(id, 0x11); assert.equal(data.length, 19); assert.equal(this.opened, true);
    const p = Array.from(data); this.sends.push(p);
    if (this.onSend) return this.onSend(p);
    this.defaultReply(p);
  }
  defaultReply(p) {
    const feature = p[1]; const command = p[2] & 0xf0;
    if (feature === 0 && command === 0x10) return this.reply(p, [this.protocolVersion, 2, p[5]]);
    if (feature === 0 && command === 0) return this.reply(p, p[3] === 0x22 && p[4] === 1 ? [this.dpiIndex, 0, this.dpiVersion] : p[3] === 0x80 && p[4] === 0x60 ? [this.rateIndex, 0, this.rateVersion] : [0,0,0]);
    if (feature === this.dpiIndex) {
      if (command === 0) return this.reply(p, [this.sensorCount]);
      if (command === 0x10) return this.reply(p, this.dpiList);
      if (command === 0x20) return this.reply(p, [0, this.currentDpi >> 8, this.currentDpi & 255, 3, 0x20]);
      if (command === 0x30) { if (!this.ignoreDpiWrite) this.currentDpi = (p[4] << 8) | p[5]; return this.reply(p, [0, p[4], p[5]]); }
    }
    if (feature === this.rateIndex) {
      if (command === 0) return this.reply(p, [this.rateMask]);
      if (command === 0x10) return this.reply(p, [this.interval]);
      if (command === 0x20) { if (!this.ignoreRateWrite) this.interval = p[3]; return this.reply(p, [p[3]]); }
    }
    throw new Error(`Unexpected command ${feature}:${command}`);
  }
}



for(const fault of ['last-reply','listener','normal'])for(const operation of ['connect','read','write-dpi','write-poll','noop-dpi','noop-poll'])test(`HID++ ${operation}: ${fault} closure boundary`,async()=>{
  const device=new MouseMock(),session=createMouseSession(device,{confirmRead:true,timeoutMs:100});
  let disconnects=0;session.addEventListener('disconnect',()=>disconnects++);
  try{
    if(operation!=='connect')await session.connect();
    const events=[];let written=0,cut=0;
    const changes=operation.startsWith('write-'),targetPublication=changes?2:1;
    session.addEventListener('statechange',()=>{
      events.push({opened:device.opened});
      // Explicit HID close can become observable before a disconnect event.
      // This is a synthetic lifecycle regression, not a hardware timing claim.
      if(fault==='listener'&&events.length===targetPublication){void device.close();cut++;}
    });
    device.onSend=packet=>{
      if((packet[1]===device.dpiIndex&&(packet[2]&0xf0)===0x30)||(packet[1]===device.rateIndex&&(packet[2]&0xf0)===0x20))written++;
      device.defaultReply(packet);
      // A valid reply precedes a now-closed handle before sendReport settles.
      // For writes, close during the independent readback after one actual SET.
      if(fault==='last-reply'&&packet[1]===device.rateIndex&&(packet[2]&0xf0)===0x10&&(!changes||written)){device.opened=false;cut++;}
    };
    const action=()=>operation==='connect'?session.connect():operation==='read'?session.read():operation.endsWith('dpi')?session.setDpi(changes?1600:800,{confirm:true}):session.setPollingRate(changes?500:1000,{confirm:true});
    if(fault==='normal'){
      const state=await action();assert.equal(state.dpi.current,operation==='write-dpi'?1600:800);assert.equal(state.pollingRate.current,operation==='write-poll'?500:1000);
      assert.equal(device.opened,true);assert.equal(disconnects,0);assert.equal(cut,0);
    }else{
      await assert.rejects(action(),/连接已关闭|所有权/);
      assert.equal(device.opened,false);assert.equal(cut,1);assert.equal(disconnects,1);
      assert.equal(events.length,fault==='listener'?targetPublication:changes?1:0);
      assert.ok(events.every(event=>event.opened),'a known closed handle must never publish');
      const stoppedAt=device.sends.length;await assert.rejects(session.read(),/连接已关闭|所有权/);assert.equal(device.sends.length,stoppedAt);
    }
    assert.equal(written,changes?1:0);
    if(changes)assert.equal(operation==='write-dpi'?device.currentDpi:device.interval,operation==='write-dpi'?1600:2,'already-sent writes remain applied; no automatic rollback');
  }finally{await session.disconnect();}
});
