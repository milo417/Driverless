import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {createServer} from 'vite';
const cases=[
  ['steelseries-prime-mini','PrimeMiniDevice',true],['steelseries-prime-wired','PrimeWiredDevice',true],
  ['steelseries-prime-plus','PrimePlusDevice',true],['steelseries-rival3-gen2','Rival3Gen2Device',true],
  ['steelseries-rival5','Rival5Device',true],['steelseries-rival310','Rival310Device',false],
  ['steelseries-sensei310','Sensei310Device',false],['wallhack-info','WallhackInfoDevice',false],
  ['inzone-info','InzoneInfoDevice',false],['moddomouse-native','ModdoNativeDevice',true],
  ['glorious-v2pro-info','GloriousInfoDevice',false],['bequiet-info','BequietInfoDevice',false],
];
const vite=await createServer({root:process.cwd(),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createMouseSession}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
for(const [file,name,writable] of cases){
  const Device=(await import(`./helpers/${file}-device.mjs`))[name];
  for(const operation of ['connect','read',...(writable?['write','no-op']:[])])test(`${file} ${operation} rejects when its state subscriber cancels the session`,async()=>{
    const device=new Device();let io=0;
    for(const method of ['sendReport','sendFeatureReport','receiveFeatureReport'])if(typeof device[method]==='function'){
      const original=device[method].bind(device);device[method]=(...args)=>{io++;return original(...args);};
    }
    const session=createMouseSession(device,{confirmRead:true,timeoutMs:1000});
    try {
      const state=operation==='connect'?undefined:await session.connect();
      let disconnected=0,published=0;
      session.addEventListener('disconnect',()=>disconnected++);
      session.addEventListener('statechange',()=>{published++;session.cancel();},{once:true});
      const pending=operation==='connect'?session.connect():operation==='read'?session.read():
        session.setDpi(operation==='no-op'?state.dpi.current:state.dpi.current===1800?1200:1800,{confirm:true});
      await assert.rejects(pending,/cancel/i);
      const calls=io;await assert.rejects(session.read(),/cancel/i);assert.equal(io,calls,'terminal sessions do not issue later reads');
      assert.equal(published,1);assert.equal(disconnected,1);
    } finally {await session.disconnect();assert.equal(device.opened,false);}
  });
}
