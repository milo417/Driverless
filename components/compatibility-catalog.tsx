"use client";
import { useEffect, useState } from 'react';
import { Search, ChevronLeft, ChevronRight, ExternalLink, X, LoaderCircle } from 'lucide-react';
import { api } from '@/lib/hid';
import './compatibility-catalog.css';

export interface CompatibilityRecord {
  id: string; sourceId?: string; brand: string; model: string; protocol: string;
  identifiers: Array<{vendorId: number; productId: number; vendorIdHex?: string; productIdHex?: string}>;
  identityKind: string; sourceUrl: string; identifierRelationship?: string; ambiguousIdentity?: boolean; declaredConnection?: string; note?: string;
  upstreamStatus: string; upstreamVerified: boolean | null; mouseLabStatus: string;
  capabilities?: Record<string, unknown>;
}
export interface CompatibilityData {
  devices: CompatibilityRecord[];
  stats: {devices: number; sources: number; upstreamVerified: number; mouseLabValidated: number};
  pagination: {offset: number; limit: number; total: number; hasMore: boolean};
  hardwareControlAvailable: boolean;
}
function identityLabel(device: CompatibilityRecord) {
  if (device.ambiguousIdentity) return '共用编号 · 需进一步识别';
  if (device.identifierRelationship === 'upstream-matcher-candidates') return '候选 USB 组合';
  const labels: Record<string, string> = {'usb-product': 'USB 标识', 'keyboard':'键盘', 'demo':'演示编号', 'demo-usb-product':'演示编号', 'protocol-reply':'协议内型号', 'protocol-reply-id':'协议内型号', 'receiver':'接收器', 'vendor-declared-transport':'厂商连接声明'};
  return labels[device.identityKind] || '需进一步识别';
}
const hex = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();
export function CompatibilityCatalog({initialData = null}: {initialData?: CompatibilityData | null}) {
  const [data, setData] = useState<CompatibilityData | null>(initialData);
  const [query, setQuery] = useState('');
  const [verified, setVerified] = useState('all');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(!initialData);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<CompatibilityRecord | null>(null);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      setBusy(true); setError('');
      const usb = query.trim().match(/^(?:0x)?([0-9a-f]{4})\s*[:/]\s*(?:0x)?([0-9a-f]{4})$/i);
      const params = new URLSearchParams({query: usb ? '' : query, offset: String(offset), limit: '40'});
      if (usb) {params.set('vendorId', `0x${usb[1]}`); params.set('productId', `0x${usb[2]}`);}
      if (verified !== 'all') params.set('verified', verified);
      api<CompatibilityData>(`/compatibility?${params}`).then(result => {if (current) setData(result);})
        .catch(cause => {if (current) setError(cause instanceof Error ? cause.message : '设备目录加载失败。');})
        .finally(() => {if (current) setBusy(false);});
    }, query ? 200 : 0);
    return () => {current = false; clearTimeout(timer);};
  }, [query, verified, offset, retry]);
  useEffect(() => {
    if (!selected) return;
    const escape = (event: KeyboardEvent) => {if (event.key === 'Escape') setSelected(null);};
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [selected]);
  return <section className="compatibility" aria-label="公开型号目录">
    <div className="compatibility-toolbar">
      <label className="compatibility-search"><Search size={16}/><input type="search" aria-label="搜索型号、品牌或 USB 编号" placeholder="搜索型号、品牌或 USB 编号" value={query} onChange={event => {setQuery(event.target.value); setOffset(0);}}/></label>
      <select aria-label="上游验证状态" value={verified} onChange={event => {setVerified(event.target.value);setOffset(0);}}><option value="all">全部型号</option><option value="true">上游标记已验证</option><option value="false">未验证 / 未标注</option></select>
    </div>
    <p className="compatibility-caption">{data ? `${data.stats.devices} 条来源记录` : '公开型号目录'}<span>公开资料 · 含不同连接方式和重复型号，收录不代表已适配</span>{busy && <LoaderCircle size={13} className="animate-spin" aria-label="正在加载"/>}</p>
    {error ? <div className="compatibility-empty" role="alert"><p>{error}</p><button onClick={() => setRetry(value => value + 1)}>重新加载</button></div> : <>
      <div className="compatibility-table-scroll" aria-busy={busy}><table className="compatibility-table"><thead><tr><th>型号</th><th>品牌</th><th>USB 标识</th><th>协议</th><th>上游验证</th><th><span className="sr-only">详情</span></th></tr></thead><tbody>
        {data?.devices.map(device => <tr key={`${device.sourceId || "catalog"}:${device.id}`}><td><button onClick={() => setSelected(device)} className="compatibility-model">{device.model}</button>{(device.ambiguousIdentity || device.identifierRelationship === 'upstream-matcher-candidates' || !['usb-product','vendor-declared-transport'].includes(device.identityKind)) && <small className="compatibility-identity">{identityLabel(device)}</small>}</td><td>{device.brand}</td><td className="compatibility-usb">{device.identifiers.length ? device.identifiers.map(id => `${hex(id.vendorId)}:${hex(id.productId)}`).join(' / ') : '需进一步识别'}</td><td>{device.protocol === 'not-declared' ? '未标注' : device.protocol}</td><td><span className={device.upstreamVerified === true ? 'compatibility-verified' : ''}>{device.upstreamVerified === true ? '已标记' : device.upstreamVerified === false ? '未验证' : '未标注'}</span></td><td><a href={device.sourceUrl} target="_blank" rel="noreferrer" aria-label={`查看 ${device.model} 来源`}><ExternalLink size={14}/></a></td></tr>)}
      </tbody></table></div>
      {!busy && data && !data.devices.length && <p className="compatibility-empty">没有匹配的型号。</p>}
      {data && <div className="compatibility-pagination"><span>{data.pagination.total ? `${data.pagination.offset + 1}–${Math.min(data.pagination.offset + data.devices.length, data.pagination.total)} / ${data.pagination.total}` : '0 条记录'}</span><button aria-label="上一页" disabled={!offset || busy} onClick={() => setOffset(Math.max(0, offset - 40))}><ChevronLeft size={17}/></button><button aria-label="下一页" disabled={!data.pagination.hasMore || busy} onClick={() => setOffset(offset + 40)}><ChevronRight size={17}/></button></div>}
    </>}
    {selected && <div className="compatibility-detail" role="region" aria-label={`${selected.model} 资料`}><div><strong>{selected.model}</strong><button aria-label="关闭型号资料" onClick={() => setSelected(null)}><X size={16}/></button></div><dl><dt>MouseLab</dt><dd>仅收录资料，尚未验证控制功能</dd><dt>识别方式</dt><dd>{identityLabel(selected)}</dd><dt>上游声明</dt><dd>{selected.upstreamVerified === true ? '上游标记已验证' : selected.upstreamVerified === false ? '未验证' : '未标注'}</dd></dl>{selected.declaredConnection && <p>连接方式：{({wired:'有线',wireless:'无线',receiver:'接收器'} as Record<string,string>)[selected.declaredConnection] || selected.declaredConnection}</p>}<details><summary>查看原始能力字段</summary><pre>{JSON.stringify(selected.capabilities || {}, null, 2)}</pre></details><a href={selected.sourceUrl} target="_blank" rel="noreferrer">查看来源文件 <ExternalLink size={13}/></a></div>}
  </section>;
}
