import { getServerRuntimeEnv } from '@/lib/server-runtime-env';
import { Workbench } from '@/components/workbench';
import type { CompatibilityData } from '@/components/compatibility-catalog';
import { usbQuery } from '@/lib/catalog-view';
export const dynamic = 'force-dynamic';
export default async function DevicesPage({ searchParams }: { searchParams: Promise<{ query?: string }> }) {
  const query = String((await searchParams).query || '').slice(0, 200);
  const params = new URLSearchParams({ limit: '40' });
  const usb = usbQuery(query);
  if (usb) {
    params.set('vendorId', `0x${usb[1]}`);
    params.set('productId', `0x${usb[2]}`);
  } else if (query) params.set('query', query);
  const env = getServerRuntimeEnv();
  let initialCatalog: CompatibilityData | null = null;
  if (typeof env.BACKEND_ORIGIN === 'string' && typeof env.ORIGIN_SHARED_SECRET === 'string') {
    try {
      const response = await fetch(new URL(`/api/v1/compatibility?${params}`, env.BACKEND_ORIGIN), {
        headers: { 'x-mouselab-origin-token': env.ORIGIN_SHARED_SECRET },
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
        redirect: 'manual'
      });
      if (response.ok) initialCatalog = (await response.json()) as CompatibilityData;
    } catch {
      /* The client displays a retry state when the origin is unavailable. */
    }
  }
  return <Workbench initialTab="catalog" initialCatalog={initialCatalog} initialQuery={query} />;
}
