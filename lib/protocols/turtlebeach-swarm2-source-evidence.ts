// Offline metadata and saved listing readers. No vendor execution.
type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Expected a Swarm II metadata object');
  }
  return value as RecordValue;
}

function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new TypeError('Expected a metadata array');
  return value;
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value) throw new TypeError('Expected a nonempty metadata string');
  return value;
}

function swarmSoftware(raw: RecordValue) {
  const software = array(raw.Software).map(record);
  const matches = software.filter((item) => item.Id === 319);
  if (matches.length !== 1 || matches[0].Name !== 'Swarm II' || matches[0].Url !== 'Swarm-II') {
    throw new TypeError('Ambiguous or missing Swarm II software identity');
  }
  return { swarm: matches[0], otherSoftware: software.filter((item) => item.Id !== 319) };
}

function appVersions(raw: RecordValue, swarm: RecordValue) {
  return array(swarm.Versions).map((value) => {
    const group = record(value);
    const osIds = array(group.Os);
    const versions = array(group.Version).map(record);
    if (!versions.length) throw new TypeError('Missing application version');
    const first = versions[0];
    return { version: text(first.version), release: text(first.release),
      file: text(first.file), softwareDownloadId: first.id ?? null,
      os: array(raw.Os).map(record).filter((os) => osIds.includes(os.Id)), raw: group };
  });
}

export function readSwarm2AppMetadata(body: string) {
  const raw = record(JSON.parse(body));
  const product = record(raw.Product);
  if (product.Id !== 319 || product.Type !== 2) throw new TypeError('Expected the Swarm II application page');
  const { swarm } = swarmSoftware(raw);
  return { appVersions: appVersions(raw, swarm), raw, registered: false as const };
}

export function readSwarm2ModelMetadata(body: string, identity: {
  supportId: number; model: string; sourceUrl: string;
}) {
  if (!Number.isSafeInteger(identity.supportId) || identity.supportId <= 0 ||
      identity.sourceUrl !== `https://acpv.prod.turtlebeach.com/support/v2/details/us/${identity.supportId}`) {
    throw new TypeError('Support-page identity mismatch');
  }
  text(identity.model);
  const raw = record(JSON.parse(body));
  if (record(raw.Product).Type !== 1) throw new TypeError('Expected a model page');
  const { swarm, otherSoftware } = swarmSoftware(raw);
  const components = array(swarm.Driver).map((branch, index) => {
    const history = array(branch).map(record);
    if (!history.length) throw new TypeError('Empty component history');
    const first = history[0];
    return {
      branch: index, label: text(first.name), version: text(first.version), release: text(first.release),
      versionMeaning: 'vendor-Driver-component-metadata' as const,
      binaryFilename: null, binaryDownloadUrl: null, physicalHidIdentity: null,
      history, status: 'component-bytes-missing' as const,
    };
  });
  return {
    identity: { supportId: identity.supportId, model: identity.model, sourceUrl: identity.sourceUrl },
    components, appVersions: appVersions(raw, swarm),
    otherSoftware, qig: raw.Qig ?? null, standalone: raw.Standalone ?? null,
    additionalFiles: raw.additionalFiles ?? null, raw,
    evidenceKind: 'retained-public-metadata' as const,
    hostConfiguration: 'unproven' as const,
    registered: false as const,
    hardwareValidated: false as const,
  };
}

export function inspectSwarm2InstallerListing(body: string) {
  const lines = body.split(/\r?\n/);
  const marker = lines.findIndex((line) => line === '----------');
  if (marker < 0 || !lines.slice(0, marker).includes('Type = Nsis')) {
    throw new TypeError('Expected the retained NSIS member listing');
  }
  const members = lines.slice(marker + 1).filter((line) => line.startsWith('Path = '))
    .map((line) => line.slice(7));
  if (!members.length) throw new TypeError('Empty installer listing');
  const deviceDirectories = [...new Set(members.flatMap((path) => {
    const match = /^Data\/Devices\/([^/]+)\//.exec(path);
    return match ? [match[1]] : [];
  }))].sort();
  return {
    members, deviceDirectories,
    unverifiedDeviceDirectories: deviceDirectories.filter((name) => !['SWARM_II', 'QT_LIBRARY'].includes(name)),
    virtualHidMembers: members.filter((name) => name.startsWith('Data/VirtualHID/')),
    scope: 'retained-listing-only' as const,
    registered: false as const,
    hardwareValidated: false as const,
  };
}

export function readSwarm2VersionIni(body: string) {
  const sections = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section) {
      if (sections.has(section[1])) throw new TypeError('Duplicate INI section');
      current = new Map();
      sections.set(section[1], current);
      continue;
    }
    const separator = line.indexOf('=');
    if (!current || separator < 1) throw new TypeError('Invalid INI entry');
    const key = line.slice(0, separator).trim();
    if (current.has(key)) throw new TypeError('Duplicate INI key');
    current.set(key, line.slice(separator + 1));
  }
  return {
    version: sections.get('General')?.get('version') ?? null,
    sections: [...sections].map(([name, values]) => ({ name, values: Object.fromEntries(values) })),
    compatibilityMeaning: 'opaque-internal-identifiers' as const,
    registered: false as const,
  };
}
