// Pure extraction for the ATK/VXE EEPROM16 identity table. No file or network
// I/O lives here so the matching rules can be tested against a fixture.
// The vendor bundle is parsed as data; it is never imported or executed.
import crypto from 'node:crypto';
import ts from 'typescript';

const sha = value => crypto.createHash('sha256').update(value).digest('hex');

/** Sensor formats whose DPI encoding this project has actually decoded. */
export const ADMITTED_SENSORS = Object.freeze([
  'PAW3395',
  'PAW3395Ultra',
  'PAW3950',
  'PAW3950DM',
  'PAW3950Ultra'
]);
export const ADMITTED_VENDOR_IDS = Object.freeze([0x373b, 0x3554]);
export const CONFIGURATION_USAGE_PAGE = 0xff04;
export const CONFIGURATION_USAGE = 2;

/**
 * Read the product version the bundle states about itself.
 * `getAppVersion` is a semantic, unminified method name, unlike the framework
 * constants that sit beside it: Vue is 3.5.27 in both the 3.2.24 and the 3.2.25
 * bundle, so a bare `const x="3.5.xx"` can never be the application version.
 */
export function readAppVersion(text) {
  return /getAppVersion\(\)\{return"([0-9][0-9.]*)"\}/.exec(text)?.[1];
}

/**
 * Collect the admitted mouse identities and receivers from one vendor bundle.
 *
 * The device groups are found by what they declare about themselves, never by a
 * minified identifier. Two independent builds of ATK Hub 3.2.25 (the web CDN
 * bundle and the one inside the desktop update payload) name the same COMPX
 * controller `h_t` and `b2t`, so a name pin does not even survive between two
 * builds of one version, let alone between versions. `meta.solutionProvider` is
 * identical across both.
 *
 * Only the COMPX solution provider is admitted. The same bundle also declares
 * BITMOUSE, HOLTEK, HECHI, EVISION and WAIZOWL mouse groups; those are other
 * silicon platforms whose report formats this project has not reviewed.
 */
export function extractAtkDevices(text, { fileName = 'atk.js' } = {}) {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const property = (node, name) =>
    node?.properties?.find(item => item.name?.getText(source) === name)?.initializer;
  const integer = node => (node && ts.isNumericLiteral(node) ? Number(node.text) : undefined);
  // Enum members are emitted as `<minifiedEnum>.MEMBER`; only the member is stable.
  const member = (node, name) => property(node, name)?.getText(source).split('.').at(-1);
  const sensors = new Set(ADMITTED_SENSORS);

  const identities = [],
    receivers = [],
    anchors = [],
    groups = [];
  const evidence = (id, start, end) => {
    anchors.push({
      id,
      brand: 'atk',
      byteStart: Buffer.byteLength(text.slice(0, start)),
      byteEnd: Buffer.byteLength(text.slice(0, end)),
      sha256: sha(text.slice(start, end))
    });
  };

  function visit(node) {
    const meta = ts.isObjectLiteralExpression(node) ? property(node, 'meta') : undefined;
    if (meta && member(meta, 'deviceType') === 'MOUSE' && member(meta, 'solutionProvider') === 'COMPX') {
      groups.push(node.getStart(source));
      const filters = property(node, 'filters');
      if (filters && ts.isArrayLiteralExpression(filters))
        for (const filter of filters.elements) {
          const custom = property(filter, 'custom');
          if (!custom) continue;
          const name = property(custom, 'name')?.text;
          const vendorId = integer(property(filter, 'vendorId'));
          const productId = integer(property(filter, 'productId'));
          const usagePage = integer(property(filter, 'usagePage'));
          const usage = integer(property(filter, 'usage'));
          if (
            !ADMITTED_VENDOR_IDS.includes(vendorId) ||
            !Number.isInteger(productId) ||
            usagePage !== CONFIGURATION_USAGE_PAGE ||
            usage !== CONFIGURATION_USAGE ||
            !name
          )
            continue;
          const receiver = property(filter, 'receiver')?.getText(source) === '!0';
          const sensor = member(custom, 'sensor');
          const identity = property(custom, 'mouseCidMid')?.text;
          // R1 has live-settings/persistent-write differences even when its EEPROM
          // framing matches. Its admission requires a separate implementation.
          if (
            !receiver &&
            (!sensors.has(sensor) || !/^\d+,\d+$/.test(identity ?? '') || /^VXE R1\b/i.test(name))
          )
            continue;
          const id = `atk-filter-${vendorId.toString(16)}-${productId.toString(16)}-${identity ?? 'receiver'}`;
          evidence(id, filter.getStart(source), filter.end);
          if (receiver)
            receivers.push({
              vendorId,
              productId,
              model: `ATK / VXE ${name.trim()}`,
              connection: 'receiver',
              evidenceId: id
            });
          else
            identities.push({
              vendorId,
              productId,
              model: name,
              sensor,
              cid: Number(identity.split(',')[0]),
              mid: Number(identity.split(',')[1]),
              evidenceId: id
            });
        }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  // The defect this replaced was silent: a rebuilt bundle matched nothing and the
  // generator reported an empty table, which would have erased every candidate.
  if (!groups.length) throw new Error('No COMPX mouse group found; the vendor bundle shape changed.');
  if (!identities.length)
    throw new Error(
      'COMPX mouse groups found but no admitted identity; check the sensor and identity rules.'
    );
  return { identities, receivers, anchors, groupCount: groups.length };
}
