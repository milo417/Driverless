import { MouseHome } from '@/components/mouse-home';

export default async function AppPage({ searchParams }: { searchParams: Promise<{ demo?: string; view?: string }> }) {
  const { demo, view } = await searchParams;
  if (view === 'all') {
    const { Workbench } = await import('@/components/workbench');
    return <Workbench initialDemo={demo === '1'}/>;
  }
  return <MouseHome initialDemo={demo === '1'}/>;
}
