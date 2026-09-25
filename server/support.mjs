import {canonicalDevice,sha256} from '../shared/device-schema.mjs';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const candidateLimit=40;

export async function protocolCandidates(db,device) {
  const result=await db.prepare(`SELECT d.source_id,d.record_json FROM compatibility_devices d
    WHERE EXISTS (SELECT 1 FROM compatibility_identifiers i WHERE i.source_id=d.source_id AND i.record_id=d.record_id AND i.vendor_id=? AND i.product_id=?)
    ORDER BY d.source_id,d.record_id LIMIT ?`).bind(device.vendorId,device.productId,candidateLimit+1).all();
  return {
    candidates:result.results.slice(0,candidateLimit).map(row=>{
      const item=JSON.parse(row.record_json);
      return {sourceId:row.source_id,id:item.id,brand:item.brand,model:item.model,protocol:item.protocol,
        sourceUrl:item.sourceUrl,upstreamStatus:item.upstreamStatus,match:'vid-pid-only',
        supportStatus:'catalog-only',hardwareControlAvailable:false};
    }),
    candidatesTruncated:result.results.length>candidateLimit,
  };
}

export async function evidenceSummary(db,fingerprint) {
  const result=await db.prepare(`SELECT protocol,adapter_version,feature,outcome,kind,connection,COUNT(*) AS count
    FROM feature_evidence WHERE fingerprint=? GROUP BY protocol,adapter_version,feature,outcome,kind,connection
    ORDER BY protocol,adapter_version,feature,outcome,kind,connection LIMIT 200`).bind(fingerprint).all();
  return result.results.map(row=>({protocol:row.protocol,adapterVersion:row.adapter_version,feature:row.feature,
    outcome:row.outcome,kind:row.kind,connection:row.connection,count:row.count,hardwareControlAvailable:false}));
}

export async function matchSupport(db,device) {
  const fingerprint=await sha256(canonicalDevice(device));
  const [known,catalog,evidence]=await Promise.all([
    db.prepare('SELECT status,reports_count FROM devices WHERE fingerprint=?').bind(fingerprint).first(),
    protocolCandidates(db,device),evidenceSummary(db,fingerprint),
  ]);
  return {fingerprint,status:known?'reported':catalog.candidates.length?'catalog-candidate':'unknown',
    knownDescriptor:!!known,registryStatus:known?.status??null,reportsCount:known?.reports_count??0,
    ...catalog,evidence,hardwareControlAvailable:false,
    reason:'目录条目与审核记录仅用于研究。硬件操作必须由本地适配器通过描述符、协议身份和操作能力检查。'};
}

export async function recordFeatureEvidence(db,fingerprint,evidence) {
  const device=await db.prepare('SELECT fingerprint FROM devices WHERE fingerprint=?').bind(fingerprint).first();
  if(!device) throw fail('设备记录不存在。',404);
  const contentHash=await sha256(JSON.stringify({fingerprint,...evidence}));
  const now=new Date().toISOString();
  const result=await db.prepare(`INSERT INTO feature_evidence
    (id,fingerprint,protocol,adapter_version,feature,outcome,kind,connection,firmware,source_url,notes,tested_at,created_at,content_hash)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`).bind(evidence.id,fingerprint,evidence.protocol,
    evidence.adapterVersion,evidence.feature,evidence.outcome,evidence.kind,evidence.connection,evidence.firmware,
    evidence.sourceUrl??null,evidence.notes,evidence.testedAt,now,contentHash).run();
  const saved=await db.prepare('SELECT content_hash FROM feature_evidence WHERE id=?').bind(evidence.id).first();
  if(saved.content_hash!==contentHash) throw fail('证据编号已用于其他内容。',409);
  return {ok:true,id:evidence.id,fingerprint,duplicate:result.meta.changes===0,hardwareControlAvailable:false};
}

const integerParam=(params,name,fallback,max)=>{
  const value=params.get(name);
  if(value===null) return fallback;
  if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>max) throw fail(`${name} 参数无效。`);
  return Number(value);
};

export async function researchQueue(db,params) {
  const limit=integerParam(params,'limit',25,100),offset=integerParam(params,'offset',0,1000000);
  if(!limit) throw fail('limit 至少为 1。');
  const privateFlag=params.get('includePrivate');
  if(privateFlag!==null&&!['true','false'].includes(privateFlag)) throw fail('includePrivate 参数无效。');
  const includePrivate=privateFlag==='true';
  const status=params.get('status');
  if(status!==null&&!['new','analyzing','testing','validated'].includes(status)) throw fail('status 参数无效。');
  const where=status?' WHERE status=?':'',values=status?[status]:[];
  const [rows,total]=await Promise.all([
    db.prepare(`SELECT fingerprint,vendor_id,product_id,descriptor_json,status,reports_count,first_seen,last_seen FROM devices${where}
      ORDER BY reports_count DESC,first_seen ASC,fingerprint ASC LIMIT ? OFFSET ?`).bind(...values,limit,offset).all(),
    db.prepare(`SELECT COUNT(*) AS count FROM devices${where}`).bind(...values).first(),
  ]);
  const fingerprints=rows.results.map(row=>row.fingerprint);
  const connectionRows=fingerprints.length?await db.prepare(`SELECT fingerprint,connection,COUNT(*) AS reports
    FROM reports WHERE fingerprint IN (${fingerprints.map(()=>'?').join(',')})
    GROUP BY fingerprint,connection ORDER BY fingerprint,connection`).bind(...fingerprints).all():{results:[]};
  const connectionsByFingerprint=new Map();
  for(const row of connectionRows.results) {
    if(!connectionsByFingerprint.has(row.fingerprint)) connectionsByFingerprint.set(row.fingerprint,[]);
    connectionsByFingerprint.get(row.fingerprint).push({connection:row.connection,reports:row.reports});
  }
  // Cache only public VID/PID candidates within this request. Evidence and
  // private context remain keyed by the exact descriptor fingerprint.
  const catalogByUsb=new Map();
  const enrich=async row=>{
    const descriptor=JSON.parse(row.descriptor_json);
    const usbKey=`${descriptor.vendorId}:${descriptor.productId}`;
    if(!catalogByUsb.has(usbKey)) catalogByUsb.set(usbKey,protocolCandidates(db,descriptor));
    const [catalog,evidence]=await Promise.all([
      catalogByUsb.get(usbKey),evidenceSummary(db,row.fingerprint),
    ]);
    const result={fingerprint:row.fingerprint,vendorId:row.vendor_id,productId:row.product_id,descriptor,
      status:row.status,reportsCount:row.reports_count,firstSeen:row.first_seen,lastSeen:row.last_seen,
      connections:connectionsByFingerprint.get(row.fingerprint)||[],...catalog,evidence,hardwareControlAvailable:false};
    if(includePrivate) {
      const [reports,tests]=await Promise.all([
        db.prepare('SELECT product_name,model,connection,firmware,notes,created_at FROM reports WHERE fingerprint=? ORDER BY created_at DESC,id DESC LIMIT 20').bind(row.fingerprint).all(),
        db.prepare('SELECT protocol,adapter_version,feature,outcome,kind,connection,firmware,source_url,notes,tested_at FROM feature_evidence WHERE fingerprint=? ORDER BY created_at DESC,id DESC LIMIT 50').bind(row.fingerprint).all(),
      ]);
      result.privateContext={reports:reports.results,featureEvidence:tests.results,reportLimit:20,evidenceLimit:50};
    }
    return result;
  };
  const devices=[];
  // At most four devices enrich concurrently (at most eight pending queries),
  // rather than queuing every nested query for a 100-device export at once.
  for(let start=0;start<rows.results.length;start+=4) {
    devices.push(...await Promise.all(rows.results.slice(start,start+4).map(enrich)));
  }
  return {schemaVersion:1,exportedAt:new Date().toISOString(),privacy:{privateContextIncluded:includePrivate,
    excludes:['serialNumbers','rawInputReports','pointerMovement','keystrokes','ipAddresses']},
    devices,pagination:{offset,limit,total:total.count,hasMore:offset+devices.length<total.count},hardwareControlAvailable:false};
}
