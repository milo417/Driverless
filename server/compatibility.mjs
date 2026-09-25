import { z } from 'zod';
import { sha256 } from '../shared/device-schema.mjs';

const label = z.string().trim().min(1).max(240);
const httpsUrl = z.string().url().max(2048).refine(value => new URL(value).protocol === 'https:');
const identifier = z.object({ vendorId: z.number().int().min(0).max(65535), productId: z.number().int().min(0).max(65535) }).passthrough();
const record = z.object({
  id: label, brand: label, model: label, protocol: label,
  identifiers: z.array(identifier).max(100), sourceUrl: httpsUrl,
  upstreamStatus: z.enum(['verified','unverified','not-stated']),
  upstreamVerified: z.boolean().nullable(), mouseLabStatus: z.literal('catalog-only'),
  capabilities: z.record(z.unknown()).default({}),
  evidence: z.array(z.object({ kind: label, url: httpsUrl }).passthrough()).max(100).default([]),
  source: z.record(z.unknown()).default({}),
}).passthrough();
const snapshot = z.object({
  schemaVersion: z.literal(1), id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,100}$/),
  sourceKind: z.enum(['git-repository','vendor-public-snapshot']).default('git-repository'),
  repository: httpsUrl.nullable(), commit: z.string().regex(/^[a-f0-9]{40}$/).nullable(),
  revision: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
  sourceUrls: z.array(httpsUrl).min(1).max(100).optional(),
  fetchedAt: z.string().datetime(), license: z.record(z.unknown()),
  records: z.array(record).max(10000),
}).passthrough().superRefine((data, context) => {
  if (data.sourceKind === 'git-repository' && (!data.repository || !data.commit)) context.addIssue({code:z.ZodIssueCode.custom,message:'Git sources require a repository URL and commit.'});
  if (data.sourceKind === 'vendor-public-snapshot' && (data.commit !== null || data.repository !== null || !data.revision || !data.sourceUrls?.length)) context.addIssue({code:z.ZodIssueCode.custom,message:'Vendor sources require null Git fields, a SHA-256 revision and public source URLs.'});
});

export async function importCompatibility(db, input) {
  const data = snapshot.parse(input);
  const ids = new Set();
  for (const item of data.records) {
    if (ids.has(item.id)) throw new Error(`Duplicate compatibility record id: ${item.id}`);
    if (item.upstreamVerified !== null && item.upstreamVerified !== (item.upstreamStatus === 'verified')) throw new Error(`Conflicting upstream verification flags: ${item.id}`);
    if (JSON.stringify(item).length > 131072) throw new Error(`Compatibility record exceeds 128 KB: ${item.id}`);
    ids.add(item.id);
  }
  const { records, ...metadata } = data;
  const contentHash = await sha256(JSON.stringify(data));
  const previous = await db.prepare('SELECT content_hash FROM compatibility_sources WHERE id=?').bind(data.id).first();
  if (previous?.content_hash === contentHash) return { ok: true, sourceId: data.id, commit: data.commit, ...(data.revision?{revision:data.revision}:{}), records: records.length, unchanged: true };
  const importedAt = new Date().toISOString();
  const statements = [
    db.prepare('INSERT INTO compatibility_sources (id,commit_hash,content_hash,metadata_json,imported_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET commit_hash=excluded.commit_hash,content_hash=excluded.content_hash,metadata_json=excluded.metadata_json,imported_at=excluded.imported_at').bind(data.id,data.commit??data.revision,contentHash,JSON.stringify(metadata),importedAt),
    db.prepare('DELETE FROM compatibility_identifiers WHERE source_id=?').bind(data.id),
    db.prepare('DELETE FROM compatibility_devices WHERE source_id=?').bind(data.id),
  ];
  for (const item of records) {
    statements.push(db.prepare('INSERT INTO compatibility_devices (source_id,record_id,brand,model,protocol,upstream_status,record_json) VALUES (?,?,?,?,?,?,?)').bind(data.id,item.id,item.brand,item.model,item.protocol,item.upstreamStatus,JSON.stringify(item)));
    item.identifiers.forEach((usb,index) => statements.push(db.prepare('INSERT INTO compatibility_identifiers (source_id,record_id,identifier_index,vendor_id,product_id) VALUES (?,?,?,?,?)').bind(data.id,item.id,index,usb.vendorId,usb.productId)));
  }
  await db.batch(statements);
  return { ok: true, sourceId: data.id, commit: data.commit, ...(data.revision?{revision:data.revision}:{}), records: records.length, importedAt, unchanged: false };
}

const invalid = message => Object.assign(new Error(message), { status: 400 });
const numericParam = (params, name, fallback, maximum) => {
  const raw = params.get(name);
  if (raw === null) return fallback;
  if (!/^(?:0x[a-f0-9]+|\d+)$/i.test(raw)) throw invalid(`${name} 参数无效。`);
  const number = Number(raw);
  if (!Number.isSafeInteger(number) || number < 0 || number > maximum) throw invalid(`${name} 参数超出范围。`);
  return number;
};

async function sourceState(db) {
  const rows = await db.prepare('SELECT id,content_hash,imported_at FROM compatibility_sources ORDER BY id').all();
  const identity = rows.results.map(row => [row.id,row.content_hash,row.imported_at]);
  return { total: identity.length, revision: `sha256:${await sha256(JSON.stringify(identity))}` };
}
const changed = () => Object.assign(new Error('Catalog changed while loading; 请重新加载目录。'), {status: 409});

export async function listCompatibility(db, params = new URLSearchParams()) {
  const limit = numericParam(params,'limit',50,200);
  const offset = numericParam(params,'offset',0,1000000);
  if (limit < 1) throw invalid('limit 至少为 1。');
  const sourceMode = params.get('sources') ?? 'all';
  if (!['all','page'].includes(sourceMode)) throw invalid('sources 参数无效。');
  const pagedSources = sourceMode === 'page';
  const sourceLimit = numericParam(params,'sourceLimit',50,200);
  const sourceOffset = numericParam(params,'sourceOffset',0,1000000);
  if (sourceLimit < 1) throw invalid('sourceLimit 至少为 1。');
  const expectedRevision = params.get('catalogRevision');
  if (expectedRevision !== null && !/^sha256:[a-f0-9]{64}$/.test(expectedRevision)) throw invalid('catalogRevision 参数无效。');
  if (!pagedSources && ['sourceLimit','sourceOffset','catalogRevision'].some(key => params.has(key))) throw invalid('来源分页参数需要 sources=page。');
  const conditions = [], values = [];
  for (const column of ['brand','protocol']) {
    if (!params.has(column)) continue;
    const value = params.get(column).trim();
    if (value.length > 240) throw invalid(`${column} 参数过长。`);
    conditions.push(`lower(d.${column})=lower(?)`); values.push(value);
  }
  const query = params.get('query')?.trim();
  if (query) {
    if (query.length > 200) throw invalid('搜索内容过长。');
    conditions.push("lower(d.brand || ' ' || d.model || ' ' || d.protocol) LIKE lower(?) ESCAPE '!'");
    values.push(`%${query.replace(/[!%_]/g, character => `!${character}`)}%`);
  }
  if (params.has('verified')) {
    if (!['true','false'].includes(params.get('verified'))) throw invalid('verified 参数无效。');
    conditions.push(params.get('verified') === 'true' ? "d.upstream_status='verified'" : "d.upstream_status<>'verified'");
  }
  const vendorId = numericParam(params,'vendorId',null,65535), productId = numericParam(params,'productId',null,65535);
  if (vendorId !== null || productId !== null) {
    const usb = ['i.source_id=d.source_id','i.record_id=d.record_id'];
    if (vendorId !== null) { usb.push('i.vendor_id=?'); values.push(vendorId); }
    if (productId !== null) { usb.push('i.product_id=?'); values.push(productId); }
    conditions.push(`EXISTS (SELECT 1 FROM compatibility_identifiers i WHERE ${usb.join(' AND ')})`);
  }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  // Only compact identities are scanned; full metadata is paged on opt-in.
  const before = pagedSources ? await sourceState(db) : null;
  if (expectedRevision !== null && before.revision !== expectedRevision) throw changed();
  const [rows,total,sources,stats] = await Promise.all([
    db.prepare(`SELECT d.source_id,d.record_json FROM compatibility_devices d${where} ORDER BY lower(d.brand),lower(d.model),d.source_id,d.record_id LIMIT ? OFFSET ?`).bind(...values,limit,offset).all(),
    db.prepare(`SELECT COUNT(*) AS count FROM compatibility_devices d${where}`).bind(...values).first(),
    pagedSources
      ? db.prepare('SELECT metadata_json,imported_at FROM compatibility_sources ORDER BY id LIMIT ? OFFSET ?').bind(sourceLimit,sourceOffset).all()
      : db.prepare('SELECT metadata_json,imported_at FROM compatibility_sources ORDER BY id').all(),
    db.prepare("SELECT COUNT(*) AS devices, COALESCE(SUM(CASE WHEN upstream_status='verified' THEN 1 ELSE 0 END),0) AS upstream_verified FROM compatibility_devices").first(),
  ]);
  if (before && (await sourceState(db)).revision !== before.revision) throw changed();
  return {
    devices: rows.results.map(row => ({ ...JSON.parse(row.record_json), sourceId: row.source_id })),
    sources: sources.results.map(row => ({ ...JSON.parse(row.metadata_json), importedAt: row.imported_at })),
    stats: { devices: stats.devices, sources: before?.total ?? sources.results.length, upstreamVerified: stats.upstream_verified, mouseLabValidated: 0 },
    ...(before ? {catalogRevision: before.revision, sourcePagination: {offset: sourceOffset, limit: sourceLimit, total: before.total, hasMore: sourceOffset + sources.results.length < before.total}} : {}),
    pagination: { offset, limit, total: total.count, hasMore: offset + rows.results.length < total.count },
    hardwareControlAvailable: false,
  };
}
