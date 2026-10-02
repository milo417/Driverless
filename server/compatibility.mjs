import { z } from 'zod';
import { sha256 } from '../shared/device-schema.mjs';

const label = z.string().trim().min(1).max(240);
const httpsUrl = z
  .string()
  .url()
  .max(2048)
  .refine(value => new URL(value).protocol === 'https:');
const identifier = z
  .object({ vendorId: z.number().int().min(0).max(65535), productId: z.number().int().min(0).max(65535) })
  .passthrough();
const record = z
  .object({
    id: label,
    brand: label,
    model: label,
    protocol: label,
    identifiers: z.array(identifier).max(100),
    sourceUrl: httpsUrl,
    upstreamStatus: z.enum(['verified', 'unverified', 'not-stated']),
    upstreamVerified: z.boolean().nullable(),
    mouseLabStatus: z.literal('catalog-only'),
    capabilities: z.record(z.unknown()).default({}),
    evidence: z
      .array(z.object({ kind: label, url: httpsUrl }).passthrough())
      .max(100)
      .default([]),
    source: z.record(z.unknown()).default({})
  })
  .passthrough();
const snapshot = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,100}$/),
    sourceKind: z.enum(['git-repository', 'vendor-public-snapshot']).default('git-repository'),
    repository: httpsUrl.nullable(),
    commit: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .nullable(),
    revision: z
      .string()
      .regex(/^sha256:[a-f0-9]{64}$/)
      .optional(),
    sourceUrls: z.array(httpsUrl).min(1).max(100).optional(),
    fetchedAt: z.string().datetime(),
    license: z.record(z.unknown()),
    records: z.array(record).max(10000)
  })
  .passthrough()
  .superRefine((data, context) => {
    if (data.sourceKind === 'git-repository' && (!data.repository || !data.commit))
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Git sources require a repository URL and commit.'
      });
    if (
      data.sourceKind === 'vendor-public-snapshot' &&
      (data.commit !== null || data.repository !== null || !data.revision || !data.sourceUrls?.length)
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Vendor sources require null Git fields, a SHA-256 revision and public source URLs.'
      });
  });

/** @param {import('./postgres.mjs').Database} db @param {unknown} input */
export async function importCompatibility(db, input) {
  const data = snapshot.parse(input);
  const ids = new Set();
  for (const item of data.records) {
    if (ids.has(item.id)) throw new Error(`Duplicate compatibility record id: ${item.id}`);
    if (item.upstreamVerified !== null && item.upstreamVerified !== (item.upstreamStatus === 'verified'))
      throw new Error(`Conflicting upstream verification flags: ${item.id}`);
    if (JSON.stringify(item).length > 131072)
      throw new Error(`Compatibility record exceeds 128 KB: ${item.id}`);
    ids.add(item.id);
  }
  const { records, ...metadata } = data;
  const contentHash = await sha256(JSON.stringify(data));
  /** @type {import('pg').QueryResult<{content_hash: string}>} */
  const {
    rows: [previous]
  } = await db.query('SELECT content_hash FROM compatibility_sources WHERE id=$1', [data.id]);
  if (previous?.content_hash === contentHash)
    return {
      ok: true,
      sourceId: data.id,
      commit: data.commit,
      ...(data.revision ? { revision: data.revision } : {}),
      records: records.length,
      unchanged: true
    };
  const importedAt = new Date().toISOString();
  await db.transaction(async client => {
    await client.query(
      'INSERT INTO compatibility_sources (id,commit_hash,content_hash,metadata_json,imported_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET commit_hash=excluded.commit_hash,content_hash=excluded.content_hash,metadata_json=excluded.metadata_json,imported_at=excluded.imported_at',
      [data.id, data.commit ?? data.revision, contentHash, JSON.stringify(metadata), importedAt]
    );
    await client.query('DELETE FROM compatibility_identifiers WHERE source_id=$1', [data.id]);
    await client.query('DELETE FROM compatibility_devices WHERE source_id=$1', [data.id]);
    for (const item of records) {
      await client.query(
        'INSERT INTO compatibility_devices (source_id,record_id,brand,model,protocol,upstream_status,record_json) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [data.id, item.id, item.brand, item.model, item.protocol, item.upstreamStatus, JSON.stringify(item)]
      );
      for (const [index, usb] of item.identifiers.entries())
        await client.query(
          'INSERT INTO compatibility_identifiers (source_id,record_id,identifier_index,vendor_id,product_id) VALUES ($1,$2,$3,$4,$5)',
          [data.id, item.id, index, usb.vendorId, usb.productId]
        );
    }
  });
  return {
    ok: true,
    sourceId: data.id,
    commit: data.commit,
    ...(data.revision ? { revision: data.revision } : {}),
    records: records.length,
    importedAt,
    unchanged: false
  };
}

/** @param {string} message */
const invalid = message => Object.assign(new Error(message), { status: 400 });
/** @template {number | null} Fallback @param {URLSearchParams} params @param {string} name @param {Fallback} fallback @param {number} maximum @returns {number | Fallback} */
const numericParam = (params, name, fallback, maximum) => {
  const raw = params.get(name);
  if (raw === null) return fallback;
  if (!/^(?:0x[a-f0-9]+|\d+)$/i.test(raw)) throw invalid(`${name} 参数无效。`);
  const number = Number(raw);
  if (!Number.isSafeInteger(number) || number < 0 || number > maximum)
    throw invalid(`${name} 参数超出范围。`);
  return number;
};

/** @param {import('./postgres.mjs').Database} db */
async function sourceState(db) {
  /** @type {import('pg').QueryResult<{id: string, content_hash: string, imported_at: string}>} */
  const { rows } = await db.query(
    'SELECT id,content_hash,imported_at FROM compatibility_sources ORDER BY id'
  );
  const identity = rows.map(row => [row.id, row.content_hash, row.imported_at]);
  return { total: identity.length, revision: `sha256:${await sha256(JSON.stringify(identity))}` };
}
const changed = () =>
  Object.assign(new Error('Catalog changed while loading; 请重新加载目录。'), { status: 409 });

/** @param {import('./postgres.mjs').Database} db @param {URLSearchParams} [params] */
export async function listCompatibility(db, params = new URLSearchParams()) {
  const limit = numericParam(params, 'limit', 50, 200);
  const offset = numericParam(params, 'offset', 0, 1000000);
  if (limit < 1) throw invalid('limit 至少为 1。');
  const expectedRevision = params.get('catalogRevision');
  if (expectedRevision !== null && !/^sha256:[a-f0-9]{64}$/.test(expectedRevision))
    throw invalid('catalogRevision 参数无效。');
  const conditions = [],
    /** @type {(number | string)[]} */
    values = [];
  /** @param {number | string} value */
  const parameter = value => {
    values.push(value);
    return `$${values.length}`;
  };
  for (const column of ['brand', 'protocol']) {
    if (!params.has(column)) continue;
    const value = /** @type {string} */ (params.get(column)).trim();
    if (value.length > 240) throw invalid(`${column} 参数过长。`);
    conditions.push(`lower(d.${column})=lower(${parameter(value)})`);
  }
  const query = params.get('query')?.trim();
  if (query) {
    if (query.length > 200) throw invalid('搜索内容过长。');
    const pattern = `%${query.replace(/[!%_]/g, character => `!${character}`)}%`;
    conditions.push(
      `lower(d.brand || ' ' || d.model || ' ' || d.protocol) LIKE lower(${parameter(pattern)}) ESCAPE '!'`
    );
  }
  if (params.has('verified')) {
    if (!['true', 'false'].includes(/** @type {string} */ (params.get('verified'))))
      throw invalid('verified 参数无效。');
    conditions.push(
      params.get('verified') === 'true' ? "d.upstream_status='verified'" : "d.upstream_status<>'verified'"
    );
  }
  const vendorId = numericParam(params, 'vendorId', null, 65535),
    productId = numericParam(params, 'productId', null, 65535);
  if (vendorId !== null || productId !== null) {
    const usb = ['i.source_id=d.source_id', 'i.record_id=d.record_id'];
    if (vendorId !== null) usb.push(`i.vendor_id=${parameter(vendorId)}`);
    if (productId !== null) usb.push(`i.product_id=${parameter(productId)}`);
    conditions.push(`EXISTS (SELECT 1 FROM compatibility_identifiers i WHERE ${usb.join(' AND ')})`);
  }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  // Every page carries the catalog revision. A page asked for under an older
  // revision, or one that an import changed while it was read, is refused.
  const before = await sourceState(db);
  if (expectedRevision !== null && before.revision !== expectedRevision) throw changed();

  const [
    { rows },
    {
      rows: [total]
    },
    {
      rows: [stats]
    }
  ] =
    await /** @type {Promise<[import('pg').QueryResult<{source_id: string, record_json: string}>, import('pg').QueryResult<{count: import('./postgres.mjs').DatabaseCount}>, import('pg').QueryResult<{devices: import('./postgres.mjs').DatabaseCount, upstream_verified: import('./postgres.mjs').DatabaseCount}>]>} */ (
      Promise.all([
        db.query(
          `SELECT d.source_id,d.record_json FROM compatibility_devices d${where} ORDER BY lower(d.brand),lower(d.model),d.source_id,d.record_id LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
          [...values, limit, offset]
        ),
        db.query(`SELECT COUNT(*) AS count FROM compatibility_devices d${where}`, values),
        db.query(
          "SELECT COUNT(*) AS devices, COALESCE(SUM(CASE WHEN upstream_status='verified' THEN 1 ELSE 0 END),0) AS upstream_verified FROM compatibility_devices"
        )
      ])
    );
  if ((await sourceState(db)).revision !== before.revision) throw changed();
  return {
    devices: rows.map(row => ({
      .../** @type {import('zod').output<typeof record>} */ (JSON.parse(row.record_json)),
      sourceId: row.source_id
    })),
    stats: { devices: stats.devices, sources: before.total, upstreamVerified: stats.upstream_verified },
    catalogRevision: before.revision,
    pagination: {
      offset,
      limit,
      total: total.count,
      hasMore: offset + rows.length < /** @type {number} */ (total.count)
    }
  };
}
