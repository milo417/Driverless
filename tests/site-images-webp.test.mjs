import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { join, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
// Bitmaps only. SVG is vector and ICO is a favicon container; neither is a WebP candidate.
const BITMAP = new Set(['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.tif', '.tiff', '.avif']);
const SOURCE = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.css']);
const SKIP = new Set(['node_modules', '.git', 'dist', '.next', 'coverage']);

async function walk(dir, hit) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, hit);
    else await hit(full);
  }
}

test('every bitmap the site ships is WebP', async () => {
  const offenders = [];
  await walk(join(root, 'public'), async file => {
    if (BITMAP.has(extname(file).toLowerCase())) offenders.push(relative(root, file));
  });
  assert.deepEqual(
    offenders,
    [],
    `public/ must contain WebP only; convert with\n  cwebp -q 92 -m 6 -alpha_q 100 -metadata none <in> -o <out>\noffenders:\n${offenders.join('\n')}`
  );
});

test('no component or stylesheet points at a non-WebP bitmap', async () => {
  const offenders = [];
  for (const dir of ['components', 'app', 'lib']) {
    await walk(join(root, dir), async file => {
      if (!SOURCE.has(extname(file).toLowerCase())) return;
      const text = await readFile(file, 'utf8');
      for (const match of text.matchAll(
        /["'`(]([^"'`()\s]*\/images\/[^"'`()\s]+?\.(?:png|jpe?g|gif|bmp|avif))["'`)]/gi
      )) {
        offenders.push(`${relative(root, file)} -> ${match[1]}`);
      }
    });
  }
  assert.deepEqual(offenders, [], `these references must use .webp:\n${offenders.join('\n')}`);
});
