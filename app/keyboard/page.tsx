import { KeyboardWorkbench } from '@/components/keyboard-workbench';

export default async function KeyboardPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const params = await searchParams;
  return <KeyboardWorkbench initialDemo={params.demo === '1'} />;
}
