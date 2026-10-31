import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {createServer} from 'vite';
import {WallhackInfoDevice} from './helpers/wallhack-info-device.mjs';
import {InzoneInfoDevice} from './helpers/inzone-info-device.mjs';
import {GloriousInfoDevice} from './helpers/glorious-v2pro-info-device.mjs';
const vite=await createServer({root:process.cwd(),configFile:false,envDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false,watch:null}});
after(()=>vite.close());
const {createMouseSession}=await vite.ssrLoadModule('/lib/protocols/registry.ts');
for(const [name,Device,perRead,method] of [
  ['WALLHACK',WallhackInfoDevice,4,'sendReport'],
  ['INZONE',InzoneInfoDevice,6,'sendReport'],
  ['Glorious',GloriousInfoDevice,3,'receiveFeatureReport'],
])for(const operation of ['connect','read'])for(const fault of ['none','final-reply','state-observer'])test(`${name} ${operation} handles ${fault} observed handle state at publication`,async()=>{
  const device=new Device();const session=createMouseSession(device,{confirmRead:true,timeoutMs:1000});
  let published=0,disconnected=0,traffic=0;
  for(const io of ['sendReport','sendFeatureReport','receiveFeatureReport'])if(typeof device[io]==='function'){
    const original=device[io].bind(device);device[io]=(...args)=>{traffic++;return original(...args);};
  }
  try{
    if(operation==='read')await session.connect();
    // Model a close whose completion is observable before publication/return.
    // A close still pending after return is deliberately outside this contract.
    device.close=async()=>{device.closes++;device.opened=false;};
    if(fault==='final-reply'){
      const original=device[method].bind(device);let queries=0;
      device[method]=async(...args)=>{const value=await original(...args);if(++queries===perRead)await device.close();return value;};
    }
    session.addEventListener('statechange',()=>{published++;if(fault==='state-observer')void device.close();});
    session.addEventListener('disconnect',()=>disconnected++);
    if(fault==='none'){
      const state=await session[operation]();assert.equal(state.writeMode,'read-only');assert.equal(published,1);assert.equal(disconnected,0);assert.equal(device.opened,true);
    }else{
      await assert.rejects(session[operation](),/closed before publication/);
      assert.equal(published,fault==='state-observer'?1:0);
      assert.equal(disconnected,1);assert.equal(device.opened,false);assert.equal(device.closes,1);
      const sent=traffic;await assert.rejects(session.read(),/closed before publication/);assert.equal(traffic,sent);
    }
    assert.equal(device.sends.length,perRead*(operation==='read'?2:1));
  }finally{await session.disconnect();assert.equal(device.opened,false);}
});
