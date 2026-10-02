export const API_MAX_BODY = 64 * 1024;
export const CAPTURE_MAX_BODY = 768 * 1024;

/** @type {Partial<Record<string, number>>} */
const routeLimits = {
  '/api/v1/protocol-captures': CAPTURE_MAX_BODY
};

/** @param {string} pathname */
export function apiBodyLimit(pathname) {
  return routeLimits[pathname.replace(/\/$/, '')] ?? API_MAX_BODY;
}
