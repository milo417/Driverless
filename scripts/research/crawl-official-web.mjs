#!/usr/bin/env node
// Download public vendor sources as inert bytes. Never import or execute them.
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const DEFAULTS = {
  depth: 4,
  concurrency: 8,
  timeout: 20000,
  maxFilesPerOrigin: 160,
  maxFileBytes: 20_000_000,
  maxTotalBytes: 200_000_000
};
export function sourceUrl(raw, base) {
  const u = new URL(raw, base);
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password)
    throw new Error('Expected a public HTTP(S) source URL without credentials.');
  u.hash = '';
  return u.href;
}
export function classifySource(url, contentType, bytes) {
  const text = bytes.toString('utf8'),
    extension = extname(new URL(url).pathname).toLowerCase();
  const html = /^\s*(?:<!doctype\s+html|<html\b)/i.test(text);
  if (['.js', '.mjs', '.json'].includes(extension) && html) return 'html-fallback';
  if (extension === '.json' || contentType.includes('application/json')) {
    try {
      JSON.parse(text);
      return 'json';
    } catch {
      return 'invalid-json';
    }
  }
  if (html || contentType.includes('text/html')) return 'html';
  if (['.js', '.mjs'].includes(extension) || /javascript|ecmascript/.test(contentType)) return 'javascript';
  return 'other';
}
export function discoverSources(
  text,
  parentUrl,
  {
    kind,
    assetBaseUrl = parentUrl,
    allowedOrigins = [new URL(parentUrl).origin],
    followExternalAssets = false
  } = {}
) {
  const found = new Map(),
    allow = new Set(allowedOrigins);
  const add = (raw, basis, offset, base = parentUrl) => {
    if (!raw || /[\\{}\s]/.test(raw) || /monacoeditorwork|worker\.bundle|(?:^|\/)node_modules\//i.test(raw))
      return;
    let url;
    try {
      url = sourceUrl(raw.replaceAll('&amp;', '&'), base);
    } catch {
      return;
    }
    if ((!allow.has(new URL(url).origin) && !followExternalAssets) || !/\.(?:m?js|json)(?:\?|$)/i.test(url))
      return;
    if (
      /(?:google-analytics|googletagmanager|doubleclick|facebook|tiktok|judge\.me|klaviyo|goaffpro)\./i.test(
        new URL(url).hostname
      )
    )
      return;
    if (!found.has(url))
      found.set(url, { url, basis, sourceByteOffset: Buffer.byteLength(text.slice(0, offset)) });
  };
  if (kind === 'html') {
    for (const m of text.matchAll(/<(script|link)\b[^>]*>/gi)) {
      if (m[1].toLowerCase() === 'link' && !/\brel\s*=\s*["'](?:modulepreload|preload)["']/i.test(m[0]))
        continue;
      const attr = m[0].match(/\b(?:src|href)\s*=\s*["']([^"']+)["']/i);
      if (attr) add(attr[1], 'html-reference', m.index);
    }
  }
  if (kind === 'javascript' || kind === 'html') {
    for (const m of text.matchAll(/\b(?:from\s*|import\s*\(?\s*)["']([^"']+)["']/g))
      add(m[1], 'module-import', m.index);
    // Bundler dependency tables contain literal hashed asset paths. Restrict this
    // fallback to hashed files or explicit configuration paths, not sample file.js.
    for (const m of text.matchAll(/["']([^"'<>\s]+\.(?:m?js|json)(?:\?[^"'<>\s]*)?)["']/g)) {
      const raw = m[1];
      if (
        /(?:[-.][A-Za-z0-9_-]{6,})\.m?js(?:\?|$)/.test(raw) ||
        /(?:^|\/)(?:cfg|config|env-models[^/]*)\.json(?:\?|$)/i.test(raw)
      ) {
        let base = parentUrl;
        const directory = raw.match(/^(assets|static|js)\//)?.[1];
        if (directory) {
          const parent = new URL(parentUrl),
            marker = `/${directory}/`,
            index = parent.pathname.lastIndexOf(marker);
          // Vite tables are relative to the deployed build root, including a
          // versioned CDN prefix. Preserve that prefix rather than using the
          // first HTML page's origin after a cross-origin script/redirect.
          base = index >= 0 ? new URL(parent.pathname.slice(0, index + 1), parent.origin).href : assetBaseUrl;
        }
        add(raw, 'literal-bundler-or-config-reference', m.index, base);
      }
    }
  }
  return [...found.values()];
}

/** Only explicit driver/download anchors are followed; social/navigation links
 * and arbitrary URLs embedded in prose never become crawl targets. Native
 * downloads are inventoried, leaving extraction to the native research workflow. */
export function discoverDriverLinks(text, parentUrl) {
  const result = new Map();
  for (const match of text.matchAll(/<a\b([^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*)>([\s\S]*?)<\/a>/gi)) {
    let url;
    try {
      url = sourceUrl(match[2].replaceAll('&amp;', '&'), parentUrl);
    } catch {
      continue;
    }
    const u = new URL(url),
      label = match[3]
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (
      /(?:^|\.)(?:facebook|instagram|twitter|x|youtube|tiktok|discord|reddit|linkedin)\.(?:com|gg)$/i.test(
        u.hostname
      )
    )
      continue;
    const native =
      /\.(?:exe|msi|dmg|pkg|zip|7z)(?:\?|$)/i.test(url) ||
      /\/downloads\/.*\/(?:windows|mac|macos)(?:\?|$)/i.test(url);
    const context = label + ' ' + match[1];
    const explicitDriver =
      /web\s*(?:hub|driver?|config)|browser\s*(?:driver?|config)|software|driver|驱动|网页|启动器|軟體|软件/i.test(
        context
      );
    const driverPath = /\b(?:hub|launcher|controlhub|qmk|ninjaforce|scyrox)\b/i.test(
      u.hostname + ' ' + u.pathname
    );
    if (!native && !explicitDriver && !driverPath) continue;
    if (/\.(?:png|jpe?g|webp|svg|pdf|mp4|mp3)(?:\?|$)/i.test(url)) continue;
    if (!result.has(url))
      result.set(url, {
        url,
        label: label.slice(0, 200),
        kind: native ? 'native-download' : 'driver-entry',
        sourceByteOffset: Buffer.byteLength(text.slice(0, match.index))
      });
  }
  return [...result.values()];
}

export async function crawlOfficialWeb(config, { out, ...overrides } = {}) {
  const options = { ...DEFAULTS, ...config.options, ...overrides };
  for (const key of Object.keys(DEFAULTS))
    if (!Number.isSafeInteger(options[key]) || options[key] < 0 || (key !== 'depth' && options[key] === 0))
      throw new Error(`Invalid ${key}.`);
  if (!Array.isArray(config.sources) || !config.sources.length)
    throw new Error('Config requires nonempty sources.');
  const output = resolve(
    out ?? `.mouselab-local/official-web/${new Date().toISOString().replaceAll(':', '-')}`
  );
  await mkdir(output, { recursive: true });
  const queue = [],
    seen = new Set(),
    counts = new Map(),
    files = [],
    skipped = [];
  let storedBytes = 0;
  const enqueue = job => {
    if (seen.has(job.url)) return;
    seen.add(job.url);
    const origin = new URL(job.url).origin,
      n = counts.get(origin) ?? 0;
    if (n >= options.maxFilesPerOrigin) {
      skipped.push({ url: job.url, reason: 'origin-file-limit' });
      return;
    }
    counts.set(origin, n + 1);
    queue.push(job);
  };
  for (const s of config.sources) {
    if (typeof s.brand !== 'string' || !s.brand.match(/^[a-z0-9][a-z0-9_-]*$/))
      throw new Error('Source brand must be a safe lowercase identifier.');
    const url = sourceUrl(s.url);
    enqueue({
      ...s,
      url,
      parentUrl: s.parentUrl ?? null,
      depth: 0,
      assetBaseUrl: s.assetBaseUrl ?? url,
      allowedOrigins: [new URL(url).origin, ...(s.allowedOrigins ?? [])]
    });
  }
  const snapshot = () => ({
    schemaVersion: 1,
    observedAt: new Date().toISOString(),
    scope:
      'Public official pages and literal linked static JS/JSON. No vendor code execution, login, HID, or firmware actions. TLS validation remains enabled.',
    config,
    options,
    counts: {
      attempted: files.length,
      downloaded: files.filter(x => x.sha256).length,
      usable: files.filter(x => x.result === 'downloaded' && ['html', 'javascript', 'json'].includes(x.kind))
        .length,
      storedBytes
    },
    files,
    skipped
  });
  const fetchOne = async job => {
    const row = {
      brand: job.brand,
      url: job.url,
      parentUrl: job.parentUrl,
      depth: job.depth,
      role: job.role ?? 'panel',
      sourceUrl: job.sourceUrl ?? null,
      reference: job.reference ?? null,
      observedAt: new Date().toISOString()
    };
    let response;
    try {
      const signal = AbortSignal.timeout(options.timeout);
      let currentUrl = job.url;
      row.redirects = [];
      for (let redirect = 0; redirect <= 8; redirect++) {
        response = await fetch(currentUrl, {
          signal,
          redirect: 'manual',
          headers: {
            'user-agent': 'Driverless official static-source research',
            accept: 'text/html,application/javascript,application/json;q=0.9,*/*;q=0.1'
          }
        });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw new Error('Redirect has no Location.');
        const next = sourceUrl(location, currentUrl);
        row.redirects.push({ from: currentUrl, status: response.status, to: next });
        currentUrl = next;
        if (redirect === 8) throw new Error('Redirect limit.');
      }
      row.status = response.status;
      row.finalUrl = response.url;
      row.contentType = response.headers.get('content-type') ?? '';
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      const length = Number(response.headers.get('content-length'));
      if (Number.isFinite(length) && length > 0) row.contentLength = length;
      if (length > options.maxFileBytes) {
        await response.body?.cancel();
        throw new Error('File size limit.');
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > options.maxFileBytes) throw new Error('File size limit.');
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);
      row.kind = classifySource(response.url, row.contentType, buffer);
      row.bytes = buffer.length;
      if (storedBytes + buffer.length > options.maxTotalBytes) throw new Error('Total stored byte limit.');
      storedBytes += buffer.length;
      row.sha256 = createHash('sha256').update(buffer).digest('hex');
      const extension = { html: '.html', javascript: '.js', json: '.json' }[row.kind] ?? '.txt';
      row.path = join(job.brand, `${row.sha256.slice(0, 16)}${extension}`);
      await mkdir(join(output, job.brand), { recursive: true });
      await writeFile(join(output, row.path), buffer);
      row.result = ['html-fallback', 'invalid-json', 'other'].includes(row.kind)
        ? 'downloaded-unusable'
        : 'downloaded';
      if (
        job.depth < options.depth &&
        job.role !== 'source-page' &&
        ['html', 'javascript'].includes(row.kind)
      ) {
        const origin = new URL(response.url).origin;
        row.references = discoverSources(buffer.toString('utf8'), response.url, {
          kind: row.kind,
          assetBaseUrl: job.assetBaseUrl,
          allowedOrigins: [origin, ...job.allowedOrigins],
          followExternalAssets: config.followExternalAssets === true
        });
        for (const ref of row.references)
          enqueue({ ...job, url: ref.url, parentUrl: response.url, depth: job.depth + 1, reference: ref });
      }
      if (row.kind === 'html' && config.followDriverLinks === true) {
        row.driverLinks = discoverDriverLinks(buffer.toString('utf8'), response.url);
        if (job.depth < options.depth)
          for (const ref of row.driverLinks) {
            if (ref.kind === 'native-download') continue;
            const isSourcePage = /\/(?:pages|support|blogs)\//.test(new URL(ref.url).pathname);
            enqueue({
              ...job,
              url: ref.url,
              parentUrl: response.url,
              depth: job.depth + 1,
              role: isSourcePage ? 'source-page' : 'panel',
              assetBaseUrl: ref.url,
              reference: ref
            });
          }
      }
    } catch (e) {
      row.result = 'error';
      row.error = e.message;
      if (e.cause?.code) row.errorCode = e.cause.code;
    }
    files.push(row);
    return row;
  };
  // Each batch completes before persisting the manifest; all fetch deadlines also
  // cover streamed body reads. No overlapping manifest writes or detached tasks.
  while (queue.length) {
    const batch = queue.splice(0, options.concurrency);
    await Promise.all(batch.map(fetchOne));
    const tmp = join(output, 'manifest.json.tmp');
    await writeFile(tmp, JSON.stringify(snapshot(), null, 2) + '\n');
    await rename(tmp, join(output, 'manifest.json'));
    if (storedBytes >= options.maxTotalBytes) {
      skipped.push(...queue.splice(0).map(j => ({ url: j.url, reason: 'total-byte-limit' })));
      break;
    }
  }
  const result = snapshot();
  await writeFile(join(output, 'manifest.json'), JSON.stringify(result, null, 2) + '\n');
  return { ...result, output };
}

async function main() {
  const args = process.argv.slice(2),
    params = {};
  if (args.includes('--help')) {
    console.log(
      'Usage: node scripts/research/crawl-official-web.mjs --config sources.json [--out .mouselab-local/official-web/run] [--depth 4] [--concurrency 8] [--timeout 20000]\nConfig: {sources:[{brand,url,sourceUrl?,parentUrl?,role?:"panel"|"source-page",assetBaseUrl?,allowedOrigins?:[]}],followExternalAssets?:true,followDriverLinks?:true,options?:{depth,concurrency,timeout,maxFilesPerOrigin,maxFileBytes,maxTotalBytes}}\nDownloads only literal static references; defaults exclude editor workers, media and binaries. Optional official driver anchors and external static references retain their parent source. Native downloads are inventoried only. Output includes timestamps, redirect chains, ancestry, content types, byte lengths and SHA-256.'
    );
    return;
  }
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]?.replace(/^--/, '');
    if (!['config', 'out', ...Object.keys(DEFAULTS)].includes(key) || !args[i + 1])
      throw new Error(`Unknown or incomplete option ${args[i]}`);
    params[key] = ['config', 'out'].includes(key) ? args[i + 1] : Number(args[i + 1]);
  }
  if (!params.config) throw new Error('--config is required.');
  const config = JSON.parse(await readFile(params.config, 'utf8'));
  delete params.config;
  const result = await crawlOfficialWeb(config, params);
  console.log(
    JSON.stringify(
      {
        output: result.output,
        counts: result.counts,
        errors: result.files.filter(x => x.result === 'error').length
      },
      null,
      2
    )
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(e => {
    console.error(e.message);
    process.exitCode = 1;
  });
