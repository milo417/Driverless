#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCollect } from './research/collect.mjs';
export {
  allowedRemoteUrl,
  publicAddress,
  fetchPublicText,
  parseSupportedFacts,
  collectSupported
} from './research/collect.mjs';

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runCollect(process.argv.slice(2));
}
