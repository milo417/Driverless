import React, {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {HardwareControls} from '../../components/mouse-controls/hardware-controls';
import {I18nProvider} from '../../lib/i18n';
import {createNapeSession} from '../../lib/protocols/nape-session';
import {performHardwareCommand, type HardwareCommand} from '../../lib/protocols/hardware-commands';
import type {DeviceRuntimeState} from '../../lib/protocols/runtime';
import {NapeBindingsDevice} from './nape-bindings-device.mjs';

let device:NapeBindingsDevice;
let session:ReturnType<typeof createNapeSession>;
let state:DeviceRuntimeState;
let update:((value:DeviceRuntimeState)=>void) | undefined;
const draftCache=new Map();
const events:unknown[]=[];
let root:ReturnType<typeof createRoot>;
let releaseWrite:(()=>void) | undefined;
let errors:string[]=[];

Object.defineProperty(navigator,'hid',{get(){throw new Error('Real HID access is forbidden in this fixture.');}});
localStorage.setItem('driverless-language','en');

function publish(value:DeviceRuntimeState){state=value;update?.(value);}

function App(){
  const [current,setCurrent]=useState(state);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    update=setCurrent;
    return()=>{if(update===setCurrent)update=undefined;};
  },[]);
  async function apply(command:HardwareCommand){
    setBusy(true);setError('');events.push({type:'submit',command});
    try{
      const result=await performHardwareCommand(session,command);
      publish(result);events.push({type:'confirmed',command});return result;
    }catch(failure){
      const message=failure instanceof Error?failure.message:String(failure);
      errors.push(message);setError(message);events.push({type:'failed',command,message});
      return undefined;
    }finally{setBusy(false);}
  }
  return <I18nProvider><p role="alert">{error}</p><HardwareControls state={current} connected={device.opened} busy={busy}
    initialTab="buttons" settingDraftCache={draftCache} dpiSessionId="nape-ui-batch"
    onApply={()=>{throw new Error('This fixture exercises setting-group controls only.');}} onApplyCommand={apply}/></I18nProvider>;
}

async function reset(options:{receiver?:boolean;drop?:string}={}){
  if(root)root.unmount();if(session)await session.disconnect();
  draftCache.clear();events.length=0;errors=[];releaseWrite=undefined;
  device=new NapeBindingsDevice({receiver:options.receiver});
  if(options.drop)device.drop.add(options.drop);
  const hidApi=Object.assign(new EventTarget(),{
    requestDevice:async()=>{throw new Error('Device selection is forbidden in this fixture.');},
    getDevices:async()=>[device],
  });
  session=createNapeSession(device,{confirmRead:true,timeoutMs:40,hidApi});
  state=await session.connect();
  session.addEventListener('statechange',event=>publish((event as CustomEvent).detail));
  root=createRoot(document.getElementById('root')!);root.render(<App/>);
}

Object.assign(window,{napeUI:{
  reset,
  snapshot:()=>({state,events,errors,memory:device.memory(),mutations:device.mutations.map((p:Uint8Array)=>[...p]),drafts:[...draftCache.keys()]}),
  holdWrites:()=>{device.onSend=(p:Uint8Array)=>{if(p[0]===5)return new Promise<void>(resolve=>{releaseWrite=resolve;});};},
  release:()=>{const release=releaseWrite;releaseWrite=undefined;device.onSend=undefined;release?.();},
  ignoreWrites:()=>{device.ignoreWrites=true;},
  loseMappingReadback:()=>{device.afterWrite=(p:Uint8Array)=>{if(p[0]===5)device.drop.add('buttons');};},
  refresh:async()=>{device.drop.clear();device.afterWrite=undefined;publish(await session.read());},
  switchLayer:async(layer:number)=>{publish(await session.setSettingGroup('activeLayer',{layer},{confirm:true}));},
}});
void reset().then(()=>{Object.assign(window,{napeUiReady:true});});
