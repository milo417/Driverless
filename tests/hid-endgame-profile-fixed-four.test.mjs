import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import React from 'react';
import {EndgameProfileMemoryDevice} from './helpers/endgame-profile-memory-device.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/endgame-profile-codec.ts');
const {endgameProfileState}=await vite.ssrLoadModule('/lib/protocols/endgame-profile-state.ts');
const {ENDGAME_PROFILE_CANDIDATES}=await vite.ssrLoadModule('/lib/protocols/endgame-profile-candidates.ts');
const {createMouseSession}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const oracle=JSON.parse(fs.readFileSync(new URL('./fixtures/endgame-fixed-four-source.json',import.meta.url)));
const yes={confirm:true},rows=(values=[50,10000,19000,10100])=>values.map(x=>({x,y:x}));
const sizes={0:50,1:25,2:36,3:12,4:5,6:10},saveOrder=[1,2,3,4,6,0];
const sourcePages=frames=>Object.fromEntries(frames.map(hex=>{const packet=Buffer.from(hex,'hex');return[packet[3],Uint8Array.from(packet.subarray(3,3+sizes[packet[3]]))];}));
const word=(bytes,offset)=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint16(offset,true);
const setWord=(bytes,offset,value)=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).setUint16(offset,value,true);
class Device extends EndgameProfileMemoryDevice {
 constructor(pid=0x1905,active=1){super();this.productId=pid;[401,801,1601,3201].forEach((v,i)=>setWord(this.activePages[0],4+2*i,v));[0,1250,26000,65000].forEach((v,i)=>setWord(this.activePages[3],4+2*i,v));this.activePages[0][16]=0x80|active;this.activePages[0][41]=7;setWord(this.activePages[1],8,0x733);this.activePages[1][20]=255;}
}
const candidate=d=>ENDGAME_PROFILE_CANDIDATES.find(c=>c.productId===d.productId),decode=d=>codec.decodeEndgameProfilePages(d.activePages,candidate(d));
const session=d=>createMouseSession(d,{confirmRead:true,timeoutMs:40});
for(const model of ENDGAME_PROFILE_CANDIDATES)for(let active=0;active<4;active++)test(`${model.model} active${active}: distinct linked helper matches exact own original six-page vectors`,()=>{
 const vector=oracle.vectors.find(v=>v.model===model.model.replace('Endgame Gear ','')&&v.mask===15&&!v.split&&v.active===active);assert.ok(vector);const before=sourcePages(vector.before),snapshot=codec.decodeEndgameProfilePages(before,model),changed=codec.changeEndgameProfileLinkedTable(snapshot,model,rows(vector.values));assert.deepEqual(changed,sourcePages(vector.after));assert.deepEqual(codec.encodeEndgameProfileSave(changed).map(b=>Buffer.from(b).toString('hex')),vector.after);assert.deepEqual(snapshot.pages,before);
});
for(const model of ENDGAME_PROFILE_CANDIDATES)for(let active=0;active<4;active++)test(`${model.model} active${active}: registered table transaction preserves hidden Y, index bit, profile and unknown 79-key peers`,async()=>{
 const d=new Device(model.productId,active),s=session(d);let publications=0;s.addEventListener('statechange',()=>publications++);try{const state=await s.connect();assert.equal(state.dpiTable.minStages,4);assert.equal(state.dpiTable.maxStages,4);assert.equal(state.dpiTable.axes,'linked');assert.equal(state.dpiTable.values.includes(10050),false);assert.equal(state.buttonActions.keyboard.usages.length,79);const before=structuredClone(d.activePages),inactive=structuredClone(d.profiles[0]),start=d.sends.length;const input=rows([50,10000,model.dpiMax,10100]);const result=await performHardwareCommand(s,{kind:'dpiTable',stages:input});const expected=structuredClone(before);input.forEach((r,i)=>setWord(expected[0],4+2*i,r.x+1));assert.deepEqual(d.activePages,expected);assert.deepEqual(d.profiles[0],inactive);assert.equal(d.activePages[0][16],0x80|active);assert.deepEqual(result.telemetry.dpiStages,input);assert.equal(result.activeDpiStage.current,active+1);assert.equal(result.buttonActions.keyboard.usages.length,79);assert.match(result.buttonActions.buttons[0].current,/raw/);assert.deepEqual(d.writePackets.map(p=>p[3]),saveOrder);const tx=d.sends.slice(start),first=tx.findIndex(p=>p[1]===52),last=tx.findLastIndex(p=>p[1]===52);assert.equal(tx.slice(0,first).filter(p=>p[1]===51).length,14);assert.equal(tx.slice(last+1).filter(p=>p[1]===51).length,14);assert.equal(publications,2);
 }finally{await s.disconnect();}
});
for(const [name,mutate]of [['disabled',d=>setWord(d.activePages[0],8,1600)],['mixed',d=>setWord(d.activePages[3],6,901)],['unknown X remainder',d=>setWord(d.activePages[0],4,402)],['unknown Y remainder',d=>setWord(d.activePages[3],4,1252)],['non-user-grid',d=>setWord(d.activePages[0],4,10051)],['bad active',d=>d.activePages[0][16]=0x84]])test(`${name} omits table while preserving existing per-slot/scalar/keyboard behavior and rejects direct table`,async()=>{
 const d=new Device(),s=session(d);mutate(d);try{const state=await s.connect();assert.equal(state.dpiTable,undefined);assert.ok(state.dpiStageControls.stages.length);assert.equal(state.buttonActions.keyboard.usages.length,79);const start=d.sends.length;await assert.rejects(s.setDpiTable(rows(),yes),/requires four/);assert.equal(d.sends.length,start);assert.equal(d.writes,0);if(name==='disabled'||name==='mixed'){await s.setDpiStage(4,3400,yes);assert.equal(word(d.activePages[0],10),3401);assert.equal((await s.read()).dpiTable,undefined);}}finally{await s.disconnect();}
});
test('all row identities precede axes; length, index and axis getters are each read once',()=>{
 const d=new Device(),events=[],array=[],values=rows();for(let i=0;i<4;i++){let row={};for(const axis of ['x','y'])Object.defineProperty(row,axis,{enumerable:true,get(){events.push(`${i}${axis}`);if(i===0&&axis==='x')array[3]={x:50,y:50};return values[i][axis];}});Object.defineProperty(array,i,{get(){events.push(`row${i}`);return row;},set(value){row=value;},configurable:true});}let lengths=0;const input=new Proxy(array,{get(t,k,r){if(k==='length')lengths++;return Reflect.get(t,k,r);}}),result=codec.changeEndgameProfileLinkedTable(decode(d),candidate(d),input);assert.equal(lengths,1);assert.deepEqual(events,['row0','row1','row2','row3','0x','0y','1x','1y','2x','2y','3x','3y']);assert.equal(word(result[0],10),10101);
});
test('codec takes raw page snapshot before caller axis accessors',()=>{
 const d=new Device(),before=structuredClone(d.activePages),snapshot=decode(d),input=rows();Object.defineProperty(input[0],'x',{enumerable:true,get(){snapshot.pages[3][4]^=1;snapshot.pages[0][16]=0;snapshot.pages[1][20]=0;return 50;}});const changed=codec.changeEndgameProfileLinkedTable(snapshot,candidate(d),input);assert.deepEqual(changed[3],before[3]);assert.deepEqual(changed[1],before[1]);assert.equal(changed[0][16],before[0][16]);
});
for(const [name,make]of [['short',()=>rows().slice(0,3)],['long',()=>[...rows(),{x:50,y:50}]],['sparse',()=>Array(4)],['unequal',()=>rows().map((r,i)=>i===1?{x:10000,y:9900}:r)],['above-boundary-grid',()=>rows([50,10050,19000,10100])],['low',()=>rows([0,10000,19000,10100])],['high',()=>rows([50,10000,27000,10100])],['fraction',()=>rows([50.5,10000,19000,10100])],['symbol',()=>{const r=rows();r[0][Symbol('extra')]=1;return r;}],['hidden-extra',()=>{const r=rows();Object.defineProperty(r[0],'extra',{value:1});return r;}],['throws',()=>{const r=rows();Object.defineProperty(r[0],'x',{get(){throw Error('axis failed');},enumerable:true});return r;}]])test(`invalid ${name} returns Promise rejection with no I/O and leaves read session usable`,async()=>{
 const d=new Device(),s=session(d);try{await s.connect();const count=d.sends.length;let promise;assert.doesNotThrow(()=>promise=s.setDpiTable(make(),yes));await assert.rejects(promise);assert.equal(d.sends.length,count);assert.equal(d.writes,0);assert.ok((await s.read()).dpiTable);}finally{await s.disconnect();}
});
test('no consent rejects before every table accessor',async()=>{
 const d=new Device(),s=session(d);try{await s.connect();let reads=0;const input=new Proxy(rows(),{get(t,k,r){reads++;return Reflect.get(t,k,r);}}),count=d.sends.length;await assert.rejects(s.setDpiTable(input));assert.equal(reads,0);assert.equal(d.sends.length,count);}finally{await s.disconnect();}
});
test('invocation freezes row values before later caller mutations and publication clones remain private',async()=>{
 const d=new Device(),s=session(d);try{const state=await s.connect();state.telemetry.dpiStages[0].x=12345;const input=rows(),pending=s.setDpiTable(input,yes);input[0].x=100;input[0].y=100;input[3]={x:50,y:50};input.push({x:50,y:50});const result=await pending;assert.deepEqual(result.telemetry.dpiStages,rows());assert.equal(word(d.activePages[0],4),51);}finally{await s.disconnect();}
});
for(const accessor of ['consent','row-index','axis'])test(`${accessor} reentrancy cannot replace private displayed baseline`,async()=>{
 const d=new Device(),s=session(d);try{await s.connect();let prior,count=0;const invoke=()=>{count++;prior=s.setDpiStage(1,600,yes);},input=rows();let consent=yes;if(accessor==='consent')consent={get confirm(){invoke();return true;}};if(accessor==='row-index'){const old=input[0];Object.defineProperty(input,0,{get(){invoke();return old;}});}if(accessor==='axis')Object.defineProperty(input[0],'x',{enumerable:true,get(){invoke();return 50;}});const pending=s.setDpiTable(input,consent);await prior;await assert.rejects(pending,/changed/);assert.equal(count,1);assert.equal(d.writes,6);assert.equal(word(d.activePages[0],4),601);}finally{await s.disconnect();}
});
test('queued table edits use invocation baseline and never rebase second draft',async()=>{
 const d=new Device(),s=session(d);try{await s.connect();const first=s.setDpiTable(rows(),yes),second=s.setDpiTable(rows([100,200,300,400]),yes);await first;await assert.rejects(second,/changed/);assert.equal(d.writes,6);}finally{await s.disconnect();}
});
test('no-op still preflights full pages; stale no-op cannot mutate or publish',async()=>{
 const d=new Device(),s=session(d);let publications=0;s.addEventListener('statechange',()=>publications++);try{await s.connect();const start=d.sends.length;await s.setDpiTable(rows([400,800,1600,3200]),yes);assert.equal(d.writes,0);assert.equal(d.sends.slice(start).filter(p=>p[1]===51).length,14);assert.equal(publications,2);d.activePages[1][20]^=1;await assert.rejects(s.setDpiTable(rows([400,800,1600,3200]),yes),/changed/);assert.equal(d.writes,0);assert.equal(publications,2);}finally{await s.disconnect();}
});
for(const page of saveOrder)test(`send failure on page${page} stops current six-page batch and all queued edits`,async()=>{
 const d=new Device(),s=session(d);let publications=0;s.addEventListener('statechange',()=>publications++);try{await s.connect();d.onSend=packet=>{if(packet[1]===52&&packet[3]===page)throw Error('synthetic send failure');};const first=s.setDpiTable(rows(),yes),next=s.setDpiTable(rows([100,200,300,400]),yes);await assert.rejects(first,/partially/);await assert.rejects(next);assert.deepEqual(d.writePackets.map(p=>p[3]),saveOrder.slice(0,saveOrder.indexOf(page)+1));assert.equal(publications,1);await assert.rejects(s.read());}finally{await s.disconnect();}
});
for(const page of saveOrder)test(`cancel after page${page} cannot send later pages, repeat, or publish`,async()=>{
 const d=new Device(),s=session(d);let publications=0;s.addEventListener('statechange',()=>publications++);try{await s.connect();d.afterWrite=packet=>{if(packet[3]===page)s.cancel();};await assert.rejects(s.setDpiTable(rows(),yes));assert.deepEqual(d.writePackets.map(p=>p[3]),saveOrder.slice(0,saveOrder.indexOf(page)+1));assert.equal(publications,1);await assert.rejects(s.setDpiTable(rows(),yes));}finally{await s.disconnect();}
});
for(const [name,mutate]of [['hidden Y',d=>d.activePages[3][4]^=50],['unknown key modifier',d=>d.activePages[1][20]^=1],['profile name',d=>d.activePages[2][14]^=1],['RGB',d=>d.activePages[6][5]^=1],['flag',d=>d.activePages[0][15]^=1]])for(const timing of ['before','after'])test(`${timing} changed ${name} refuses full-table success`,async()=>{
 const d=new Device(),s=session(d);let publications=0;s.addEventListener('statechange',()=>publications++);try{await s.connect();if(timing==='before')mutate(d);else d.afterWrite=packet=>{if(packet[3]===0)mutate(d);};await assert.rejects(s.setDpiTable(rows(),yes));assert.equal(d.writes,timing==='before'?0:6);assert.equal(publications,1);}finally{await s.disconnect();}
});
test('ignored page0 writes cannot succeed despite valid ACKs',async()=>{
 const d=new Device(),s=session(d);try{await s.connect();d.ignoreWrites=true;await assert.rejects(s.setDpiTable(rows(),yes),/readback/);assert.equal(d.writes,6);}finally{await s.disconnect();}
});
test('all79 keyboard bindings still coexist with admitted table and preserve raw hidden Y',async()=>{
 const d=new Device(),s=session(d);try{const initial=await s.connect(),before=d.activePages[3].slice();for(const {usage}of initial.buttonActions.keyboard.usages){const updated=await s.setKeyboardBinding(4,{usage,modifiers:165},yes);assert.ok(updated.dpiTable);assert.equal(updated.buttonActions.buttons.find(b=>b.id===4).keyboard.usage,usage);assert.deepEqual(d.activePages[3],before);}await s.setDpiTable(rows(),yes);assert.equal(word(d.activePages[1],10),0x773);assert.equal(d.activePages[1][21],165);}finally{await s.disconnect();}
});
test('mounted shared editor saves actual linked table through registered generic command and fallback states omit table',async()=>{
 const {JSDOM}=await import('jsdom');const dom=new JSDOM('<!doctype html><main id="editor"></main>',{url:'https://endgame.invalid/'}),keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'],descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])),d=new Device(),s=session(d);let mounted;
 try{for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});const {createRoot}=await import('react-dom/client');const {DpiTableControl}=await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx');const {HardwareControls}=await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');let state=await s.connect(),commands=[];const node=dom.window.document.getElementById('editor');mounted=createRoot(node);const render=()=>mounted.render(React.createElement(DpiTableControl,{state,enabled:true,onApply:async command=>{commands.push(structuredClone(command));state=await performHardwareCommand(s,command);render();return state;},onApplyValue:()=>{throw Error('Unexpected selection write');}}));await React.act(async()=>render());assert.equal(node.querySelectorAll('input[aria-label$=" Y"]').length,0);assert.equal([...node.querySelectorAll('button')].find(b=>/添加档位|Add stage/.test(b.textContent)).disabled,true);const input=node.querySelector('input[aria-label="档位 2 X"]');assert.ok(input);await React.act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,'1800');input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});const save=[...node.querySelectorAll('button')].find(b=>/保存全部|Save all/.test(b.textContent));await React.act(async()=>save.click());assert.deepEqual(commands,[{kind:'dpiTable',stages:rows([400,1800,1600,3200])}]);assert.equal(d.writes,6);assert.equal(state.dpi.current,1800);assert.equal(word(d.activePages[3],6),1250); // hidden original Y stays1250 rather than being reconstructed.
 for(const mode of ['disabled','mixed']){const other=new Device();if(mode==='disabled')setWord(other.activePages[0],8,1600);else setWord(other.activePages[3],6,901);const fallback=endgameProfileState(decode(other),candidate(other));assert.equal(fallback.dpiTable,undefined);await React.act(async()=>mounted.render(React.createElement(HardwareControls,{state:fallback,connected:true,navigation:'sidebar',onApply:async()=>{throw Error('Unexpected fallback write');},onApplyCommand:async()=>{throw Error('Unexpected fallback command');}})));assert.equal(node.querySelectorAll('input[aria-label="档位 2 X"]').length,0);assert.doesNotMatch(node.textContent,/保存全部|Save all/);assert.equal(fallback.dpiStageControls.stages.length,4);assert.ok(fallback.settingGroups.some(g=>g.id==='endgame-stage-2-axes'));}
 }finally{if(mounted)await React.act(async()=>mounted.unmount());await s.disconnect();for(const [key,descriptor]of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();}
});

for(const property of ['consent','length','row-index'])test(`throwing ${property} getter becomes Promise rejection without consuming I/O`,async()=>{
 const d=new Device(),s=session(d);try{await s.connect();let input=rows(),consent=yes;if(property==='consent')consent={get confirm(){throw Error('consent getter');}};if(property==='length')input=new Proxy(input,{get(t,k,r){if(k==='length')throw Error('length getter');return Reflect.get(t,k,r);}});if(property==='row-index')Object.defineProperty(input,0,{get(){throw Error('row getter');}});const count=d.sends.length;let pending;assert.doesNotThrow(()=>pending=s.setDpiTable(input,consent));await assert.rejects(pending,/getter/);assert.equal(d.sends.length,count);assert.ok((await s.read()).dpiTable);}finally{await s.disconnect();}
});
for(const page of saveOrder)test(`malformed ACK after page${page} prevents later pages and success publication`,async()=>{
 const d=new Device(),s=session(d);let publications=0;s.addEventListener('statechange',()=>publications++);try{await s.connect();let fail=false;d.onSend=packet=>{if(packet[1]===52&&packet[3]===page)fail=true;};d.onReceive=()=>{if(fail){fail=false;d.replies.shift();const reply=new Uint8Array(64);reply[1]=22;return new DataView(reply.buffer);}};await assert.rejects(s.setDpiTable(rows(),yes),/partially/);assert.deepEqual(d.writePackets.map(p=>p[3]),saveOrder.slice(0,saveOrder.indexOf(page)+1));assert.equal(publications,1);await assert.rejects(s.read());}finally{await s.disconnect();}
});
test('cancellation before queue starts prevents all table sends',async()=>{
 const d=new Device(),s=session(d);try{await s.connect();const count=d.sends.length,pending=s.setDpiTable(rows(),yes);s.cancel();await assert.rejects(pending);assert.equal(d.sends.length,count);assert.equal(d.writes,0);}finally{await s.disconnect();}
});
test('peer changing between the two preflight snapshots never reaches a SET',async()=>{
 const d=new Device(),s=session(d);try{await s.connect();let queries=0;d.onSend=packet=>{if(packet[1]===51&&++queries===8)d.activePages[1][20]^=1;};await assert.rejects(s.setDpiTable(rows(),yes),/changed/);assert.equal(d.writes,0);}finally{await s.disconnect();}
});

for (const raw of [800, 802]) test(`active disabled or unknown DPI encoding ${raw} has no current DPI`, () => {
  const device = new Device();
  setWord(device.activePages[0], 6, raw);
  const state = endgameProfileState(decode(device), candidate(device));
  assert.equal(state.dpi, undefined);
  assert.equal(state.telemetry.dpiX, undefined);
  assert.equal(state.telemetry.dpiY, undefined);
  assert.equal(state.telemetry.dpiStages.length, 4);
});
