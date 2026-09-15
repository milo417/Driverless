import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const vite = await createServer({root:fileURLToPath(new URL('..', import.meta.url)), configFile:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false}});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/glorious-codec.ts');
const candidates = await vite.ssrLoadModule('/lib/protocols/glorious-candidates.ts');
const {createGloriousSession,matchGloriousAdapter}=await vite.ssrLoadModule('/lib/protocols/glorious-session.ts');
const registry=await vite.ssrLoadModule('/lib/protocols/registry.ts');
const {groupSelectedFeatureInterfaces}=await vite.ssrLoadModule('/lib/protocols/hid-feature-group.ts');
const {retainedMouseSessionsFor,closeRetainedMouseSessions}=await vite.ssrLoadModule('/lib/protocols/session-cleanup.ts');
const commands=await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const actions=await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
function fixture() {
  const block = Uint8Array.from({length:123},(_,i)=>(i * 23 + 17) & 255);
  block[2]=4; block[3]=0x26; block.set([0,7,15,31,199,219],5);
  return block;
}
test('official Eternal field inverse and 10000/10100 DPI boundary',()=>{
  const parsed=codec.decodeGloriousEternalResearchBlock(fixture());
  assert.deepEqual(parsed.stages.map(s=>s.dpi),[50,400,800,1600,10000,12000]);
  assert.equal(parsed.selectedStage,2); assert.equal(parsed.pollingHz,1000); assert.equal(parsed.runtimeEligible,false);
  for(const [dpi,code] of [[50,0],[10000,199],[10100,200],[12000,219]]) assert.equal(codec.gloriousEternalDpiCode(dpi),code);
  for(const dpi of [0,49,75,10050,12050,NaN,Infinity,16000]) assert.throws(()=>codec.gloriousEternalDpiCode(dpi));
});
test('research patch preserves every unrelated byte, disabled masks, colors, debounce and reserved data',()=>{
  const source=fixture(); const original=source.slice();
  for(const [change,offset,value] of [[{kind:'dpi-stage',stage:2,dpi:10100},6,200],[{kind:'polling',hz:250},2,2]]) {
    const patched=codec.patchGloriousEternalResearchBlock(source,change);
    for(let i=0;i<source.length;i++) assert.equal(patched[i],i===offset?value:original[i]);
    assert.deepEqual(source,original);
  }
  assert.deepEqual(codec.patchGloriousEternalResearchBlock(source,{kind:'polling',hz:1000}),source);
});
test('Buffer subviews remain unchanged through research decode and patch',()=>{
  const backing=Buffer.alloc(149,0xa5); backing.set(fixture(),13);
  const source=backing.subarray(13,136); const original=Buffer.from(backing);
  const decoded=codec.decodeGloriousEternalResearchBlock(source);
  decoded.bytes[0]^=0xff;
  assert.deepEqual(backing,original);
  for(const [change,offset,value] of [[{kind:'dpi-stage',stage:2,dpi:10100},6,200],[{kind:'polling',hz:250},2,2]]) {
    const patched=codec.patchGloriousEternalResearchBlock(source,change);
    for(let i=0;i<source.length;i++) assert.equal(patched[i],i===offset?value:original[13+i]);
    patched[122]^=0xff;
    assert.deepEqual(backing,original);
  }
  source[122]^=0xff;
  assert.equal(decoded.bytes[122],original[135]);
});
test('invalid research blocks and stages fail without returning a patch',()=>{
  for(const length of [0,122,124,519,520]) assert.throws(()=>codec.decodeGloriousEternalResearchBlock(new Uint8Array(length)));
  for(const stage of [0,7,1.5,NaN]) assert.throws(()=>codec.patchGloriousEternalResearchBlock(fixture(),{kind:'dpi-stage',stage,dpi:800}));
  for(const value of [0,0x07,0x76]) {const bytes=fixture();bytes[3]=value;assert.throws(()=>codec.decodeGloriousEternalResearchBlock(bytes));}
  for(const value of [0,5,255]) {const bytes=fixture();bytes[2]=value;assert.throws(()=>codec.decodeGloriousEternalResearchBlock(bytes));}
  assert.throws(()=>codec.patchGloriousEternalResearchBlock(fixture(),{kind:'polling',hz:8000}));
});
// audits/glorious/AUDIT.json. FIX_SPEC BLOCKED-02 named this decoder: it calls the WRITE
// encoder's range validator purely for the side effect of throwing — the same defect as
// ABKO, found twice independently. The decisive fact is that Glorious CORE 2.1.21 has no
// read path for this record at all: the write formula outBuffer[8 + 5 + i] appears exactly
// once in its app source and no inverse appears anywhere in the six JS files above 20 KB,
// and handleDeviceMessage only handles the profile notification and the shortcut key. So
// every read-side limit here is this build's own — the vendor imposes none, never reading.
test('an Eternal value this build cannot read is reported, not thrown away',()=>{
  // The 123-byte length and the record identity stay fatal.
  for(const length of [0,122,124]) assert.throws(()=>codec.readGloriousEternalResearchBlock(new Uint8Array(length)),/must contain exactly 123 bytes/);

  // block[3] carries the count in the low nibble and the selected stage in the high one.
  const meta=fixture();meta[3]=0x07;
  const metaReading=codec.readGloriousEternalResearchBlock(meta);
  assert.equal(metaReading.issues.length,1);
  assert.equal(metaReading.issues[0].field,'stage-metadata');
  assert.match(metaReading.issues[0].reason,/7 stages/);
  assert.deepEqual(metaReading.stages,[],'the table is withheld whole, never shortened');
  assert.deepEqual([...metaReading.bytes],[...meta],'the record is preserved verbatim');
  assert.throws(()=>codec.decodeGloriousEternalResearchBlock(meta),/Invalid Eternal stage metadata\./);

  const rate=fixture();rate[2]=5;
  const rateReading=codec.readGloriousEternalResearchBlock(rate);
  assert.equal(rateReading.issues[0].field,'polling-code');
  assert.equal(rateReading.pollingHz,undefined,'no rate is substituted for an unknown code');
  assert.throws(()=>codec.decodeGloriousEternalResearchBlock(rate),/Unsupported Eternal polling code\./);

  // The fixture's last code is 219, which computes exactly 12000 — the ceiling. 220 is the
  // first code above it, and the ceiling is the only condition the round-trip can still
  // fail: the inverse formula yields whole 50s below 10000 and whole 100s above.
  assert.equal(codec.readGloriousEternalResearchBlock(fixture()).issues.length,0,'219 -> 12000 is readable');
  const dpi=fixture();dpi[5+5]=220;
  const dpiReading=codec.readGloriousEternalResearchBlock(dpi);
  assert.equal(dpiReading.issues[0].field,'dpi');
  assert.equal(dpiReading.issues[0].stage,6);
  assert.match(dpiReading.issues[0].reason,/12100/);
  assert.deepEqual(dpiReading.stages,[]);
  assert.throws(()=>codec.decodeGloriousEternalResearchBlock(dpi),/Unsupported Eternal DPI\./);

  // The encoder is untouched: every write-side range and step check still holds.
  for(const value of [0,49,12050,12100,800.5]) assert.throws(()=>codec.gloriousEternalDpiCode(value));
  assert.equal(codec.gloriousEternalDpiCode(12000),219);
});

test('historical research identity facts alone never grant runtime access',()=>{
  const c=candidates.GLORIOUS_ETERNAL_RESEARCH_CANDIDATE;
  assert.equal(c.vendorId,0x3794);assert.equal(c.productId,0xa000);assert.equal(c.runtimeEligible,false);
  for(const descriptor of [null,{},c,{...c,collections:[c.endpoints.profileData,c.endpoints.profileQuery]}]) assert.equal(candidates.gloriousRuntimeEligible(descriptor),false);
});

const report=(reportId,reportCount)=>({reportId,items:[{reportSize:8,reportCount}]});
const collection=(usagePage,feature)=>({usagePage,usage:1,featureReports:[feature],inputReports:[],outputReports:[],children:[]});
function channels(){return [collection(0xff01,report(4,519)),collection(0xff00,report(5,5))];}
// Independent source-derived synthetic records, not physical captures. Receive
// headers remain opaque: no invented status or profile echo is used by tests.
function profilePayload(profile=1){
  const payload=Uint8Array.from({length:519},(_,i)=>(i*13+profile*7)&255);
  payload.set(fixture(),7);payload[7]=100;payload[8]=24;
  payload[9]=profile+1;
  return payload;
}
class Device extends EventTarget {
  vendorId=0x3794;productId=0xa000;productName='Synthetic Eternal';collections=channels();opened=false;opens=0;closes=0;
  sends=[];reads=0;profile=1;prefix=false;profiles=[1,2,3].map(profilePayload);onSend;onReceive;
  async open(){this.opens++;this.opened=true;}
  async close(){this.closes++;this.opened=false;}
  async sendFeatureReport(id,source){
    const data=Uint8Array.from(new Uint8Array(source.buffer,source.byteOffset,source.byteLength));this.sends.push({id,data});
    if(this.onSend)return this.onSend(id,data);
    this.respond(id,data);
  }
  respond(id,data){
    if(id===5){assert.equal(data.length,5);assert.deepEqual([...data.slice(1)],[0,0,0,0]);this.profile=(data[0]-1)/16;assert.ok([1,2,3].includes(this.profile));}
    else {
      assert.equal(id,4);assert.equal(data.length,519);assert.equal(data[0],this.profile*16+1);assert.equal(data[2],123);
      assert.deepEqual([...data.slice(3,7)],[0,0,0,0]);assert.ok(data.slice(130).every(x=>x===0));
      this.profiles[this.profile-1].set(data.slice(7,130),7);
    }
  }
  async receiveFeatureReport(id){
    assert.equal(id,4);this.reads++;
    if(this.onReceive)return this.onReceive(id);
    return this.reply();
  }
  reply(){
    const payload=this.profiles[this.profile-1];
    const data=this.prefix?Uint8Array.from([4,...payload]):Uint8Array.from(payload);
    // Exercise DataView offsets: no decoder may read before/after this view.
    const backing=new Uint8Array(data.length+11);backing.set(data,5);
    return new DataView(backing.buffer,5,data.length);
  }
}
const sessionFor=(device,extra={})=>createGloriousSession(device,{confirmRead:true,timeoutMs:50,...extra});
const mutations=device=>device.sends.filter(row=>row.id===4);
test('one chooser selection routes split Glorious Feature interfaces and either unplug closes the session',async()=>{
  const data=new Device(),query=new Device();data.collections=[channels()[0]];query.collections=[channels()[1]];
  query.onSend=(id,bytes)=>{assert.equal(id,5);data.respond(id,bytes);};
  query.receiveFeatureReport=()=>{throw new Error('The query interface must not receive profile-data GETs');};
  const choices=registry.prepareMouseChooserSelection([query,data]);const group=choices[0];
  assert.notEqual(group,data);assert.notEqual(group,query);assert.equal(registry.matchRuntimeAdapter(group).adapterId,'glorious-eternal-config');
  assert.equal(data.opens+query.opens,0);
  const hidApi=new EventTarget(),s=registry.createMouseSession(group,{confirmRead:true,hidApi});
  await s.connect();assert.equal(data.opens,1);assert.equal(query.opens,1);
  await s.setSettingGroup('gloriousStoredProfile',{profile:2},{confirm:true});
  const after=await s.setDpiStage(2,12000,{confirm:true});assert.equal(after.dpiStageControls.stages[1].value,12000);
  assert.ok(query.sends.every(item=>item.id===5));assert.ok(data.sends.every(item=>item.id===4));
  const unplug=new Event('disconnect');Object.defineProperty(unplug,'device',{value:query});hidApi.dispatchEvent(unplug);
  await assert.rejects(s.read(),/disconnected/);await s.disconnect();assert.equal(data.opened,false);assert.equal(query.opened,false);
  assert.equal(data.closes,1);assert.equal(query.closes,1);
});
test('reselecting split interfaces keeps failed-close cleanup while distinct objects and report routes stay separate',async()=>{
  const data=new Device(),query=new Device();data.collections=[channels()[0]];query.collections=[channels()[1]];
  query.onSend=(id,bytes)=>data.respond(id,bytes);
  const group=registry.prepareMouseChooserSelection([query,data])[0],s=sessionFor(group);await s.connect();
  const retained=retainedMouseSessionsFor(group);retained.add(s);
  const finishClose=data.close.bind(data);let refuse=true;
  data.close=async()=>{if(refuse)throw new Error('Data close failed');await finishClose();};
  await assert.rejects(closeRetainedMouseSessions(retained),/could not be closed/);
  assert.equal(data.opened,true);assert.equal(retained.size,1);
  const reselected=registry.prepareMouseChooserSelection([data,query])[0];
  assert.equal(reselected,group);assert.equal(retainedMouseSessionsFor(reselected),retained);
  assert.equal(groupSelectedFeatureInterfaces([data,query],new Map([[5,query],[4,data]])),group);
  assert.notEqual(groupSelectedFeatureInterfaces([data,query],new Map([[4,query],[5,data]])),group);
  const otherData=new Device(),otherQuery=new Device();otherData.collections=[channels()[0]];otherQuery.collections=[channels()[1]];
  assert.notEqual(registry.prepareMouseChooserSelection([otherData,otherQuery])[0],group);
  refuse=false;await closeRetainedMouseSessions(retainedMouseSessionsFor(reselected));
  assert.equal(data.opened,false);assert.equal(retained.size,0);
  const replacement=sessionFor(reselected);await replacement.connect();await replacement.disconnect();
});
test('split-interface opening rolls back only interfaces it opened and ambiguous owners are not grouped',async()=>{
  const data=new Device(),query=new Device();data.collections=[channels()[0]];query.collections=[channels()[1]];
  query.open=async()=>{throw new Error('Query open failed');};
  const group=registry.prepareMouseChooserSelection([data,query])[0],s=sessionFor(group);
  await assert.rejects(s.connect(),/open failed/);await s.disconnect();assert.equal(data.opened,false);assert.equal(data.closes,1);
  const duplicate=new Device();duplicate.collections=[channels()[0]];
  assert.deepEqual(registry.prepareMouseChooserSelection([data,query,duplicate]),[data,query,duplicate]);
  const other=new Device();other.productId=0xffff;
  assert.deepEqual(registry.prepareMouseChooserSelection([data,other]),[data,other]);
});
test('exact Eternal paired collections register one adapter without I/O or joining devices',async()=>{
  const d=new Device();assert.equal(matchGloriousAdapter(d).adapterId,'glorious-eternal-config');
  assert.equal(registry.resolveMouseDriver(d).driver.id,'glorious');
  assert.equal(d.sends.length,0);assert.equal(d.opens,0);
  for(const alter of [x=>x.productId++,x=>x.vendorId++,x=>x.productId='40960',x=>x.collections.pop(),x=>x.collections.reverse().pop(),x=>x.collections.push(x.collections[0]),x=>x.collections[0].featureReports[0].items[0].reportCount=520,x=>x.collections[1].featureReports[0].items[0].reportCount=6,x=>x.collections[0].usagePage=0xff00,x=>x.collections[1].usage=2]){
    const x=new Device();alter(x);assert.equal(matchGloriousAdapter(x),null);
  }
  for(const channel of channels())assert.equal(matchGloriousAdapter({...d,collections:[channel]}),null);
  const s=registry.createMouseSession(d,{confirmRead:true});await s.disconnect();assert.equal(d.opens,0);
});

test('grouped interfaces revalidate replaced descriptors, identities and report owners before I/O',async()=>{
  for(const fault of ['descriptor','identity','route']){
    const data=new Device(),query=new Device();data.collections=[channels()[0]];query.collections=[channels()[1]];
    query.onSend=(id,bytes)=>data.respond(id,bytes);
    const group=registry.prepareMouseChooserSelection([data,query])[0],s=sessionFor(group);
    await s.connect();const sends=data.sends.length+query.sends.length,reads=data.reads+query.reads;
    if(fault==='descriptor')query.collections=[];
    if(fault==='identity')query.productId=0xa001;
    if(fault==='route')[data.collections,query.collections]=[query.collections,data.collections];
    try{
      assert.equal(matchGloriousAdapter(group),null,fault);
      await assert.rejects(s.read(),/identity|descriptor/i);
      assert.equal(data.sends.length+query.sends.length,sends);
      assert.equal(data.reads+query.reads,reads);
    }finally{await s.disconnect();}
    assert.equal(data.opened,false);assert.equal(query.opened,false);
  }
});
test('one chooser selection routes split Glorious Feature interfaces and either unplug closes the session',async()=>{
  const data=new Device(),query=new Device();data.collections=[channels()[0]];query.collections=[channels()[1]];
  query.onSend=(id,bytes)=>{assert.equal(id,5);data.respond(id,bytes);};
  query.receiveFeatureReport=()=>{throw new Error('The query interface must not receive profile-data GETs');};
  const choices=registry.prepareMouseChooserSelection([query,data]);const group=choices[0];
  assert.notEqual(group,data);assert.notEqual(group,query);assert.equal(registry.matchRuntimeAdapter(group).adapterId,'glorious-eternal-config');
  assert.equal(data.opens+query.opens,0);
  const hidApi=new EventTarget(),s=registry.createMouseSession(group,{confirmRead:true,hidApi});
  await s.connect();assert.equal(data.opens,1);assert.equal(query.opens,1);
  await s.setSettingGroup('gloriousStoredProfile',{profile:2},{confirm:true});
  const after=await s.setDpiStage(2,12000,{confirm:true});assert.equal(after.dpiStageControls.stages[1].value,12000);
  assert.ok(query.sends.every(item=>item.id===5));assert.ok(data.sends.every(item=>item.id===4));
  const unplug=new Event('disconnect');Object.defineProperty(unplug,'device',{value:query});hidApi.dispatchEvent(unplug);
  await assert.rejects(s.read(),/disconnected/);await s.disconnect();assert.equal(data.opened,false);assert.equal(query.opened,false);
  assert.equal(data.closes,1);assert.equal(query.closes,1);
});
test('split-interface opening rolls back only interfaces it opened and ambiguous owners are not grouped',async()=>{
  const data=new Device(),query=new Device();data.collections=[channels()[0]];query.collections=[channels()[1]];
  query.open=async()=>{throw new Error('Query open failed');};
  const group=registry.prepareMouseChooserSelection([data,query])[0],s=sessionFor(group);
  await assert.rejects(s.connect(),/open failed/);await s.disconnect();assert.equal(data.opened,false);assert.equal(data.closes,1);
  const duplicate=new Device();duplicate.collections=[channels()[0]];
  assert.deepEqual(registry.prepareMouseChooserSelection([data,query,duplicate]),[data,query,duplicate]);
  const other=new Device();other.productId=0xffff;
  assert.deepEqual(registry.prepareMouseChooserSelection([data,other]),[data,other]);
});
test('report codec validates lengths and signature and preserves source bytes including all 123 record bytes',()=>{
  const payload=profilePayload();const original=payload.slice();
  const snapshot=codec.decodeGloriousEternalReport(new DataView(payload.buffer),1);
  const {frame,expected}=codec.encodeGloriousEternalWrite(snapshot,{kind:'dpi-stage',stage:2,dpi:10100});
  assert.equal(frame.length,519);assert.deepEqual([...frame.slice(0,7)],[17,0,123,0,0,0,0]);
  for(let i=0;i<519;i++)assert.equal(expected.payload[i],i===13?200:original[i]);
  assert.deepEqual(frame.slice(7,130),expected.block);assert.deepEqual(payload,original);
  snapshot.block[122]^=255;assert.equal(expected.block[122],original[129]);
  for(const length of [0,123,518,520,521])assert.throws(()=>codec.decodeGloriousEternalReport(new DataView(new Uint8Array(length).buffer),1));
  const bad=payload.slice();bad[7]=99;assert.throws(()=>codec.decodeGloriousEternalReport(new DataView(bad.buffer),1),/record/);
});
test('connect publishes explicit stored-profile settings without guessing active profile or DPI',async()=>{
  for(const prefix of [false,true]){
    const d=new Device();d.prefix=prefix;const s=sessionFor(d);const state=await s.connect();
    assert.equal(state.hardwareVerified,false);assert.equal(state.dpi,undefined);assert.equal(state.activeDpiStage,undefined);assert.equal(state.telemetry,undefined);
    assert.equal(state.settingsTarget,'stored-profile:1');
    assert.equal(state.settingGroups[0].fields[0].current,1);assert.match(state.settingGroups[0].description.en,/without activating/);
    assert.equal(state.dpiStageControls.values.length,220);assert.equal(state.dpiStageControls.stages[1].value,400);
    assert.equal(d.reads,2);assert.equal(mutations(d).length,0);
    await assert.rejects(s.setDpi(800,{confirm:true}),/active.*profile/);await s.disconnect();
  }
});
test('DPI and polling edits use independent complete readback and preserve opaque bytes, other stages and other profiles',async()=>{
  const d=new Device();const original=structuredClone(d.profiles);const s=sessionFor(d);await s.connect();
  const a=await s.setDpiStage(2,10100,{confirm:true});assert.equal(a.dpiStageControls.stages[1].value,10100);
  const b=await s.setPollingRate(1000,{confirm:true});assert.equal(b.pollingRate.current,1000);
  assert.equal(a.settingsTarget,'stored-profile:1');assert.equal(b.settingsTarget,a.settingsTarget);
  assert.equal(mutations(d).length,2);assert.equal(d.reads,10);
  for(let i=0;i<519;i++)assert.equal(d.profiles[0][i],i===13?200:i===9?4:original[0][i]);
  assert.deepEqual(d.profiles.slice(1),original.slice(1));
  await s.disconnect();
});
test('profile selection reads explicit slots 1–3 and copies drafts without activating or writing profiles',async()=>{
  const d=new Device();const s=sessionFor(d);await s.connect();const values={profile:2};
  const pending=s.setSettingGroup('gloriousStoredProfile',values,{confirm:true});values.profile=3;
  const selected=await pending;assert.equal(selected.settingGroups[0].fields[0].current,2);assert.equal(selected.settingsTarget,'stored-profile:2');assert.equal(mutations(d).length,0);
  assert.equal(d.sends.at(-1).data[0],33);
  const edited=await s.setDpiStage(3,12000,{confirm:true});assert.equal(edited.settingsTarget,selected.settingsTarget);assert.equal(d.profiles[1][14],219);assert.equal(d.profiles[0][14],15);
  const next=await s.setSettingGroup('gloriousStoredProfile',{profile:3},{confirm:true});assert.equal(next.settingGroups[0].fields[0].current,3);assert.equal(next.settingsTarget,'stored-profile:3');
  assert.equal(d.sends.at(-1).data[0],49);await s.disconnect();
});
test('invalid values and missing consent send nothing, while no-op checks fresh state without a write',async()=>{
  const d=new Device();const s=sessionFor(d);await s.connect();const before=d.sends.length;
  await assert.rejects(s.setDpiStage(2,800));
  for(const dpi of [0,75,10050,12100,NaN,Infinity])await assert.rejects(s.setDpiStage(2,dpi,{confirm:true}));
  for(const stage of [0,7,1.5,NaN])await assert.rejects(s.setDpiStage(stage,800,{confirm:true}));
  for(const hz of [0,8000,NaN,true])await assert.rejects(s.setPollingRate(hz,{confirm:true}));
  for(const values of [{},null,[],{profile:4},{profile:true},{profile:1,other:2}])await assert.rejects(s.setSettingGroup('gloriousStoredProfile',values,{confirm:true}));
  assert.equal(d.sends.length,before);await s.setDpiStage(2,400,{confirm:true});assert.equal(d.reads,4);assert.equal(mutations(d).length,0);
  await s.disconnect();
});
test('stale, queued and changed-target drafts cannot send a second configuration write',async()=>{
  for(const fault of ['stale','queued','profile']){
    const d=new Device();const s=sessionFor(d);await s.connect();
    if(fault==='stale'){d.profiles[0][129]^=1;await assert.rejects(s.setPollingRate(1000,{confirm:true}),/changed/);assert.equal(mutations(d).length,0);}
    else {
      const a=fault==='queued'?s.setPollingRate(1000,{confirm:true}):s.setSettingGroup('gloriousStoredProfile',{profile:2},{confirm:true});
      const b=s.setDpiStage(2,800,{confirm:true});const results=await Promise.allSettled([a,b]);
      assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');assert.equal(mutations(d).length,fault==='queued'?1:0);
    }
    await s.disconnect();
  }
});
test('ignored writes and any target, unrelated-record or opaque-payload drift fail without success publication',async()=>{
  for(const fault of ['ignored','target','record','outside']){
    const d=new Device();const s=sessionFor(d);await s.connect();let events=0;s.addEventListener('statechange',()=>events++);
    d.onSend=(id,data)=>{if(id===4){if(fault==='ignored')return;d.respond(id,data);d.profiles[0][fault==='target'?13:fault==='record'?129:518]^=1;}else d.respond(id,data);};
    await assert.rejects(s.setDpiStage(2,800,{confirm:true}),/readback mismatch/);assert.equal(events,0);assert.equal(mutations(d).length,1);
    await assert.rejects(s.read());await s.disconnect();
  }
});
test('failed or hanging transport and cancellation stop before publication and do not retry writes',async()=>{
  for(const fault of ['read','send','hang','cancel']){
    const d=new Device();const s=sessionFor(d);await s.connect();let events=0;s.addEventListener('statechange',()=>events++);
    if(fault==='read')d.onReceive=()=>Promise.reject(new Error('read failed'));
    else d.onSend=(id,data)=>{if(id===4){if(fault==='send')throw new Error('send failed');if(fault==='hang')return new Promise(()=>{});s.cancel();return;}d.respond(id,data);};
    await assert.rejects(s.setDpiStage(2,800,{confirm:true}),/failed|timed out|cancelled/);assert.equal(events,0);assert.ok(mutations(d).length<=1);await s.disconnect();
  }
});
// audits/glorious/AUDIT.json split this test's five faults into the two classes the method
// separates. signature (the 100/24 record identity), changing (a torn read) and short (a
// wrong reply length) are identity or framing and still reject. The dpi and poll faults are
// values the audit cleared; they moved to the degradation test above, which pins the
// stronger property — the device survives, the field is named, and no write is sent.
test('unknown records or changing reads never publish defaults or grant write controls',async()=>{
  for(const fault of ['signature','changing','short']){
    const d=new Device();
    if(fault==='signature')d.profiles[0][7]=0;
    if(fault==='changing')d.onReceive=()=>{d.profiles[0][500]++;return d.reply();};
    if(fault==='short')d.onReceive=()=>new DataView(new ArrayBuffer(100));
    const s=sessionFor(d);let events=0;s.addEventListener('statechange',()=>events++);await assert.rejects(s.connect());
    assert.equal(events,0);assert.equal(mutations(d).length,0);await s.disconnect();
  }
});
test('session ownership, unplug and close failures retain bounded cleanup',async()=>{
  const d=new Device();const api=new EventTarget();const s=sessionFor(d,{hidApi:api});await s.connect();
  const second=sessionFor(d);await assert.rejects(second.connect(),/already open/);await second.disconnect();assert.equal(d.opened,true);
  const event=new Event('disconnect');event.device=d;api.dispatchEvent(event);await assert.rejects(s.read(),/disconnected/);await s.disconnect();assert.equal(d.opened,false);
  const x=new Device();const a=sessionFor(x);await a.connect();let fail=true;x.close=async()=>{if(fail)throw new Error('close failed');x.opened=false;};
  await assert.rejects(a.disconnect(),/close failed/);const b=sessionFor(x);await assert.rejects(b.connect(),/already open/);await b.disconnect();
  fail=false;await a.disconnect();assert.equal(x.opened,false);
});
test('shared UI command contract dispatches selected profile and stored-stage edits end to end',async()=>{
  const d=new Device();const s=registry.createMouseSession(d,{confirmRead:true,timeoutMs:50});let state=await s.connect();
  const command={kind:'settingGroup',groupId:'gloriousStoredProfile',values:{profile:2}};
  assert.equal(commands.canDispatchHardwareCommand(state,s,command),true);
  state=await commands.performHardwareCommand(s,command);
  for(const [kind,value,target] of [['dpiStage',10100,2],['pollingRate',1000,undefined]]){
    assert.equal(actions.canDispatchHardwareWrite(state,s,kind,value,target),true);
    state=await actions.performHardwareWrite(s,kind,value,target);
  }
  assert.equal(state.settingGroups[0].fields[0].current,2);assert.equal(state.dpiStageControls.stages[1].value,10100);
  assert.equal(state.pollingRate.current,1000);assert.equal(actions.canApplyHardwareValue(state,'dpiStage',10050,2),false);
  await s.disconnect();
});

test('a Glorious stored profile with an unreadable value stays connected and read-only',async()=>{
  // The block lives at payload offset 7, so block[n] is payload[7+n].
  for(const [label,mutate,feature,pattern] of [
    ['polling code',  p=>{p[9]=5;},     'polling-rate', /polling code 5/],
    ['stage metadata',p=>{p[10]=0x07;}, 'dpi',          /7 stages/],
    ['DPI ceiling',   p=>{p[12+5]=220;},'dpi',          /12100/],
    // The two faults that moved out of 'unknown records or changing reads', verbatim.
    ['stage 1 DPI code 255', p=>{p[12]=255;},'dpi',          /15600/],
    ['polling code 0',       p=>{p[9]=0;},   'polling-rate', /polling code 0/],
  ]){
    const data=new Device();
    for(const profile of data.profiles)mutate(profile);
    const s=sessionFor(data);
    let severed=0;s.addEventListener('disconnect',()=>{severed++;});
    try{
      const state=await s.connect();
      assert.equal(severed,0,`${label}: the device must survive`);
      assert.equal(state.writeMode,'read-only',label);
      const issue=(state.featureIssues??[]).find(row=>row.feature===feature);
      assert.ok(issue,`${label}: the field is named`);assert.equal(issue.kind,'limitation');assert.match(issue.message,pattern);
      if(feature==='polling-rate')assert.equal(state.pollingRate,undefined,'no rate is substituted');
      assert.equal(state.dpiStageControls,undefined,`${label}: the table is withheld whole`);
      const before=data.sends.length;
      await assert.rejects(s.setDpiStage(1,800,{confirm:true}),/read-only/,label);
      await assert.rejects(s.setPollingRate(1000,{confirm:true}),/read-only/,label);
      assert.equal(data.sends.length,before,`${label}: a read-only profile receives no write`);
      assert.equal(severed,0,`${label}: refusing a write must not disconnect`);
    }finally{await s.disconnect();}
  }
});

// decodeGloriousEternalResearchBlock used to rethrow `issues[0].strictMessage`, which
// scripts/decode-throw-scan.mjs can only record as that expression's source text: all three
// value messages were frozen as one opaque baseline entry and a fourth would have moved
// nothing. The strict entry now carries a literal per branch, and this pins each literal to
// the tolerant reader's own strictMessage so the two copies cannot drift apart.
test('the strict Eternal entry throws exactly what the tolerant read recorded',()=>{
  const faults=[['stage-metadata',block=>{block[3]=0x07;}],['polling-code',block=>{block[2]=5;}],['dpi',block=>{block[5+5]=220;}]];
  for(const [field,mutate] of faults){
    const block=fixture();mutate(block);
    const reading=codec.readGloriousEternalResearchBlock(block);
    assert.equal(reading.issues[0].field,field);
    assert.throws(()=>codec.decodeGloriousEternalResearchBlock(block),error=>{
      assert.equal(error.message,reading.issues[0].strictMessage,field);
      return true;
    });
  }
});
