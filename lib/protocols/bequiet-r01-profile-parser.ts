import { BeQuietR01ProtocolError } from './bequiet-r01-packet.ts';

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export interface JsonObject { [key: string]: JsonValue }

export interface WebMouseProfileView {
  profileIndex: number;
  profileId: string;
  profileName: string;
  profileVersion: number;
  deviceKey: string;
  model: 'Dark Perk Ergo' | 'Dark Perk Sym';
  serial: string;
  config: JsonObject;
}

export interface WebProfileDocument {
  originalJson: string;
  document: JsonObject;
  mice: WebMouseProfileView[];
  issues: string[];
}

function object(value: JsonValue | undefined, label: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BeQuietR01ProtocolError('profile-shape', `${label} must be an object`);
  }
  return value;
}

// Local resource limits, not device capability claims.
export const WEB_PROFILE_LIMITS = { bytes: 4 * 1024 * 1024, depth: 64, nodes: 200000, profiles: 256 } as const;

export function parseWebProfileJson(text: string): WebProfileDocument {
  if (typeof text !== 'string' || text.length > WEB_PROFILE_LIMITS.bytes ||
      new TextEncoder().encode(text).length > WEB_PROFILE_LIMITS.bytes) {
    throw new BeQuietR01ProtocolError('profile-size', 'Profile exceeds the local text size limit');
  }
  let parsed: JsonValue;
  try { parsed = JSON.parse(text) as JsonValue; }
  catch { throw new BeQuietR01ProtocolError('profile-json', 'Invalid JSON profile'); }
  const pending: { value: JsonValue; depth: number }[] = [{ value: parsed, depth: 0 }];
  let nodes = 0;
  while (pending.length) {
    const { value, depth } = pending.pop()!;
    if (++nodes > WEB_PROFILE_LIMITS.nodes || depth > WEB_PROFILE_LIMITS.depth) {
      throw new BeQuietR01ProtocolError('profile-size', 'Profile exceeds local structure limits');
    }
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new BeQuietR01ProtocolError('profile-number', 'Non-finite JSON number');
    }
    if (value && typeof value === 'object') {
      const children = Object.values(value);
      if (nodes + pending.length + children.length > WEB_PROFILE_LIMITS.nodes) {
        throw new BeQuietR01ProtocolError('profile-size', 'Profile exceeds the local node limit');
      }
      for (const child of children) pending.push({ value: child, depth: depth + 1 });
    }
  }
  const document = object(parsed, 'profile envelope');
  if (document.platform !== 'web' || document.version !== 1) {
    throw new BeQuietR01ProtocolError('profile-version', 'Only IO Center web export envelope version 1 is recognized');
  }
  if (!Array.isArray(document.profiles) || document.profiles.length > WEB_PROFILE_LIMITS.profiles) {
    throw new BeQuietR01ProtocolError('profile-shape', 'Invalid profiles array');
  }
  const mice: WebMouseProfileView[] = [];
  const issues: string[] = [];
  const seen = new Set<string>();
  document.profiles.forEach((value, index) => {
    const profile = object(value, `profiles[${index}]`);
    if (typeof profile.id !== 'string' || typeof profile.name !== 'string' ||
        typeof profile.version !== 'number' || !Number.isInteger(profile.version)) {
      throw new BeQuietR01ProtocolError('profile-shape', `Invalid profile metadata at index ${index}`);
    }
    const devices = object(profile.deviceSettings, `profiles[${index}].deviceSettings`);
    object(profile.profileSettings, `profiles[${index}].profileSettings`);
    if (seen.has(profile.id)) issues.push(`duplicate-profile-id:${index}`);
    seen.add(profile.id);
    if (profile.version !== 3) {
      issues.push(`unrecognized-profile-version:${index}:${profile.version}`);
      return;
    }
    for (const [key, config] of Object.entries(devices)) {
      const match = /^vid=0x373f&pid=0x(0003|0005)&serial=([^&]*)$/i.exec(key);
      if (!match) { issues.push(`unselected-device-key:${index}:${key}`); continue; }
      const mouseConfig = object(config, `mouse config at index ${index}`);
      if (!match[2]) issues.push(`empty-serial:${index}:${key}`);
      mice.push({ profileIndex: index, profileId: profile.id, profileName: profile.name, profileVersion: profile.version,
        deviceKey: key, model: match[1] === '0003' ? 'Dark Perk Ergo' : 'Dark Perk Sym', serial: match[2], config: mouseConfig });
    }
  });
  return { originalJson: text, document, mice, issues };
}
