import eloshapesImages from './device-images-eloshapes.json';

export interface DeviceImage {src:string;model:string;sourceUrl:string;}
export interface DeviceImageIdentity {model?:string|null;productName?:string|null;vendorId?:number|null;productId?:number|null;}
interface CatalogImage extends DeviceImage {aliases:readonly string[];identifiers?:readonly {vendorId:number;productId:number}[];}
type EloShapesImage={name:string;handle:string;sourceUrl:string;imageFile:string;matchKeys:string[]};

const image=(model:string,src:string,sourceUrl:string,aliases:readonly string[]=[],identifiers?:readonly {vendorId:number;productId:number}[]):CatalogImage=>
  Object.freeze({model,src,sourceUrl,aliases:Object.freeze([model,...aliases]),...(identifiers?{identifiers:Object.freeze(identifiers)}:{})});

/** Existing checked-in product photos remain preferred for their exact models. */
export const DEVICE_IMAGE_CATALOG:readonly CatalogImage[]=Object.freeze([
  image('Logitech G PRO X SUPERLIGHT 2 SE','/images/devices/logitech-pro-x-superlight-2-se-white.webp','https://www.logitechg.com/en-us/shop/p/pro-x-superlight-2-se.910-006628',['Logitech PRO X SUPERLIGHT 2 SE','PRO X SUPERLIGHT 2 SE']),
  image('Razer Viper V3 Pro','/images/devices/razer-viper-v3-pro-white.webp','https://www.razer.com/gaming-mice/Razer-Viper-V3-Pro/RZ01-05120200-R3G1',[],[{vendorId:0x1532,productId:0x00c0},{vendorId:0x1532,productId:0x00c1}]),
  image('Pulsar X2 v3','/images/devices/pulsar-x2-v3.webp','https://www.eloshapes.com/mouse/compare?p=pulsar-x2-v3',['Pulsar X2V3']),
  image('Pulsar X2H','/images/devices/pulsar-x2h.webp','https://www.eloshapes.com/mouse/compare?p=pulsar-x2h'),
  image('WLMOUSE Beast X','/images/devices/wlmouse-beast-x.webp','https://www.eloshapes.com/mouse/compare?p=wlmouse-beast-x',['WL Mouse Beast X'],[{vendorId:0x36a7,productId:0xa884},{vendorId:0x36a7,productId:0xa883}]),
  image('WLMOUSE Sword X','/images/devices/wlmouse-sword-x.webp','https://www.eloshapes.com/mouse/compare?p=wlmouse-sword-x',['WL Mouse Sword X'],[{vendorId:0x36a7,productId:0xa879},{vendorId:0x36a7,productId:0xa878}]),
  image('Endgame Gear XM2w 4k','/images/devices/endgame-gear-xm2w-4k.webp','https://www.eloshapes.com/mouse/compare?p=endgame-gear-xm2w-4k',['Endgame XM2w 4k']),
  image('Endgame Gear OP1w 4k','/images/devices/endgame-gear-op1w-4k.webp','https://www.eloshapes.com/mouse/compare?p=endgame-gear-op1w-4k',['Endgame OP1w 4k']),
  image('Endgame Gear OP1 8k v2','/images/devices/endgame-op1-8k-v2-black.webp','https://endgamegear.com/products/op1-8k-v2-wired-gaming-mouse',['Endgame OP1 8k v2'],[{vendorId:0x3367,productId:0x1978}]),
]);

function normalizeName(value:string){return value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\+/g,' plus ').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');}
const byName=new Map(DEVICE_IMAGE_CATALOG.flatMap(entry=>entry.aliases.map(alias=>[normalizeName(alias),entry] as const)));
const byIdentifier=new Map(DEVICE_IMAGE_CATALOG.flatMap(entry=>(entry.identifiers??[]).map(({vendorId,productId})=>[`${vendorId}:${productId}`,entry] as const)));
const byEloshapesName=new Map<string,DeviceImage>();
for(const entry of eloshapesImages as EloShapesImage[]) for(const key of entry.matchKeys) byEloshapesName.set(normalizeName(key),{model:key,src:entry.imageFile,sourceUrl:entry.sourceUrl});
const publicImage=(entry:CatalogImage):DeviceImage=>({src:entry.src,model:entry.model,sourceUrl:entry.sourceUrl});
// These are names emitted by the existing driver for the same mouse body:
// koone-session.ts:353; keychron-candidates.ts:5. They are display aliases only.
const runtimeImageAliases = new Map([
  ['CRDRAKO KO-ONE 8K', 'CRDRAKO KO-ONE'],
  ['CRDRAKO KO-ONE 8K RECEIVER', 'CRDRAKO KO-ONE'],
  ['Keychron M6 / Link-KM receiver candidate', 'Keychron M6'],
].map(([alias, model]) => [normalizeName(alias), normalizeName(model)]));
function namedImage(name:string):DeviceImage|null {const key=normalizeName(name),local=byName.get(key);return local?publicImage(local):byEloshapesName.get(key)??byEloshapesName.get(runtimeImageAliases.get(key)??'')??null;}

/** Resolve an exact locally stored product image; unknown or conflicting identities return null. */
export function resolveDeviceImage(identity:string|DeviceImageIdentity):DeviceImage|null {
  if(typeof identity==='string')return namedImage(identity);
  const names=[identity.model,identity.productName].filter((value):value is string=>typeof value==='string'&&!!value.trim());
  const nameMatches=[...new Map(names.map(namedImage).filter((entry):entry is DeviceImage=>!!entry).map(entry=>[entry.src,entry])).values()];
  if(nameMatches.length>1)return null;
  const hasIdentifier=typeof identity.vendorId==='number'&&Number.isInteger(identity.vendorId)&&typeof identity.productId==='number'&&Number.isInteger(identity.productId);
  const identifierMatch=hasIdentifier?byIdentifier.get(`${identity.vendorId as number}:${identity.productId as number}`):undefined;
  const identifierImage=identifierMatch?publicImage(identifierMatch):null;
  if(nameMatches[0]&&identifierImage&&nameMatches[0].src!==identifierImage.src)return null;
  return nameMatches[0]??identifierImage;
}
