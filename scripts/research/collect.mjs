#!/usr/bin/env node
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, stableJson, UPSTREAM_STATUSES } from './core.mjs';

const SOURCE_REPOSITORY = 'OpenMouse-Project/openmouse';
const BRANCH_URL = `https://api.github.com/repos/${SOURCE_REPOSITORY}/commits/control-panel`;
const FILE_PATH = 'src/supported-mice.ts';
export function allowedRemoteUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash)
      return false;
    if (url.href === BRANCH_URL) return true;
    return (
      url.hostname === 'raw.githubusercontent.com' &&
      /^\/OpenMouse-Project\/openmouse\/[0-9a-f]{40}\/src\/supported-mice\.ts$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}
export function publicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b] = address.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 192 && b === 0)
    );
  }
  if (family === 6) return /^[23][0-9a-f]{3}:/i.test(address) && !/^2001:db8:/i.test(address);
  return false;
}
function checkedLookup(host, options, callback) {
  dns.lookup(host, { all: true }, (error, addresses) => {
    if (error) {
      callback(error);
      return;
    }
    if (!addresses.length || addresses.some(item => !publicAddress(item.address))) {
      callback(new Error('Source DNS returned a non-public address'));
      return;
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
}
export function fetchPublicText(url, { timeout = 15000, maxBytes = 1024 * 1024, request = https.get } = {}) {
  if (!allowedRemoteUrl(url))
    return Promise.reject(new Error('Remote URL is outside the fixed source allowlist'));
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        headers: {
          'User-Agent': 'Driverless-Protocol-Research',
          Accept: 'application/vnd.github+json',
          'Accept-Encoding': 'identity'
        },
        lookup: checkedLookup
      },
      response => {
        if (response.statusCode !== 200) {
          response.resume();
          reject(new Error(`Public source HTTP ${response.statusCode}; redirects are rejected`));
          return;
        }
        if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') {
          response.destroy();
          reject(new Error('Compressed source responses are not accepted'));
          return;
        }
        if (Number(response.headers['content-length'] ?? 0) > maxBytes) {
          response.destroy();
          reject(new Error('Source exceeds size limit'));
          return;
        }
        let size = 0;
        const chunks = [];
        response.on('data', chunk => {
          size += chunk.length;
          if (size > maxBytes) {
            response.destroy(new Error('Source exceeds size limit'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        response.on('error', reject);
      }
    );
    const timer = setTimeout(() => req.destroy(new Error('Public source timed out')), timeout);
    timer.unref?.();
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
  });
}
export function parseSupportedFacts(source) {
  if (typeof source !== 'string' || source.length > 1024 * 1024) throw new Error('Invalid source text');
  const start = source.indexOf('export const MICE:');
  if (start < 0) throw new Error('Expected MICE declaration is missing');
  const body = source.slice(start);
  const pattern =
    /\{\s*brand:\s*("(?:[^"\\]|\\.)*")\s*,\s*model:\s*("(?:[^"\\]|\\.)*")\s*,\s*status:\s*("(?:[^"\\]|\\.)*")\s*,\s*req:\s*(\d+),([\s\S]*?)\}/g;
  const records = [...body.matchAll(pattern)].map(match => {
    const rawPids = (match[5].match(/pids:\s*\[([^\]]*)\]/) ?? [])[1] ?? '';
    const pids = rawPids
      .split(',')
      .map(value => value.trim())
      .filter(Boolean);
    if (pids.some(value => !/^(?:0x[0-9a-f]+|\d+)$/i.test(value)))
      throw new Error('Only literal product identifiers are accepted');
    const upstreamStatus = JSON.parse(match[3]);
    if (!UPSTREAM_STATUSES.has(upstreamStatus)) throw new Error('Unexpected upstream status');
    return {
      brand: JSON.parse(match[1]),
      model: JSON.parse(match[2]),
      upstreamStatus,
      historicalBaselineRequests: Number(match[4]),
      pids: pids.map(Number),
      line: source.slice(0, start + match.index).split('\n').length
    };
  });
  const declarationCount = (body.match(/\{\s*brand\s*:/g) ?? []).length;
  if (!records.length || records.length !== declarationCount)
    throw new Error('Static source syntax changed; manual parser review required');
  return records;
}
export async function collectSupported(fetchText = fetchPublicText) {
  const commitResponse = JSON.parse(await fetchText(BRANCH_URL));
  const commit = commitResponse.sha;
  if (
    !/^[a-f0-9]{40}$/.test(commit) ||
    !commitResponse.commit?.committer?.date ||
    !commitResponse.commit?.tree?.sha ||
    commit === commitResponse.commit.tree.sha
  )
    throw new Error('Expected a GitHub commit object, not a tree');
  const source = await fetchText(
    `https://raw.githubusercontent.com/${SOURCE_REPOSITORY}/${commit}/${FILE_PATH}`
  );
  return {
    schemaVersion: 1,
    id: 'openmouse-supported-list',
    repository: `https://github.com/${SOURCE_REPOSITORY}`,
    commit,
    commitDate: commitResponse.commit.committer.date,
    commitVerification: 'GitHub REST /commits/control-panel .sha; never .commit.tree.sha',
    sourcePath: FILE_PATH,
    sourceUrl: `https://github.com/${SOURCE_REPOSITORY}/blob/${commit}/${FILE_PATH}`,
    sourceSha256: sha256(source),
    license:
      'AGPL-3.0; extracted factual model/status/PID declarations only; no driver or application source included',
    scope:
      'Static source list, not live request counts. Historical baseline requests are never used as live demand.',
    records: parseSupportedFacts(source)
  };
}
export async function runCollect(args) {
  if (args.length !== 2 || args[0] !== '--out')
    throw new Error(
      'Usage: node scripts/research-collect.mjs --out research/collected/openmouse-supported.json'
    );
  const output = path.resolve(args[1]);
  const snapshot = await collectSupported();
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, stableJson(snapshot));
  console.log(JSON.stringify({ output, commit: snapshot.commit, records: snapshot.records.length }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runCollect(process.argv.slice(2));
}
