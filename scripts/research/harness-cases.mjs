import path from 'node:path';
import { digest, readProjectFile } from './harness-components.mjs';

const priorRun = '.mouselab-local/pipelines/brand-round2-20260908';
export const CASES = [
  {
    id: 'mchose-a7-v2-pro',
    model: 'MCHOSE A7 V2 Pro',
    artifact: 'mchose-round2',
    codec: { files: ['lib/protocols/mchose-codec.ts'], tests: ['tests/hid-mchose.test.mjs'] },
    next: 'Verify the wired descriptor, GET06 model identity and GET67/E5 response association; then compare an actual captured body with the decoder.'
  },
  {
    id: 'glorious-model-o-eternal',
    model: 'Glorious Model O Eternal',
    artifact: 'glorious-core-round2',
    codec: {
      files: ['lib/protocols/glorious-codec.ts', 'lib/protocols/glorious-candidates.ts'],
      tests: ['tests/hid-glorious.test.mjs']
    },
    next: 'Native Windows report-ID removal is confirmed. Resolve WebHID framing and exact profile targeting, then validate physical association of the query and profile-data endpoints.'
  },
  {
    id: 'attackshark-x3-pro-ch585',
    model: 'Attack Shark X3 Pro / CH585 (3151:503A)',
    artifact: 'attackshark-round2',
    codec: {
      files: ['research/protocols/attackshark-codec.ts'],
      tests: ['research/tests/hid-attackshark.test.mjs']
    },
    next: 'Bind internal ID 3015 to the exact device and classify direct USB versus receiver routing before adding transport.'
  },
  {
    id: 'attackshark-x3-pro-pan1080',
    model: 'Attack Shark X3 Pro / Pan1080 (3151:402A)',
    artifact: 'attackshark-round2',
    codec: {
      files: ['research/protocols/attackshark-pan1080-codec.ts'],
      tests: ['research/tests/hid-attackshark-pan1080.test.mjs']
    },
    next: 'Bind internal ID 1660 to an exact descriptor and capture associated D3/D4 replies; response framing and correlation require independent evidence.'
  },
  {
    id: 'gwolves-shared-receiver',
    model: 'G-Wolves shared receiver 33E4:3854',
    artifact: 'gwolves-native-round2',
    codec: { files: [], tests: [] },
    next: 'Obtain current-generation receiver identity and routing evidence. The checked 2024 package belongs to a different protocol family.'
  },
  {
    id: 'steelseries-aerox-3',
    model: 'SteelSeries Aerox 3 (1038:1836)',
    artifact: 'steelseries-round2',
    codec: { files: [], tests: [] },
    next: 'Trace polling GET AB and locate a complete DPI GET in the pinned Aerox firmware before implementing response decoders.'
  }
];

export async function loadResearchCase(root, id) {
  const definition = CASES.find(item => item.id === id);
  if (!definition) throw new Error(`Unknown research case: ${id}`);
  const relative = `research/artifacts/${definition.artifact}.json`;
  const bytes = await readProjectFile(root, relative),
    evidence = JSON.parse(bytes);
  const lineage = [{ path: relative, sha256: digest(bytes) }];
  let sources,
    spans = [],
    blockers;
  if (definition.artifact === 'mchose-round2') {
    sources = [
      { path: evidence.source.localPath, sha256: evidence.source.sha256, bytes: evidence.source.bytes }
    ];
    const componentPath = 'research/artifacts/mchose-component.json';
    const componentBytes = await readProjectFile(root, componentPath),
      component = JSON.parse(componentBytes);
    lineage.push({ path: componentPath, sha256: digest(componentBytes) });
    spans = component.sourceEvidence;
    blockers = evidence.blockers.map(item => item.reason);
  } else if (definition.artifact === 'glorious-core-round2') {
    const source = evidence.artifacts.find(item => item.file === evidence.evidenceSource);
    const sourcePath = path.posix.join(evidence.localArtifactRoot, source.file);
    sources = [{ path: sourcePath, sha256: source.sha256, bytes: source.bytes }];
    spans = evidence.evidenceSpans.map(item => ({
      id: item.id,
      path: sourcePath,
      start: item.byteOffset,
      end: item.byteOffset + item.bytes,
      sha256: item.sha256
    }));
    const componentPath = 'research/artifacts/glorious-framing-component.json';
    const componentBytes = await readProjectFile(root, componentPath),
      component = JSON.parse(componentBytes);
    lineage.push({ path: componentPath, sha256: digest(componentBytes) });
    sources.push(component.source, ...component.relatedSources);
    spans.push(...component.evidenceSpans);
    blockers = component.remainingBlockers;
  } else if (definition.artifact === 'attackshark-round2') {
    const selected = evidence.evidenceSpans.filter(item => item.source.startsWith('attackshark/app/'));
    const names = [...new Set(selected.map(item => item.source))];
    sources = names.map(name => ({
      path: path.posix.join(priorRun, 'root', name),
      sha256: evidence.sources[name].sha256,
      bytes: evidence.sources[name].bytes
    }));
    spans = selected.map(item => ({
      id: item.id,
      path: path.posix.join(priorRun, 'root', item.source),
      start: item.byteStart,
      end: item.byteEndExclusive,
      sha256: item.sha256
    }));
    blockers = evidence.blockers.filter(item => !item.startsWith('Controlhub'));
    if (id === 'attackshark-x3-pro-ch585' || id === 'attackshark-x3-pro-pan1080') {
      const componentPath =
        id === 'attackshark-x3-pro-ch585'
          ? 'research/artifacts/attackshark-component.json'
          : 'research/artifacts/attackshark-pan1080-component.json';
      const componentBytes = await readProjectFile(root, componentPath),
        component = JSON.parse(componentBytes);
      lineage.push({ path: componentPath, sha256: digest(componentBytes) });
      if (component.officialSource.sources)
        sources.push(
          ...Object.entries(component.officialSource.sources).map(([name, fingerprint]) => ({
            path: path.posix.join(component.officialSource.artifactRoot, name),
            ...fingerprint
          }))
        );
      spans.push(
        ...component.evidenceSpans.map(item => ({
          id: item.id,
          path: path.posix.join(priorRun, 'root/attackshark/app/resources/app/dist/js', item.source),
          start: item.byteStart,
          end: item.byteEndExclusive,
          sha256: item.sha256
        }))
      );
      blockers = component.blockers;
    }
  } else if (definition.artifact === 'gwolves-native-round2') {
    const sourcePath = path.posix.join(priorRun, 'root/gwolves-native/Driver Software', evidence.source.file);
    sources = [{ path: sourcePath, sha256: evidence.source.sha256, bytes: evidence.source.bytes }];
    spans = evidence.methods.map(item => ({
      id: item.name,
      path: sourcePath,
      start: item.fileOffset,
      end: item.fileOffset + item.bodyBytes,
      sha256: item.sha256
    }));
    blockers = [
      evidence.findings.find(item => item.id === 'different-generation').interpretation,
      evidence.recommendation
    ];
  } else if (definition.artifact === 'steelseries-round2') {
    const componentPath = 'research/artifacts/steelseries-aerox-component.json';
    const componentBytes = await readProjectFile(root, componentPath),
      component = JSON.parse(componentBytes);
    lineage.push({ path: componentPath, sha256: digest(componentBytes) });
    sources = [component.source];
    spans = component.evidenceSpans;
    blockers = component.blockers;
  } else throw new Error(`No evidence adapter for ${definition.artifact}`);
  if (
    !Array.isArray(blockers) ||
    !blockers.length ||
    blockers.some(item => typeof item !== 'string' || !item)
  )
    throw new Error('Research case must retain its unresolved evidence');
  // Supplemental manifests can cite the same interval. Count each exact interval once,
  // while retaining conflicting fingerprints so validation still rejects a mismatch.
  sources = [
    ...new Map(
      sources.map(source => [JSON.stringify([source.path, source.bytes, source.sha256]), source])
    ).values()
  ];
  spans = [
    ...new Map(
      spans.map(span => [JSON.stringify([span.path, span.start, span.end, span.sha256]), span])
    ).values()
  ];
  return { ...definition, evidence: lineage, sources, spans, blockers };
}
