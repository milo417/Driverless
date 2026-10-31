import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'vite';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,mkdir,mkdtemp,access,constants} from 'node:fs/promises';
import {join,resolve,delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('..',import.meta.url));
const out=join(root,'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/keychron');
async function findChrome() {
  const candidates=process.env.CHROME_PATH ? [resolve(process.env.CHROME_PATH)] : [
    ...(process.platform==='darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium'] : []),
    ...(process.platform==='win32' ? [process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).map(base=>join(base,'Google/Chrome/Application/chrome.exe')) : []),
    ...(process.env.PATH??'').split(delimiter).filter(Boolean).flatMap(base=>['google-chrome','google-chrome-stable','chromium','chromium-browser','chrome.exe'].map(name=>join(base,name))),
  ];
  for(const candidate of candidates){
    try{await access(candidate,constants.X_OK);return candidate;}catch{}
  }
  throw new Error(`Chrome executable unavailable. Set CHROME_PATH to an installed Chrome/Chromium executable. Checked: ${candidates.join(', ')}`);
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

class CDP {
  sequence=0;pending=new Map();events=[];
  constructor(ws){this.ws=ws;ws.addEventListener('message',event=>{
    const message=JSON.parse(event.data);
    if(message.id){const task=this.pending.get(message.id);if(!task)return;this.pending.delete(message.id);clearTimeout(task.timer);message.error?task.reject(new Error(JSON.stringify(message.error))):task.resolve(message.result);}
    else this.events.push(message);
  });}
  static async connect(url){const ws=new WebSocket(url);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});return new CDP(ws);}
  call(method,params={},sessionId){return new Promise((resolve,reject)=>{
    const id=++this.sequence;const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(`CDP timeout: ${method}`));},8000);
    this.pending.set(id,{resolve,reject,timer});this.ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
  });}
  async evaluate(expression,sessionId){const result=await this.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));return result.result.value;}
  close(){this.ws.close();for(const task of this.pending.values()){clearTimeout(task.timer);task.reject(new Error('CDP closed'));}this.pending.clear();}
}

 test('actual HardwareControls browser interactions confirm only independently read Nape writes',async()=>{
  const chrome=await findChrome();
  await mkdir(out,{recursive:true});
  const run=await mkdtemp(join(out,'ui-run-'));const bundle=join(run,'bundle');
  let server,browser,cdp,target;
  const logs=[];
  const evidence={fixture:'tests/helpers/nape-bindings-ui.tsx',simulation:true,realHid:false,assertions:[],inputs:[],browserConsole:[],network:[]};
  const record=(name,data)=>evidence.assertions.push({name,...data});
  try{
    evidence.excludedUiDependency='hardware-macros is replaced by a fail-closed unavailable-feature fixture; no macro or full-registry integration claim';
    const boundary={name:'nape-ui-source-boundary',enforce:'pre',load(id){
      if(id.startsWith(root)&&(/\/lib\/hid\.ts$/.test(id)||/\/lib\/protocols\/(registry|adapter-metadata|runtime)\.ts$/.test(id)))throw new Error(`Outside this Nape UI test: ${id}`);
    }};
    const result=await build({configFile:false,root,logLevel:'warn',plugins:[boundary],define:{'process.env.NODE_ENV':JSON.stringify('development')},resolve:{alias:[
      {find:/^\.\/hardware-macros$/,replacement:join(root,'tests/helpers/nape-ui-macro-unavailable.tsx')},{find:'@',replacement:root}]},
      cacheDir:join(run,'vite-cache'),optimizeDeps:{noDiscovery:true,include:[]},
      build:{outDir:bundle,emptyOutDir:false,minify:false,sourcemap:false,
        lib:{entry:join(root,'tests/helpers/nape-bindings-ui.tsx'),name:'NapeUiFixture',formats:['iife'],fileName:()=> 'app.js',cssFileName:'app'}}});
    for(const output of (Array.isArray(result)?result:[result]).flatMap(item=>item.output??[])){
      if(output.type!=='chunk')continue;
      for(const filename of Object.keys(output.modules??{})){
        if(!filename.startsWith(root)||filename.includes('/node_modules/')||filename.includes('\0'))continue;
        const bytes=await readFile(filename);evidence.inputs.push({path:filename.slice(root.length),sha256:hash(bytes)});
      }
    }
    const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><style>body{margin:24px;font-family:Arial}select{min-width:180px}#root{max-width:1040px}</style></head><body><main id="root"></main><script src="/app.js"></script></body></html>';
    server=createServer(async(req,res)=>{
      const path=req.url?.split('?')[0];
      try{if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html);}else if(['/app.js','/app.css'].includes(path)){res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':'text/css');res.end(await readFile(join(bundle,path.slice(1))));}else{res.statusCode=404;res.end();}}
      catch(error){res.statusCode=500;res.end(String(error));}
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const address=`http://127.0.0.1:${server.address().port}`;
    const profile=join(run,'browser-profile'),home=join(run,'browser-home'),tmp=join(run,'tmp');
    await Promise.all([profile,home,tmp].map(path=>mkdir(path,{recursive:true})));
    const args=['--headless','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','--disable-crash-reporter','--enable-logging=stderr','--password-store=basic','--use-mock-keychain','--window-size=1200,1100','about:blank'];
    evidence.browserCommand=[chrome,...args];evidence.browserCwd=tmp;
    evidence.browserEnvironment={HOME:home,TMPDIR:'.',XDG_CACHE_HOME:join(run,'cache'),XDG_CONFIG_HOME:join(run,'config')};
    browser=spawn(chrome,args,{cwd:tmp,env:{...process.env,...evidence.browserEnvironment},stdio:['ignore','pipe','pipe']});
    evidence.browserPid=browser.pid;
    let browserError;
    browser.once('error',error=>{browserError=error;});
    browser.stdout.on('data',b=>logs.push(b.toString()));browser.stderr.on('data',b=>logs.push(b.toString()));
    let endpoint;const startupStarted=Date.now(),startupDeadline=startupStarted+20000;
    // Cold browser launches can exceed five seconds during the full suite.
    // Only startup gets this allowance; all UI and readback checks stay bounded below.
    while(Date.now()<startupDeadline){
      if(browserError)throw browserError;
      if(browser.exitCode!==null||browser.signalCode!==null)throw new Error(`Browser exited ${browser.exitCode??browser.signalCode}: ${logs.join('')}`);
      endpoint=logs.join('').match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
      if(!endpoint){
        try{
          const [port,path]=String(await readFile(join(profile,'DevToolsActivePort'),'utf8')).trim().split(/\r?\n/);
          if(/^\d+$/.test(port)&&Number(port)>0&&Number(port)<=65535&&/^\/devtools\/browser\/[\w-]+$/.test(path??''))endpoint=`ws://127.0.0.1:${port}${path}`;
        }catch(error){if(error.code!=='ENOENT')throw error;}
      }
      if(endpoint)break;
      await delay(50);
    }
    evidence.browserStartupMs=Date.now()-startupStarted;
    assert.ok(endpoint,`Chrome provides an isolated debugging endpoint within 20 seconds: ${logs.join('')}`);
    cdp=await CDP.connect(endpoint);evidence.browserVersion=await cdp.call('Browser.getVersion');
    const created=await cdp.call('Target.createTarget',{url:'about:blank'});target=created.targetId;
    const attached=await cdp.call('Target.attachToTarget',{targetId:target,flatten:true});const sid=attached.sessionId;
    await cdp.call('Runtime.enable',{},sid);await cdp.call('Page.enable',{},sid);await cdp.call('Network.enable',{},sid);
    await cdp.call('Network.setBlockedURLs',{urls:['https://*']},sid);
    await cdp.call('Page.navigate',{url:address},sid);
    const evaluate=expression=>cdp.evaluate(expression,sid);
    const until=async(expression)=>{for(let i=0;i<120;i++){if(await evaluate(expression))return;await delay(25);}throw new Error(`UI condition not reached: ${expression}`);};
    const select=async(label,value)=>{await evaluate(`(()=>{const l=[...document.querySelectorAll('label')].find(x=>x.textContent===${JSON.stringify(label)});const s=l&&document.getElementById(l.htmlFor);if(!s||s.tagName!=='SELECT')throw Error('Missing select');s.value=${JSON.stringify(String(value))};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);};
    const saveState=label=>evaluate(`(()=>{const l=[...document.querySelectorAll('label')].find(x=>x.textContent===${JSON.stringify(label)});const section=l?.closest('section');const b=section&&[...section.querySelectorAll('button')].find(x=>x.textContent==='Save');return {disabled:b?.disabled,conflict:section?.textContent.includes('Configuration changed')};})()`);
    const clickSave=label=>evaluate(`(()=>{const l=[...document.querySelectorAll('label')].find(x=>x.textContent===${JSON.stringify(label)});const b=[...l.closest('section').querySelectorAll('button')].find(x=>x.textContent==='Save');b.click();})()`);
    const snapshot=()=>evaluate('window.napeUI.snapshot()');
    const reset=async options=>{await evaluate(`window.napeUI.reset(${JSON.stringify(options??{})})`);await until("!!document.querySelector('[data-section=buttons] select')");};
    await until('window.napeUiReady===true && !!document.querySelector("[data-section=buttons] select")');
    assert.equal((await snapshot()).mutations.length,0);record('render performs no writes',{});
    assert.equal((await saveState('Button 03 action')).disabled,true);
    await select('Button 03 action',213);await until("window.napeUI.snapshot().drafts.includes('group:nape-button-03')");
    assert.equal((await snapshot()).mutations.length,0);assert.equal((await saveState('Button 03 action')).disabled,false);
    await clickSave('Button 03 action');await until("window.napeUI.snapshot().events.some(x=>x.type==='confirmed')");
    let snap=await snapshot();assert.equal(snap.memory.keymaps[0][0],213);assert.equal(snap.mutations.length,1);assert.equal(snap.drafts.length,0);
    record('button draft, save, ACK and independent GET confirmation',{packet:snap.mutations[0]});
    await reset({receiver:true});await select('Knob clockwise',220);await clickSave('Knob clockwise');
    await until("window.napeUI.snapshot().memory.encoders[0][1]===220 && window.napeUI.snapshot().events.some(x=>x.type==='confirmed')");
    record('receiver encoder direction write',{packet:(await snapshot()).mutations[0]});
    await select('Right',219);await clickSave('Right');await until('window.napeUI.snapshot().memory.gestures[3]===219 && window.napeUI.snapshot().drafts.length===0');
    snap=await snapshot();assert.equal(snap.memory.gestures[0],0x1204);record('gesture tuple preserves unknown saved action',{packet:snap.mutations[1]});
    await reset();await select('Button 03 action',213);await evaluate('window.napeUI.switchLayer(2)');
    await until("document.querySelector('[data-section=buttons]').textContent.includes('Configuration changed')");
    assert.equal((await saveState('Button 03 action')).disabled,true);assert.equal((await saveState('Button 03 action')).conflict,true);
    record('layer change retains and blocks the old draft',{});
    await reset({drop:'buttons'});assert.equal(await evaluate("!![...document.querySelectorAll('label')].find(x=>x.textContent==='Button 03 action')"),false);
    assert.equal(await evaluate("document.querySelector('[data-section=buttons]').textContent.includes('Some settings could not be read')"),true);
    await select('Knob clockwise',220);await clickSave('Knob clockwise');await until('window.napeUI.snapshot().memory.encoders[0][1]===220');
    record('button read failure leaves encoder controls operational',{});
    await reset();await select('Button 03 action',213);await evaluate('window.napeUI.ignoreWrites()');await clickSave('Button 03 action');
    await until('window.napeUI.snapshot().errors.length===1');snap=await snapshot();
    assert.equal(snap.memory.keymaps[0][0],211);assert.equal(snap.events.filter(x=>x.type==='confirmed').length,0);assert.ok(snap.drafts.includes('group:nape-button-03'));
    record('ACK without stored change never clears the draft',{error:snap.errors[0]});
    await reset();await select('Button 03 action',213);await evaluate('window.napeUI.loseMappingReadback()');await clickSave('Button 03 action');
    await until('window.napeUI.snapshot().errors.length===1');snap=await snapshot();assert.equal(snap.mutations.length,1);assert.equal(snap.events.filter(x=>x.type==='confirmed').length,0);
    assert.equal(await evaluate("!![...document.querySelectorAll('label')].find(x=>x.textContent==='Button 03 action')"),false);
    record('lost write readback demotes only failed bindings',{error:snap.errors[0]});
    await reset();await select('Button 03 action',213);
    await writeFile(join(run,'unified-ui.html'),await evaluate('document.documentElement.outerHTML'));
    const screenshot=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true},sid);await writeFile(join(run,'unified-ui.png'),Buffer.from(screenshot.data,'base64'));
    evidence.browserConsole=cdp.events.filter(x=>x.method==='Runtime.exceptionThrown'||x.method==='Runtime.consoleAPICalled');
    evidence.network=cdp.events.filter(x=>x.method==='Network.requestWillBeSent').map(x=>x.params.request.url);
    assert.ok(evidence.network.every(url=>url.startsWith(address)||url==='about:blank'));
    assert.equal(evidence.browserConsole.filter(x=>x.method==='Runtime.exceptionThrown').length,0);
    await writeFile(join(run,'browser.stdout-stderr.log'),logs.join(''));
    evidence.passed=true;
  }catch(error){evidence.passed=false;evidence.error=error.stack;throw error;}
  finally{
    if(cdp){try{if(target)await cdp.call('Target.closeTarget',{targetId:target});await cdp.call('Browser.close');}catch{}cdp.close();}
    if(browser&&browser.exitCode===null&&browser.signalCode===null){const closed=once(browser,'exit');browser.kill('SIGTERM');await Promise.race([closed,delay(2000)]);if(browser.exitCode===null&&browser.signalCode===null)browser.kill('SIGKILL');}
    if(server)await new Promise(resolve=>server.close(resolve));
    await writeFile(join(run,'browser.stdout-stderr.log'),logs.join(''));
    evidence.browserExit=browser?{exitCode:browser.exitCode,signalCode:browser.signalCode}:null;
    await writeFile(join(run,'UI_EVIDENCE.json'),JSON.stringify(evidence,null,2)+'\n');
    console.log(JSON.stringify({uiEvidence:join(run,'UI_EVIDENCE.json'),passed:evidence.passed,assertions:evidence.assertions.length}));
  }
 });
