const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The base for absolute metadata URLs such as icons and canonical links. Only
 * a production server whose PUBLIC_ORIGIN is a public HTTPS origin gets one.
 * Everywhere else metadata stays relative and resolves to whatever origin
 * serves the page, so a page loaded locally never requests the live site.
 */
export function metadataBaseFor(env: Readonly<Record<string, string | undefined>>): URL | undefined {
  if (env.NODE_ENV !== 'production' || !env.PUBLIC_ORIGIN) return undefined;
  try {
    const url = new URL(env.PUBLIC_ORIGIN);
    if (url.protocol !== 'https:' || url.origin !== env.PUBLIC_ORIGIN || LOOPBACK_HOSTS.has(url.hostname)) return undefined;
    return url;
  } catch {
    return undefined;
  }
}
