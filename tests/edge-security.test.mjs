import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { CAPTURE_MAX_BODY, captureSubmissionSchema } from '../shared/protocol-capture-schema.mjs';

// Exercise the real Worker without loading Vinext's build-time router module.
// Only the unrelated SSR handler import is replaced with a response stub.
const source = (await readFile(process.env.EDGE_TEST_BASELINE || new URL('../worker/edge.ts',import.meta.url),'utf8'))
  .replace("from '../shared/protocol-capture-schema.mjs';", `from '${new URL('../shared/protocol-capture-schema.mjs',import.meta.url).href}';`)
  .replace("import handler from 'vinext/server/app-router-entry';", "const handler = {async fetch() {return new Response('<html>SSR</html>', {headers: {'content-type':'text/html'}});}};");
const output = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {default:worker,proxyApi} = await import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`);
const origin = 'https://mouselab.test';
const ctx = {waitUntil(){},passThroughOnException(){}};

function fixture() {
  const calls = [], objects = new Map();
  const env = {
    PUBLIC_ORIGIN:origin,BACKEND_ORIGIN:'http://mouselab-api.internal',
    ORIGIN_SHARED_SECRET:'test-origin-secret-000000000000000000000000',
    BACKUP_TOKEN:'test-backup-secret-000000000000000000000000',
    BACKEND:{async fetch(target,options) {
      assert.equal(this,env.BACKEND);
      calls.push({target:String(target),options});
      return new Response('{"ok":true}',{headers:{'Content-Type':'application/json','Set-Cookie':'private=1','Cache-Control':'public, max-age=3600'}});
    }},
    FILES:{async put(key,data) {objects.set(key,new Uint8Array(data));},async get(key) {
      const bytes=objects.get(key);
      return bytes ? {body:new Blob([bytes]).stream(),size:bytes.byteLength,httpEtag:'"fixture"'} : null;
    }},
  };
  return {env,calls,objects};
}

test('edge uses bound VPC fetch, replaces spoofed trusted headers, retains admin authorization',async()=>{
  const {env,calls}=fixture();
  const response=await proxyApi(new Request(origin+'/api/v1/admin/devices',{headers:{'cf-connecting-ip':'203.0.113.5','x-forwarded-for':'spoof','x-mouselab-client-ip':'spoof','x-mouselab-origin-token':'spoof',cookie:'session=spoof',authorization:'Bearer admin-test'}}),env);
  assert.equal(response.status,200);assert.equal(calls.length,1);
  const {target,options}=calls[0];
  assert.equal(target,'http://mouselab-api.internal/api/v1/admin/devices');
  assert.equal(options.headers.get('x-mouselab-origin-token'),env.ORIGIN_SHARED_SECRET);
  assert.equal(options.headers.get('x-mouselab-client-ip'),'203.0.113.5');
  assert.equal(options.headers.get('authorization'),'Bearer admin-test');
  for(const name of ['cookie','cf-connecting-ip','x-forwarded-for'])assert.equal(options.headers.has(name),false);
  assert.equal(options.redirect,'manual');
  assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.has('set-cookie'),false);
  assert.ok(!(await response.text()).includes(env.ORIGIN_SHARED_SECRET));
});

test('edge rejects cross-site writes before contacting the VPS',async()=>{
  const {env,calls}=fixture();
  for(const headers of [{},{Origin:'https://attacker.test'},{Origin:origin,'sec-fetch-site':'cross-site'}]) {
    assert.equal((await proxyApi(new Request(origin+'/api/v1/reports',{method:'POST',headers,body:'{}'}),env)).status,403);
  }
  assert.equal(calls.length,0);
  assert.equal((await proxyApi(new Request(origin+'/api/v1/reports',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'}),env)).status,200);
  assert.equal(calls.length,1);
  assert.equal(new TextDecoder().decode(calls[0].options.body),'{}');
});

test('edge enforces the API byte cap on streamed content without trusting Content-Length',async()=>{
  const {env,calls}=fixture();let cancelled=false;
  const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(65537));},cancel(){cancelled=true;}});
  const response=await proxyApi(new Request(origin+'/api/v1/reports',{method:'POST',duplex:'half',headers:{Origin:origin},body:stream}),env);
  assert.equal(response.status,413);assert.equal(cancelled,true);assert.equal(calls.length,0);
  const mismatch=await proxyApi(new Request(origin+'/api/v1/reports',{method:'POST',headers:{Origin:origin,'Content-Length':'1'},body:'{}'}),env);
  assert.equal(mismatch.status,400);assert.equal(calls.length,0);
});

test('private backups require a strong token, enforce actual stream length and round trip bytes',async()=>{
  const {env,objects}=fixture();
  const url=origin+'/internal/backups/mouselab-20260906T120000Z.dump';
  assert.equal((await worker.fetch(new Request(url),env,ctx)).status,401);
  assert.equal((await worker.fetch(new Request(url,{headers:{Authorization:'Bearer short'}}),{...env,BACKUP_TOKEN:'short'},ctx)).status,401);
  const headers={Authorization:`Bearer ${env.BACKUP_TOKEN}`};let cancelled=false;
  const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(2));},cancel(){cancelled=true;}});
  assert.equal((await worker.fetch(new Request(url,{method:'PUT',duplex:'half',headers:{...headers,'Content-Length':'1'},body:stream}),env,ctx)).status,400);
  assert.equal(cancelled,true);assert.equal(objects.size,0);
  assert.equal((await worker.fetch(new Request(url,{method:'PUT',headers:{...headers,'Content-Length':'33554433'},body:'x'}),env,ctx)).status,413);
  assert.equal((await worker.fetch(new Request(url,{method:'PUT',headers:{...headers,'Content-Length':'8'},body:'dump'}),env,ctx)).status,400);
  const bytes=new Uint8Array([0,1,2,3,255]);
  assert.equal((await worker.fetch(new Request(url,{method:'PUT',headers:{...headers,'Content-Length':String(bytes.length)},body:bytes}),env,ctx)).status,201);
  const downloaded=await worker.fetch(new Request(url,{headers}),env,ctx);
  assert.equal(downloaded.status,200);assert.equal(downloaded.headers.get('cache-control'),'no-store');
  assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()),bytes);
});


test('legacy page origins redirect to the canonical domain while API and backups remain compatible', async () => {
  const {env,calls}=fixture();
  env.LEGACY_PUBLIC_ORIGIN='https://legacy.workers.dev';
  env.LEGACY_PUBLIC_ORIGINS='https://old.example';
  for(const legacy of [env.LEGACY_PUBLIC_ORIGIN,env.LEGACY_PUBLIC_ORIGINS]) {
    const response=await worker.fetch(new Request(legacy+'/devices?brand=ATK'),env,ctx);
    assert.equal(response.status,308);
    assert.equal(response.headers.get('location'),origin+'/devices?brand=ATK');
    assert.equal((await worker.fetch(new Request(legacy+'/api/v1/health'),env,ctx)).status,200);
    assert.equal((await worker.fetch(new Request(legacy+'/internal/backups/mouselab-20260906T000000Z.dump'),env,ctx)).status,401);
  }
  assert.equal(calls.length,2);
  assert.equal((await worker.fetch(new Request(origin+'/'),env,ctx)).status,200);
});

// A literal stopped vendor capture, independent of proxy implementation. This
// payload is valid but exceeds the ordinary API cap, as real captures can.
function captureBody() {
  return JSON.stringify({consent:true,consentVersion:'protocol-capture-v1',capture:{
    format:'driverless-hid-capture',version:1,captureId:'22222222-2222-4222-8222-222222222222',startedAt:'2026-10-21T08:00:00.000Z',sourceOrigin:'https://synthetic.invalid',
    device:{vendorId:1000,productId:1001,collections:[{path:'0',usagePage:65535,usage:0,input:[],output:[],feature:[{id:0,items:[{size:8,count:2048}]}]}]},
    stopReason:'manual',frames:Array.from({length:20},(_,sequence)=>({sequence,elapsedMs:sequence,operation:'sendFeatureReport',reportId:0,label:'Capture byte-cap fixture',status:'ok',hex:'aa'.repeat(2048)})),
  }});
}
for(const path of ['/api/v1/protocol-captures','/api/v1/protocol-captures/','/api/v1/protocol-captures?source=local']) {
  test(`edge forwards a valid capture above64KiB at ${path}`,async()=>{
    const {env,calls}=fixture(),body=captureBody();assert.ok(body.length>65536&&body.length<CAPTURE_MAX_BODY);captureSubmissionSchema.parse(JSON.parse(body));
    const response=await proxyApi(new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))},body}),env);
    assert.equal(response.status,200);assert.equal(calls.length,1);assert.equal(new TextDecoder().decode(calls[0].options.body),body);
  });
}
test('edge capture cap checks actual streamed bytes, exact limit and dishonest lengths',async()=>{
  const {env,calls}=fixture();const path=origin+'/api/v1/protocol-captures';
  const body=captureBody(),bytes=new TextEncoder().encode(body);
  const stream=new ReadableStream({start(controller){controller.enqueue(bytes.subarray(0,40000));controller.enqueue(bytes.subarray(40000));controller.close();}});
  assert.equal((await proxyApi(new Request(path,{method:'POST',duplex:'half',headers:{Origin:origin},body:stream}),env)).status,200);
  assert.equal(calls.length,1);assert.deepEqual(calls[0].options.body,bytes);
  const exact=new Uint8Array(CAPTURE_MAX_BODY);
  assert.equal((await proxyApi(new Request(path,{method:'POST',headers:{Origin:origin},body:exact}),env)).status,200);assert.equal(calls.length,2);
  let cancelled=false;const tooLarge=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(CAPTURE_MAX_BODY));controller.enqueue(new Uint8Array(1));},cancel(){cancelled=true;}});
  assert.equal((await proxyApi(new Request(path,{method:'POST',duplex:'half',headers:{Origin:origin},body:tooLarge}),env)).status,413);assert.equal(cancelled,true);assert.equal(calls.length,2);
  for(const [declared,body,status] of [[String(CAPTURE_MAX_BODY+1),'x',413],['1','{}',400],['4','{}',400],['invalid','{}',400]]) {
    assert.equal((await proxyApi(new Request(path,{method:'POST',headers:{Origin:origin,'Content-Length':declared},body}),env)).status,status);
  }
  assert.equal(calls.length,2);
});
test('larger capture allowance does not leak to other methods, API paths or encoded aliases',async()=>{
  const {env,calls}=fixture(),body=captureBody();
  for(const [method,path] of [['POST','/api/v1/reports'],['PUT','/api/v1/protocol-captures'],['POST','/api/v1/protocol-captures//'],['POST','/api/v1/protocol-captures/extra'],['POST','/api/v1/%70rotocol-captures'],['POST','/api/v1/protocol-captures%2F']]) {
    assert.equal((await proxyApi(new Request(origin+path,{method,headers:{Origin:origin},body}),env)).status,413,method+' '+path);
  }
  assert.equal(calls.length,0);
});
