export const docSlugs = /** @type {const} */ (['how-it-works', 'data-and-hosting', 'settings', 'keyboard', 'compatibility', 'privacy', 'contributing', 'about']);

/** @typedef {{kind:'home'} | {kind:'keyboard'} | {kind:'docs',slug?:string} | {kind:'workbench',tab:'device'|'catalog'|'admin'} | {kind:'not-found'}} SiteRoute */

/** Resolve a URL pathname once, using the same rules in the VPS server and client.
 * @param {string} pathname
 * @returns {SiteRoute}
 */
export function resolveSitePath(pathname) {
  // Encoded separators must not turn one segment into a different route.
  if (/%2f|%5c/i.test(pathname)) return {kind:'not-found'};
  let path;
  try { path = decodeURIComponent(pathname).replace(/\/$/, '') || '/'; }
  catch { return {kind:'not-found'}; }
  if (path === '/' || path === '/index.html') return {kind:'home'};
  if (path === '/keyboard') return {kind:'keyboard'};
  if (path === '/docs') return {kind:'docs'};
  const slug = path.startsWith('/docs/') ? path.slice(6) : '';
  if (docSlugs.some(known => known === slug)) return {kind:'docs',slug};
  if (path === '/app') return {kind:'workbench',tab:'device'};
  if (path === '/devices') return {kind:'workbench',tab:'catalog'};
  if (path === '/admin') return {kind:'workbench',tab:'admin'};
  return {kind:'not-found'};
}
