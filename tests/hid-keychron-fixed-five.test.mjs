import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import React from 'react';
import {KeychronButtonsDevice} from './helpers/keychron-buttons-device.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const vite=await createServer({root,configFile:false,envDir:false,appType:'custom',resolve:{alias:{'@':root}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const codec=await vite.ssrLoadModule('/lib/protocols/keychron-codec.ts');
const {createMouseSession}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {performHardwareCommand}=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const source=JSON.parse(fs.readFileSync(new URL('./fixtures/keychron-fixed-five-source.json',import.meta.url)));
const yes={confirm:true},rows=(values=[26000,100,800,150,3200])=>values.map(x=>({x,y:x}));
class Device extends KeychronButtonsDevice {
 constructor(pid=0xd060){super();this.productId=pid;this.status[1]=4;this.status.set([0x12,0x12,0xa2],2);this.status[61]=7;this.status[59]=0xb7;this.status.set([0,1,2,0xde,0xad,0xff],43);}
 mutations(){return this.sent.filter(({q})=>[0x40,0x52].includes(q[0]));}
}
const connect=d=>createMouseSession(d,{confirmRead:true,timeoutMs:30});
const decoded=d=>codec.decodeKeychronStatus(new DataView(d.status.buffer),d.productId===0xd029?1:0,codec.decodeKeychronMetadata(new DataView(Uint8Array.of(2,5,0,0x34,0x34,0x60,0xd0,0,0,d.productId===0xd029?1:0,0,0,0,0,0,0).buffer),d.productId===0xd029?1:0));
for(const [i,vector]of source.vectors.entries())test(`own original full-table vector ${i+1} preserves order/index and all raw peers`,()=>{
 const d=new Device();for(let i=2;i<=4;i++)d.status[i]=(d.status[i]&0xf0)|vector.active;
 const before=d.status.slice(),status=decoded(d),edit=codec.encodeKeychronDpiTable(status,rows(vector.values));
 assert.equal(Buffer.from(edit.packet).toString('hex'),vector.hex);const expected=before.slice();vector.values.forEach((v,i)=>new DataView(expected.buffer).setUint16(5+i*2,v,true));assert.deepEqual(edit.expected.raw,expected);assert.deepEqual(status.raw,before);
});
for(const pid of [0xd060,0xd029])test(`registered ${pid.toString(16)} full-table command preserves profile, all modes, metadata and buttons`,async()=>{
 const d=new Device(pid),s=connect(d);try{const initial=await s.connect();assert.deepEqual(initial.dpiTable,{min:100,max:26000,step:50,minStages:5,maxStages:5,axes:'linked'});const before=d.status.slice(),buttons=structuredClone(d.buttons),input=rows();
 const output=await performHardwareCommand(s,{kind:'dpiTable',stages:input});assert.equal(output.telemetry.activeStage,3);assert.deepEqual(output.telemetry.dpiStages,input);assert.equal(output.dpi.current,800);assert.equal(d.mutations().length,1);assert.equal(d.mutations()[0].id,0xb5);
 const vector=source.vectors.find(v=>v.active===2&&v.values[0]===26000);assert.equal(Buffer.from(d.mutations()[0].q).toString('hex'),vector.hex);const expected=before.slice();input.forEach((v,i)=>new DataView(expected.buffer).setUint16(5+2*i,v.x,true));assert.deepEqual(d.status,expected);assert.deepEqual(d.buttons,buttons);assert.equal(d.sent.filter(({q})=>q[0]===6).length,6);
 }finally{await s.disconnect();}
});
test('all row identities precede axes; every row index and axis getter is consumed exactly once',()=>{
 const d=new Device(),events=[],table=[],original=rows();for(let i=0;i<5;i++){let row={};for(const axis of ['x','y'])Object.defineProperty(row,axis,{enumerable:true,get(){events.push(`${i}${axis}`);if(i===0&&axis==='x')table[4]=rows([100,100,100,100,100])[0];return original[i][axis];}});Object.defineProperty(table,i,{configurable:true,get(){events.push(`row${i}`);return row;},set(value){row=value;}});}
 const result=codec.encodeKeychronDpiTable(decoded(d),table);assert.deepEqual(events,['row0','row1','row2','row3','row4',...Array.from({length:5},(_,i)=>[`${i}x`,`${i}y`]).flat()]);assert.deepEqual(result.expected.stages,original.map(r=>r.x));
});
for(const [name,input]of [['four',rows().slice(0,4)],['six',[...rows(),{x:100,y:100}]],['sparse',Array(5)],['XY',rows().map((r,i)=>i===2?{x:800,y:850}:r)],['offgrid',rows().map((r,i)=>i===2?{x:825,y:825}:r)],['range',rows().map((r,i)=>i===2?{x:50,y:50}:r)],['extra',rows().map((r,i)=>i===2?{...r,z:0}:r)],['accessor throws',Object.assign(rows(),{2:{get x(){throw Error('axis failure');},y:100}})]])test(`invalid ${name} rejects without I/O or synchronous API throw`,async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();const count=d.sent.length;let promise;assert.doesNotThrow(()=>promise=s.setDpiTable(input,yes));await assert.rejects(promise);assert.equal(d.sent.length,count);assert.ok((await s.read()).dpiTable);}finally{await s.disconnect();}
});
for(const [name,mutate]of [['count3',d=>d.status[16]=3],['step100',d=>d.status[42]=100],['unequal peers',d=>d.status[4]^=1],['XY',d=>d.status[60]=1],['missing metadata',d=>d.onReply=(r,q)=>q[0]===2?false:undefined]])test(`${name} retains existing gate and rejects direct table without I/O`,async()=>{
 const d=new Device(),s=connect(d);mutate(d);try{assert.equal((await s.connect()).dpiTable,undefined);const count=d.sent.length;await assert.rejects(s.setDpiTable(rows(),yes));assert.equal(d.sent.length,count);}finally{await s.disconnect();}
});
test('table and axis mutations after invocation cannot alter queued frame',async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();const input=rows(),promise=s.setDpiTable(input,yes);input[0].x=100;input[0].y=100;input[1]={x:26000,y:26000};input.push({x:100,y:100});await promise;assert.deepEqual(decoded(d).stages,[26000,100,800,150,3200]);}finally{await s.disconnect();}
});
test('no consent rejects before caller table getters and any I/O',async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();let reads=0;const input=new Proxy(rows(),{get(t,k,r){reads++;return Reflect.get(t,k,r);}}),count=d.sent.length;await assert.rejects(s.setDpiTable(input));assert.equal(reads,0);assert.equal(d.sent.length,count);}finally{await s.disconnect();}
});
test('no-op table refreshes full baseline without a mutation',async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();const count=d.sent.length;await s.setDpiTable(rows([400,800,1600,3200,5000]),yes);assert.equal(d.mutations().length,0);assert.ok(d.sent.length>count);assert.equal(d.sent.filter(({q})=>q[0]===6).length,4);}finally{await s.disconnect();}
});
test('two queued tables bind the same display and only first may mutate',async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();const a=s.setDpiTable(rows(),yes),b=s.setDpiTable(rows([100,150,200,250,300]),yes);await a;await assert.rejects(b,/changed|Refresh/);assert.equal(d.mutations().length,1);}finally{await s.disconnect();}
});
for(const accessor of ['consent','axis'])test(`${accessor} reentrancy cannot replace captured display baseline`,async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();let prior,calls=0;const invoke=()=>{calls++;prior=s.setDpi(1800,yes);return true;},input=rows();let consent=yes;if(accessor==='consent')consent={get confirm(){return invoke();}};else Object.defineProperty(input[0],'x',{enumerable:true,get(){invoke();return 26000;}});const table=s.setDpiTable(input,consent);await prior;await assert.rejects(table,/changed|Refresh/);assert.equal(calls,1);assert.equal(d.mutations().length,1);assert.equal(decoded(d).stages[2],1800);}finally{await s.disconnect();}
});
for(const fault of ['profile','selection','button','reserved','metadata'])test(`changed ${fault} before preflight withholds full-table mutation`,async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();if(fault==='profile')d.status[1]++;if(fault==='selection')d.status[4]^=1;if(fault==='button')d.buttons.get(9)[50]^=1;if(fault==='reserved')d.status[59]^=1;if(fault==='metadata')d.onReply=(r,q)=>{if(q[0]===2)r[12]^=1;};await assert.rejects(s.setDpiTable(rows(),yes));assert.equal(d.mutations().length,0);}finally{await s.disconnect();}
});
for(const fault of ['ignored','peer','metadata','cancel','bad-ack'])test(`${fault} after SET40 cannot publish or repeat the table mutation`,async()=>{
 const d=new Device(),s=connect(d);let states=0;s.addEventListener('statechange',()=>states++);try{await s.connect();d.onReply=(reply,q)=>{if(q[0]===0x40){if(fault==='ignored')d.status[5]^=1;if(fault==='peer')d.buttons.get(9)[50]^=1;if(fault==='metadata')d.onReply=(r,p)=>{if(p[0]===2)r[12]^=1;};if(fault==='cancel'){s.cancel();return false;}if(fault==='bad-ack'){reply[0]=0x41;}}};await assert.rejects(s.setDpiTable(rows(),yes));assert.equal(states,1);assert.equal(d.mutations().length,1);await assert.rejects(s.setDpiTable(rows(),yes));assert.equal(d.mutations().length,1);}finally{await s.disconnect();}
});
test('mounted shared editor routes real registered linked-five session through generic table command',async()=>{
 const {JSDOM}=await import('jsdom');const dom=new JSDOM('<!doctype html><main id="editor"></main>',{url:'https://keychron.invalid/'});const keys=['window','document','HTMLElement','HTMLInputElement','Node','navigator','IS_REACT_ACT_ENVIRONMENT'];const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));const d=new Device(),s=connect(d);let mounted;
 try{for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});const {createRoot}=await import('react-dom/client');const {DpiTableControl}=await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx');let state=await s.connect(),commands=[];const node=dom.window.document.getElementById('editor');mounted=createRoot(node);const render=()=>mounted.render(React.createElement(DpiTableControl,{state,enabled:true,onApply:async command=>{commands.push(structuredClone(command));state=await performHardwareCommand(s,command);render();return state;},onApplyValue:()=>{throw Error('Unexpected scalar selection');}}));await React.act(async()=>render());assert.equal(node.querySelectorAll('input[type="checkbox"]').length,0);assert.equal(node.querySelectorAll('input[aria-label$=" Y"]').length,0);assert.equal([...node.querySelectorAll('button')].find(b=>/添加档位|Add stage/.test(b.textContent)).disabled,true);assert.equal([...node.querySelectorAll('button')].some(b=>/删除档位|删除末档|Remove stage/.test(b.textContent)),false);
 const input=node.querySelector('input[aria-label="档位 3 X"]');assert.ok(input);await React.act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,'1800');input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});const save=[...node.querySelectorAll('button')].find(b=>/保存全部|Save all/.test(b.textContent));assert.equal(save.disabled,false);await React.act(async()=>save.click());assert.deepEqual(commands,[{kind:'dpiTable',stages:rows([400,800,1800,3200,5000])}]);assert.equal(d.mutations().length,1);assert.equal(d.status[1],4);assert.equal(state.telemetry.activeStage,3);assert.equal(state.dpi.current,1800);
 }finally{if(mounted)await React.act(async()=>mounted.unmount());await s.disconnect();for(const [key,descriptor]of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();}
});

test('codec freezes raw, metadata, receiver and button baseline before input axis accessors',()=>{
 const d=new Device(0xd029),status=decoded(d);status.receiver=codec.decodeKeychronReceiver(new DataView(d.receiver.buffer));status.buttons=[{index:9,raw:d.buttons.get(9).slice()}];const before=structuredClone(status),input=rows();Object.defineProperty(input[0],'x',{enumerable:true,get(){status.raw[1]=9;status.metadata.raw[12]^=1;status.receiver.raw[19]^=1;status.buttons[0].raw[50]^=1;return 26000;}});const edit=codec.encodeKeychronDpiTable(status,input);assert.equal(edit.expected.raw[1],before.raw[1]);assert.deepEqual(edit.expected.metadata,before.metadata);assert.deepEqual(edit.expected.receiver,before.receiver);assert.deepEqual(edit.expected.buttons,before.buttons);
});
test('returned display mutation cannot authorize changed hardware baseline',async()=>{
 const d=new Device(),s=connect(d);try{const state=await s.connect();state.telemetry.dpiStages[0].x=26000;state.dpiTable.maxStages=8;d.status[59]^=1;await assert.rejects(s.setDpiTable(rows(),yes),/changed|Refresh/);assert.equal(d.mutations().length,0);}finally{await s.disconnect();}
});
test('a stale no-op table performs fresh validation and remains withheld until explicit read',async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();d.status[59]^=1;await assert.rejects(s.setDpiTable(rows([400,800,1600,3200,5000]),yes),/changed|Refresh/);const count=d.sent.length;await assert.rejects(s.setDpiTable(rows(),yes),/Refresh/);assert.equal(d.sent.length,count);await s.read();await s.setDpiTable(rows(),yes);assert.equal(d.mutations().length,1);}finally{await s.disconnect();}
});

for(const extra of ['symbol','nonenumerable'])test(`strict row rejects ${extra} own keys before I/O`,async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();const input=rows(),count=d.sent.length;if(extra==='symbol')input[2][Symbol('extra')]=1;else Object.defineProperty(input[2],'extra',{value:1});await assert.rejects(s.setDpiTable(input,yes),/Invalid.*row/);assert.equal(d.sent.length,count);}finally{await s.disconnect();}
});
for(const ignored of [false,true])test(`${ignored?'ignored':'applied'} SET40 with arbitrary opaque E4 body is decided by full GET readback`,async()=>{
 const d=new Device(),s=connect(d);try{await s.connect();const original=d.status.slice();d.onReply=(reply,q)=>{if(q[0]===0x40){if(ignored)d.status=original.slice();reply.set([0xe4,0x7f,0xa9,0x40,0xff,0x01]);}};if(ignored)await assert.rejects(s.setDpiTable(rows(),yes),/readback mismatch/);else{const state=await s.setDpiTable(rows(),yes);assert.deepEqual(state.telemetry.dpiStages,rows());}assert.equal(d.mutations().length,1);assert.equal(d.sent.filter(({q})=>q[0]===6).length,6);}finally{await s.disconnect();}
});
test('outer array extra keys are safely ignored without affecting row capture or wire values',()=>{
 const d=new Device(),input=rows();input.extra='ignored';input[Symbol('extra')]=true;Object.defineProperty(input,'hidden',{value:1});const edit=codec.encodeKeychronDpiTable(decoded(d),input);assert.deepEqual(edit.expected.stages,[26000,100,800,150,3200]);
});
