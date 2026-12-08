import { MouseHome } from '@/components/mouse-home';

export default async function Home({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  return <MouseHome initialDemo={(await searchParams).demo === '1'}/>;
}
