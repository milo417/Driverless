import { canonicalDevice, sha256 } from '../shared/device-schema.mjs';

/** @param {string} message @param {number} [status] */
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const candidateLimit = 40;

/** @param {import('./postgres.mjs').Database} db @param {Pick<import('zod').output<typeof import('../shared/device-schema.mjs').descriptorSchema>, 'vendorId' | 'productId'>} device */
export async function protocolCandidates(db, device) {
  /** @type {import('pg').QueryResult<{source_id: string, record_json: string}>} */
  const { rows } = await db.query(
    `SELECT d.source_id,d.record_json FROM compatibility_devices d
    WHERE EXISTS (SELECT 1 FROM compatibility_identifiers i WHERE i.source_id=d.source_id AND i.record_id=d.record_id AND i.vendor_id=$1 AND i.product_id=$2)
    ORDER BY d.source_id,d.record_id LIMIT $3`,
    [device.vendorId, device.productId, candidateLimit + 1]
  );
  return {
    candidates: rows.slice(0, candidateLimit).map(row => {
      const item =
        /** @type {{id: string, brand: string, model: string, protocol: string, sourceUrl: string, upstreamStatus: string}} */ (
          JSON.parse(row.record_json)
        );
      return {
        sourceId: row.source_id,
        id: item.id,
        brand: item.brand,
        model: item.model,
        protocol: item.protocol,
        sourceUrl: item.sourceUrl,
        upstreamStatus: item.upstreamStatus
      };
    }),
    candidatesTruncated: rows.length > candidateLimit
  };
}

/** @param {import('./postgres.mjs').Database} db @param {string} fingerprint */
export async function evidenceSummary(db, fingerprint) {
  const { rows } = await db.query(
    `SELECT protocol,adapter_version,feature,outcome,kind,connection,COUNT(*) AS count
    FROM feature_evidence WHERE fingerprint=$1 GROUP BY protocol,adapter_version,feature,outcome,kind,connection
    ORDER BY protocol,adapter_version,feature,outcome,kind,connection LIMIT 200`,
    [fingerprint]
  );
  return rows.map(row => ({
    protocol: row.protocol,
    adapterVersion: row.adapter_version,
    feature: row.feature,
    outcome: row.outcome,
    kind: row.kind,
    connection: row.connection,
    count: row.count
  }));
}

/** @param {import('./postgres.mjs').Database} db @param {import('zod').output<typeof import('../shared/device-schema.mjs').descriptorSchema>} device */
export async function matchSupport(db, device) {
  const fingerprint = await sha256(canonicalDevice(device));
  const [
    {
      rows: [known]
    },
    catalog,
    evidence
  ] = await Promise.all([
    /** @type {Promise<import('pg').QueryResult<{status: string, reports_count: number}>>} */ (
      db.query('SELECT status,reports_count FROM devices WHERE fingerprint=$1', [fingerprint])
    ),
    protocolCandidates(db, device),
    evidenceSummary(db, fingerprint)
  ]);
  return {
    fingerprint,
    status: known ? 'reported' : catalog.candidates.length ? 'catalog-candidate' : 'unknown',
    knownDescriptor: !!known,
    registryStatus: known?.status ?? null,
    reportsCount: known?.reports_count ?? 0,
    ...catalog,
    evidence
  };
}

/** @param {import('./postgres.mjs').Database} db @param {string} fingerprint @param {import('zod').output<typeof import('../shared/device-schema.mjs').featureEvidenceSchema>} evidence */
export async function recordFeatureEvidence(db, fingerprint, evidence) {
  const {
    rows: [device]
  } = await db.query('SELECT fingerprint FROM devices WHERE fingerprint=$1', [fingerprint]);
  if (!device) throw fail('设备记录不存在。', 404);
  const contentHash = await sha256(JSON.stringify({ fingerprint, ...evidence }));
  const now = new Date().toISOString();
  const { rowCount } = await db.query(
    `INSERT INTO feature_evidence
    (id,fingerprint,protocol,adapter_version,feature,outcome,kind,connection,firmware,source_url,notes,tested_at,created_at,content_hash)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT(id) DO NOTHING`,
    [
      evidence.id,
      fingerprint,
      evidence.protocol,
      evidence.adapterVersion,
      evidence.feature,
      evidence.outcome,
      evidence.kind,
      evidence.connection,
      evidence.firmware,
      evidence.sourceUrl ?? null,
      evidence.notes,
      evidence.testedAt,
      now,
      contentHash
    ]
  );
  /** @type {import('pg').QueryResult<{content_hash: string}>} */
  const {
    rows: [saved]
  } = await db.query('SELECT content_hash FROM feature_evidence WHERE id=$1', [evidence.id]);
  if (saved.content_hash !== contentHash) throw fail('证据编号已用于其他内容。', 409);
  return { ok: true, id: evidence.id, fingerprint, duplicate: rowCount === 0 };
}

/** @param {URLSearchParams} params @param {string} name @param {number} fallback @param {number} max */
const integerParam = (params, name, fallback, max) => {
  const value = params.get(name);
  if (value === null) return fallback;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max)
    throw fail(`${name} 参数无效。`);
  return Number(value);
};

/** @param {import('./postgres.mjs').Database} db @param {URLSearchParams} params */
export async function researchQueue(db, params) {
  const limit = integerParam(params, 'limit', 25, 100),
    offset = integerParam(params, 'offset', 0, 1000000);
  if (!limit) throw fail('limit 至少为 1。');
  const privateFlag = params.get('includePrivate');
  if (privateFlag !== null && !['true', 'false'].includes(privateFlag))
    throw fail('includePrivate 参数无效。');
  const includePrivate = privateFlag === 'true';
  const status = params.get('status');
  if (status !== null && !['new', 'analyzing', 'testing', 'validated'].includes(status))
    throw fail('status 参数无效。');
  const where = status ? ' WHERE status=$1' : '',
    values = status ? [status] : [];

  const [
    { rows },
    {
      rows: [total]
    }
  ] =
    await /** @type {Promise<[import('pg').QueryResult<{fingerprint: string, vendor_id: number, product_id: number, descriptor_json: string, status: string, reports_count: number, first_seen: string, last_seen: string}>, import('pg').QueryResult<{count: import('./postgres.mjs').DatabaseCount}>]>} */ (
      Promise.all([
        db.query(
          `SELECT fingerprint,vendor_id,product_id,descriptor_json,status,reports_count,first_seen,last_seen FROM devices${where}
      ORDER BY reports_count DESC,first_seen ASC,fingerprint ASC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
          [...values, limit, offset]
        ),
        db.query(`SELECT COUNT(*) AS count FROM devices${where}`, values)
      ])
    );
  const fingerprints = rows.map(row => row.fingerprint);
  /** @type {{fingerprint: string, connection: string, reports: import('./postgres.mjs').DatabaseCount}[]} */
  const connectionRows = fingerprints.length
    ? (
        await /** @type {Promise<import('pg').QueryResult<{fingerprint: string, connection: string, reports: import('./postgres.mjs').DatabaseCount}>>} */ (
          db.query(
            `SELECT fingerprint,connection,COUNT(*) AS reports
    FROM reports WHERE fingerprint=ANY($1)
    GROUP BY fingerprint,connection ORDER BY fingerprint,connection`,
            [fingerprints]
          )
        )
      ).rows
    : [];
  /** @type {Map<string, {connection: string, reports: import('./postgres.mjs').DatabaseCount}[]>} */
  const connectionsByFingerprint = new Map();
  for (const row of connectionRows) {
    if (!connectionsByFingerprint.has(row.fingerprint)) connectionsByFingerprint.set(row.fingerprint, []);
    /** @type {{connection: string, reports: import('./postgres.mjs').DatabaseCount}[]} */ (
      connectionsByFingerprint.get(row.fingerprint)
    ).push({ connection: row.connection, reports: row.reports });
  }
  // Cache only public VID/PID candidates within this request. Evidence and
  // private context remain keyed by the exact descriptor fingerprint.
  /** @type {Map<string, ReturnType<typeof protocolCandidates>>} */
  const catalogByUsb = new Map();
  /** @param {(typeof rows)[number]} row */
  const enrich = async row => {
    const descriptor =
      /** @type {import('zod').output<typeof import('../shared/device-schema.mjs').descriptorSchema>} */ (
        JSON.parse(row.descriptor_json)
      );
    const usbKey = `${descriptor.vendorId}:${descriptor.productId}`;
    if (!catalogByUsb.has(usbKey)) catalogByUsb.set(usbKey, protocolCandidates(db, descriptor));
    const [catalog, evidence] = await Promise.all([
      /** @type {ReturnType<typeof protocolCandidates>} */ (catalogByUsb.get(usbKey)),
      evidenceSummary(db, row.fingerprint)
    ]);
    /** @type {{
     * fingerprint: string, vendorId: number, productId: number,
     * descriptor: typeof descriptor, status: string, reportsCount: number,
     * firstSeen: string, lastSeen: string, connections: {connection: string, reports: import('./postgres.mjs').DatabaseCount}[],
     * evidence: Awaited<ReturnType<typeof evidenceSummary>>,
     * privateContext?: {reports: Record<string, unknown>[], featureEvidence: Record<string, unknown>[], reportLimit: number, evidenceLimit: number}
     * } & Awaited<ReturnType<typeof protocolCandidates>>} */
    const result = {
      fingerprint: row.fingerprint,
      vendorId: row.vendor_id,
      productId: row.product_id,
      descriptor,
      status: row.status,
      reportsCount: row.reports_count,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
      connections: connectionsByFingerprint.get(row.fingerprint) || [],
      ...catalog,
      evidence
    };
    if (includePrivate) {
      const [reports, tests] = await Promise.all([
        db.query(
          'SELECT product_name,model,connection,firmware,notes,created_at FROM reports WHERE fingerprint=$1 ORDER BY created_at DESC,id DESC LIMIT 20',
          [row.fingerprint]
        ),
        db.query(
          'SELECT protocol,adapter_version,feature,outcome,kind,connection,firmware,source_url,notes,tested_at FROM feature_evidence WHERE fingerprint=$1 ORDER BY created_at DESC,id DESC LIMIT 50',
          [row.fingerprint]
        )
      ]);
      result.privateContext = {
        reports: reports.rows,
        featureEvidence: tests.rows,
        reportLimit: 20,
        evidenceLimit: 50
      };
    }
    return result;
  };
  const devices = [];
  // At most four devices enrich concurrently (at most eight pending queries),
  // rather than queuing every nested query for a 100-device export at once.
  for (let start = 0; start < rows.length; start += 4) {
    devices.push(...(await Promise.all(rows.slice(start, start + 4).map(enrich))));
  }
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    privacy: {
      privateContextIncluded: includePrivate,
      excludes: ['serialNumbers', 'rawInputReports', 'pointerMovement', 'keystrokes', 'ipAddresses']
    },
    devices,
    pagination: {
      offset,
      limit,
      total: total.count,
      hasMore: offset + devices.length < /** @type {number} */ (total.count)
    }
  };
}
