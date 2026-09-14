/** Server-only connection settings. Never pass this object to a client component. */
export function getServerRuntimeEnv() {
  return {
    BACKEND_ORIGIN: process.env.BACKEND_ORIGIN ?? 'http://127.0.0.1:3000',
    ORIGIN_SHARED_SECRET: process.env.ORIGIN_SHARED_SECRET,
  };
}
