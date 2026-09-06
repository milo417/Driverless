import { env } from 'cloudflare:workers';
import { Workbench } from '@/components/workbench';
import type { CompatibilityData } from '@/components/compatibility-catalog';
export const dynamic = 'force-dynamic';
export default async function DevicesPage() {
  let initialCatalog: CompatibilityData | null = null;
  if (typeof env.BACKEND_ORIGIN === 'string' && typeof env.ORIGIN_SHARED_SECRET === 'string') {
    try {
      const backend = env.BACKEND as Fetcher | undefined;
      const response = await (backend ? backend.fetch.bind(backend) : fetch)(new URL('/api/v1/compatibility?limit=40', env.BACKEND_ORIGIN), {
        headers: {'x-mouselab-origin-token': env.ORIGIN_SHARED_SECRET},
        signal: AbortSignal.timeout(5000), cache: 'no-store', redirect: 'manual',
      });
      if (response.ok) initialCatalog = await response.json() as CompatibilityData;
    } catch { /* The client displays a retry state when the origin is unavailable. */ }
  }
  return <Workbench initialTab="catalog" initialCatalog={initialCatalog}/>;
}
