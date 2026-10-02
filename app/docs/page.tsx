import type { Metadata } from 'next';
import { Documentation } from '@/components/site/documentation';

export const metadata: Metadata = {
  title: '使用文档 / Driverless',
  description:
    '了解 Driverless 的设备连接、鼠标设置、兼容性和隐私。 Learn about connections, mouse settings, compatibility and privacy.',
  alternates: { canonical: '/docs' }
};

export default function DocsPage() {
  return <Documentation />;
}
