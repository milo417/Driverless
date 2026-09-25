import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureDiff, main } from '../../scripts/research/capture-diff.mjs';

function fixture() {
  return { format:'driverless-hid-capture',version:1,captureId:'cc794a77-3536-45bf-a9a1-74dd548a8a00',
    startedAt:'2026-09-08T00:00:00.000Z',sourceOrigin:'http://localhost',stopReason:'manual',
    device:{vendorId:1,productId:2,collections:[{path:'0',usagePage:65535,usage:0,input:[],output:[],feature:[{id:0,items:[{size:8,count:5}]}]}]},
    frames:['000164ff00','0002c8ff00','0002c8ff01'].map((hex,sequence)=>({sequence,elapsedMs:sequence,operation:'sendFeatureReport',reportId:0,label:`manual ${sequence}`,status:'ok',hex})) };
}
const raw = value => Buffer.from(JSON.stringify(value));
const compare = (capture, sequences=[0,1]) => captureDiff(raw(capture), sequences);

test('explicit two/three-frame comparison reports offsets and contiguous regions without units or parameters',()=>{
  const capture=fixture(), bytes=raw(capture), before=Buffer.from(bytes);
  const result=captureDiff(bytes,[2,0,1]);
  assert.deepEqual(bytes,before);assert.deepEqual(capture,fixture());
  assert.equal(result.artifactSha256,createHash('sha256').update(bytes).digest('hex'));
  assert.equal(result.captureId,capture.captureId);assert.deepEqual(result.selectedSequences,[2,0,1]);
  assert.deepEqual(result.selectedFrames,[{sequence:2,label:'manual 2'},{sequence:0,label:'manual 0'},{sequence:1,label:'manual 1'}]);
  assert.deepEqual(result.byteDifferences[1],{offset:1,changed:true,values:[{sequence:2,value:2},{sequence:0,value:1},{sequence:1,value:2}]});
  assert.deepEqual(result.changedRegions.map(r=>[r.startOffset,r.endOffsetExclusive]),[[1,3],[4,5]]);
  assert.equal(result.byteDifferences.length,5);assert.equal(result.byteDifferences[0].changed,false);
  assert.equal(result.evidenceKind,'observed-byte-differences-only');
  assert.match(result.limitations,/No command meaning, parameter, unit, checksum, writable capability, or send\/reply association is inferred/);
  assert.deepEqual(Object.keys(result),['format','version','evidenceKind','limitations','artifactSha256','captureId','selectedSequences','selectedFrames','operation','reportId','byteLength','offsetConvention','byteDifferences','changedRegions']);
  const spaced=JSON.stringify(capture,null,2);
  assert.notEqual(captureDiff(spaced,[0,1]).artifactSha256,result.artifactSha256);
});

test('identical bytes produce an empty region list, and labels never imply semantics',()=>{
  const capture=fixture();capture.frames[1].hex=capture.frames[0].hex;capture.frames[0].label='DPI 100 Hz 200 checksum writable';
  const result=compare(capture);assert.deepEqual(result.changedRegions,[]);assert.ok(result.byteDifferences.every(row=>!row.changed));
  assert.equal(result.selectedFrames[0].label,capture.frames[0].label);assert.match(result.limitations,/not verified interpretations/);
});

test('rejects missing, duplicate, fractional, negative and out-of-range sequence selections',()=>{
  for(const sequences of [[],[0],[0,0],[0,3],[0,-1],[0,1.5],[0,256],[0,NaN],['0',1],null])assert.throws(()=>compare(fixture(),sequences));
});

test('rejects active capture, selected errors/pending, mixed transport/report/length and empty frames',()=>{
  for(const mutate of [c=>c.stopReason='active',c=>c.frames[1].status='error',c=>c.frames[1].status='pending',c=>c.frames[1].errorName='Error',
    c=>c.frames[1].operation='receiveFeatureReport',c=>{c.device.collections[0].feature.push({id:1,items:[{size:8,count:5}]});c.frames[1].reportId=1;},
    c=>c.frames[1].hex='00',c=>c.frames.forEach(f=>f.hex='')]) {
    const capture=fixture();mutate(capture);assert.throws(()=>compare(capture));
  }
});

test('schema validation rejects standard/shared reports, malformed descriptors, frames and JSON',()=>{
  for(const mutate of [c=>c.device.collections[0].usagePage=1,c=>c.device.collections.push({...structuredClone(c.device.collections[0]),path:'1',usagePage:1}),
    c=>c.frames[1].sequence=2,c=>c.frames[1].hex='zz',c=>c.frames[1].hex='ABCDEF',c=>c.frames[1].hex='0',c=>c.frames[1].label='bad\nlabel',
    c=>c.extra='unknown',c=>c.device.collections[0].feature[0].items[0].size=-1]) {
    const capture=fixture();mutate(capture);assert.throws(()=>compare(capture),/schema/);
  }
  for(const value of ['{',Buffer.from([0xff]),Buffer.alloc(786433),42])assert.throws(()=>captureDiff(value,[0,1]));
});

test('pure comparison never invokes browser/HID/network APIs',()=>{
  const originalFetch=globalThis.fetch, originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const forbidden=()=>{throw new Error('External I/O is forbidden');};
  try {
    globalThis.fetch=forbidden;Object.defineProperty(globalThis,'navigator',{configurable:true,get:forbidden});
    assert.equal(compare(fixture()).byteLength,5);
  }finally{globalThis.fetch=originalFetch;if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete globalThis.navigator;}
});

test('CLI creates deterministic output, preserves source, and refuses overwrite and malformed arguments',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'driverless-capture-diff-'));
  try{
    const input=join(directory,'capture.json'),output=join(directory,'nested','diff.json');const bytes=raw(fixture());await writeFile(input,bytes);
    const args=['--capture',input,'--sequences','0,1','--output',output];
    const expected=await main(args);assert.deepEqual(JSON.parse(await readFile(output,'utf8')),expected);assert.deepEqual(await readFile(input),bytes);
    await assert.rejects(main(args),/EEXIST/);
    await assert.rejects(main(['--capture',input,'--sequences','0,1','--output',input]),/source capture/);
    const link=join(directory,'alias.json');await symlink(input,link);
    await assert.rejects(main(['--capture',input,'--sequences','0,1','--output',link]),/EEXIST/);assert.deepEqual(await readFile(input),bytes);
    for(const sequences of ['0','0,0','0,01','0,1.0','0, 1','0,256','-1,0','0,1,'])await assert.rejects(main(['--capture',input,'--sequences',sequences,'--output',join(directory,'bad.json')]));
    await assert.rejects(readFile(join(directory,'bad.json')),/ENOENT/);
    await assert.rejects(main([...args,'--upload','https://example.com']));await assert.rejects(main([...args,'--capture',input]));await assert.rejects(main(['--capture']));
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('accepts sequence 255 and 120-character labels while enforcing size boundaries',()=>{
  const capture=fixture();capture.frames=Array.from({length:256},(_,sequence)=>({...capture.frames[0],sequence,label:'x'.repeat(120)}));
  assert.deepEqual(compare(capture,[0,255]).selectedSequences,[0,255]);
  capture.frames[255].label+='x';assert.throws(()=>compare(capture,[0,255]),/schema/);
  const large=fixture();large.frames[0].hex='00'.repeat(4096);large.frames[1].hex='01'.repeat(4096);
  assert.equal(compare(large).byteLength,4096);
  large.frames[1].hex+='00';assert.throws(()=>compare(large),/schema/);
});
