type Text = { zh: string; en: string };
type DocChapter = {
  slug: string;
  title: Text;
  intro: Text;
  /** The page <title> before " / Driverless", when it is not "<zh title> / <en title>". */
  headTitle?: string;
};

/** The documentation chapters in reading order. The empty slug is the /docs start page. */
export const DOC_CHAPTERS = [
  {
    slug: '',
    title: { zh: '开始使用', en: 'Getting started' },
    intro: {
      zh: '查询设备支持、连接鼠标，或使用 VIA / Vial 键盘工作台。',
      en: 'Check device support, connect a mouse or use the VIA / Vial keyboard workspace.'
    }
  },
  {
    slug: 'how-it-works',
    title: { zh: '工作原理', en: 'How it works' },
    intro: {
      zh: '网页怎样读取参数、确认修改，并与设备通信。',
      en: 'How the page reads settings, confirms changes and communicates with a device.'
    }
  },
  {
    slug: 'data-and-hosting',
    title: { zh: '数据与托管', en: 'Data and hosting' },
    intro: {
      zh: '网站托管在哪里，哪些数据会发送，以及一份上报如何帮助其他用户。',
      en: 'Where the site is hosted, what gets sent, and how a report helps other users.'
    }
  },
  {
    slug: 'settings',
    title: { zh: '设置说明', en: 'Mouse settings' },
    intro: {
      zh: '了解真实设备的控件、草稿与应用方式，也可用演示体验更多选项。可用功能和范围以连接后的面板为准。',
      en: 'Learn how hardware controls, drafts and applying changes work, or explore more options in the demo. Available features and ranges follow the connected device’s panel.'
    }
  },
  {
    slug: 'keyboard',
    title: { zh: 'VIA / Vial 键盘', en: 'VIA / Vial keyboards' },
    intro: {
      zh: '连接 Vial，或导入 VIA 定义；读取键位层并确认单键修改。',
      en: 'Connect Vial or import a VIA definition, then read layers and confirm a single-key edit.'
    }
  },
  {
    slug: 'compatibility',
    title: { zh: '兼容性与硬件', en: 'Compatibility and hardware' },
    headTitle: '兼容性与硬件 / Compatibility',
    intro: {
      zh: '功能相似的鼠标，也可能需要不同的控制方式。',
      en: 'Mice with similar features can still require different controls.'
    }
  },
  {
    slug: 'privacy',
    title: { zh: '隐私说明', en: 'Privacy' },
    intro: {
      zh: '连接、演示和提交资料分别会发生什么。',
      en: 'What happens when you connect, try the demo or submit a report.'
    }
  },
  {
    slug: 'contributing',
    title: { zh: '参与适配', en: 'Contributing' },
    intro: {
      zh: '提供准确的型号、连接信息和验证结果，帮助下一位使用者。',
      en: 'Help the next user with accurate device details and test results.'
    }
  },
  {
    slug: 'about',
    title: { zh: '关于与来源', en: 'About and sources' },
    intro: {
      zh: 'Driverless 的范围、参考资料与图片来源。',
      en: 'The project’s scope, references and product image credits.'
    }
  }
] as const satisfies readonly DocChapter[];

export type DocSlug = (typeof DOC_CHAPTERS)[number]['slug'];

/** The chapter served at /docs/<slug>, or undefined when there is none. */
export function docChapter(slug: string): DocChapter | undefined {
  return DOC_CHAPTERS.find(chapter => chapter.slug === slug);
}
