import test from 'node:test';
import assert from 'node:assert/strict';
import {createProtocolRecorder, captureDescriptor, captureVendorFeatureUsages, vendorReportIds} from '../lib/protocol-capture.mjs';
import {createHash} from 'node:crypto';
import {createCaptureReplay} from '../scripts/research/virtual-hid/capture-replay.mjs';
import {captureSubmissionSchema,captureSchema} from '../shared/protocol-capture-schema.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {renderCaptureHook} from '../scripts/research/build-capture-hook.mjs';
const report = id => ({reportId:id,items:[{reportSize:8,reportCount:64}]});
function device() {
  return Object.assign(new EventTarget(),{vendorId:0x373e,productId:0x006b,productName:'MUST NOT EXPORT',serialNumber:'SECRET',
    collections:[{usagePage:0xffff,usage:0,inputReports:[report(0)],outputReports:[report(0)],featureReports:[report(0)],children:[]}],
    sendReport() { return Promise.resolve(); },sendFeatureReport() { return Promise.resolve(); },receiveFeatureReport() { return Promise.resolve(new DataView(Uint8Array.of(1,2).buffer)); }});
}
const tick = () => new Promise(resolve => setImmediate(resolve));
test('selected hook preserves this, arguments, promise identity and typed-array offsets without extra IO', async () => {
  const d=device(), calls=[]; const promise=Promise.resolve();
  d.sendReport=function(...args){calls.push([this,...args]);return promise;};
  const original=d.sendReport;const r=createProtocolRecorder(d,{sourceOrigin:'https://official.test/path?secret=x'});
  r.setLabel('DPI 800 -> 1600');const bytes=Uint8Array.of(99,1,2,88).subarray(1,3);
  assert.equal(d.sendReport(0,bytes),promise);await tick();
  assert.equal(calls.length,1);assert.equal(calls[0][0],d);assert.equal(calls[0][2],bytes);
  r.stop();const data=r.snapshot();assert.equal(data.frames[0].hex,'0102');assert.equal(data.frames[0].status,'ok');
  assert.equal(data.sourceOrigin,'https://official.test');assert.equal(d.sendReport,original);
  assert.equal(captureSchema.safeParse(data).success,true);assert.doesNotMatch(JSON.stringify(data),/MUST NOT EXPORT|SECRET|secret=x/);
});
test('no input listening by default; explicit input rejects standard/shared reports', () => {
  const d=device(); d.collections.push({usagePage:1,usage:2,inputReports:[report(0)],outputReports:[],featureReports:[],children:[]});
  assert.deepEqual(vendorReportIds(captureDescriptor(d),'input'),[]);
  assert.throws(()=>createProtocolRecorder(d,{inputReportIds:[0]}),/exclusive vendor/);
  const r=createProtocolRecorder(d);const event=new Event('inputreport');Object.assign(event,{device:d,reportId:0,data:new DataView(Uint8Array.of(9).buffer)});d.dispatchEvent(event);
  assert.equal(r.snapshot().frames.length,0);r.stop();
});
test('read responses, failures and bounded explicit vendor input', async () => {
  const d=device(),r=createProtocolRecorder(d,{inputReportIds:[0]});
  await d.receiveFeatureReport(0);await tick();
  const event=new Event('inputreport');Object.assign(event,{device:d,reportId:0,data:new DataView(Uint8Array.of(9).buffer)});d.dispatchEvent(event);
  assert.equal(r.snapshot().frames[0].hex,'0102');assert.equal(r.snapshot().frames[1].hex,'09');
  for(let i=0;i<256;i++) d.dispatchEvent(event);
  assert.equal(r.active,false);assert.equal(r.snapshot().stopReason,'limit');assert.equal(r.snapshot().frames.length,256);
});
test('stop drops pending completions and restores methods without deleting another wrapper', async () => {
  const d=device();let resolve;d.receiveFeatureReport=()=>new Promise(r=>resolve=r);
  const r=createProtocolRecorder(d);d.receiveFeatureReport(0);const replacement=()=>Promise.resolve();d.sendReport=replacement;r.stop();resolve(new DataView(new ArrayBuffer(2)));await tick();
  assert.equal(r.snapshot().frames.length,0);assert.equal(d.sendReport,replacement);
});
test('oversize frames stop recording without interfering with transmission; disconnect cleans up',async()=>{
  const d=device();let sent=0;d.sendReport=()=>{sent++;return Promise.resolve();};const original=d.sendReport;
  const hid=new EventTarget(),r=createProtocolRecorder(d,{hidApi:hid});await d.sendReport(0,new Uint8Array(4097));
  assert.equal(sent,1);assert.equal(r.snapshot().stopReason,'limit');assert.equal(d.sendReport,original);
  const next=createProtocolRecorder(d,{hidApi:hid});const event=new Event('disconnect');event.device=d;hid.dispatchEvent(event);assert.equal(next.snapshot().stopReason,'disconnect');
});
test('errors preserve exact rejection and only record safe error names',async()=>{
  const d=device(),error=new Error('private error text');d.sendFeatureReport=()=>Promise.reject(error);const r=createProtocolRecorder(d);
  await assert.rejects(d.sendFeatureReport(0,Uint8Array.of(1)),e=>e===error);await tick();r.stop();
  assert.equal(r.snapshot().frames[0].status,'error');assert.doesNotMatch(JSON.stringify(r.snapshot()),/private error/);
});
test('caller mutations cannot expand the vendor input allowlist',()=>{
 const d=device();d.collections.push({usagePage:1,usage:2,inputReports:[report(1)],outputReports:[],featureReports:[],children:[]});
 const ids=[0],r=createProtocolRecorder(d,{inputReportIds:ids});ids.push(1);
 const e=new Event('inputreport');Object.assign(e,{device:d,reportId:1,data:new DataView(Uint8Array.of(7).buffer)});d.dispatchEvent(e);
 assert.equal(r.snapshot().frames.length,0);r.stop();
});
test('standalone build matches the maintained source',()=>{
 const source=readFileSync(new URL('../lib/protocol-capture.mjs',import.meta.url),'utf8');
 assert.equal(readFileSync(new URL('../public/research/driverless-capture.js',import.meta.url),'utf8'),renderCaptureHook(source));
});
test('standalone concurrent starts, stop-during-start and device order changes stay scoped',async()=>{
 const a=device(),b=device(),originalA=a.sendReport,originalB=b.sendReport;
 let list=[a,b],getDevices=async()=>list;
 const hid=Object.assign(new EventTarget(),{getDevices:()=>getDevices()});
 const context=vm.createContext({navigator:{hid},URL,crypto,performance,setTimeout,clearTimeout,structuredClone,console:{info(){}}});
 vm.runInContext(readFileSync(new URL('../public/research/driverless-capture.js',import.meta.url),'utf8'),context);
 const helper=context.DriverlessCapture;await helper.devices();list=[b,a];
 await helper.start(0);assert.notEqual(a.sendReport,originalA);assert.equal(b.sendReport,originalB);helper.stop();
 let resolve;getDevices=()=>new Promise(r=>resolve=r);const first=helper.start(0);
 await assert.rejects(helper.start(1),/Stop/);helper.stop();resolve([a,b]);await assert.rejects(first,/cancelled/);
 assert.equal(a.sendReport,originalA);assert.equal(b.sendReport,originalB);
 getDevices=async()=>[b];await assert.rejects(helper.start(0),/disconnected/);
});
test('opaque and non-web source origins fail before installing hooks',()=>{
 for(const sourceOrigin of ['null','file:///driver.html','ftp://vendor.test'])assert.throws(()=>createProtocolRecorder(device(),{sourceOrigin}),/HTTP or HTTPS/);
});

function consumerFeatureDevice(){
 const d=device();d.vendorId=0x1532;d.productId=0x00e5;
 d.collections=[{usagePage:12,usage:1,inputReports:[],outputReports:[],featureReports:[{reportId:0,items:[{reportSize:8,reportCount:90,usages:[0xff000002]}]}],children:[]}];
 d.receiveFeatureReport=()=>Promise.resolve(new DataView(new ArrayBuffer(90)));return d;
}
test('explicit vendor feature fields inside Consumer Control are captured without a model lookup',async()=>{
 const d=consumerFeatureDevice(),proof=captureVendorFeatureUsages(d);
 assert.deepEqual(proof,[{path:'0',reportId:0,itemUsages:[[0xff000002]]}]);
 assert.deepEqual(vendorReportIds(captureDescriptor(d),'feature',proof),[0]);
 // Scope follows descriptor fields, so no known product table is involved.
 d.vendorId=0x1234;d.productId=0x4321;
 const r=createProtocolRecorder(d);await d.sendFeatureReport(0,new Uint8Array(90));await d.receiveFeatureReport(0);await tick();r.stop();
 const capture=r.snapshot();assert.equal(capture.frames.length,2);assert.deepEqual(capture.vendorFeatureUsages,proof);assert.equal(captureSchema.safeParse(capture).success,true);
 for(const alter of [v=>delete v.vendorFeatureUsages,v=>v.vendorFeatureUsages[0].path='1',v=>v.vendorFeatureUsages[0].itemUsages=[[0x000c0001]],v=>v.vendorFeatureUsages.push(structuredClone(v.vendorFeatureUsages[0]))]){
  const bad=structuredClone(capture);alter(bad);assert.equal(captureSchema.safeParse(bad).success,false);
 }
});
test('mixed, missing, or shared feature usage evidence never authorizes a standard report',async()=>{
 for(const alter of [
  d=>d.collections[0].featureReports[0].items[0].usages=[0xff000002,0x00010030],
  d=>delete d.collections[0].featureReports[0].items[0].usages,
  d=>d.collections[0].featureReports[0].items.push({reportSize:8,reportCount:1,usages:[0x00070004]}),
  d=>d.collections.push({usagePage:1,usage:2,inputReports:[],outputReports:[],featureReports:[report(0)],children:[]}),
 ]){
  const d=consumerFeatureDevice();alter(d);const r=createProtocolRecorder(d);await d.sendFeatureReport(0,new Uint8Array(90));await d.receiveFeatureReport(0);await tick();r.stop();
  assert.equal(r.snapshot().frames.length,0);
 }
});
test('feature-field proof cannot enable standard input or output reports, and is copied at start',async()=>{
 const d=consumerFeatureDevice();d.collections[0].inputReports=[report(0)];d.collections[0].outputReports=[report(0)];
 assert.throws(()=>createProtocolRecorder(d,{inputReportIds:[0]}),/exclusive vendor/);
 const r=createProtocolRecorder(d);d.collections[0].featureReports[0].items[0].usages[0]=0x00070004;
 await d.sendReport(0,Uint8Array.of(4));await d.sendFeatureReport(0,new Uint8Array(90));await tick();r.stop();
 assert.equal(r.snapshot().frames.length,1);assert.equal(r.snapshot().frames[0].operation,'sendFeatureReport');
 assert.equal(r.snapshot().vendorFeatureUsages[0].itemUsages[0][0],0xff000002);
 assert.equal(captureSchema.safeParse(r.snapshot()).success,true);
});
test('synchronous feature-read failures retain one safe error frame and exact thrown identity',()=>{
 const d=device(),error=new DOMException('private native failure message','InvalidStateError');let calls=0;
 d.receiveFeatureReport=()=>{calls++;throw error;};const original=d.receiveFeatureReport,r=createProtocolRecorder(d);r.setLabel('Read actual settings');
 assert.throws(()=>d.receiveFeatureReport(0),value=>value===error);const recorded=r.snapshot();
 assert.equal(calls,1);assert.equal(recorded.frames.length,1);assert.deepEqual({...recorded.frames[0],elapsedMs:0},{sequence:0,elapsedMs:0,operation:'receiveFeatureReport',reportId:0,label:'Read actual settings',status:'error',hex:'',errorName:'InvalidStateError'});
 assert.equal(captureSchema.safeParse(recorded).success,true);assert.doesNotMatch(JSON.stringify(recorded),/private native failure message|stack|cause/);
 r.stop();assert.equal(d.receiveFeatureReport,original);assert.throws(()=>d.receiveFeatureReport(0),value=>value===error);assert.equal(calls,2);assert.equal(r.snapshot().frames.length,1);
});
test('stopping inside a synchronous feature read and foreign receivers cannot append error frames',()=>{
 const d=device(),error=new Error('private failure');let recorder;
 d.receiveFeatureReport=function(){if(this===d)recorder.stop();throw error;};recorder=createProtocolRecorder(d);const wrapper=d.receiveFeatureReport;
 assert.throws(()=>wrapper.call({},0),value=>value===error);assert.equal(recorder.snapshot().frames.length,0);assert.equal(recorder.active,true);
 assert.throws(()=>d.receiveFeatureReport(0),value=>value===error);assert.equal(recorder.active,false);assert.equal(recorder.snapshot().frames.length,0);
});
test('synchronous feature failures cannot bypass standard-report filtering or unsafe error-name removal',()=>{
 const d=device();d.collections.push({usagePage:1,usage:2,inputReports:[],outputReports:[],featureReports:[report(1)],children:[]});
 const error=new Error('private message');error.name='unsafe name with private content';d.receiveFeatureReport=()=>{throw error;};const r=createProtocolRecorder(d);
 try{assert.throws(()=>d.receiveFeatureReport(1),value=>value===error);assert.equal(r.snapshot().frames.length,0);assert.throws(()=>d.receiveFeatureReport(0),value=>value===error);assert.equal(r.snapshot().frames.length,1);assert.equal(r.snapshot().frames[0].errorName,'Error');assert.doesNotMatch(JSON.stringify(r.snapshot()),/private|unsafe name/);}finally{r.stop();}
});
test('recording error-name sanitization cannot replace even a falsy or hostile original exception',()=>{
 const hostile={};Object.defineProperty(hostile,'name',{get(){throw new Error('private getter failure');}});
 for(const error of [hostile,undefined,null,false,0,''])for(const method of ['sendReport','sendFeatureReport','receiveFeatureReport']){
  const d=device();d[method]=()=>{throw error;};const r=createProtocolRecorder(d);try{
   let caught=false;try{if(method==='receiveFeatureReport')d[method](0);else d[method](0,Uint8Array.of(7));}catch(actual){caught=true;assert.equal(actual,error);}
   assert.equal(caught,true);assert.equal(r.snapshot().frames.length,1);assert.equal(r.snapshot().frames[0].errorName,'Error');assert.doesNotMatch(JSON.stringify(r.snapshot()),/private getter failure/);
  }finally{r.stop();}
 }
});
test('a synchronous read-error export remains submission-valid and exactly replayable offline',async()=>{
 const d=device(),error=new DOMException('private driver text','NotAllowedError');d.receiveFeatureReport=()=>{throw error;};const recorder=createProtocolRecorder(d,{sourceOrigin:'https://synthetic.test'});
 try{assert.throws(()=>d.receiveFeatureReport(0),value=>value===error);}finally{recorder.stop();}
 const capture=captureSubmissionSchema.parse({consent:true,consentVersion:'protocol-capture-v1',capture:recorder.snapshot()}).capture,captureSource=JSON.stringify(capture);
 const {device:virtual,replay}=createCaptureReplay({captureSource,evidenceManifest:{format:'driverless-capture-replay-evidence',version:1,sourceSha256:createHash('sha256').update(captureSource).digest('hex'),captureId:capture.captureId,model:'Synthetic capture regression',firmware:'unknown',connection:'unknown',scope:['One synthetic failed receive call'],provenanceReference:'Synthetic test; no hardware provenance'}});
 try{await virtual.open();await assert.rejects(virtual.receiveFeatureReport(0),value=>value.name==='NotAllowedError'&&value.recordedFailure&&value.captureSequence===0);assert.equal(replay.assertComplete(),true);assert.equal(replay.transcript.length,1);assert.equal(replay.transcript[0].hex,'');assert.doesNotMatch(JSON.stringify(replay.transcript),/private driver text/);}finally{await virtual.close();}
});
