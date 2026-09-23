import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {crawlOfficialWeb,discoverSources,discoverDriverLinks,sourceUrl} from '../../scripts/research/crawl-official-web.mjs';

test('static reference discovery keeps imports/config and excludes sample files, editor workers and external scripts',()=>{
  const found=discoverSources('import "./settings-A1b2c3d4.js";const f=["assets/page-E5f6g7h8.js","cfg.json","file.js","package.json","/monacoeditorwork/ts.worker.bundle.js","https://tracker.example/a-AbCdEfGh.js"]','https://vendor.example/assets/main-12345678.js',{kind:'javascript',assetBaseUrl:'https://vendor.example/'});
  assert.deepEqual(found.map(x=>x.url),['https://vendor.example/assets/settings-A1b2c3d4.js','https://vendor.example/assets/page-E5f6g7h8.js','https://vendor.example/assets/cfg.json']);
  assert.throws(()=>sourceUrl('https://name:secret@vendor.example/a.js'));
  assert.throws(()=>sourceUrl('file:///private/data'));
  const cdn=discoverSources('const files=["static/MouseShell-abcdefgh.js"]','https://cdn.vendor.example/builds/3.2.24/static/main-12345678.js',{kind:'javascript',assetBaseUrl:'https://vendor.example/'});
  assert.equal(cdn[0].url,'https://cdn.vendor.example/builds/3.2.24/static/MouseShell-abcdefgh.js');
});

test('explicit official driver links retain third-party provenance while native files are catalogued and social links excluded',()=>{
  const links=discoverDriverLinks('<a href="https://third-party.example/config/">Web Driver</a><a href="https://cdn.vendor.example/tool.zip">Download software</a><a href="https://discord.gg/vendor">Driver support</a><a href="/products/mouse">Mouse</a>','https://vendor.example/support/');
  assert.deepEqual(links.map(x=>[x.url,x.kind]),[['https://third-party.example/config/','driver-entry'],['https://cdn.vendor.example/tool.zip','native-download']]);
  const assets=discoverSources('<script src="https://cdn.vendor.example/main.js"></script>','https://vendor.example/',{kind:'html',followExternalAssets:true});assert.equal(assets[0].url,'https://cdn.vendor.example/main.js');
});

test('redirect provenance is retained without executing the delivered page',async()=>{
  const server=createServer((req,res)=>{if(req.url==='/'){res.writeHead(302,{location:'/new'});res.end();}else{res.setHeader('content-type','text/html');res.end('<html>Current driver</html>');}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const out=await mkdtemp(join(tmpdir(),'driverless-crawl-'));
  try{const root=`http://127.0.0.1:${server.address().port}/`;const result=await crawlOfficialWeb({sources:[{brand:'fixture',url:root}]},{out,timeout:1000});assert.deepEqual(result.files[0].redirects,[{from:root,status:302,to:root+'new'}]);assert.equal(result.files[0].finalUrl,root+'new');}
  finally{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(out,{recursive:true,force:true});}
});

test('crawl hashes inert script bytes, deduplicates imports and marks SPA fallback as unusable',async()=>{
  const requested=[];const program='globalThis.vendorScriptMustNotExecute=true;import "./child-abcdefgh.js";import "./child-abcdefgh.js";import "./missing-abcdefgh.js";';
  const server=createServer((req,res)=>{requested.push(req.url);const body=req.url==='/'?'<script src="/main-abcdefgh.js"></script>':req.url==='/main-abcdefgh.js'?program:req.url==='/child-abcdefgh.js'?'export const value=7;':'<!doctype html><html>SPA fallback</html>';res.setHeader('content-type',req.url.endsWith('.js')?'application/javascript':'text/html');res.end(body);});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const out=await mkdtemp(join(tmpdir(),'driverless-crawl-'));
  try{
    const result=await crawlOfficialWeb({sources:[{brand:'fixture',url:`http://127.0.0.1:${server.address().port}/`}]},{out,timeout:1000});
    assert.equal(globalThis.vendorScriptMustNotExecute,undefined);assert.equal(requested.filter(x=>x==='/child-abcdefgh.js').length,1);
    const main=result.files.find(x=>x.url.endsWith('/main-abcdefgh.js'));assert.equal(main.sha256,createHash('sha256').update(program).digest('hex'));assert.equal(await readFile(join(out,main.path),'utf8'),program);
    const fallback=result.files.find(x=>x.url.endsWith('/missing-abcdefgh.js'));assert.equal(fallback.kind,'html-fallback');assert.equal(fallback.result,'downloaded-unusable');assert.equal(fallback.references,undefined);
    assert.equal(result.counts.usable,3);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(out,{recursive:true,force:true});}
});

test('deadline applies to unfinished response bodies and oversized responses have no stored hash',async()=>{
  const server=createServer((req,res)=>{if(req.url==='/large'){res.setHeader('content-length','10000');res.end('x'.repeat(10000));}else{res.writeHead(200,{'content-type':'application/javascript'});res.write('partial');}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const out=await mkdtemp(join(tmpdir(),'driverless-crawl-'));
  try{
    const base=`http://127.0.0.1:${server.address().port}`;
    const result=await crawlOfficialWeb({sources:[{brand:'fixture',url:base+'/large'},{brand:'fixture',url:base+'/slow.js'}]},{out,timeout:100,maxFileBytes:100});
    assert.equal(result.counts.downloaded,0);assert.equal(result.files.length,2);assert.ok(result.files.every(x=>x.result==='error'&&!x.sha256));
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(out,{recursive:true,force:true});}
});
