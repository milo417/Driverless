import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ScyroxVirtualDevice } from './virtual-hid/scyrox-device.mjs';

export function renderScyroxVirtualHook(source, seed) {
  // Constructor validates the explicit seed without opening anything.
  new ScyroxVirtualDevice(seed);
  if (/^\s*import\b/m.test(source))
    throw new Error('The virtual oracle must not import Driverless implementation code.');
  return `/* Generated virtual WebHID device. No physical HID, USB driver, firmware execution, or network access. */
(() => {
${source.replace(/^export /gm, '')}
const device = new ScyroxVirtualDevice(${JSON.stringify(seed)});
const hid = installScyroxVirtualHid(device);
window.__driverlessFixture = {kind: 'independent-scyrox-virtual-hid', device, hid, actions: []};
window.DriverlessVirtualHid = {device, hid, snapshot: () => device.snapshot(), trace: () => device.trace, inject: fault => device.inject(fault), close: () => device.disconnect()};
const mark = () => {const label = document.createElement('div');label.textContent = 'VIRTUAL HID · Scyrox · no physical device';label.style.cssText='position:fixed;bottom:8px;left:8px;z-index:2147483647;padding:5px 9px;border:1px solid #e6be57;background:#191919;color:#ffe29a;font:12px monospace;pointer-events:none';document.body.append(label)};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mark,{once:true});else mark();
})();
`;
}

export async function buildVirtualHidHook({ check = false } = {}) {
  const source = await readFile(new URL('./virtual-hid/scyrox-device.mjs', import.meta.url), 'utf8');
  const seed = JSON.parse(
    await readFile(
      new URL('../../research/artifacts/scyrox-virtual-seed-20260909.json', import.meta.url),
      'utf8'
    )
  );
  const output = new URL('../../public/research/scyrox-virtual-hid.js', import.meta.url);
  const content = renderScyroxVirtualHook(source, seed);
  if (check) {
    if ((await readFile(output, 'utf8')) !== content)
      throw new Error('Virtual HID hook is stale; run node scripts/research/build-virtual-hid-hook.mjs.');
  } else {
    await mkdir(new URL('../../public/research/', import.meta.url), { recursive: true });
    await writeFile(output, content);
  }
  return output;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildVirtualHidHook({ check: process.argv.includes('--check') });
  console.log('Scyrox virtual WebHID hook ready. This does not emulate physical firmware.');
}
