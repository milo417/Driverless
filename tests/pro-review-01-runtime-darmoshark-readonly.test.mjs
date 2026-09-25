import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {DarmosharkBatchDevice} from './helpers/darmoshark-batch-device.mjs';
const vite=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,
  appType:'custom',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
after(()=>vite.close());
const {createDarmosharkSession}=await vite.ssrLoadModule('/lib/protocols/darmoshark-session.ts');
const yes={confirm:true};
function device(){const d=new DarmosharkBatchDevice(0x073c,'dms_v2');
  for(const bank of d.banks)for(const [page,offset] of [[0,7],[0,35],[1,4]])bank.lightPages[page].set([0,7,9,173,0,0,20,30,40],offset);
  return d;
}
const session=d=>createDarmosharkSession(d,{confirmRead:true,timeoutMs:200});
const writes=d=>d.sends.filter(q=>q[0]===2||q[0]===10||q[0]===5&&[4,5].includes(q[3]));
const edits=[['profile',s=>s.setSettingGroup('darmoshark-profile',{profile:1},yes)],
  ['light-mode',s=>s.setSettingGroup('darmoshark-light-mode',{mode:0},yes)],
  ['light-color',s=>s.setSettingGroup('darmoshark-light-color-0',{r:1,g:2,b:3},yes)]];
for(const [name,edit] of edits){
  test(`Darmoshark ${name} healthy path keeps SET/SAVE and independent readback`,async()=>{
    const d=device(),s=session(d);try{await s.connect();const result=await edit(s);
      assert.equal(result.writeMode,'experimental-device');assert.equal(writes(d).length,2);assert.equal(d.saves().length,1);
      const last=d.sends.findLastIndex(q=>q[0]===10);assert.ok(d.sends.slice(last+1).some(q=>q[0]===4&&q[3]===1));
    }finally{await s.disconnect();}
  });
  test(`Darmoshark ${name} readonly display rejects before I/O`,async()=>{
    const d=device();d.current.sensor[14]=0;const s=session(d);try{assert.equal((await s.connect()).writeMode,'read-only');
      const count=d.sends.length;await assert.rejects(edit(s),/read-only/);assert.equal(d.sends.length,count);assert.equal(writes(d).length,0);assert.equal(d.opened,true);
    }finally{await s.disconnect();}
  });
  test(`Darmoshark ${name} fresh degradation blocks SET and permits explicit refresh`,async()=>{
    const d=device(),s=session(d);try{await s.connect();d.current.sensor[14]=0;
      await assert.rejects(edit(s),/changed|read-only/);assert.equal(writes(d).length,0);assert.equal((await s.read()).writeMode,'read-only');
      d.current.sensor[14]=7;await s.read();await edit(s);assert.equal(writes(d).length,2);
    }finally{await s.disconnect();}
  });
}
