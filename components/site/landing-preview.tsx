"use client";
/* eslint-disable @next/next/no-html-link-for-pages -- Also used in the standalone Vite client. */
import { useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { createDemoConfig, DEMO_CAPABILITIES, validateMouseConfig, type ButtonBinding } from '@/lib/mouse-config';
import { ChoiceField, NumberField } from '@/components/mouse-controls/primitives';
import '../mouse-controls/mouse-controls.css';

const bindings: {value:string; zh:string; en:string; binding:ButtonBinding}[] = [
  {value:'back',zh:'后退',en:'Back',binding:{type:'mouse',action:'back'}},
  {value:'forward',zh:'前进',en:'Forward',binding:{type:'mouse',action:'forward'}},
  {value:'copy',zh:'复制 · Ctrl + C',en:'Copy · Ctrl + C',binding:{type:'keyboard',key:'C',modifiers:['Control']}},
  {value:'paste',zh:'粘贴 · Ctrl + V',en:'Paste · Ctrl + V',binding:{type:'keyboard',key:'V',modifiers:['Control']}},
  {value:'mute',zh:'静音',en:'Mute',binding:{type:'media',action:'mute'}},
  {value:'disabled',zh:'禁用',en:'Disabled',binding:{type:'disabled'}},
];
export function LandingPreview(){
  const {locale}=useI18n(); const en=locale==='en';
  const [view,setView]=useState<'dpi'|'buttons'>('dpi');
  const [config,setConfig]=useState(createDemoConfig);
  const [assigned,setAssigned]=useState({back:'back',forward:'forward'});
  const active=config.dpi.activeStage;
  const dpi=config.dpi.stages[active];
  const issues=validateMouseConfig(config,DEMO_CAPABILITIES);
  function updateDpi(value:number){setConfig(previous=>({...previous,dpi:{...previous.dpi,stages:previous.dpi.stages.map((item,index)=>index===previous.dpi.activeStage?value:item)}}));}
  function assign(button:'back'|'forward',value:string){
    const choice=bindings.find(item=>item.value===value);
    if(!choice)return;
    setAssigned(previous=>({...previous,[button]:value}));
    setConfig(previous=>({...previous,buttons:{...previous.buttons,[button]:choice.binding}}));
  }
  function reset(){setConfig(createDemoConfig());setAssigned({back:'back',forward:'forward'});}
  return <section className="landing-preview" aria-label={en?'Interactive settings preview':'设置交互预览'}>
    <div className="landing-preview__bar"><h2>{en?'Settings preview':'配置预览'}</h2><span>{en?'Local demo · No device':'本地演示 · 未连接设备'}</span></div>
    <div className="landing-preview__body">
      <div className="landing-preview__nav" role="tablist" aria-label={en?'Preview controls':'预览控件'}>
        {(['dpi','buttons'] as const).map(tab=><button key={tab} id={`preview-tab-${tab}`} type="button" role="tab" aria-selected={view===tab} aria-controls={`preview-panel-${tab}`} tabIndex={view===tab?0:-1} onClick={()=>setView(tab)} onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?'dpi':event.key==='End'?'buttons':view==='dpi'?'buttons':'dpi';setView(next);document.getElementById(`preview-tab-${next}`)?.focus();}}>{tab==='dpi'?(en?'Sensitivity':'灵敏度'):(en?'Buttons':'按键分配')}</button>)}
        <a href="/docs/settings">{en?'Settings guide':'设置说明'}<ArrowRight size={14}/></a>
      </div>
      <div className="landing-preview__content" id={`preview-panel-${view}`} role="tabpanel" aria-labelledby={`preview-tab-${view}`}>
        {view==='dpi'?<>
          <div className="landing-preview__dpi-layout">
            <div className="landing-preview__dpi">
              <NumberField label={en?'Active DPI':'当前 DPI'} value={dpi} onChange={updateDpi} {...DEMO_CAPABILITIES.dpi.range}/>
              <input className="landing-preview__range" type="range" aria-label={en?'Adjust DPI':'调整 DPI'} {...DEMO_CAPABILITIES.dpi.range} value={Number.isFinite(dpi)?dpi:100} onChange={event=>updateDpi(Number(event.target.value))}/>
              <div className="landing-preview__range-labels"><span>100</span><span>26,000 DPI</span></div>
              <fieldset className="landing-preview__stages"><legend>{en?'DPI stages':'DPI 档位'}</legend><div>{config.dpi.stages.map((value,index)=><label key={index} className={active===index?'is-selected':''}><input type="radio" name="preview-dpi-stage" checked={active===index} onChange={()=>setConfig(previous=>({...previous,dpi:{...previous.dpi,activeStage:index}}))}/><span>{Number.isFinite(value)?value:'—'}</span><small>{en?`Stage ${index+1}`:`档位 ${index+1}`}</small></label>)}</div></fieldset>
            </div>
            <div className="landing-preview__options"><ChoiceField label={en?'Polling rate':'回报率'} value={String(config.pollingRate)} options={DEMO_CAPABILITIES.pollingRate.options.map(value=>({value:String(value),label:`${value.toLocaleString()} Hz`}))} onChange={value=>setConfig(previous=>({...previous,pollingRate:Number(value)}))}/><ChoiceField label={en?'Lift-off distance':'抬升高度 LOD'} value={config.lod} options={DEMO_CAPABILITIES.lod.options.map(value=>({value,label:value==='low'?(en?'Low':'低'):value==='medium'?(en?'Medium':'中'):(en?'High':'高')}))} onChange={lod=>setConfig(previous=>({...previous,lod}))}/><a href="/docs/settings#docs-polling">{en?'What do these settings mean?':'这些参数是什么意思？'}<ArrowRight size={14}/></a></div>
          </div>
          {issues.length>0&&<div className="landing-preview__error" role="status">{issues.map(issue=>{const stage=Number(issue.path.split('.').at(-1));return <p key={issue.path}><button type="button" onClick={()=>setConfig(previous=>({...previous,dpi:{...previous.dpi,activeStage:stage}}))}>{en?`Stage ${stage+1}`:`档位 ${stage+1}`}</button>{en?': DPI must be 100–26,000 in steps of 50.':'：DPI 需在 100–26,000 之间，并以 50 为步进。'}</p>;})}</div>}
        </>:<div className="landing-preview__bindings"><h3>{en?'Make the side buttons useful.':'把常用操作放到侧键。'}</h3><p>{en?'Choose an action for each button. This preview does not execute shortcuts.':'分别选择两个侧键的操作，预览不会执行快捷键。'}</p><div>{(['back','forward'] as const).map(button=><ChoiceField key={button} label={button==='back'?(en?'Rear side button':'侧后键'):(en?'Front side button':'侧前键')} value={assigned[button]} options={bindings.map(item=>({value:item.value,label:en?item.en:item.zh}))} onChange={value=>assign(button,value)}/>)}</div><p className="landing-preview__binding-note">{en?'The full workspace also includes primary buttons, keyboard combinations and macro steps.':'完整工作台还可以配置主按键、组合键与宏步骤。'}</p></div>}
      </div>
      <div hidden id={`preview-panel-${view==='dpi'?'buttons':'dpi'}`} role="tabpanel" aria-labelledby={`preview-tab-${view==='dpi'?'buttons':'dpi'}`}/>
    </div>
    <div className="landing-preview__foot"><button type="button" onClick={reset}><RotateCcw size={14}/>{en?'Reset preview':'重置预览'}</button><span>{en?'Changes stay in this preview.':'更改仅在此预览中生效。'}</span><a href="/app?demo=1">{en?'Open full demo':'进入完整演示'}<ArrowRight size={16}/></a></div>
  </section>;
}
