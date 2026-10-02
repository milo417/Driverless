import { Workbench } from '@/components/workbench';
export default async function AppPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const params = await searchParams;
  return <Workbench initialDemo={params.demo === '1'} />;
}
