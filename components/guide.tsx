'use client';
import { useI18n } from '@/lib/i18n';
import {
  Usb,
  ShieldCheck,
  ScanSearch,
  SlidersHorizontal,
  Database,
  ExternalLink,
  Monitor
} from 'lucide-react';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import './catalog-guide.css';

// The same steps the Mouse page walks through, and how saving really works there.
// The save rule must match the controls: a switch or option button with no
// Save or Apply button of its own writes on click; anything with its own Save
// or Apply button (typed values, DPI stage values, Enabled DPI stages, button
// actions, grouped settings) writes only on that button. See SettingGroupControl
// in components/mouse-controls/hardware-settings.tsx, where only a group made of
// one switch writes on click.
const steps = [
  {
    icon: Usb,
    title: '连接鼠标',
    copy: '在「鼠标」页点击「连接鼠标」，在浏览器弹窗中选择鼠标或无线接收器。列表经过筛选；设备出现在列表中不代表一定能连接或修改设置。连接并读取后才能确认可用设置，部分设备仅支持读取。找不到时可以点击「显示全部 HID 设备」。'
  },
  {
    icon: ScanSearch,
    title: '识别设备',
    copy: 'Driverless 先识别设备并读取当前设置，这一步不会写入。暂时无法设置的设备会显示一张结果卡，说明设备目录中的已知信息。'
  },
  {
    icon: SlidersHorizontal,
    title: '调整设置',
    copy: '什么时候写入鼠标，看控件本身：没有自带「保存」或「应用」按钮的开关和选项按钮（如回报率、LOD、Motion Sync、当前 DPI 档位）点击后立即写入；带「保存」或「应用」按钮的设置（如输入的数值、DPI 档位数值、启用的 DPI 档数、按键动作、成组的多项设置）只在点这个按钮时写入，只改选项或输入框不会发送任何内容。每次写入后都会从鼠标读回确认。'
  },
  {
    icon: Database,
    title: '贡献设备资料',
    copy: '暂不支持的设备可以在结果卡中点击「贡献设备资料」，预览上报内容并确认后提交。相同设备结构会合并，适配进度可在设备库中查看。'
  }
];

export function Guide() {
  const { t } = useI18n();
  return (
    <div className="guide-layout">
      <section className="panel guide-main" aria-labelledby="guide-title">
        <h2 id="guide-title">{t('使用说明')}</h2>
        <p className="guide-lead">{t('连接、识别、调整。暂不支持的设备可以贡献资料，不需要注册账号。')}</p>
        <ol className="guide-process">
          {steps.map(({ icon: Icon, title, copy }, index) => (
            <li key={title}>
              <span className="process-icon">
                <Icon size={20} aria-hidden="true" />
              </span>
              <div>
                <h3>
                  <span>{index + 1}.</span>
                  {t(title)}
                </h3>
                <p>{t(copy)}</p>
              </div>
            </li>
          ))}
        </ol>
        <h3 className="faq-title">{t('常见问题')}</h3>
        <Accordion type="single" collapsible>
          <AccordionItem value="browser">
            <AccordionTrigger>{t('哪些浏览器可以连接？')}</AccordionTrigger>
            <AccordionContent>
              {t(
                '连接需要支持 WebHID 的桌面 Chrome 或 Edge，以及 HTTPS 访问。手机、Safari 和 Firefox 可以查看设备库与演示，但通常不能连接设备。若从应用内打开，请切换到独立浏览器标签页。'
              )}
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="empty">
            <AccordionTrigger>{t('为什么授权列表里找不到鼠标？')}</AccordionTrigger>
            <AccordionContent>
              {t(
                '「连接鼠标」的列表经过筛选，列出的设备也可能仅支持读取或无法连接。「显示全部 HID 设备」可以查看其他设备，但不会增加设备支持。浏览器也不能访问普通鼠标与键盘的受保护输入集合，设备需要额外提供可访问的 HID 接口。可以尝试 USB 数据线或无线接收器；如果仍未出现，这款设备可能无法通过 WebHID 连接。接收器可能对应多个设备，名称不一定是鼠标型号。'
              )}
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="writes">
            <AccordionTrigger>{t('修改什么时候写入鼠标？')}</AccordionTrigger>
            <AccordionContent>
              {t(
                '只有你操作设置时才会写入，规则看控件本身：没有自带「保存」或「应用」按钮的开关和选项按钮，点击即写入；带「保存」或「应用」按钮的，只有点这个按钮才写入，只改选项或输入框不会发送任何内容。写入后页面显示的是从鼠标读回的值，结果不一致时会提示。如果写入时鼠标断开，修改可能已经生效，请重新连接并读取设置确认。'
              )}
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="support">
            <AccordionTrigger>{t('提交后就能调整 DPI 和回报率吗？')}</AccordionTrigger>
            <AccordionContent>
              {t(
                '不能。上报会进入研究队列，本身不会开启设置。只有 Driverless 有对应驱动的设备才能调整；新型号需要协议适配与验证，进度可在设备库中查看。'
              )}
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="privacy">
            <AccordionTrigger>{t('会上传哪些信息？')}</AccordionTrigger>
            <AccordionContent>
              {t(
                '只有确认提交后，才会上传 USB 厂商与产品编号、设备名、HID 集合与报告长度结构，以及你填写的型号、连接方式、固件和备注。不会读取序列号、系统账户、按键内容或指针轨迹。公开列表默认显示 USB 编号，原始上报仅管理员可见。请勿在备注中填写个人信息。为限制滥用，数据库会暂存轮换的 IP 摘要；托管服务或反向代理可能另有访问日志。'
              )}
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="revoke">
            <AccordionTrigger>{t('如何撤销设备授权？')}</AccordionTrigger>
            <AccordionContent>
              {t(
                '打开浏览器地址栏旁的站点设置，移除 HID 设备权限。清除本页设备只会清除页面状态，不会撤销浏览器授权。每次上报都需要你再次确认，连接设备不会自动上传资料。'
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
        <a
          className="source-link"
          href="https://developer.chrome.com/docs/capabilities/hid"
          target="_blank"
          rel="noreferrer"
        >
          {t('查看 WebHID 官方说明')}
          <ExternalLink size={14} aria-hidden="true" />
          <span className="sr-only">{t('（在新标签页打开）')}</span>
        </a>
      </section>
      <aside className="guide-sidebar" aria-label={t('连接须知')}>
        <section className="panel guide-note">
          <Monitor size={21} aria-hidden="true" />
          <h3>{t('连接前准备')}</h3>
          <ul>
            <li>{t('桌面 Chrome 或 Edge')}</li>
            <li>{t('USB 数据线或无线接收器')}</li>
            <li>{t('在独立浏览器标签页打开')}</li>
          </ul>
        </section>
        <section className="panel guide-note">
          <ShieldCheck size={21} aria-hidden="true" />
          <h3>{t('写入和提交由你决定')}</h3>
          <p>{t('连接只读取设备资料和当前设置，只有你修改设置时才会写入。提交资料前可以查看完整内容。')}</p>
          <div className="guide-note-foot">
            <span aria-hidden="true" />
            {t('开关和选项点击即写入，自带「保存」或「应用」按钮的除外')}
          </div>
        </section>
      </aside>
    </div>
  );
}
