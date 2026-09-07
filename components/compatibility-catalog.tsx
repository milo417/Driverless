"use client";
import { useI18n } from "@/lib/i18n";
import { Fragment, useEffect, useId, useState } from 'react';
import { Search, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, LoaderCircle } from 'lucide-react';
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
  const labels: Record<string, string> = {'usb-product': 'USB 标识', 'keyboard':'键盘', 'demo':'演示编号', 'demo-usb-product':'演示编号', 'protocol-reply':'协议内型号', 'protocol-reply-id':'协议内型号', 'receiver':'接收器', 'vendor-declared-transport':'厂商连接声明'};
  const identity = labels[device.identityKind] || '需进一步识别';
  const notes = [
    device.identifierRelationship === 'upstream-matcher-candidates' ? '候选 USB 组合' : '',
    device.ambiguousIdentity ? '共用编号 · 需进一步识别' : '',
  ].filter(Boolean);
  return [identity === 'USB 标识' && notes.length ? '' : identity, ...notes].filter(Boolean).join(' · ');
}
const hex = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();
const recordKey = (device: CompatibilityRecord) => JSON.stringify([device.sourceId || 'catalog', device.id]);
const sourceNames: Record<string, string> = {'openmouse-mouse-protocol': 'OpenMouse 公开目录', 'vendor-public-catalog': '厂商公开目录'};
const connectionNames: Record<string, string> = {wired: '有线', wireless: '无线', receiver: '接收器'};
export function CompatibilityCatalog({initialData = null, initialQuery = ''}: {initialData?: CompatibilityData | null; initialQuery?: string}) {
  const { t, locale } = useI18n();
  const catalogId = useId();
  const [data, setData] = useState<CompatibilityData | null>(initialData);
  const [query, setQuery] = useState(initialQuery);
  const [verified, setVerified] = useState('all');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(!initialData);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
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
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const suffix = encodeURIComponent(selected);
      const detail = document.getElementById(`${catalogId}-detail-${suffix}`);
      if (detail?.contains(document.activeElement)) document.getElementById(`${catalogId}-model-${suffix}`)?.focus();
      setSelected(null);
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [selected, catalogId]);
  return <section className="compatibility" aria-label={t("公开型号目录")}>
    <div className="compatibility-toolbar">
      <label className="compatibility-search"><Search size={16} aria-hidden="true"/><input type="search" aria-label={t("搜索型号、品牌或 USB 编号")} placeholder={t("搜索型号、品牌或 USB 编号")} value={query} onChange={event => {setSelected(null);setQuery(event.target.value);setOffset(0);}}/></label>
      <select aria-label={t("上游验证状态")} value={verified} onChange={event => {setSelected(null);setVerified(event.target.value);setOffset(0);}}><option value="all">{t("全部型号")}</option><option value="true">{t("上游标记已验证")}</option><option value="false">{t("未验证 / 未标注")}</option></select>
    </div>
    <p className="compatibility-caption">{data ? locale === 'en' ? `${data.stats.devices} source records · ${data.stats.sources} sources` : `${data.stats.devices} 条来源记录 · ${data.stats.sources} 个来源` : t("公开型号目录")}<span>{t("含不同连接方式和重复型号，收录不代表已适配")}</span>{busy && <LoaderCircle size={13} className="animate-spin" aria-label={t("正在加载")}/>}</p>
    {error ? <div className="compatibility-empty" role="alert"><p>{t(error)}</p><button type="button" onClick={() => {setSelected(null);setRetry(value => value + 1);}}>{t("重新加载")}</button></div> : <>
      <div className="compatibility-table-scroll" aria-busy={busy}>
        <table className="compatibility-table">
          <colgroup><col className="compatibility-model-column"/><col className="compatibility-brand-column"/><col className="compatibility-usb-column"/></colgroup>
          <thead><tr><th scope="col">{t("型号")}</th><th scope="col">{t("品牌")}</th><th scope="col">{t("USB 标识")}</th></tr></thead>
          <tbody>{data?.devices.map(device => {
            const key = recordKey(device);
            const expanded = selected === key;
            const suffix = encodeURIComponent(key);
            const modelId = `${catalogId}-model-${suffix}`;
            const detailId = `${catalogId}-detail-${suffix}`;
            const hasIdentityNote = device.ambiguousIdentity || device.identifierRelationship === 'upstream-matcher-candidates' || !['usb-product', 'vendor-declared-transport'].includes(device.identityKind);
            return <Fragment key={key}>
              <tr className="compatibility-record" data-expanded={expanded}>
                <td>
                  <button type="button" id={modelId} aria-expanded={expanded} aria-controls={detailId} onClick={() => setSelected(current => current === key ? null : key)} className="compatibility-model"><span>{device.model}</span><ChevronDown size={14} aria-hidden="true"/></button>
                  {hasIdentityNote && <small className="compatibility-identity">{t(identityLabel(device))}</small>}
                </td>
                <td>{device.brand}</td>
                <td className="compatibility-usb">{device.identifiers.length ? device.identifiers.map(id => <span key={`${id.vendorId}:${id.productId}`}>{hex(id.vendorId)}:{hex(id.productId)}</span>) : t("需进一步识别")}</td>
              </tr>
              <tr className="compatibility-detail-row" hidden={!expanded}>
                <td colSpan={3}>
                  <div id={detailId} className="compatibility-detail" role="region" aria-labelledby={modelId}>
                    {expanded && <>
                      <p className="compatibility-detail-status">{t("仅收录资料，尚未验证 Driverless 控制功能。")}</p>
                      <dl>
                        <dt>{t("识别方式")}</dt><dd>{t(identityLabel(device))}</dd>
                        <dt>{t("协议")}</dt><dd>{device.protocol === 'not-declared' ? t("未标注") : device.protocol}</dd>
                        <dt>{t("上游状态")}</dt><dd>{device.upstreamVerified === true ? t("上游标记已验证") : device.upstreamVerified === false ? t("上游未验证") : t("上游未标注")}</dd>
                        <dt>{t("连接方式")}</dt><dd>{device.declaredConnection ? t(connectionNames[device.declaredConnection] || device.declaredConnection) : t("未标注")}</dd>
                        <dt>{t("资料来源")}</dt><dd><a href={device.sourceUrl} title={device.sourceUrl} target="_blank" rel="noreferrer" className="compatibility-source"><span>{t(sourceNames[device.sourceId || ''] || device.sourceId || '查看公开来源')}</span><ExternalLink size={13} aria-hidden="true"/></a></dd>
                      </dl>
                      {device.note && <p className="compatibility-detail-note">{device.note}</p>}
                      <details><summary>{t("查看原始能力字段")}</summary><pre>{JSON.stringify(device.capabilities || {}, null, 2)}</pre></details>
                    </>}
                  </div>
                </td>
              </tr>
            </Fragment>;
          })}</tbody>
        </table>
      </div>
      {!busy && data && !data.devices.length && <p className="compatibility-empty">{t("没有匹配的型号。")}</p>}
      {data && <div className="compatibility-pagination"><span>{data.pagination.total ? `${data.pagination.offset + 1}–${Math.min(data.pagination.offset + data.devices.length, data.pagination.total)} / ${data.pagination.total}` : t("0 条记录")}</span><button type="button" aria-label={t("上一页")} disabled={!offset || busy} onClick={() => {setSelected(null);setOffset(Math.max(0, offset - 40));}}><ChevronLeft size={17}/></button><button type="button" aria-label={t("下一页")} disabled={!data.pagination.hasMore || busy} onClick={() => {setSelected(null);setOffset(offset + 40);}}><ChevronRight size={17}/></button></div>}
    </>}
  </section>;
}
