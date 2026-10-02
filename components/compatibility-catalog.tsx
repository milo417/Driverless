'use client';
import { useI18n } from '@/lib/i18n';
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  Search,
  SlidersHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LoaderCircle,
  Check,
  Minus,
  Circle,
  CircleDashed,
  Eye
} from 'lucide-react';
import { adapterFunctions } from '@/lib/protocols/adapter-metadata';
import {
  buildCatalogView,
  EMPTY_CATALOG_FILTERS,
  filterCatalogGroups,
  groupCatalogEntries,
  isCompleteCatalog,
  recordKey,
  type CatalogFilters,
  type CompatibilityRecord,
  type CompatibilityData,
  type SupportStatus,
  type CatalogGroup,
  type CatalogOption,
  type CatalogFeature
} from '@/lib/catalog-view';
import { hex } from '@/shared/device-schema.mjs';
import {
  getCatalogFeatureCoverage,
  getCatalogOptionStatus,
  getCatalogSupportCounts
} from '@/lib/catalog-support-view';
import { loadPublicCatalog } from '@/lib/catalog-lookup';
import type { CatalogConnectTarget } from '@/lib/catalog-connection';
import './compatibility-catalog.css';
export type { CompatibilityRecord, CompatibilityData } from '@/lib/catalog-view';

export function identityLabel(device: CompatibilityRecord, en: boolean) {
  const labels: Record<string, [string, string]> = {
    'usb-product': ['USB 标识', 'USB identity'],
    keyboard: ['键盘', 'Keyboard'],
    'protocol-identity': ['协议内型号', 'Protocol reply ID'],
    'receiver-or-accessory': ['接收器或附件', 'Receiver or accessory'],
    'vendor-declared-transport': ['厂商连接声明', 'Vendor transport declaration']
  };
  return [
    labels[device.identityKind]?.[en ? 1 : 0] ?? (en ? 'Identity unresolved' : '需进一步识别'),
    device.ambiguousIdentity
      ? en
        ? 'Shared ID; paired model must be identified'
        : '共享编号，需确认配对型号'
      : ''
  ]
    .filter(Boolean)
    .join(en ? '; ' : '；');
}

const sourceNames: Record<string, [string, string]> = {
  'openmouse-mouse-protocol': ['OpenMouse 公开目录', 'OpenMouse catalog'],
  'vendor-public-catalog': ['厂商公开目录', 'Vendor catalog'],
  'driverless-adapters': ['Driverless 适配说明', 'Driverless adapter notes']
};
const connectionNames: Record<string, [string, string]> = {
  wired: ['有线', 'Wired'],
  receiver: ['接收器', 'Receiver'],
  wireless: ['无线', 'Wireless'],
  bluetooth: ['蓝牙', 'Bluetooth'],
  unknown: ['连接未注明', 'Connection unspecified']
};
const statuses: Array<{ value: SupportStatus; zh: string; en: string }> = [
  { value: 'supported', zh: '支持', en: 'Supported' },
  { value: 'experimental-support', zh: '实验性支持', en: 'Experimental support' },
  { value: 'read-only', zh: '只读', en: 'Read-only' },
  { value: 'not-adapted', zh: '暂未支持', en: 'Not yet supported' }
];

export const catalogFeatures: Array<{
  id: CatalogFeature;
  zh: string;
  en: string;
  shortZh: string;
  shortEn: string;
}> = [
  { id: 'dpi', zh: 'DPI', en: 'DPI', shortZh: 'DPI', shortEn: 'DPI' },
  { id: 'polling', zh: '回报率', en: 'Polling rate', shortZh: '回报率', shortEn: 'Polling' },
  { id: 'lod', zh: '抬升距离', en: 'Lift-off distance', shortZh: 'LOD', shortEn: 'LOD' },
  { id: 'debounce', zh: '消抖', en: 'Debounce', shortZh: '消抖', shortEn: 'Debounce' },
  { id: 'motion-sync', zh: 'Motion Sync', en: 'Motion Sync', shortZh: '同步', shortEn: 'Sync' },
  { id: 'angle-snapping', zh: '直线修正', en: 'Angle snapping', shortZh: '直线', shortEn: 'Angle' },
  { id: 'sleep', zh: '休眠', en: 'Sleep', shortZh: '休眠', shortEn: 'Sleep' },
  { id: 'buttons', zh: '按键', en: 'Buttons', shortZh: '按键', shortEn: 'Buttons' }
];
const featureGridStyle = { '--feature-count': catalogFeatures.length } as CSSProperties;
const PAGE_SIZE = 12;

function FeatureMatrix({ options, en }: { options: CatalogOption[]; en: boolean }) {
  const experimental = getCatalogOptionStatus(options) === 'experimental-support';
  return (
    <div className="compatibility-feature-matrix" style={featureGridStyle}>
      {catalogFeatures.map(feature => {
        const coverage = getCatalogFeatureCoverage(options, feature.id);
        const label = en ? feature.en : feature.zh;
        const explanation =
          coverage === 'adjustable'
            ? en
              ? 'Can be changed'
              : '可调节'
            : coverage === 'read-only'
              ? en
                ? 'Read-only'
                : '只读'
              : coverage === 'conditional'
                ? experimental
                  ? en
                    ? 'Experimental support · Connect to confirm'
                    : '实验性支持 · 需连接确认'
                  : en
                    ? 'Varies by model or connection'
                    : '依型号或连接方式而异'
                : en
                  ? 'Not available'
                  : '不可用';
        const Icon =
          coverage === 'adjustable'
            ? Check
            : coverage === 'read-only'
              ? Circle
              : coverage === 'conditional'
                ? CircleDashed
                : Minus;
        return (
          <span
            key={feature.id}
            className="compatibility-feature"
            data-coverage={coverage}
            title={`${label} · ${explanation}`}
          >
            <Icon size={16} aria-hidden="true" />
            <span className="compatibility-feature-label">{label}</span>
            <span className="sr-only">：{explanation}</span>
          </span>
        );
      })}
    </div>
  );
}

export function CompatibilityCatalog({
  initialData = null,
  initialQuery = '',
  onConnect,
  searchFocusRequest = 0,
  searchActive = true
}: {
  initialData?: CompatibilityData | null;
  initialQuery?: string;
  searchFocusRequest?: number;
  searchActive?: boolean;
  onConnect?: (target: CatalogConnectTarget) => void;
}) {
  const { t, locale } = useI18n();
  const en = locale === 'en';
  const l = (zh: string, english: string) => (en ? english : zh);
  const catalogId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const handledFocusRequest = useRef(0);
  const [data, setData] = useState<CompatibilityData | null>(
    isCompleteCatalog(initialData) ? initialData : null
  );
  const [filters, setFilters] = useState<CatalogFilters>({ ...EMPTY_CATALOG_FILTERS, query: initialQuery });
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(!isCompleteCatalog(initialData));
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [connectionSelections, setConnectionSelections] = useState<Record<string, string>>({});
  const [showFilters, setShowFilters] = useState(false);
  const [brandExpansions, setBrandExpansions] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (isCompleteCatalog(initialData) && retry === 0) return;
    let current = true;
    loadPublicCatalog()
      .then(result => {
        if (current) {
          setData(result);
          setOffsets({});
          setExpandedKey(null);
        }
      })
      .catch(() => {
        if (current) setError(true);
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [initialData, retry]);

  function changeFilter<K extends keyof CatalogFilters>(key: K, value: CatalogFilters[K]) {
    setFilters(current => ({ ...current, [key]: value }));
    setExpandedKey(null);
    setOffsets({});
    setBrandExpansions({});
  }
  function clearFilters() {
    setFilters({ ...EMPTY_CATALOG_FILTERS });
    setExpandedKey(null);
    setOffsets({});
    setBrandExpansions({});
  }
  function retryCatalog() {
    setBusy(true);
    setError(false);
    setRetry(value => value + 1);
  }

  useEffect(() => {
    if (!expandedKey) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const suffix = encodeURIComponent(expandedKey);
      const detail = document.getElementById(`${catalogId}-detail-${suffix}`);
      if (detail?.contains(document.activeElement))
        document.getElementById(`${catalogId}-toggle-${suffix}`)?.focus();
      setExpandedKey(null);
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [expandedKey, catalogId]);

  const entries = useMemo(
    () => buildCatalogView(data?.devices || initialData?.devices || [], !!data),
    [data, initialData]
  );
  const allGroups = useMemo(() => groupCatalogEntries(entries), [entries]);
  const supportCounts = useMemo(() => getCatalogSupportCounts(allGroups), [allGroups]);
  const adaptedIds = useMemo(
    () =>
      new Set(
        allGroups.flatMap(group =>
          group.options.flatMap(option => option.matches.map(match => `${match.vendorId}:${match.productId}`))
        )
      ).size,
    [allGroups]
  );
  const visibleGroups = useMemo(() => filterCatalogGroups(allGroups, filters), [allGroups, filters]);
  const brands = useMemo(() => {
    const result = new Map<string, { key: string; name: string; count: number }>();
    allGroups.forEach(group => {
      const brand = result.get(group.brandKey) || { key: group.brandKey, name: group.brand, count: 0 };
      brand.count++;
      result.set(group.brandKey, brand);
    });
    return [...result.values()];
  }, [allGroups]);
  const brandsWithResults = brands
    .map(brand => {
      const groups = visibleGroups.filter(group => group.brandKey === brand.key);
      return { ...brand, groups };
    })
    .filter(brand => brand.groups.length)
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const activeFilters = Object.entries(filters).some(
    ([key, value]) => value !== EMPTY_CATALOG_FILTERS[key as keyof CatalogFilters]
  );
  const extraFilterCount = ['connection', 'feature', 'source'].filter(
    key => filters[key as keyof CatalogFilters] !== 'all'
  ).length;
  const ready = !!data;
  useEffect(() => {
    if (!searchActive) {
      // Leaving the model catalog cancels its pending shortcut.
      handledFocusRequest.current = searchFocusRequest;
      return;
    }
    if (!ready || searchFocusRequest === 0 || handledFocusRequest.current === searchFocusRequest) return;
    const input = searchInput.current;
    if (!input || !input.isConnected || input.disabled) return;
    input.focus();
    if (input.ownerDocument.activeElement === input) handledFocusRequest.current = searchFocusRequest;
  }, [ready, searchActive, searchFocusRequest]);
  const connectionName = (connection: string) =>
    connectionNames[connection]?.[en ? 1 : 0] || l('连接未注明', 'Connection unspecified');
  const statusName = (status: SupportStatus) => {
    const item = statuses.find(candidate => candidate.value === status)!;
    return en ? item.en : item.zh;
  };

  function chosenOptions(group: CatalogGroup) {
    const selected = group.options.find(option => option.key === connectionSelections[group.key]);
    return selected ? [selected] : group.options;
  }

  function startConnection(group: CatalogGroup) {
    if (!onConnect) {
      setExpandedKey(current => (current === group.key ? null : group.key));
      return;
    }
    const identifiers = [
      ...new Map(
        chosenOptions(group).flatMap(option =>
          option.identifier
            ? [[`${option.identifier.vendorId}:${option.identifier.productId}`, option.identifier] as const]
            : []
        )
      ).values()
    ];
    onConnect({ name: group.name, identifiers });
  }

  return (
    <section className="compatibility" aria-label={l('设备支持目录', 'Device support catalog')}>
      <div
        className="compatibility-status-groups"
        aria-label={l('按支持状态筛选', 'Filter by support status')}
        aria-busy={!ready}
      >
        {statuses.map(status => (
          <button
            type="button"
            key={status.value}
            data-status={status.value}
            aria-pressed={filters.status === status.value}
            disabled={!ready}
            onClick={() => changeFilter('status', filters.status === status.value ? 'all' : status.value)}
          >
            <strong>
              {ready
                ? status.value === 'supported'
                  ? supportCounts.adjustable
                  : status.value === 'experimental-support'
                    ? supportCounts.experimental
                    : status.value === 'read-only'
                      ? supportCounts.readonly
                      : supportCounts.unadapted
                : '—'}
            </strong>
            <span>{en ? status.en : status.zh}</span>
          </button>
        ))}
      </div>
      <p className="compatibility-scope">
        {ready
          ? l(
              `${adaptedIds} 个 USB 编号已加入当前适配目录。`,
              `${adaptedIds} USB IDs are represented by current adapters.`
            )
          : l('正在读取当前适配目录。', 'Loading the current adapter catalog.')}{' '}
        <a href="/docs/compatibility">{l('状态说明', 'About these statuses')}</a>
      </p>
      <div className="compatibility-toolbar">
        <label className="compatibility-search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchInput}
            type="search"
            maxLength={200}
            aria-label={t('搜索型号、品牌或 USB 编号')}
            placeholder={t('搜索型号、品牌或 USB 编号')}
            value={filters.query}
            disabled={!ready}
            onChange={event => changeFilter('query', event.target.value)}
          />
        </label>
        <label className="compatibility-brand-select">
          <span className="sr-only">{l('品牌', 'Brand')}</span>
          <select
            value={filters.brand}
            disabled={!ready}
            onChange={event => changeFilter('brand', event.target.value)}
          >
            <option value="all">{l('全部品牌', 'All brands')}</option>
            {brands.map(brand => (
              <option key={brand.key} value={brand.key}>
                {brand.name} ({brand.count})
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="compatibility-filter-toggle"
          disabled={!ready}
          aria-expanded={showFilters}
          aria-controls={`${catalogId}-filters`}
          onClick={() => setShowFilters(value => !value)}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>{l('筛选', 'Filters')}</span>
          {extraFilterCount > 0 && <span className="compatibility-filter-count">{extraFilterCount}</span>}
        </button>
      </div>
      <div className="compatibility-filter-panel" id={`${catalogId}-filters`} hidden={!showFilters}>
        <div className="compatibility-filters">
          <label>
            <span>{l('适配状态', 'Support status')}</span>
            <select
              value={filters.status}
              disabled={!ready}
              onChange={event => changeFilter('status', event.target.value as CatalogFilters['status'])}
            >
              <option value="all">{l('全部状态', 'All statuses')}</option>
              <option value="available">{l('全部支持', 'All supported')}</option>
              {statuses.map(status => (
                <option key={status.value} value={status.value}>
                  {en ? status.en : status.zh}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{l('连接方式', 'Connection')}</span>
            <select
              value={filters.connection}
              disabled={!ready}
              onChange={event =>
                changeFilter('connection', event.target.value as CatalogFilters['connection'])
              }
            >
              <option value="all">{l('全部连接', 'All connections')}</option>
              {Object.entries(connectionNames).map(([value, labels]) => (
                <option key={value} value={value}>
                  {labels[en ? 1 : 0]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{l('支持功能', 'Function')}</span>
            <select
              value={filters.feature}
              disabled={!ready}
              onChange={event => changeFilter('feature', event.target.value as CatalogFilters['feature'])}
            >
              <option value="all">{l('全部功能', 'All functions')}</option>
              {catalogFeatures.map(feature => (
                <option key={feature.id} value={feature.id}>
                  {en ? feature.en : feature.zh}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{l('资料来源状态', 'Source evidence')}</span>
            <select
              value={filters.source}
              disabled={!ready}
              onChange={event => changeFilter('source', event.target.value as CatalogFilters['source'])}
            >
              <option value="all">{l('全部资料', 'All records')}</option>
              <option value="verified">{l('来源标记已验证', 'Verified by source')}</option>
              <option value="unverified">{l('来源标记未验证', 'Unverified by source')}</option>
              <option value="unmarked">{l('来源未标注', 'Unmarked by source')}</option>
              <option value="local">{l('本地补充适配记录', 'Additional local adapters')}</option>
            </select>
          </label>
        </div>
        <p className="compatibility-connection-note">
          {l(
            '来源验证不等于 Driverless 实机验证。无线未注明类型时，不推定为蓝牙。',
            'Source verification is separate from Driverless testing. Unspecified wireless does not imply Bluetooth.'
          )}
        </p>
      </div>
      <div className="compatibility-caption" role="status">
        <span>
          {ready
            ? l(
                `${visibleGroups.length} 个型号与配件 · ${brandsWithResults.length} 个品牌`,
                `${visibleGroups.length} ${visibleGroups.length === 1 ? 'model or accessory' : 'models & accessories'} · ${brandsWithResults.length} ${brandsWithResults.length === 1 ? 'brand' : 'brands'}`
              )
            : l('正在加载完整目录…', 'Loading the complete catalog…')}
        </span>
        {busy && <LoaderCircle size={14} className="animate-spin" aria-label={t('正在加载')} />}
        <button
          type="button"
          className="compatibility-reset"
          disabled={!ready || !activeFilters}
          onClick={clearFilters}
        >
          {l('清除筛选', 'Clear filters')}
        </button>
      </div>
      {Object.values(brandExpansions).some(Boolean) && (
        <div className="compatibility-matrix-guide">
          <p className="compatibility-scope">
            {onConnect &&
              l(
                '点击型号连接，展开详情查看支持功能。',
                'Click a model to connect; expand details for its full scope.'
              )}
          </p>
          <div className="compatibility-feature-legend">
            <span data-coverage="adjustable">
              <Check size={13} aria-hidden="true" />
              {l('可调节', 'Adjustable')}
            </span>
            <span data-coverage="read-only">
              <Circle size={13} aria-hidden="true" />
              {l('只读', 'Read-only')}
            </span>
            <span data-coverage="conditional">
              <CircleDashed size={13} aria-hidden="true" />
              {l('依型号或连接而异', 'Varies by model or connection')}
            </span>
            <span data-coverage="none">
              <Minus size={13} aria-hidden="true" />
              {l('不可用', 'Unavailable')}
            </span>
          </div>
        </div>
      )}
      {error ? (
        <div className="compatibility-empty" role="alert">
          <p>{l('完整目录加载失败，请重试。', 'The complete catalog could not be loaded.')}</p>
          <button type="button" onClick={retryCatalog}>
            {t('重新加载')}
          </button>
        </div>
      ) : (
        <>
          <div className="compatibility-brands" aria-busy={busy}>
            {brandsWithResults.map(brand => {
              const offset = offsets[brand.key] || 0;
              const expanded = brandExpansions[brand.key] ?? false;
              return (
                <details
                  className="compatibility-brand-group"
                  key={brand.key}
                  open={expanded}
                  onToggle={event => {
                    const open = event.currentTarget.open;
                    setBrandExpansions(current =>
                      current[brand.key] === open ? current : { ...current, [brand.key]: open }
                    );
                  }}
                >
                  <summary>
                    <span className="compatibility-brand-name">{brand.name}</span>
                    <span className="compatibility-brand-count">
                      {l(
                        `${brand.groups.length} 项`,
                        `${brand.groups.length} ${brand.groups.length === 1 ? 'entry' : 'entries'}`
                      )}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" />
                  </summary>
                  {expanded && (
                    <div className="compatibility-brand-content">
                      <div className="compatibility-table-scroll">
                        <table className="compatibility-table">
                          <colgroup>
                            <col className="compatibility-model-column" />
                            <col className="compatibility-functions-column" />
                            <col className="compatibility-status-column" />
                            <col className="compatibility-action-column" />
                          </colgroup>
                          <thead>
                            <tr>
                              <th scope="col">{l('型号 / 连接方式', 'Model / connection')}</th>
                              <th scope="col">
                                <div className="compatibility-feature-headings" style={featureGridStyle}>
                                  {catalogFeatures.map(feature => (
                                    <span key={feature.id} title={en ? feature.en : feature.zh}>
                                      {en ? feature.shortEn : feature.shortZh}
                                    </span>
                                  ))}
                                </div>
                              </th>
                              <th scope="col">{l('适配状态', 'Adapter status')}</th>
                              <th scope="col">
                                <span className="sr-only">{l('详情', 'Details')}</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {brand.groups.slice(offset, offset + PAGE_SIZE).map(group => {
                              const expanded = expandedKey === group.key;
                              const suffix = encodeURIComponent(group.key);
                              const options = chosenOptions(group);
                              const selection = options.length === 1 ? options[0].key : '';
                              const status = getCatalogOptionStatus(options);
                              const partial =
                                options.some(option => option.matches.length) &&
                                options.some(option => !option.matches.length);
                              const connectionTypes = [
                                ...new Set(group.options.map(option => option.connection))
                              ];
                              const connections = connectionTypes.map(connectionName).join(' / ');
                              const identifiers = group.options.filter(option => option.identifier);
                              const optionCount = identifiers.length
                                ? l(
                                    `${identifiers.length} 个编号`,
                                    `${identifiers.length} ${identifiers.length === 1 ? 'ID' : 'IDs'}`
                                  )
                                : l('编号未确认', 'ID unconfirmed');
                              const descriptions = expanded
                                ? [
                                    ...new Set(
                                      options.flatMap(option =>
                                        option.matches.map(adapter => adapterFunctions(adapter, en))
                                      )
                                    )
                                  ]
                                : [];
                              const records = expanded
                                ? [
                                    ...new Map(
                                      options
                                        .flatMap(option => option.entries)
                                        .map(entry => [recordKey(entry.record), entry.record])
                                    ).values()
                                  ]
                                : [];
                              const issues = [
                                ...new Set(
                                  options.flatMap(option =>
                                    option.matches.flatMap(
                                      adapter =>
                                        adapter.knownIssues?.map(issue => (en ? issue.en : issue.zh)) ?? []
                                    )
                                  )
                                )
                              ];
                              const action = onConnect
                                ? options.some(option => option.matches.length)
                                  ? l('连接', 'Connect')
                                  : l('尝试识别', 'Identify')
                                : l('查看详情', 'View details');
                              return (
                                <Fragment key={group.key}>
                                  <tr className="compatibility-record" data-expanded={expanded}>
                                    <td>
                                      <button
                                        type="button"
                                        className="compatibility-model"
                                        onClick={() => startConnection(group)}
                                        aria-label={`${action} ${group.name}`}
                                      >
                                        <span>{group.name}</span>
                                      </button>
                                      <div className="compatibility-model-meta">
                                        {group.options.length > 1 ? (
                                          <label className="compatibility-connection-picker">
                                            <span className="sr-only">
                                              {l(
                                                `${group.name} 的连接方式与设备编号`,
                                                `Connection and device ID for ${group.name}`
                                              )}
                                            </span>
                                            <select
                                              value={selection}
                                              onChange={event =>
                                                setConnectionSelections(current => ({
                                                  ...current,
                                                  [group.key]: event.target.value
                                                }))
                                              }
                                            >
                                              <option value="">
                                                {connections} · {optionCount}
                                              </option>
                                              {group.options.map(option => (
                                                <option key={option.key} value={option.key}>
                                                  {connectionName(option.connection)} ·{' '}
                                                  {option.identifier
                                                    ? `${hex(option.identifier.vendorId)}:${hex(option.identifier.productId)}`
                                                    : l('待确认', 'Unconfirmed')}
                                                </option>
                                              ))}
                                            </select>
                                            <ChevronDown size={12} aria-hidden="true" />
                                          </label>
                                        ) : (
                                          <span className="compatibility-connection-label">
                                            {connections}
                                            {!identifiers.length && l(' · 编号未确认', ' · ID unconfirmed')}
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td
                                      data-label={l('支持功能', 'Controls')}
                                      className="compatibility-functions"
                                    >
                                      <FeatureMatrix options={options} en={en} />
                                    </td>
                                    <td className="compatibility-status-cell">
                                      <span className="compatibility-support-badge" data-status={status}>
                                        {status === 'supported' ? (
                                          <Check size={16} aria-hidden="true" />
                                        ) : status === 'experimental-support' ? (
                                          <CircleDashed size={16} aria-hidden="true" />
                                        ) : status === 'read-only' ? (
                                          <Eye size={16} aria-hidden="true" />
                                        ) : (
                                          <Minus size={16} aria-hidden="true" />
                                        )}
                                        {statusName(status)}
                                      </span>
                                      {partial && <small>{l('仅部分连接', 'Some connections only')}</small>}
                                    </td>
                                    <td className="compatibility-actions">
                                      <button
                                        type="button"
                                        className="compatibility-detail-toggle"
                                        id={`${catalogId}-toggle-${suffix}`}
                                        aria-expanded={expanded}
                                        aria-controls={`${catalogId}-detail-${suffix}`}
                                        aria-label={l(`${group.name} 的详情`, `Details for ${group.name}`)}
                                        onClick={() =>
                                          setExpandedKey(current =>
                                            current === group.key ? null : group.key
                                          )
                                        }
                                      >
                                        {l('详情', 'Details')}
                                        <ChevronDown size={12} aria-hidden="true" />
                                      </button>
                                    </td>
                                  </tr>
                                  <tr className="compatibility-detail-row" hidden={!expanded}>
                                    <td colSpan={4}>
                                      <div
                                        id={`${catalogId}-detail-${suffix}`}
                                        className="compatibility-detail"
                                        role="region"
                                        aria-labelledby={`${catalogId}-toggle-${suffix}`}
                                      >
                                        {expanded && (
                                          <>
                                            <div className="compatibility-endpoints">
                                              {options.map(option => (
                                                <div className="compatibility-endpoint" key={option.key}>
                                                  <span>{connectionName(option.connection)}</span>
                                                  <code>
                                                    {option.identifier
                                                      ? `${hex(option.identifier.vendorId)}:${hex(option.identifier.productId)}`
                                                      : l('USB 编号待确认', 'USB ID unconfirmed')}
                                                  </code>
                                                  <span>{statusName(option.status)}</span>
                                                </div>
                                              ))}
                                            </div>
                                            {descriptions.length > 0 ? (
                                              <div className="compatibility-limits">
                                                <strong>{l('使用范围', 'Before you connect')}</strong>
                                                {descriptions.map(description => (
                                                  <p key={description}>{description}</p>
                                                ))}
                                              </div>
                                            ) : (
                                              <p>
                                                {l(
                                                  '目前仅能尝试识别设备，尚未提供设置调节。',
                                                  'You can try identifying this device. Settings controls are not available yet.'
                                                )}
                                              </p>
                                            )}
                                            {issues.length > 0 && (
                                              <div>
                                                <strong>{l('已知问题', 'Known issues')}</strong>
                                                <ul>
                                                  {issues.map(issue => (
                                                    <li key={issue}>{issue}</li>
                                                  ))}
                                                </ul>
                                              </div>
                                            )}
                                            <details className="compatibility-source-records">
                                              <summary>
                                                {l(
                                                  `来源与原始资料（${records.length}）`,
                                                  `Sources & original records (${records.length})`
                                                )}
                                              </summary>
                                              {records.map(device => (
                                                <div
                                                  className="compatibility-source-record"
                                                  key={recordKey(device)}
                                                >
                                                  <strong>{device.model}</strong>
                                                  <p>{identityLabel(device, en)}</p>
                                                  <dl>
                                                    <dt>{l('来源协议名', 'Source protocol')}</dt>
                                                    <dd>
                                                      {device.protocol === 'not-declared'
                                                        ? t('未标注')
                                                        : device.protocol}
                                                    </dd>
                                                    <dt>{l('来源状态', 'Source status')}</dt>
                                                    <dd>
                                                      {device.upstreamVerified === true
                                                        ? t('上游标记已验证')
                                                        : device.upstreamVerified === false
                                                          ? t('上游未验证')
                                                          : t('上游未标注')}
                                                    </dd>
                                                    <dt>{l('来源', 'Source')}</dt>
                                                    <dd>
                                                      <a
                                                        href={device.sourceUrl}
                                                        title={device.sourceUrl}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="compatibility-source"
                                                      >
                                                        <span>
                                                          {sourceNames[device.sourceId || '']?.[en ? 1 : 0] ||
                                                            device.sourceId ||
                                                            l('公开来源', 'Public source')}
                                                        </span>
                                                        <ExternalLink size={13} />
                                                      </a>
                                                    </dd>
                                                  </dl>
                                                  {device.note && <p>{device.note}</p>}
                                                  <details>
                                                    <summary>{t('查看原始能力字段')}</summary>
                                                    <pre>
                                                      {JSON.stringify(
                                                        {
                                                          identifiers: device.identifiers,
                                                          identityKind: device.identityKind,
                                                          identifierRelationship:
                                                            device.identifierRelationship,
                                                          capabilities: device.capabilities || {}
                                                        },
                                                        null,
                                                        2
                                                      )}
                                                    </pre>
                                                  </details>
                                                </div>
                                              ))}
                                            </details>
                                          </>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      {ready && brand.groups.length > PAGE_SIZE && (
                        <div className="compatibility-pagination">
                          <span>{`${offset + 1}–${Math.min(offset + PAGE_SIZE, brand.groups.length)} / ${brand.groups.length}`}</span>
                          <button
                            type="button"
                            aria-label={l(`${brand.name} 上一页`, `${brand.name}: previous page`)}
                            disabled={!offset}
                            onClick={() => {
                              setExpandedKey(null);
                              setOffsets(current => ({
                                ...current,
                                [brand.key]: Math.max(0, offset - PAGE_SIZE)
                              }));
                            }}
                          >
                            <ChevronLeft size={17} />
                          </button>
                          <button
                            type="button"
                            aria-label={l(`${brand.name} 下一页`, `${brand.name}: next page`)}
                            disabled={offset + PAGE_SIZE >= brand.groups.length}
                            onClick={() => {
                              setExpandedKey(null);
                              setOffsets(current => ({ ...current, [brand.key]: offset + PAGE_SIZE }));
                            }}
                          >
                            <ChevronRight size={17} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </details>
              );
            })}
          </div>
          {ready && !visibleGroups.length && (
            <div className="compatibility-empty">
              <p>{l('没有符合这些条件的型号或配件。', 'No models or accessories match these filters.')}</p>
              <button type="button" onClick={clearFilters}>
                {l('清除筛选', 'Clear filters')}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
