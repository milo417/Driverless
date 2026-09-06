import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openConfiguredDatabase } from './database.mjs';
import { importCompatibility } from './compatibility.mjs';

const filename = process.argv[2];
if (!filename) throw new Error('Usage: node server/import-compatibility.mjs data/upstream/openmouse-catalog.json');
const bytes = await readFile(resolve(filename));
if (bytes.byteLength > 20 * 1024 * 1024) throw new Error('Catalog snapshot exceeds 20 MB.');
const data = JSON.parse(bytes.toString('utf8'));
const { DB } = await openConfiguredDatabase();
try { console.log(JSON.stringify(await importCompatibility(DB, data))); }
finally { await DB.close(); }
