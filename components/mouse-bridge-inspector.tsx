'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { SiteFooter, SiteHeader } from '@/components/site/site-header';
import './mouse-bridge-inspector.css';

type Source = 'native' | 'mock';
type Metadata = {
  vendorId: number;
  productId: number;
  usagePage: number;
  usage: number;
  interfaceNumber: number;
  releaseNumber: number;
  busType: number;
};
type Candidate = Metadata & { id: string };
type Inspection = {
  schemaVersion: 1;
  kind: 'driverless-native-descriptor';
  source: Source;
  capturedAt: string;
  qualification: 'unverified';
  candidate: Metadata;
  descriptor: { hex: string; byteLength: number; sha256: string; possiblyTruncated: boolean };
};
type Session = { endpoint: string; token: string; source: Source };
type Operation = { epoch: number; abort: AbortController };
type Busy = 'pair' | 'list' | 'inspect' | 'disconnect' | null;
const metadataKeys = [
  'vendorId',
  'productId',
  'usagePage',
  'usage',
  'interfaceNumber',
  'releaseNumber',
  'busType'
];
const retiredErrors = new Set([
  'invalid_session',
  'worker_unavailable',
  'worker_failed',
  'worker_protocol_error',
  'operation_timeout',
  'controller_unavailable',
  'invalid_response',
  'network_error'
]);
const errors: Record<string, [string, string]> = {
  invalid_pairing_code: [
    '配对码不正确，请使用本次启动显示的配对码。',
    'Incorrect pairing code. Use the code from this companion launch.'
  ],
  owner_active: [
    '本地程序已被另一个页面配对。请在该页面断开，或等待会话过期后重试。',
    'Another page owns this companion. Disconnect there, or wait for its session to expire and retry.'
  ],
  operation_busy: [
    '本地程序正在处理另一项操作，请稍后重试。',
    'The companion is handling another operation. Retry shortly.'
  ],
  invalid_session: [
    '会话已失效，请重新配对并列出接口。',
    'The session is no longer valid. Pair and list interfaces again.'
  ],
  invalid_candidate: [
    '所选接口已失效，请重新列出接口。',
    'The selected interface is no longer current. List interfaces again.'
  ],
  identity_changed: [
    '所选接口的资料发生变化。请重新列出接口并选择。',
    'The selected interface changed. List interfaces again and select one.'
  ],
  open_failed: [
    '无法打开所选接口。请关闭占用它的程序，检查设备连接后重新列出。',
    'The selected interface could not be opened. Close other programs using it, check its connection, then list again.'
  ],
  descriptor_failed: [
    '无法取得有效长度的描述符。可重新列出接口后重试。',
    'No descriptor of a valid length was retrieved. List interfaces again and retry.'
  ],
  inventory_failed: [
    '无法列出原生接口。请检查本地程序和设备连接后重试。',
    'Native inventory failed. Check the companion and device connection, then retry.'
  ],
  too_many_candidates: [
    '匹配的接口数量超过上限，未返回部分列表。请减少连接的设备后重试。',
    'Too many matching interfaces. No partial list was returned. Disconnect some devices and retry.'
  ],
  operation_timeout: [
    '操作超时，会话已结束。等待本地程序结束当前进程后重新配对。',
    'The operation timed out and the session ended. Wait for the companion to retire its worker, then pair again.'
  ],
  worker_unavailable: [
    '检查程序不可用。请先编译与启动模式一致的本地检查程序，再重新配对。',
    'The inspection worker is unavailable. Build it for the selected companion mode, then pair again.'
  ],
  worker_failed: [
    '检查进程已结束。请检查本地终端，然后重新配对。',
    'The inspection process ended. Check the local terminal, then pair again.'
  ],
  worker_protocol_error: [
    '本地程序返回了不兼容的数据，会话已结束。请使用同一版本的网页与本地程序。',
    'The companion returned incompatible data and the session ended. Use matching web and companion versions.'
  ],
  controller_unavailable: [
    '本地程序暂不可用。请在终端检查进程已结束后，重新启动并配对。',
    'The companion is unavailable. Check that its worker has ended in the terminal, then restart and pair.'
  ],
  invalid_origin: [
    '网页来源与本地程序不一致。请使用下方显示的准确来源重新启动本地程序。',
    'The web origin does not match. Restart the companion with the exact origin shown below.'
  ],
  invalid_host: [
    '本地端口不匹配。请使用终端显示的数字端口。',
    'The local port does not match. Use the numeric port shown in the terminal.'
  ],
  invalid_response: [
    '本地程序返回了不兼容的数据。请断开并使用同一版本重新启动。',
    'The companion returned incompatible data. Disconnect and restart with matching versions.'
  ],
  network_error: [
    '无法访问本地程序。请确认它已启动、端口和网页来源一致。如浏览器询问本地网络或回环地址权限，请允许后重试。',
    'The companion could not be reached. Check that it is running with this port and exact web origin. If the browser asks for local network or loopback access, allow it and retry.'
  ]
};

class InspectorError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, expected: string[]) {
  return Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
}
function validMetadata(value: unknown): value is Metadata {
  if (!object(value) || !keys(value, metadataKeys)) return false;
  return (
    metadataKeys.every(key => Number.isInteger(value[key])) &&
    ['vendorId', 'productId', 'usagePage', 'usage', 'releaseNumber'].every(
      key => (value[key] as number) >= 0 && (value[key] as number) <= 65535
    ) &&
    (value.interfaceNumber as number) >= -1 &&
    (value.interfaceNumber as number) <= 255 &&
    (value.busType as number) >= 0 &&
    (value.busType as number) <= 255
  );
}
function validCandidate(value: unknown): value is Candidate {
  if (!object(value) || !keys(value, [...metadataKeys, 'id'])) return false;
  const { id, ...metadata } = value;
  return typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) && validMetadata(metadata);
}
function validInspection(value: unknown, selected: Candidate, source: Source): value is Inspection {
  if (
    !object(value) ||
    !keys(value, [
      'schemaVersion',
      'kind',
      'source',
      'capturedAt',
      'qualification',
      'candidate',
      'descriptor'
    ]) ||
    value.schemaVersion !== 1 ||
    value.kind !== 'driverless-native-descriptor' ||
    value.source !== source ||
    value.qualification !== 'unverified' ||
    typeof value.capturedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.capturedAt) ||
    !Number.isFinite(Date.parse(value.capturedAt)) ||
    !validMetadata(value.candidate) ||
    !object(value.descriptor) ||
    !keys(value.descriptor, ['hex', 'byteLength', 'sha256', 'possiblyTruncated'])
  )
    return false;
  const descriptor = value.descriptor;
  const metadata = value.candidate;
  return (
    metadataKeys.every(key => metadata[key as keyof Metadata] === selected[key as keyof Metadata]) &&
    Number.isInteger(descriptor.byteLength) &&
    (descriptor.byteLength as number) >= 1 &&
    (descriptor.byteLength as number) <= 4096 &&
    typeof descriptor.hex === 'string' &&
    /^[a-f0-9]+$/.test(descriptor.hex) &&
    descriptor.hex.length === (descriptor.byteLength as number) * 2 &&
    typeof descriptor.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(descriptor.sha256) &&
    descriptor.possiblyTruncated === (descriptor.byteLength === 4096)
  );
}
const subscribeOrigin = () => () => {};
const readOrigin = () => window.location.origin;
const hex = (value: number) => value.toString(16).padStart(4, '0').toUpperCase();
function releaseOwner(owner: Session) {
  // Navigation or an unreadable response can leave the local owner active.
  // Its idle expiry is the fallback if this one cleanup request cannot arrive.
  void fetch(`${owner.endpoint}/v1/disconnect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
    body: '{}',
    keepalive: true
  }).catch(() => {});
}

export function MouseBridgeInspector() {
  return (
    <I18nProvider>
      <Inspector />
      <SiteFooter />
    </I18nProvider>
  );
}

function Inspector() {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => (locale === 'en' ? en : zh);
  const origin = useSyncExternalStore(subscribeOrigin, readOrigin, () => '<web-origin>');
  const [port, setPort] = useState('17847');
  const [code, setCode] = useState('');
  const [source, setSource] = useState<Source | null>(null);
  const [paired, setPaired] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [listed, setListed] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const session = useRef<Session | null>(null);
  const selected = useRef<Candidate | null>(null);
  const epoch = useRef(0);
  const operation = useRef<Operation | null>(null);
  const mounted = useRef(false);
  const current = (request: Operation) =>
    mounted.current && epoch.current === request.epoch && operation.current === request;

  // Cleanup is best effort; the companion also expires an abandoned session.
  // Mounting never pairs, probes, enumerates, or asks for device permission.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // This is a request counter, not a DOM ref; cleanup invalidates its latest value.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      epoch.current++;
      operation.current?.abort.abort();
      const owner = session.current;
      session.current = null;
      if (owner) releaseOwner(owner);
    };
  }, []);

  function begin(kind: Busy): Operation | null {
    if (operation.current) return null;
    const request = { epoch: ++epoch.current, abort: new AbortController() };
    operation.current = request;
    setBusy(kind);
    setError(null);
    setDisconnected(false);
    return request;
  }
  function clearEvidence() {
    selected.current = null;
    setSelectedId('');
    setCandidates([]);
    setListed(false);
    setInspection(null);
  }
  function retire() {
    session.current = null;
    setPaired(false);
    clearEvidence();
  }
  async function post(
    endpoint: string,
    route: string,
    body: object,
    request: Operation,
    token?: string
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetch(`${endpoint}/v1/${route}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(body),
        signal: request.abort.signal
      });
    } catch (cause) {
      if (request.abort.signal.aborted) throw cause;
      throw new InspectorError('network_error');
    }
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      throw new InspectorError('invalid_response');
    }
    if (!object(value)) throw new InspectorError('invalid_response');
    if (!response.ok)
      throw new InspectorError(typeof value.error === 'string' ? value.error : 'invalid_response');
    return value;
  }
  function failed(cause: unknown, request: Operation) {
    if (!current(request)) return;
    const reason = cause instanceof InspectorError ? cause.code : 'network_error';
    setInspection(null);
    setError(reason);
    if (retiredErrors.has(reason)) {
      const owner = session.current;
      retire();
      if (owner && (reason === 'network_error' || reason === 'invalid_response')) releaseOwner(owner);
    }
  }
  function finish(request: Operation) {
    if (!current(request)) return;
    operation.current = null;
    setBusy(null);
  }
  async function pair(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (session.current || operation.current) return;
    if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
      setError('invalid_port');
      return;
    }
    if (!/^[a-f0-9]{64}$/.test(code.trim())) {
      setError('invalid_pairing_code');
      return;
    }
    const request = begin('pair');
    if (!request) return;
    clearEvidence();
    setSource(null);
    const endpoint = `http://127.0.0.1:${Number(port)}`;
    try {
      const value = await post(endpoint, 'pair', { code: code.trim() }, request);
      if (!current(request)) return;
      if (
        !keys(value, ['protocol', 'source', 'sessionId']) ||
        value.protocol !== 1 ||
        (value.source !== 'native' && value.source !== 'mock') ||
        typeof value.sessionId !== 'string' ||
        !/^[a-f0-9]{64}$/.test(value.sessionId)
      )
        throw new InspectorError('invalid_response');
      session.current = { endpoint, token: value.sessionId, source: value.source };
      setSource(value.source);
      setPaired(true);
      setCode('');
    } catch (cause) {
      failed(cause, request);
    } finally {
      finish(request);
    }
  }
  async function list() {
    const owner = session.current;
    if (!owner) return;
    const request = begin('list');
    if (!request) return;
    clearEvidence();
    try {
      const value = await post(owner.endpoint, 'candidates', {}, request, owner.token);
      if (!current(request) || session.current !== owner) return;
      if (
        !keys(value, ['source', 'candidates']) ||
        value.source !== owner.source ||
        !Array.isArray(value.candidates) ||
        value.candidates.length > 64 ||
        !value.candidates.every(validCandidate) ||
        new Set(value.candidates.map(item => item.id)).size !== value.candidates.length
      )
        throw new InspectorError('invalid_response');
      setCandidates(value.candidates);
      setListed(true);
    } catch (cause) {
      failed(cause, request);
    } finally {
      finish(request);
    }
  }
  function select(candidate: Candidate) {
    // The radios are unavailable during an operation. Keep the event boundary
    // guarded as well, so a stale selection can never relabel an observation.
    if (operation.current || !session.current) return;
    epoch.current++;
    selected.current = candidate;
    setSelectedId(candidate.id);
    setInspection(null);
    setError(null);
  }
  async function inspect() {
    const owner = session.current;
    const candidate = selected.current;
    if (!owner || !candidate) return;
    const request = begin('inspect');
    if (!request) return;
    setInspection(null);
    try {
      const value = await post(
        owner.endpoint,
        'inspect',
        { candidateId: candidate.id },
        request,
        owner.token
      );
      if (!current(request) || session.current !== owner || selected.current !== candidate) return;
      if (
        !keys(value, ['source', 'inspection']) ||
        value.source !== owner.source ||
        !validInspection(value.inspection, candidate, owner.source)
      )
        throw new InspectorError('invalid_response');
      setInspection(value.inspection);
    } catch (cause) {
      failed(cause, request);
    } finally {
      finish(request);
    }
  }
  async function disconnect() {
    if (busy === 'disconnect') return;
    const owner = session.current;
    epoch.current++;
    operation.current?.abort.abort();
    operation.current = null;
    retire();
    setCode('');
    setError(null);
    if (!owner) {
      setBusy(null);
      setSource(null);
      setDisconnected(true);
      return;
    }
    const request = begin('disconnect');
    if (!request) return;
    try {
      const value = await post(owner.endpoint, 'disconnect', {}, request, owner.token);
      if (!keys(value, ['closed']) || value.closed !== true) throw new InspectorError('invalid_response');
      if (current(request)) setDisconnected(true);
    } catch (cause) {
      if (current(request)) {
        if (cause instanceof InspectorError && cause.code === 'invalid_session') setDisconnected(true);
        else setError(cause instanceof InspectorError ? cause.code : 'network_error');
      }
    } finally {
      if (current(request)) setSource(null);
      finish(request);
    }
  }
  function exportEvidence() {
    if (!inspection || operation.current || !session.current) return;
    const blob = new Blob([JSON.stringify(inspection, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `driverless-descriptor-${inspection.source}-${inspection.capturedAt.replace(/[:.]/g, '-')}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  const errorText =
    error === 'invalid_port'
      ? l('请输入 1 至 65535 之间的数字端口。', 'Enter a numeric port between 1 and 65535.')
      : error && Object.hasOwn(errors, error)
        ? l(...errors[error])
        : l(
            '本地检查失败。请检查终端，断开后重新配对。',
            'Local inspection failed. Check the terminal, disconnect, then pair again.'
          );
  const mode =
    source === 'mock'
      ? l(
          '来源：mock · 测试证据，没有检查实体设备',
          'Source: mock · Test evidence; no physical device inspected'
        )
      : source === 'native'
        ? l('来源：native · 描述符证据未经验证', 'Source: native · Descriptor evidence is unverified')
        : l('尚未配对；来源将在配对后显示', 'Not paired; the source appears after pairing');

  return (
    <>
      <SiteHeader active="app" />
      <main className="mouse-bridge" aria-labelledby="bridge-title">
        <a href="/mouse">{l('返回鼠标工作台', 'Back to mouse workspace')}</a>
        <h1 id="bridge-title">{l('原生接口检查', 'Native interface inspection')}</h1>
        <p>
          {l(
            '实验功能，仅检查雷柏 VT9 Pro 一代候选接口的原生资料与原始描述符。配置读取与写入不可用。',
            'Experimental. Inspect native metadata and raw descriptors for Rapoo VT9 Pro first-generation candidate interfaces. Configuration reading and writing are unavailable.'
          )}
        </p>
        <p>
          {l(
            '接口资料不能证明实体设备身份，也不代表鼠标设置已受支持。',
            'Interface metadata does not establish physical device identity or mouse settings support.'
          )}
        </p>
        <section aria-labelledby="bridge-start-title">
          <h2 id="bridge-start-title">
            {l('1. 启动本地程序并配对', '1. Start the local companion and pair')}
          </h2>
          <p>
            {l(
              '在本项目目录中执行以下命令。原生检查目前面向 macOS，编译需要已安装的 hidapi 与 C 编译器。程序需保持运行。',
              'Run these commands in this project checkout. Native inspection currently targets macOS and requires an installed hidapi and C compiler. Keep the companion running.'
            )}
          </p>
          <pre>
            <code>{`npm run bridge:build\nnpm run bridge:start -- --native --origin ${origin}`}</code>
          </pre>
          <details>
            <summary>
              {l('使用测试后端（不检查实体设备）', 'Use the test backend (no physical inspection)')}
            </summary>
            <pre>
              <code>{`npm run bridge:build -- --mock\nnpm run bridge:start -- --mock --origin ${origin}`}</code>
            </pre>
            <p>
              {l(
                '测试来源固定为 mock。网页不能切换本地程序的后端。',
                'The test source is always mock. This page cannot change the companion backend.'
              )}
            </p>
          </details>
          <p>
            {l('网页来源：', 'Web origin: ')}
            <code>{origin}</code>
          </p>
          <form onSubmit={pair}>
            <div className="mouse-bridge__fields">
              <label htmlFor="bridge-port">
                {l('本地端口', 'Local port')}
                <input
                  id="bridge-port"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{1,5}"
                  maxLength={5}
                  required
                  value={port}
                  onChange={event => setPort(event.target.value)}
                  disabled={paired || !!busy}
                />
                <span>http://127.0.0.1:{port || '…'}</span>
              </label>
              <label htmlFor="bridge-code">
                {l('本次启动的配对码', 'Pairing code from this launch')}
                <input
                  id="bridge-code"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={64}
                  required
                  value={code}
                  onChange={event => setCode(event.target.value)}
                  disabled={paired || !!busy}
                />
              </label>
            </div>
            <div className="mouse-bridge__actions">
              <button type="submit" disabled={paired || !!busy}>
                {busy === 'pair' ? l('正在配对…', 'Pairing…') : l('配对', 'Pair')}
              </button>
              <button
                type="button"
                onClick={() => void disconnect()}
                disabled={(!paired && !busy) || busy === 'disconnect'}
              >
                {busy === 'disconnect'
                  ? l('正在断开…', 'Disconnecting…')
                  : l('断开 / 取消', 'Disconnect / cancel')}
              </button>
            </div>
          </form>
          <p className="mouse-bridge__status" role="status">
            {mode}
            {paired ? l(' · 已配对；点击按钮列出接口', ' · Paired; click to list interfaces') : ''}
            {disconnected ? l(' · 已断开', ' · Disconnected') : ''}
          </p>
          {error && (
            <p className="mouse-bridge__error" role="alert">
              {errorText}
            </p>
          )}
          <p>
            {l(
              '配对不会枚举设备。配对码与会话只保留在当前页面内存中；闲置会话会过期。',
              'Pairing does not enumerate devices. The code and session stay only in this page’s memory; idle sessions expire.'
            )}
          </p>
        </section>
        <section aria-labelledby="bridge-list-title">
          <h2 id="bridge-list-title">
            {l('2. 列出并选择候选接口', '2. List and select a candidate interface')}
          </h2>
          <p>
            {l(
              '仅列出 USB 24AE:1205 / 4405、用法 FF00:000E 的候选接口。每次列出都会清除旧选择与结果。',
              'Lists only USB 24AE:1205 / 4405 candidates with usage FF00:000E. Each listing clears the previous selection and result.'
            )}
          </p>
          <button type="button" onClick={() => void list()} disabled={!paired || !!busy}>
            {busy === 'list' ? l('正在列出…', 'Listing…') : l('列出接口', 'List interfaces')}
          </button>
          {listed && candidates.length === 0 && (
            <p role="status">
              {l(
                '本次未返回候选接口。请检查接收器或数据线；不能据此判断设备不存在或不受支持。',
                'No candidate interfaces were returned. Check the receiver or cable; this does not establish that a device is absent or unsupported.'
              )}
            </p>
          )}
          {candidates.length > 0 && (
            <fieldset disabled={!!busy} className="mouse-bridge__candidates">
              <legend>{l('选择一个接口（不会自动打开）', 'Select one interface (does not open it)')}</legend>
              {candidates.map((candidate, index) => (
                <label key={candidate.id}>
                  <input
                    type="radio"
                    name="bridge-candidate"
                    value={candidate.id}
                    checked={selectedId === candidate.id}
                    onChange={() => select(candidate)}
                  />
                  <span>
                    <strong>
                      {l(`候选接口 ${index + 1}`, `Candidate interface ${index + 1}`)} ·{' '}
                      {candidate.productId === 0x1205
                        ? l('接收器接口', 'Receiver interface')
                        : l('有线接口', 'Wired interface')}
                    </strong>
                    <span>
                      {hex(candidate.vendorId)}:{hex(candidate.productId)} · {l('接口', 'Interface')}{' '}
                      {candidate.interfaceNumber} · {l('版本', 'Release')} {hex(candidate.releaseNumber)} ·{' '}
                      {hex(candidate.usagePage)}:{hex(candidate.usage)}
                    </span>
                  </span>
                </label>
              ))}
              <p>
                {l(
                  '编号仅用于区分本次列表中的行。相同资料的接口也单独保留；编号不是持久设备身份。',
                  'Numbers distinguish rows in this listing only. Identical metadata stays in separate rows; numbers are not durable device identities.'
                )}
              </p>
            </fieldset>
          )}
        </section>
        <section aria-labelledby="bridge-inspect-title">
          <h2 id="bridge-inspect-title">
            {l('3. 检查所选接口并导出', '3. Inspect the selected interface and export')}
          </h2>
          <p>
            {l(
              '只打开所选接口，读取原始报告描述符，并在返回证据前关闭。不会发送配置报告。',
              'Opens only the selected interface, reads its raw report descriptor, then closes it before returning evidence. Sends no configuration reports.'
            )}
          </p>
          <div className="mouse-bridge__actions">
            <button type="button" onClick={() => void inspect()} disabled={!paired || !selectedId || !!busy}>
              {busy === 'inspect'
                ? l('正在检查…', 'Inspecting…')
                : l('检查所选接口', 'Inspect selected interface')}
            </button>
            <button type="button" onClick={exportEvidence} disabled={!inspection || !!busy}>
              {l('导出 JSON', 'Export JSON')}
            </button>
          </div>
          {inspection && (
            <div className="mouse-bridge__evidence">
              <h3>{l('未经验证的描述符证据', 'Unverified descriptor evidence')}</h3>
              <p>{mode}</p>
              <dl>
                <dt>{l('观察时间', 'Captured at')}</dt>
                <dd>
                  <time dateTime={inspection.capturedAt}>{inspection.capturedAt}</time>
                </dd>
                <dt>{l('候选资料', 'Candidate metadata')}</dt>
                <dd>
                  {hex(inspection.candidate.vendorId)}:{hex(inspection.candidate.productId)} · USB ·{' '}
                  {l('接口', 'Interface')} {inspection.candidate.interfaceNumber} · {l('版本', 'Release')}{' '}
                  {hex(inspection.candidate.releaseNumber)} · {hex(inspection.candidate.usagePage)}:
                  {hex(inspection.candidate.usage)}
                </dd>
                <dt>{l('描述符长度', 'Descriptor length')}</dt>
                <dd>
                  {inspection.descriptor.byteLength} {l('字节', 'bytes')}
                </dd>
                <dt>{l('完整性', 'Completeness')}</dt>
                <dd>
                  {inspection.descriptor.possiblyTruncated
                    ? l(
                        '可能被截断（已达到 4096 字节上限）',
                        'Possibly truncated (reached the 4096-byte limit)'
                      )
                    : l('未达到缓冲区上限', 'Below the buffer limit')}
                </dd>
                <dt>SHA-256</dt>
                <dd>
                  <code>{inspection.descriptor.sha256}</code>
                </dd>
              </dl>
              <details>
                <summary>{l('原始描述符（十六进制）', 'Raw descriptor (hex)')}</summary>
                <pre className="mouse-bridge__hex">
                  <code>{inspection.descriptor.hex}</code>
                </pre>
              </details>
              <p>
                {l(
                  '导出此条观察的原始 JSON，不含原生路径、序列号、候选令牌或配对信息。mock 导出始终标为测试来源。',
                  'Exports this observation as its original JSON, without native paths, serials, candidate tokens or pairing data. Mock exports always retain test provenance.'
                )}
              </p>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
