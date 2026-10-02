import { createHash } from 'node:crypto';
import { FAMILIES, familyForAdapter } from './harness-families.mjs';
import { RESEARCH_VARIANTS, researchLinksForRow } from './harness-research-links.mjs';

const normalized = value => String(value).normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
const unique = values => [...new Set(values)];
const keyFor = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
const cell = value =>
  String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/[\r\n]/g, ' ')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

// A passing shared suite is linked to a source row as a component result. It is
// never converted into a per-model compatibility or physical verification claim.
export function buildAllResearchReport(inventory, familyResults, researchResults) {
  const byFamily = new Map(familyResults.map(result => [result.id, result]));
  const byCase = new Map(researchResults.map(result => [result.id, result]));
  const workItems = inventory.rows.map(row => {
    const candidates = row.runtimeCandidates ?? [];
    const components = [];
    for (const candidate of candidates) {
      const family = familyForAdapter(candidate.adapterId);
      if (!family) throw new Error(`Runtime adapter has no harness component: ${candidate.adapterId}`);
      if (!components.some(item => item.id === family.id))
        components.push({
          id: family.id,
          basis: 'existing-runtime-usb-candidate',
          checkStatus: byFamily.get(family.id)?.status ?? 'not-run',
          modelIdentityVerified: false,
          hardwareVerifiedByThisRun: false
        });
    }
    const researchLinks = researchLinksForRow(row).map(link => {
      const checked = byCase.get(link.caseId);
      return {
        ...link,
        sourceCheckStatus: checked?.components?.sources.status ?? (checked?.error ? 'failed' : 'not-run'),
        spanCheckStatus: checked?.components?.spans.status ?? (checked?.error ? 'blocked' : 'not-run')
      };
    });
    for (const link of researchLinks)
      if (link.componentId) {
        if (!FAMILIES.some(family => family.id === link.componentId))
          throw new Error(`Research link has no harness component: ${link.componentId}`);
        if (!components.some(item => item.id === link.componentId))
          components.push({
            id: link.componentId,
            caseId: link.caseId,
            basis: link.basis,
            checkStatus: byFamily.get(link.componentId)?.status ?? 'not-run',
            modelIdentityVerified: false,
            hardwareVerifiedByThisRun: false
          });
      }
    const classification = row.classification ?? 'unknown';
    const hasUsb =
      ['usb-product', 'receiver-or-accessory', 'vendor-declared-transport'].includes(row.identityKind) &&
      row.identifiers?.length > 0;
    const missing =
      classification === 'non-mouse'
        ? ['outside-mouse-protocol-scope']
        : classification === 'unknown'
          ? ['model-classification-needed']
          : [
              ...(!hasUsb ? ['exact-usb-and-connection-needed'] : []),
              ...(!row.declaredConnection ? ['connection-not-established'] : []),
              ...(!components.length ? ['model-to-reviewed-protocol-component-needed'] : []),
              'exact-descriptor-and-firmware-needed',
              'associated-physical-response-needed'
            ];
    const stage =
      classification === 'non-mouse'
        ? 'non-mouse-retained'
        : classification === 'unknown'
          ? 'classification-needed'
          : candidates.length
            ? 'runtime-candidate-unverified'
            : components.length
              ? 'offline-codec-unverified'
              : researchLinks.length
                ? 'source-evidence-unresolved'
                : hasUsb
                  ? 'protocol-review-needed'
                  : 'identity-needed';
    const next =
      stage === 'non-mouse-retained'
        ? 'Keep this source row in the inventory; use the separate device workflow.'
        : stage === 'classification-needed'
          ? 'Resolve this source label before selecting a mouse protocol.'
          : stage === 'runtime-candidate-unverified'
            ? 'Compare the exact model, descriptor, firmware and connection with the existing adapter scope; acquire associated read-only evidence.'
            : stage === 'offline-codec-unverified'
              ? 'Bind the reviewed parser to the exact device identity and an associated physical response before adding a transport.'
              : stage === 'source-evidence-unresolved'
                ? 'Follow the linked evidence boundaries; establish the exact model and protocol generation before implementing a decoder.'
                : stage === 'protocol-review-needed'
                  ? 'Inspect the exact official implementation and bind this variant to a reviewed protocol component.'
                  : 'Resolve the official model, connection and USB/internal identity from the retained source before choosing a protocol.';
    return {
      sourceKey: row.sourceKey,
      sourceKind: row.sourceKind,
      brand: row.brand,
      model: row.model,
      scope: row.scope,
      classification,
      stage,
      components,
      researchLinks,
      hasRuntimeCandidate: candidates.length > 0,
      protocolClues: row.protocolClues ?? [],
      missing,
      next,
      hardwareVerifiedByThisRun: false,
      runtimePromotedByThisRun: false
    };
  });
  if (new Set(workItems.map(item => item.sourceKey)).size !== inventory.rows.length)
    throw new Error('Full inventory source keys must be unique');
  const models = new Map();
  for (const item of workItems) {
    const key = keyFor([normalized(item.brand), normalized(item.model)]);
    const model = models.get(key) ?? {
      id: `model-${key}`,
      brand: item.brand,
      model: item.model,
      groupingBasis: 'exact-normalized-label-only',
      sourceKeys: [],
      componentIds: [],
      stages: []
    };
    model.sourceKeys.push(item.sourceKey);
    model.componentIds = unique([...model.componentIds, ...item.components.map(component => component.id)]);
    model.stages = unique([...model.stages, item.stage]);
    models.set(key, model);
  }
  const clues = new Map();
  for (const item of workItems)
    for (const clue of unique(item.protocolClues)) {
      const lead = clues.get(clue) ?? { label: clue, basis: 'source-declaration-only', sourceKeys: [] };
      lead.sourceKeys.push(item.sourceKey);
      clues.set(clue, lead);
    }
  const componentCoverage = FAMILIES.map(family => ({
    id: family.id,
    label: family.label,
    kind: family.kind,
    adapterIds: family.adapterIds,
    researchCaseId: family.researchCaseId ?? null,
    linkedRows: workItems.filter(item => item.components.some(component => component.id === family.id))
      .length,
    result: byFamily.get(family.id) ?? { id: family.id, status: 'not-run' },
    meaning:
      'Shared implementation checks; source-row links remain candidates and do not establish each model or firmware.'
  }));
  return {
    schemaVersion: 2,
    scope:
      'All retained current catalog and local adapter rows, historical OpenMouse snapshots, and the acquired EloShapes discovery index. These overlapping source records are not unique physical mice or a claim that every driver is implemented.',
    counts: {
      ...inventory.counts,
      plannedRows: workItems.length,
      plannedSourceRows: workItems.filter(item => item.sourceKind !== 'local-adapter').length,
      omittedSourceRows: 0,
      exactNormalizedModelLabels: models.size,
      implementedMouseComponents: FAMILIES.length,
      sourceDeclaredProtocolLabels: clues.size,
      checkedComponents: familyResults.filter(item => item.status === 'passed').length,
      rowsWithRuntimeCandidate: workItems.filter(item => item.hasRuntimeCandidate).length,
      sourceRowsWithRuntimeCandidate: workItems.filter(
        item => item.sourceKind !== 'local-adapter' && item.hasRuntimeCandidate
      ).length,
      rowsWithResearchEvidenceLinks: workItems.filter(item => item.researchLinks.length).length,
      rowsNeedingProtocolOrIdentity: workItems.filter(
        item => item.classification === 'mouse-candidate' && !item.components.length
      ).length,
      stages: Object.fromEntries(
        unique(workItems.map(item => item.stage))
          .sort()
          .map(stage => [stage, workItems.filter(item => item.stage === stage).length])
      ),
      newHardwareVerifiedModels: 0,
      runtimePromotions: 0
    },
    inventory,
    components: componentCoverage,
    researchCases: researchResults,
    researchVariants: RESEARCH_VARIANTS.map(variant => {
      const checked = byCase.get(variant.caseId);
      return { ...variant, checkStage: checked?.error ? 'check-failed' : (checked?.stage ?? 'not-run') };
    }),
    sourceDeclaredProtocols: [...clues.values()].sort((a, b) => a.label.localeCompare(b.label, 'en')),
    models: [...models.values()].sort(
      (a, b) =>
        normalized(a.brand).localeCompare(normalized(b.brand), 'en') ||
        normalized(a.model).localeCompare(normalized(b.model), 'en')
    ),
    workItems
  };
}

export function allResearchMarkdown(report) {
  const out = [
    '# 全量鼠标协议组件研究',
    '',
    report.scope,
    '',
    `原始来源行 ${report.counts.sourceRows}；本地候选补充 ${report.counts.localAdapterRows}；已生成研究项 ${report.counts.plannedRows}；遗漏原始来源行 ${report.counts.omittedSourceRows}。严格规范化型号标签 ${report.counts.exactNormalizedModelLabels}，不能视作唯一实物型号。`,
    '',
    `共享鼠标组件 ${report.counts.implementedMouseComponents}；本次通过检查 ${report.counts.checkedComponents}。每个协议组件只运行一次，关联型号不会因此获得实机验证或新运行时权限。`,
    '',
    '## 来源范围',
    '',
    '| 来源 | 行数 |',
    '| --- | ---: |',
    ...Object.entries(report.counts.bySource ?? {}).map(
      ([source, count]) => `| ${cell(source)} | ${count} |`
    ),
    '',
    '## 共享协议组件',
    '',
    '| 组件 | 检查 | 测试数 | 关联候选条目 |',
    '| --- | --- | ---: | ---: |'
  ];
  for (const component of report.components)
    out.push(
      `| ${cell(component.label)} | ${component.result.status} | ${component.result.value?.counts?.tests ?? '—'} | ${component.linkedRows} |`
    );
  out.push('', '## 本轮补充证据', '', '| 研究分支 | 阶段 | 后续工作 |', '| --- | --- | --- |');
  for (const item of report.researchCases)
    out.push(
      `| ${cell(item.model)} | ${cell(item.stage ?? 'check-failed')} | ${cell(item.next ?? item.error)} |`
    );
  out.push(
    '',
    '## 全部研究项',
    '',
    '原始 URL、USB/内部身份、连接、协议线索和当前目录的分组/端点对应关系保存在 report.json 中。下面每行对应一个被保留的来源记录；同名记录和不同快照不被静默删除。',
    '',
    '| 来源键 | 品牌 | 原始型号 | 阶段 | 组件 | 下一步 |',
    '| --- | --- | --- | --- | --- | --- |'
  );
  for (const item of report.workItems)
    out.push(
      `| ${cell(item.sourceKey)} | ${cell(item.brand)} | ${cell(item.model)} | ${item.stage} | ${cell(item.components.map(component => component.id).join(', ') || '待确认')} | ${cell(item.next)} |`
    );
  return out.join('\n') + '\n';
}
