import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Documentation } from '@/components/site/documentation';

const pages = {
  settings: '设置说明 · Mouse settings',
  compatibility: '兼容性与硬件 · Compatibility',
  privacy: '隐私说明 · Privacy',
  contributing: '参与适配 · Contributing',
  about: '关于与来源 · About and sources',
} as const;

type PageProps = { params: Promise<{ slug: string }> };
export function generateStaticParams() { return Object.keys(pages).map(slug => ({ slug })); }
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  if (!Object.prototype.hasOwnProperty.call(pages, slug)) return {};
  return { title: `${pages[slug as keyof typeof pages]} · Driverless`, alternates: { canonical: `/docs/${slug}` } };
}
export default async function DocPage({ params }: PageProps) {
  const { slug } = await params;
  if (!Object.prototype.hasOwnProperty.call(pages, slug)) notFound();
  return <Documentation slug={slug}/>;
}
