import eloshapesImages from './device-images-eloshapes.json';

export interface DeviceImage {
  src: string;
  model: string;
  sourceUrl: string;
}
interface CatalogImage extends DeviceImage {
  aliases: readonly string[];
}
type EloShapesImage = {
  name: string;
  handle: string;
  sourceUrl: string;
  imageFile: string;
  matchKeys: string[];
};

const image = (
  model: string,
  src: string,
  sourceUrl: string,
  aliases: readonly string[] = []
): CatalogImage => Object.freeze({ model, src, sourceUrl, aliases: Object.freeze([model, ...aliases]) });

/** Existing checked-in product photos remain preferred for their exact models. */
const DEVICE_IMAGE_CATALOG: readonly CatalogImage[] = Object.freeze([
  image(
    'Logitech G PRO X SUPERLIGHT 2 SE',
    '/images/devices/logitech-pro-x-superlight-2-se-white.webp',
    'https://www.logitechg.com/en-us/shop/p/pro-x-superlight-2-se.910-006628',
    ['Logitech PRO X SUPERLIGHT 2 SE', 'PRO X SUPERLIGHT 2 SE']
  ),
  image(
    'Razer Viper V3 Pro',
    '/images/devices/razer-viper-v3-pro-white.webp',
    'https://www.razer.com/gaming-mice/Razer-Viper-V3-Pro/RZ01-05120200-R3G1'
  ),
  image(
    'Pulsar X2 v3',
    '/images/devices/pulsar-x2-v3.webp',
    'https://www.eloshapes.com/mouse/compare?p=pulsar-x2-v3',
    ['Pulsar X2V3']
  ),
  image(
    'Pulsar X2H',
    '/images/devices/pulsar-x2h.webp',
    'https://www.eloshapes.com/mouse/compare?p=pulsar-x2h'
  ),
  image(
    'WLMOUSE Beast X',
    '/images/devices/wlmouse-beast-x.webp',
    'https://www.eloshapes.com/mouse/compare?p=wlmouse-beast-x',
    ['WL Mouse Beast X']
  ),
  image(
    'WLMOUSE Sword X',
    '/images/devices/wlmouse-sword-x.webp',
    'https://www.eloshapes.com/mouse/compare?p=wlmouse-sword-x',
    ['WL Mouse Sword X']
  ),
  image(
    'Endgame Gear XM2w 4k',
    '/images/devices/endgame-gear-xm2w-4k.webp',
    'https://www.eloshapes.com/mouse/compare?p=endgame-gear-xm2w-4k',
    ['Endgame XM2w 4k']
  ),
  image(
    'Endgame Gear OP1w 4k',
    '/images/devices/endgame-gear-op1w-4k.webp',
    'https://www.eloshapes.com/mouse/compare?p=endgame-gear-op1w-4k',
    ['Endgame OP1w 4k']
  ),
  image(
    'Endgame Gear OP1 8k v2',
    '/images/devices/endgame-op1-8k-v2-black.webp',
    'https://endgamegear.com/products/op1-8k-v2-wired-gaming-mouse',
    ['Endgame OP1 8k v2']
  )
]);

function normalizeName(value: string) {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
const byName = new Map(
  DEVICE_IMAGE_CATALOG.flatMap(entry => entry.aliases.map(alias => [normalizeName(alias), entry] as const))
);
const byEloshapesName = new Map<string, DeviceImage>();
for (const entry of eloshapesImages as EloShapesImage[])
  for (const key of entry.matchKeys)
    byEloshapesName.set(normalizeName(key), { model: key, src: entry.imageFile, sourceUrl: entry.sourceUrl });
// These are names emitted by the existing driver for the same mouse body:
// koone-session.ts:353; keychron-candidates.ts:5. They are display aliases only.
const runtimeImageAliases = new Map(
  [
    ['CRDRAKO KO-ONE 8K', 'CRDRAKO KO-ONE'],
    ['CRDRAKO KO-ONE 8K RECEIVER', 'CRDRAKO KO-ONE'],
    ['Keychron M6 / Link-KM receiver candidate', 'Keychron M6']
  ].map(([alias, model]) => [normalizeName(alias), normalizeName(model)])
);
/** The locally stored photo for an exact model name, or null for an unknown model. */
export function resolveDeviceImage(model: string): DeviceImage | null {
  const key = normalizeName(model);
  return (
    byName.get(key) ??
    byEloshapesName.get(key) ??
    byEloshapesName.get(runtimeImageAliases.get(key) ?? '') ??
    null
  );
}
