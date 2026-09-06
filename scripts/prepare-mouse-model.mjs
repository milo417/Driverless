import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Offline source preparation only. Runtime uses PNG previews and does not ship
// the private geometry or load any 3D decoder in the browser.
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const kyuuRoot = resolve(projectRoot, '../Kyuu');
const source = resolve(process.argv[2] || `${kyuuRoot}/preview/wallhack-webgl/assets/models/iwa-grip-mouse-overview.glb`);
const toolsRoot = resolve(process.argv[3] || `${kyuuRoot}/delivery/model-assets/node_modules`);
const importTool = (path) => import(pathToFileURL(resolve(toolsRoot, path)).href);
const [{ NodeIO }, { ALL_EXTENSIONS }, { prune }, dracoModule] = await Promise.all([
  importTool('@gltf-transform/core/dist/index.js'),
  importTool('@gltf-transform/extensions/dist/index.js'),
  importTool('@gltf-transform/functions/dist/index.js'),
  importTool('draco3dgltf/draco3dgltf.js'),
]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await dracoModule.default.createDecoderModule(),
});
const document = await io.read(source);
const root = document.getRoot();
const body = root.listNodes().find((node) => node.getName() === 'Supplied_Mouse_Display_Carrier');
if (!body?.getMesh()) throw new Error('The expected KO ONE mouse shell was not found.');
const primitive = body.getMesh().listPrimitives()[0];
function geometryHash(p) {
  const hash = createHash('sha256');
  for (const accessor of [p.getAttribute('POSITION'), p.getAttribute('NORMAL'), p.getIndices()]) {
    const array = accessor.getArray();
    hash.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
  }
  return hash.digest('hex');
}
const originalGeometry = geometryHash(primitive);
for (const scene of root.listScenes()) {
  for (const node of scene.listChildren()) if (node !== body) scene.removeChild(node);
}
root.listExtensionsUsed().find((extension) => extension.extensionName === 'KHR_draco_mesh_compression')?.dispose();
await document.transform(prune({ keepAttributes: true }));
body.setName('CRDRAKO_KO_ONE');
const destination = resolve(projectRoot, 'vendor/geometry/crdrako-ko-one.glb');
await mkdir(dirname(destination), { recursive: true });
await io.write(destination, document);
const verification = await io.read(destination);
const verifiedBody = verification.getRoot().listNodes().find((node) => node.getName() === 'CRDRAKO_KO_ONE');
const exportedGeometry = geometryHash(verifiedBody.getMesh().listPrimitives()[0]);
if (exportedGeometry !== originalGeometry) throw new Error('The mouse geometry changed during export.');
if (verification.getRoot().listExtensionsRequired().some((extension) => /draco|meshopt/i.test(extension.extensionName))) {
  throw new Error('The exported model still requires a compressed geometry decoder.');
}
const digest = (buffer) => createHash('sha256').update(buffer).digest('hex');
const provenance = {
  model: 'CRDRAKO KO ONE',
  source: 'Kyuu/preview/wallhack-webgl/assets/models/iwa-grip-mouse-overview.glb',
  sourceSha256: digest(await readFile(source)),
  output: 'vendor/geometry/crdrako-ko-one.glb',
  outputSha256: digest(await readFile(destination)),
  bytes: (await stat(destination)).size,
  geometrySha256: exportedGeometry,
  geometryPreserved: true,
  vertices: primitive.getAttribute('POSITION').getCount(),
  triangles: primitive.getIndices().getCount() / 3,
  removed: 'Four independently modeled IWA grip patches; no mouse-shell geometry changed.',
  materialPreviews: ['陶瓷白', '石墨黑', '钛银'],
  note: 'Preview finishes are visual material settings, not verified physical product options.',
};
await writeFile(resolve(projectRoot, 'public/models/crdrako-ko-one.provenance.json'), `${JSON.stringify(provenance, null, 2)}\n`);
console.log(`Prepared ${destination} (${provenance.bytes} bytes); shell geometry verified unchanged.`);
