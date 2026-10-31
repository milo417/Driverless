import {readFileSync} from 'node:fs';

const manifest=JSON.parse(readFileSync(new URL('../../research/artifacts/offline-capture-fixtures-20261011.json',import.meta.url),'utf8'));
const paths=new Map(manifest.files.map(file=>[file.source,file.preservedPath]));

// Preserve provenance paths inside the original evidence documents while
// loading byte-identical, repository-owned copies on a clean checkout.
export const offlineFixturePath=source=>paths.get(source)??source;
