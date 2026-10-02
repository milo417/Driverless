type Env = Record<string, string | undefined>;

/**
 * The origin that metadata URLs (icons, canonical links) resolve against.
 * In production it is the public origin the deploy sets in PUBLIC_ORIGIN.
 * Anywhere else it is undefined, so those URLs stay relative and resolve to
 * whichever origin serves the page: a local build never loads anything from
 * the production site.
 */
export function metadataBaseFor(env: Env): URL | undefined {
  if (env.NODE_ENV !== 'production' || !env.PUBLIC_ORIGIN) return undefined;
  let url: URL;
  try {
    url = new URL(env.PUBLIC_ORIGIN);
  } catch {
    return undefined;
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  return url.protocol === 'https:' && url.origin === env.PUBLIC_ORIGIN && !loopback ? url : undefined;
}

/** The server's environment, or none where there is no `process` (a browser bundle). */
export function serverEnv(): Env {
  return typeof process === 'undefined' ? {} : process.env;
}
