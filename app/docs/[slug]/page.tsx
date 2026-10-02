import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Documentation } from '@/components/site/documentation';
import { DOC_CHAPTERS, docChapter } from '@/lib/docs-chapters';

type PageProps = { params: Promise<{ slug: string }> };
export function generateStaticParams() {
  return DOC_CHAPTERS.filter(chapter => chapter.slug).map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const chapter = docChapter(slug);
  if (!chapter) return {};
  const title = chapter.headTitle ?? `${chapter.title.zh} / ${chapter.title.en}`;
  return { title: `${title} / Driverless`, alternates: { canonical: `/docs/${slug}` } };
}
export default async function DocPage({ params }: PageProps) {
  const { slug } = await params;
  if (!docChapter(slug)) notFound();
  return <Documentation slug={slug} />;
}
