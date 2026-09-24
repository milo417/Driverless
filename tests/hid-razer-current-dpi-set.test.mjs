// The exact current-DPI SET frame an openrazer-family session sends from setDpi().
//
// hid-razer-current-dpi.test.mjs pins the encoder on its own, and hid-razer.test.mjs
// checks the DPI the fake device ends up with, but no test pinned the frame the
// session builds. A session that passed storage 0 instead of 1 still passed every
// Razer test. The frames below are written out byte for byte, with the checksum
// computed here, not by the production code.
import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const {createRazerSession}=await vite.ssrLoadModule('/lib/protocols/razer-session.ts');

/** XOR of bytes 2 to 87, as the Razer report defines it. */
const checksum=frame=>frame.subarray(2,88).reduce((a,b)=>a^b,0);
const hex=frame=>Buffer.from(frame).toString('hex');
/** A 90-byte frame: the given leading bytes, zeros, the checksum at byte 88 and a zero at 89. */
const expectedFrame=(head,sum)=>head.padEnd(176,'0')+sum+'00';

/** The one 90-byte Feature report every Razer configuration channel declares. */
const channel=()=>({usagePage:12,usage:1,inputReports:[],outputReports:[],children:[],featureReports:[{reportId:0,items:[{reportSize:8,reportCount:90,usages:[0xff000002]}]}]});

/**
 * Answers the GETs an openrazer session makes on connect and around a DPI edit.
 * The optional DPI table and the charging state answer "not supported", so only
 * the current-DPI register holds the DPI.
 */
class OpenrazerMouse {
  collections=[channel()];
  opened=false; sends=[]; current={x:800,y:800};
  constructor(productId) { this.vendorId=0x1532; this.productId=productId; }
  async open() { this.opened=true; }
  async close() { this.opened=false; }
  async sendFeatureReport(id,bytes) { assert.equal(id,0); this.sends.push(Uint8Array.from(bytes)); }
  async receiveFeatureReport(id) { assert.equal(id,0); return this.respond(this.sends.at(-1)); }
  reply(query,payload,status=2) {
    const frame=Uint8Array.from(query);
    frame[0]=status; frame.fill(0,8,88); frame.set(payload,8);
    if (status===5) frame[5]=0;
    frame[88]=checksum(frame);
    return new DataView(frame.buffer);
  }
  respond(q) {
    const key=`${q[6]}:${q[7]}`;
    if (key==='4:133') return this.reply(q,[q[8],this.current.x>>8,this.current.x&255,this.current.y>>8,this.current.y&255,0,0]);
    if (key==='4:5') { this.current={x:(q[9]<<8)|q[10],y:(q[11]<<8)|q[12]}; return this.reply(q,[0,0,0,0,0,0,0]); }
    if (key==='4:134' || key==='7:132') return this.reply(q,[],5);
    if (key==='0:133') return this.reply(q,[1]);
    if (key==='0:192') return this.reply(q,[0,8]);
    if (key==='7:128') return this.reply(q,[0,128]);
    throw new Error(`Unexpected Razer command ${key}`);
  }
}

const currentDpiSets=mouse=>mouse.sends.filter(q=>q[6]===4 && q[7]===5).map(hex);

test('openrazer setDpi sends one current-DPI SET with storage 1 and its checksum',async()=>{
  const cases=[
    // Viper V3 Pro: transaction 0x1f, extended polling, battery.
    {productId:0x00c1,frame:expectedFrame('001f00000007040501070807080000','07')},
    // Viper Mini: transaction 0xff, legacy polling. It reads its current DPI
    // from storage 0 but writes it to storage 1.
    {productId:0x008a,frame:expectedFrame('00ff00000007040501070807080000','07')},
  ];
  await Promise.all(cases.map(async({productId,frame})=>{
    const mouse=new OpenrazerMouse(productId);
    const session=createRazerSession(mouse,{confirmRead:true,timeoutMs:200});
    try {
      assert.equal((await session.connect()).dpi.current,800);
      assert.deepEqual(currentDpiSets(mouse),[]);
      assert.equal((await session.setDpi(1800,{confirm:true})).dpi.current,1800);
      assert.deepEqual(currentDpiSets(mouse),[frame]);
    } finally {
      await session.disconnect();
    }
  }));
});
