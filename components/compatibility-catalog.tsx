"use client";
/* eslint-disable @next/next/no-html-link-for-pages -- Shared with the standalone Vite entry. */
import { useI18n } from "@/lib/i18n";
import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import { Search, SlidersHorizontal, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, LoaderCircle, ArrowUpRight, Check, Minus, CircleDashed, FlaskConical } from 'lucide-react';
import { api } from '@/lib/api-client';
import { adapterFunctions } from '@/lib/protocols/adapter-metadata';
import { buildCatalogView, EMPTY_CATALOG_FILTERS, filterCatalogGroups, groupCatalogEntries, hex, isCompleteCatalog, loadCompleteCatalog, recordKey, type CatalogFilters, type CompatibilityRecord, type CompatibilityData, type SupportStatus, type CatalogGroup, type CatalogOption, type CatalogFeature } from '@/lib/catalog-view';
import { getCatalogFeatureCoverage, getCatalogOptionStatus, getCatalogSupportCounts } from '@/lib/catalog-support-view';
import type { CatalogConnectTarget } from '@/lib/catalog-connection';
import './compatibility-catalog.css';
export type { CompatibilityRecord, CompatibilityData } from '@/lib/catalog-view';

function identityLabel(device: CompatibilityRecord, en: boolean) {
  const labels: Record<string, [string, string]> = {
    'usb-product': ['USB 标识', 'USB identity'],
    keyboard: ['键盘', 'Keyboard'], demo: ['演示编号', 'Demo ID'],
    'demo-usb-product': ['演示编号', 'Demo ID'],
    'protocol-reply': ['协议内型号', 'Protocol reply ID'],
    'protocol-reply-id': ['协议内型号', 'Protocol reply ID'],
    receiver: ['接收器', 'Receiver'],
    'receiver-or-accessory': ['接收器或附件', 'Receiver or accessory'],
    'vendor-declared-transport': ['厂商连接声明', 'Vendor transport declaration'],
  };
  return [
    labels[device.identityKind]?.[en ? 1 : 0] ?? (en ? 'Identity unresolved' : '需进一步识别'),
    device.ambiguousIdentity ? (en ? 'Shared ID; paired model must be identified' : '共享编号，需确认配对型号') : '',
  ].filter(Boolean).join(en ? '; ' : '；');
}

const sourceNames: Record<string, [string, string]> = {
  'openmouse-mouse-protocol': ['OpenMouse 公开目录', 'OpenMouse catalog'],
  'vendor-public-catalog': ['厂商公开目录', 'Vendor catalog'],
  'driverless-adapters': ['Driverless 适配说明', 'Driverless adapter notes'],
};
const connectionNames: Record<string, [string, string]> = {
  wired: ['有线', 'Wired'], receiver: ['接收器', 'Receiver'],
  wireless: ['无线', 'Wireless'], bluetooth: ['蓝牙', 'Bluetooth'],
  unknown: ['连接未注明', 'Connection unspecified'],
};
const statuses: Array<{ value: SupportStatus; zh: string; en: string }> = [
  { value: 'supported', zh: '已验证支持', en: 'Supported' },
  { value: 'experimental-controls', zh: '实验性调节', en: 'Experimental' },
  { value: 'experimental-readonly', zh: '只读 · 实验性', en: 'Read-only · Experimental' },
  { value: 'not-adapted', zh: '未适配', en: 'Not adapted' },
];

const catalogFeatures: Array<{ id: CatalogFeature; zh: string; en: string; shortZh: string; shortEn: string; mode: 'read' | 'write' }> = [
  { id: 'write-dpi', zh: '调节 DPI', en: 'Change DPI', shortZh: 'DPI', shortEn: 'DPI', mode: 'write' },
  { id: 'write-polling', zh: '调节回报率', en: 'Change polling rate', shortZh: '回报率', shortEn: 'Polling', mode: 'write' },
  { id: 'read-dpi', zh: '读取 DPI', en: 'Read DPI', shortZh: 'DPI', shortEn: 'DPI', mode: 'read' },
  { id: 'read-polling', zh: '读取回报率', en: 'Read polling rate', shortZh: '回报率', shortEn: 'Polling', mode: 'read' },
  { id: 'read-battery', zh: '读取电量', en: 'Read battery', shortZh: '电量', shortEn: 'Battery', mode: 'read' },
  { id: 'read-firmware', zh: '读取固件版本', en: 'Read firmware', shortZh: '固件', shortEn: 'Firmware', mode: 'read' },
];
const PAGE_SIZE = 12;

function FeatureMatrix({ options, en }: { options: CatalogOption[]; en: boolean }) {
  return <div className="compatibility-feature-matrix">{catalogFeatures.map(feature => {
    const coverage = getCatalogFeatureCoverage(options, feature.id);
    const label = en ? feature.en : feature.zh;
    const explanation = coverage === 'available' ? (en ? 'Available to try after identification' : '识别后可尝试')
      : coverage === 'partial' ? (en ? 'Some connections or models only' : '仅部分连接或型号')
      : (en ? 'Not listed in this adapter' : '当前适配未提供');
    const Icon = coverage === 'available' ? Check : coverage === 'partial' ? CircleDashed : Minus;
    return <span key={feature.id} className="compatibility-feature" data-coverage={coverage} title={`${label} · ${explanation}`}>
      <Icon size={16} aria-hidden="true"/><span className="compatibility-feature-label">{label}</span><span className="sr-only">：{explanation}</span>
    </span>;
  })}</div>;
}

export function CompatibilityCatalog({
  initialData = null, initialQuery = '', onConnect,
}: {
  initialData?: CompatibilityData | null;
  initialQuery?: string;
  onConnect?: (target: CatalogConnectTarget) => void;
}) {
  const { t, locale } = useI18n();
  const en = locale === 'en';
  const l = (zh: string, english: string) => en ? english : zh;
  const catalogId = useId();
  const [data, setData] = useState<CompatibilityData | null>(isCompleteCatalog(initialData) ? initialData : null);
  const [filters, setFilters] = useState<CatalogFilters>({ ...EMPTY_CATALOG_FILTERS, query: initialQuery });
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(!isCompleteCatalog(initialData));
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [connectionSelections, setConnectionSelections] = useState<Record<string, string>>({});
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<'support' | 'brand'>('support');
  const [brandExpansions, setBrandExpansions] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (isCompleteCatalog(initialData) && retry === 0) return;
    let current = true;
    loadCompleteCatalog(params => api<CompatibilityData>(`/compatibility?${params}`))
      .then(result => { if (current) { setData(result); setOffsets({}); setExpandedKey(null); } })
      .catch(() => { if (current) setError(true); })
      .finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [initialData, retry]);

  function changeFilter<K extends keyof CatalogFilters>(key: K, value: CatalogFilters[K]) {
    setFilters(current => ({ ...current, [key]: value }));
    setExpandedKey(null); setOffsets({}); setBrandExpansions({});
  }
  function clearFilters() { setFilters({ ...EMPTY_CATALOG_FILTERS }); setExpandedKey(null); setOffsets({}); setBrandExpansions({}); }
  function retryCatalog() { setBusy(true); setError(false); setRetry(value => value + 1); }

  useEffect(() => {
    if (!expandedKey) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const suffix = encodeURIComponent(expandedKey);
      const detail = document.getElementById(`${catalogId}-detail-${suffix}`);
      if (detail?.contains(document.activeElement)) document.getElementById(`${catalogId}-toggle-${suffix}`)?.focus();
      setExpandedKey(null);
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [expandedKey, catalogId]);

  const entries = useMemo(() => buildCatalogView(data?.devices || initialData?.devices || [], !!data), [data, initialData]);
  const allGroups = useMemo(() => groupCatalogEntries(entries), [entries]);
  const supportCounts = useMemo(() => getCatalogSupportCounts(allGroups), [allGroups]);
  const visibleGroups = useMemo(() => filterCatalogGroups(allGroups, filters), [allGroups, filters]);
  const brands = useMemo(() => {
    const result = new Map<string, { key: string; name: string; count: number }>();
    allGroups.forEach(group => {
      const brand = result.get(group.brandKey) || { key: group.brandKey, name: group.brand, count: 0 };
      brand.count++; result.set(group.brandKey, brand);
    });
    return [...result.values()];
  }, [allGroups]);
  const brandsWithResults = brands.map(brand => {
    const groups = visibleGroups.filter(group => group.brandKey === brand.key);
    if (sort === 'support') groups.sort((a, b) => Number(getCatalogOptionStatus(b.options) !== 'not-adapted') - Number(getCatalogOptionStatus(a.options) !== 'not-adapted') || a.name.localeCompare(b.name, 'en'));
    return { ...brand, groups, coverage: getCatalogSupportCounts(groups) };
  }).filter(brand => brand.groups.length).sort((a, b) => sort === 'support'
    ? b.coverage.adjustable - a.coverage.adjustable || a.name.localeCompare(b.name, 'en')
    : a.name.localeCompare(b.name, 'en'));
  const activeFilters = Object.entries(filters).some(([key, value]) => value !== EMPTY_CATALOG_FILTERS[key as keyof CatalogFilters]);
  const extraFilterCount = ['connection', 'feature', 'source'].filter(key => filters[key as keyof CatalogFilters] !== 'all').length;
  const ready = !!data;
  const connectionName = (connection: string) => connectionNames[connection]?.[en ? 1 : 0] || l('连接未注明', 'Connection unspecified');
  const statusName = (status: SupportStatus) => {
    const item = statuses.find(candidate => candidate.value === status)!;
    return en ? item.en : item.zh;
  };

  function chosenOptions(group: CatalogGroup) {
    const selected = group.options.find(option => option.key === connectionSelections[group.key]);
    return selected ? [selected] : group.options;
  }

  function startConnection(group: CatalogGroup) {
    if (!onConnect) { setExpandedKey(current => current === group.key ? null : group.key); return; }
    const identifiers = [...new Map(chosenOptions(group).flatMap(option =>
      option.identifier ? [[`${option.identifier.vendorId}:${option.identifier.productId}`, option.identifier] as const] : [],
    )).values()];
    onConnect({ name: group.name, identifiers });
  }

  return <section className="compatibility" aria-label={l('设备支持目录', 'Device support catalog')}>
    <div className="compatibility-summary" aria-label={l('完整目录适配概览', 'Complete catalog overview')} aria-busy={!ready}>
      <p><strong>{ready ? supportCounts.total : '—'}</strong> {l('个目录条目', 'catalog entries')} · {ready ? brands.length : '—'} {l('个品牌', 'brands')}</p>
      <dl>
        <div><dt>{l('可尝试调节', 'Adjustable')}</dt><dd>{ready ? supportCounts.adjustable : '—'}</dd></div>
        {supportCounts.verified > 0 && <div><dt>{l('已验证支持', 'Verified')}</dt><dd>{supportCounts.verified}</dd></div>}
        {supportCounts.readonly > 0 && <div><dt>{l('只读', 'Read-only')}</dt><dd>{supportCounts.readonly}</dd></div>}
        <div><dt>{l('待适配', 'Not adapted')}</dt><dd>{ready ? supportCounts.unadapted : '—'}</dd></div>
      </dl>
    </div>
    <div className="compatibility-evidence"><p>{l('可尝试调节表示至少一种连接有实验性适配，具体功能需连接后确认。', 'Adjustable means at least one connection has an experimental adapter. Confirm its controls after connecting.')}</p><a href="/docs/compatibility#docs-ko-one">{l('已有真机验证记录：KO-ONE 有线 · 固件 1.7.1.14', 'Hardware test record: KO-ONE wired · firmware 1.7.1.14')}<ArrowUpRight size={16} aria-hidden="true"/></a></div>
    <div className="compatibility-toolbar">
      <label className="compatibility-search"><span className="compatibility-field-label">{l('型号或 USB 编号', 'Model or USB ID')}</span><span className="compatibility-search-control"><Search size={16} aria-hidden="true"/><input type="search" maxLength={200} aria-label={t('搜索型号、品牌或 USB 编号')} placeholder={t('搜索型号、品牌或 USB 编号')} value={filters.query} disabled={!ready} onChange={event => changeFilter('query', event.target.value)}/></span></label>
      <label className="compatibility-brand-select"><span className="compatibility-field-label">{l('品牌', 'Brand')}</span><select value={filters.brand} disabled={!ready} onChange={event => changeFilter('brand', event.target.value)}><option value="all">{l('全部品牌', 'All brands')}</option>{brands.map(brand => <option key={brand.key} value={brand.key}>{brand.name} ({brand.count})</option>)}</select></label>
      <div className="compatibility-quick-field"><span className="compatibility-field-label">{l('适配范围', 'Adapter scope')}</span><div className="compatibility-quick-filter" aria-label={l('适配筛选', 'Support filter')}>
        <button type="button" disabled={!ready} aria-pressed={filters.status === 'all'} onClick={() => changeFilter('status', 'all')}>{l('全部', 'All')}</button>
        <button type="button" disabled={!ready} aria-pressed={filters.status === 'experimental-controls'} onClick={() => changeFilter('status', 'experimental-controls')}>{l('可尝试调节', 'Adjustable')}</button>
      </div></div>
      <button type="button" className="compatibility-filter-toggle" disabled={!ready} aria-expanded={showFilters} aria-controls={`${catalogId}-filters`} onClick={() => setShowFilters(value => !value)}><SlidersHorizontal size={15} aria-hidden="true"/><span>{l('筛选', 'Filters')}</span>{extraFilterCount > 0 && <span className="compatibility-filter-count">{extraFilterCount}</span>}</button>
    </div>
    <div className="compatibility-filter-panel" id={`${catalogId}-filters`} hidden={!showFilters}>
      <div className="compatibility-filters">
        <label><span>{l('适配状态', 'Support status')}</span><select value={filters.status} disabled={!ready} onChange={event => changeFilter('status', event.target.value as CatalogFilters['status'])}><option value="all">{l('全部状态', 'All statuses')}</option><option value="experimental">{l('全部实验性适配', 'All experimental')}</option>{statuses.map(status => <option key={status.value} value={status.value}>{en ? status.en : status.zh}</option>)}</select></label>
        <label><span>{l('连接方式', 'Connection')}</span><select value={filters.connection} disabled={!ready} onChange={event => changeFilter('connection', event.target.value as CatalogFilters['connection'])}><option value="all">{l('全部连接', 'All connections')}</option>{Object.entries(connectionNames).map(([value, labels]) => <option key={value} value={value}>{labels[en ? 1 : 0]}</option>)}</select></label>
        <label><span>{l('可尝试功能', 'Function')}</span><select value={filters.feature} disabled={!ready} onChange={event => changeFilter('feature', event.target.value as CatalogFilters['feature'])}><option value="all">{l('全部功能', 'All functions')}</option><option value="read-dpi">{l('读取 DPI', 'Read DPI')}</option><option value="read-polling">{l('读取回报率', 'Read polling rate')}</option><option value="read-battery">{l('读取电量', 'Read battery')}</option><option value="read-firmware">{l('读取固件版本', 'Read firmware')}</option><option value="write-dpi">{l('调节 DPI', 'Change DPI')}</option><option value="write-polling">{l('调节回报率', 'Change polling rate')}</option></select></label>
        <label><span>{l('资料来源状态', 'Source evidence')}</span><select value={filters.source} disabled={!ready} onChange={event => changeFilter('source', event.target.value as CatalogFilters['source'])}><option value="all">{l('全部资料', 'All records')}</option><option value="verified">{l('来源标记已验证', 'Verified by source')}</option><option value="unverified">{l('来源标记未验证', 'Unverified by source')}</option><option value="unmarked">{l('来源未标注', 'Unmarked by source')}</option><option value="local">{l('本地补充适配记录', 'Additional local adapters')}</option></select></label>
      </div>
      <p className="compatibility-connection-note">{l('来源验证不等于 Driverless 实机验证。无线未注明类型时，不推定为蓝牙。', 'Source verification is separate from Driverless testing. Unspecified wireless does not imply Bluetooth.')}</p>
    </div>
    <div className="compatibility-caption" role="status">
      <span>{ready ? l(`${visibleGroups.length} 个型号与配件 · ${brandsWithResults.length} 个品牌`, `${visibleGroups.length} ${visibleGroups.length === 1 ? 'model or accessory' : 'models & accessories'} · ${brandsWithResults.length} ${brandsWithResults.length === 1 ? 'brand' : 'brands'}`) : l('正在加载完整目录…', 'Loading the complete catalog…')}</span>
      {busy && <LoaderCircle size={14} className="animate-spin" aria-label={t('正在加载')}/>}
      <label className="compatibility-sort"><span className="sr-only">{l('排列顺序', 'Sort order')}</span><select value={sort} disabled={!ready} onChange={event => { setSort(event.target.value as 'support' | 'brand'); setOffsets({}); }}><option value="support">{l('适配优先', 'Adapters first')}</option><option value="brand">{l('品牌 A–Z', 'Brand A–Z')}</option></select></label>
      <button type="button" className="compatibility-reset" disabled={!ready || !activeFilters} onClick={clearFilters}>{l('清除筛选', 'Clear filters')}</button>
    </div>
    <div className="compatibility-matrix-guide"><p className="compatibility-scope">{onConnect && l('点击型号尝试连接，展开详情查看完整范围。', 'Click a model to connect; expand details for its full scope.')}</p><div className="compatibility-feature-legend"><span><Check size={13} aria-hidden="true"/>{l('可尝试', 'Available to try')}</span><span><CircleDashed size={13} aria-hidden="true"/>{l('部分连接 / 型号', 'Some connections / models')}</span><span><Minus size={13} aria-hidden="true"/>{l('暂未提供', 'Not listed')}</span></div></div>
    {error ? <div className="compatibility-empty" role="alert"><p>{l('完整目录加载失败，请重试。', 'The complete catalog could not be loaded.')}</p><button type="button" onClick={retryCatalog}>{t('重新加载')}</button></div> : <>
      <div className="compatibility-brands" aria-busy={busy}>
        {brandsWithResults.map((brand, brandIndex) => {
          const offset = offsets[brand.key] || 0;
          const expanded = brandExpansions[brand.key] ?? (brandIndex === 0 || !!filters.query.trim() || filters.brand !== 'all');
          return <details className="compatibility-brand-group" key={brand.key} open={expanded} onToggle={event => { const open = event.currentTarget.open; setBrandExpansions(current => current[brand.key] === open ? current : {...current, [brand.key]: open}); }}>
            <summary><span className="compatibility-brand-name">{brand.name}</span><span className="compatibility-brand-count">{l(`${brand.groups.length} 项`, `${brand.groups.length} ${brand.groups.length === 1 ? 'entry' : 'entries'}`)}</span><span className="compatibility-brand-coverage"><span>{brand.coverage.adjustable ? l(`${brand.coverage.adjustable} 项可调节`, `${brand.coverage.adjustable} adjustable`) : l('待适配', 'Not adapted')}</span></span><ChevronDown size={18} aria-hidden="true"/></summary>
            <div className="compatibility-brand-content">
              <div className="compatibility-table-scroll">
                <table className="compatibility-table">
                  <colgroup><col className="compatibility-model-column"/><col className="compatibility-functions-column"/><col className="compatibility-status-column"/><col className="compatibility-action-column"/></colgroup>
                  <thead><tr><th scope="col">{l('型号 / 连接方式', 'Model / connection')}</th><th scope="col"><div className="compatibility-feature-headings">{catalogFeatures.map(feature => <span key={feature.id}>{en ? feature.shortEn : feature.shortZh}<small>{feature.mode === 'write' ? l('调节', 'Change') : l('读取', 'Read')}</small></span>)}</div></th><th scope="col">{l('适配状态', 'Adapter status')}</th><th scope="col"><span className="sr-only">{l('详情', 'Details')}</span></th></tr></thead>
                  <tbody>{brand.groups.slice(offset, offset + PAGE_SIZE).map(group => {
                    const expanded = expandedKey === group.key;
                    const suffix = encodeURIComponent(group.key);
                    const options = chosenOptions(group);
                    const selection = options.length === 1 ? options[0].key : '';
                    const status = getCatalogOptionStatus(options);
                    const partial = options.some(option => option.matches.length) && options.some(option => !option.matches.length);
                    const connectionTypes = [...new Set(group.options.map(option => option.connection))];
                    const connections = connectionTypes.map(connectionName).join(' / ');
                    const identifiers = group.options.filter(option => option.identifier);
                    const optionCount = identifiers.length ? l(`${identifiers.length} 个编号`, `${identifiers.length} ${identifiers.length === 1 ? 'ID' : 'IDs'}`) : l('编号未确认', 'ID unconfirmed');
                    const descriptions = expanded ? [...new Set(options.flatMap(option => option.matches.map(adapter => adapterFunctions(adapter, en))))] : [];
                    const records = expanded ? [...new Map(options.flatMap(option => option.entries).map(entry => [recordKey(entry.record), entry.record])).values()] : [];
                    const isKoOne = options.some(option => option.identifier?.vendorId === 0x373e && [0x006a, 0x006b].includes(option.identifier.productId));
                    const action = onConnect ? (options.some(option => option.matches.length) ? l('尝试连接', 'Connect') : l('尝试识别', 'Identify')) : l('查看详情', 'View details');
                    return <Fragment key={group.key}>
                      <tr className="compatibility-record" data-expanded={expanded}>
                        <td>
                          <button type="button" className="compatibility-model" onClick={() => startConnection(group)} aria-label={`${action} ${group.name}`}><span>{group.name}</span></button>
                          <div className="compatibility-model-meta">
                            {group.options.length > 1 ? <label className="compatibility-connection-picker"><span className="sr-only">{l(`${group.name} 的连接方式与设备编号`, `Connection and device ID for ${group.name}`)}</span><select value={selection} onChange={event => setConnectionSelections(current => ({ ...current, [group.key]: event.target.value }))}>
                              <option value="">{connections} · {optionCount}</option>
                              {group.options.map(option => <option key={option.key} value={option.key}>{connectionName(option.connection)} · {option.identifier ? `${hex(option.identifier.vendorId)}:${hex(option.identifier.productId)}` : l('待确认', 'Unconfirmed')}</option>)}
                            </select><ChevronDown size={12} aria-hidden="true"/></label> : <span className="compatibility-connection-label">{connections}{!identifiers.length && l(' · 编号未确认', ' · ID unconfirmed')}</span>}
                          </div>
                        </td>
                        <td data-label={l('可尝试功能', 'Controls')} className="compatibility-functions"><FeatureMatrix options={options} en={en}/></td>
                        <td className="compatibility-status-cell"><span className="compatibility-support-badge" data-status={status}>{status.startsWith('experimental') && <FlaskConical size={16} aria-hidden="true"/>}{statusName(status)}</span>{partial && <small>{l('仅部分连接', 'Some connections only')}</small>}</td>
                        <td className="compatibility-actions"><button type="button" className="compatibility-detail-toggle" id={`${catalogId}-toggle-${suffix}`} aria-expanded={expanded} aria-controls={`${catalogId}-detail-${suffix}`} aria-label={l(`${group.name} 的详情`, `Details for ${group.name}`)} onClick={() => setExpandedKey(current => current === group.key ? null : group.key)}>{l('详情', 'Details')}<ChevronDown size={12} aria-hidden="true"/></button></td>
                      </tr>
                      <tr className="compatibility-detail-row" hidden={!expanded}><td colSpan={4}><div id={`${catalogId}-detail-${suffix}`} className="compatibility-detail" role="region" aria-labelledby={`${catalogId}-toggle-${suffix}`}>
                        {expanded && <>
                          <div className="compatibility-endpoints">{options.map(option => <div className="compatibility-endpoint" key={option.key}><span>{connectionName(option.connection)}</span><code>{option.identifier ? `${hex(option.identifier.vendorId)}:${hex(option.identifier.productId)}` : l('USB 编号待确认', 'USB ID unconfirmed')}</code><span>{statusName(option.status)}</span></div>)}</div>
                          {descriptions.length > 0 ? <div className="compatibility-limits"><strong>{l('使用范围', 'Before you connect')}</strong>{descriptions.map(description => <p key={description}>{description}</p>)}</div> : <p>{l('目前仅能尝试识别设备，尚未提供设置调节。', 'You can try identifying this device. Settings controls are not available yet.')}</p>}
                          {isKoOne && <p><a className="compatibility-source" href="/docs/compatibility#docs-ko-one"><span>{l('查看 KO-ONE 实机验证范围', 'View KO-ONE hardware verification scope')}</span><ExternalLink size={13}/></a> · <a className="compatibility-source" href="https://preludia.net/panel/" target="_blank" rel="noreferrer"><span>CRDRAKO panel</span><ExternalLink size={13}/></a></p>}
                          <details className="compatibility-source-records"><summary>{l(`来源与原始资料（${records.length}）`, `Sources & original records (${records.length})`)}</summary>
                            {records.map(device => <div className="compatibility-source-record" key={recordKey(device)}>
                              <strong>{device.model}</strong><p>{identityLabel(device, en)}</p>
                              <dl><dt>{l('来源协议名', 'Source protocol')}</dt><dd>{device.protocol === 'not-declared' ? t('未标注') : device.protocol}</dd><dt>{l('来源状态', 'Source status')}</dt><dd>{device.upstreamVerified === true ? t('上游标记已验证') : device.upstreamVerified === false ? t('上游未验证') : t('上游未标注')}</dd><dt>{l('来源', 'Source')}</dt><dd><a href={device.sourceUrl} title={device.sourceUrl} target="_blank" rel="noreferrer" className="compatibility-source"><span>{sourceNames[device.sourceId || '']?.[en ? 1 : 0] || device.sourceId || l('公开来源', 'Public source')}</span><ExternalLink size={13}/></a></dd></dl>
                              {device.note && <p>{device.note}</p>}
                              <details><summary>{t('查看原始能力字段')}</summary><pre>{JSON.stringify({ identifiers: device.identifiers, identityKind: device.identityKind, identifierRelationship: device.identifierRelationship, capabilities: device.capabilities || {} }, null, 2)}</pre></details>
                            </div>)}
                          </details>
                        </>}
                      </div></td></tr>
                    </Fragment>;
                  })}</tbody>
                </table>
              </div>
              {ready && brand.groups.length > PAGE_SIZE && <div className="compatibility-pagination"><span>{`${offset + 1}–${Math.min(offset + PAGE_SIZE, brand.groups.length)} / ${brand.groups.length}`}</span><button type="button" aria-label={l(`${brand.name} 上一页`, `${brand.name}: previous page`)} disabled={!offset} onClick={() => { setExpandedKey(null); setOffsets(current => ({ ...current, [brand.key]: Math.max(0, offset - PAGE_SIZE) })); }}><ChevronLeft size={17}/></button><button type="button" aria-label={l(`${brand.name} 下一页`, `${brand.name}: next page`)} disabled={offset + PAGE_SIZE >= brand.groups.length} onClick={() => { setExpandedKey(null); setOffsets(current => ({ ...current, [brand.key]: offset + PAGE_SIZE })); }}><ChevronRight size={17}/></button></div>}
            </div>
          </details>;
        })}
      </div>
      {ready && !visibleGroups.length && <div className="compatibility-empty"><p>{l('没有符合这些条件的型号或配件。', 'No models or accessories match these filters.')}</p><button type="button" onClick={clearFilters}>{l('清除筛选', 'Clear filters')}</button></div>}
    </>}
  </section>;
}
