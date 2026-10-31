import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Script,createContext} from 'node:vm';
import ts from 'typescript';
const repo=process.cwd()+'/';
const sourcePath='.mouselab-local/mouse-materials-20260914/endgame-settings-supplement/inno-selected/7475de90d0eae6e9/app/resources/app/main-es2015.js';
const installerPath='.mouselab-local/mainstream-drivers-20260911/gaming-brands/packages/endgame-gear/835643e05594-Endgame-Gear-Configuration-Software-OP1-and_OP1-RGB-1.6.400.exe';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const bytes=await readFile(repo+sourcePath),raw=await readFile(repo+installerPath);
assert.equal(hash(bytes),'2f5c4095fc26f66408cd3e689851d5373ab2eae70c10449c588c073cc483be67');
assert.equal(hash(raw),'7475de90d0eae6e9530285332ddefd99b7c5a71f3556816b0146824f1abd97f8');
const text=bytes.toString('utf8'),file=ts.createSourceFile(sourcePath,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const nodes=[];function visit(n){nodes.push(n);ts.forEachChild(n,visit);}visit(file);
const unique=list=>{assert.equal(list.length,1);return list[0];};
const cls=name=>unique(nodes.filter(n=>(ts.isClassExpression(n)||ts.isClassDeclaration(n))&&n.name?.text===name));
const method=(name,key)=>unique(cls(name).members.filter(n=>ts.isMethodDeclaration(n)&&n.name.getText(file)===key));
const mapping=unique(nodes.filter(n=>ts.isVariableDeclaration(n)&&n.name.getText(file)==='VK2HID_MAPPINGTABLE'));
const selected=[mapping,cls('Effect'),method('HIDtoVKService','GetHIDFromVK'),method('AppComponent','keyEvent'),method('AppComponent','setKeyItem'),...['MakeEffectFromProfile','encodeKeyModifier','fillArrayItem','fillArrayBufferWithEffectItem','Custom_HID_Save_Profiles','getRfromColorString','getGfromColorString','getBfromColorString'].map(n=>method('HidService',n))];
const spans=selected.map(n=>({name:n.name?.getText(file),startByte:Buffer.byteLength(text.slice(0,n.getStart(file))),endByte:Buffer.byteLength(text.slice(0,n.end)),startLine:file.getLineAndCharacterOfPosition(n.getStart(file)).line+1,endLine:file.getLineAndCharacterOfPosition(n.end).line+1,sha256:hash(n.getText(file))}));
// Independent explicit VK→usage expectations; selected finite source cases, never a numeric usage range.
const pairs=[
 [65,4],[66,5],[67,6],[68,7],[69,8],[70,9],[71,10],[72,11],[73,12],[74,13],[75,14],[76,15],[77,16],[78,17],[79,18],[80,19],[81,20],[82,21],[83,22],[84,23],[85,24],[86,25],[87,26],[88,27],[89,28],[90,29],
 [49,30],[50,31],[51,32],[52,33],[53,34],[54,35],[55,36],[56,37],[57,38],[48,39],[13,40],[27,41],[8,42],[9,43],[32,44],
 [20,57],[112,58],[113,59],[114,60],[115,61],[116,62],[117,63],[118,64],[119,65],[120,66],[121,67],[122,68],[123,69],
 [44,70],[145,71],[19,72],[45,73],[36,74],[33,75],[46,76],[35,77],[34,78],[39,79],[37,80],[40,81],[38,82],
 [124,104],[125,105],[126,106],[127,107],[128,108],[129,109],[130,110],[131,111],[132,112],[133,113],[134,114],[135,115],
];
assert.equal(pairs.length,79);assert.equal(new Set(pairs.map(x=>x[1])).size,79);
const program=`
const ${mapping.getText(file)};
${cls('Effect').getText(file)}
const HIDtoVKService={${method('HIDtoVKService','GetHIDFromVK').getText(file).replace(/^static /,'')}};
const _app_services_HIDtoVK__WEBPACK_IMPORTED_MODULE_6__={HIDtoVKService};
const _app_models_effect__WEBPACK_IMPORTED_MODULE_3__={Effect};
const OS_PAY_LOAD_INDEX=4,COMTYPE={kComSetProfileData:52},HidService_1={comContext:{packetOut:new Uint8Array(65)}};
const engine={${selected.slice(5).map(n=>n.getText(file)).join(',\n')}};
const ui={${method('AppComponent','keyEvent').getText(file)},${method('AppComponent','setKeyItem').getText(file)}};
let profile,target,frames,saves=0;
ui.getActiveItemEvent=()=>profile[target];ui.setActiveItemEvent=item=>{profile[target]=item;};ui.saveProfiles=()=>{saves++;};
engine.Custom_HID_SendDataToDevice=(command,context)=>{context.packetOut[2]=command;frames.push(Array.from(context.packetOut));context.packetOut.fill(0);return true;};
function fresh(){return {id:2,name:'Vocabulary',inputSelection:{motionSyncSmooth:false},cpiList:[400,800,1600,3200].map(value=>({value,xValue:value,yValue:value,enableXY:false,active:true,color:'#123456'})),activeCpiIndex:1,pollingRate:{pollingRate3:true},liftOffDistance:1,middle:{id:3,keyItem:{keyCode:0}},forward:{id:4,keyItem:{keyCode:0}},back:{id:5,keyItem:{keyCode:0}},scup:{id:6,keyItem:{keyCode:0}},scdown:{id:7,keyItem:{keyCode:0}},wirelessMode:{wirelessMode1:true},op1Blue:30,op1Red:10,op1Green:20,op1RgbMode:2,op1EffectSpeed:40,op1Brihtness:50};}
function encode(){frames=[];if(!engine.Custom_HID_Save_Profiles(profile,3))throw Error('save');return frames;}
function key(vk,mask){ui.listenKey=true;ui.funKeyCount=0;ui.keyArray=[];ui.keyItem={keyCode:0};['lCtrl','lShift','lAlt','lWin','rCtrl','rShift','rAlt','rWin'].forEach((key,i)=>ui.keyItem[key]=!!(mask&(1<<i)));ui.keyEvent({keyCode:vk,key:'synthetic',shiftKey:false,ctrlKey:false,altKey:false,metaKey:false});}
profile=fresh();const baseline=encode();const vectors=[];
for(const [vk,usage] of ${JSON.stringify(pairs)})for(const [slot,button] of [['middle',3],['forward',4],['back',5],['scup',6],['scdown',7]]){profile=fresh();target=slot;profile[slot].id=8;const modifiers=(vk+button*17)&255;key(vk,modifiers);vectors.push({vk,usage,button,modifiers,frames:encode()});}
const modifierMasks=[];for(let mask=0;mask<256;mask++){const item={};['lCtrl','lShift','lAlt','lWin','rCtrl','rShift','rAlt','rWin'].forEach((key,i)=>item[key]=!!(mask&(1<<i)));modifierMasks.push(engine.encodeKeyModifier(item));}
JSON.stringify({baseline,vectors,modifierMasks,saves,table:VK2HID_MAPPINGTABLE.map((row,vk)=>({vk,...row})),enterAlias:[HIDtoVKService.GetHIDFromVK(13,0),HIDtoVKService.GetHIDFromVK(13,3612),HIDtoVKService.GetHIDFromVK(256,0)]});`;
const captures=JSON.parse(new Script(program).runInContext(createContext({Buffer,console:{log(){}}},{codeGeneration:{strings:false,wasm:false}}),{timeout:5000}));
assert.equal(captures.saves,395);assert.deepEqual(captures.modifierMasks,Array.from({length:256},(_,i)=>i));
assert.equal(captures.table.length,257);const page7=captures.table.filter(row=>row.HIDUsage>>8===7);assert.equal(page7.length,126);assert.equal(new Set(page7.map(row=>row.HIDUsage)).size,126);
assert.equal(captures.table[186].HIDUsage,0);assert.deepEqual(captures.enterAlias,[0x728,0x75c,0x758]);
const sizes={0:50,1:25,2:36,3:12,4:5,6:10};
function decodeFrames(frames){assert.deepEqual(frames.map(frame=>frame[4]),[1,2,3,4,6,0]);const pages={};for(const frame of frames){assert.equal(frame.length,65);assert.equal(frame[0],0);assert.equal(frame[2],52);pages[frame[4]]=Buffer.from(frame.slice(4,4+sizes[frame[4]])).toString('hex');}return {pages,frames:frames.map(frame=>Buffer.from(frame.slice(1)).toString('hex'))};}
const baseline=decodeFrames(captures.baseline),vectors=captures.vectors.map(vector=>{const record={...vector,...decodeFrames(vector.frames)},offset=4+(vector.button-1)*2,page1=Buffer.from(record.pages[1],'hex'),page0=Buffer.from(record.pages[0],'hex');assert.equal(page1[offset],vector.usage);assert.equal(page1[offset+1],7);assert.equal(page1[18+vector.button-1],vector.modifiers);assert.equal(page0[39+vector.button-1],7);return record;});
const report={source:{sourcePath,sourceSha256:hash(bytes),sourceBytes:bytes.length,installerPath,installerSha256:hash(raw),installerBytes:raw.length,spans},hardwareVerified:false,authority:'Static extracted pure UI/model/converter/serializer snippets evaluated on synthetic inputs in a restricted VM. No vendor application, native module, transport, hardware, firmware or network execution.',admittedUsages:pairs.map(([vk,usage])=>({vk,usage})),mappingRows:257,page7MappedRows:126,page7UniqueWords:126,duplicateNonzeroWords:0,disabledRows:captures.table.filter(row=>!row.HIDUsage),enterAlias:captures.enterAlias,modifierMasksChecked:256,baseline,vectors};
await writeFile(new URL('../tests/fixtures/endgame-profile-key-vocabulary-oracle.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({sourceSha256:hash(bytes),spans:spans.length,admitted:79,vectors:vectors.length,modifierMasks:256,hardwareVerified:false}));
