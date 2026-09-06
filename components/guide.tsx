"use client";
import { useI18n } from "@/lib/i18n";
import { Usb, ShieldCheck, ClipboardCheck, Database, ExternalLink, Monitor } from 'lucide-react';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import './catalog-guide.css';

const steps = [
  {icon:Usb,title:'连接鼠标',copy:'在「我的设备」中选择连接，并在浏览器弹窗中授权鼠标或无线接收器。'},
  {icon:ClipboardCheck,title:'确认设备资料',copy:'核对鼠标型号和连接方式。固件版本不知道可以留空。'},
  {icon:Database,title:'提交到设备库',copy:'预览上报内容并确认提交。相同设备结构会合并，适配进度可在设备库中查看。'},
];

export function Guide() {
  const { t } = useI18n();
  return (
    <div className="guide-layout">
      <section className="panel guide-main" aria-labelledby="guide-title">
        <h2 id="guide-title">{t("使用说明")}</h2>
        <p className="guide-lead">{t("连接、确认、提交。首次上报不需要注册账号。")}</p>
        <ol className="guide-process">
          {steps.map(({icon:Icon,title,copy},index)=><li key={title}><span className="process-icon"><Icon size={20} aria-hidden="true"/></span><div><h3><span>{index+1}.</span>{t(title)}</h3><p>{t(copy)}</p></div></li>)}
        </ol>
        <h3 className="faq-title">{t("常见问题")}</h3>
        <Accordion type="single" collapsible>
          <AccordionItem value="browser"><AccordionTrigger>{t("哪些浏览器可以连接？")}</AccordionTrigger><AccordionContent>{t("连接需要支持 WebHID 的桌面 Chrome 或 Edge，以及 HTTPS 访问。手机、Safari 和 Firefox 可以查看设备库与演示，但通常不能连接设备。若从应用内打开，请切换到独立浏览器标签页。")}</AccordionContent></AccordionItem>
          <AccordionItem value="empty"><AccordionTrigger>{t("为什么授权列表里找不到鼠标？")}</AccordionTrigger><AccordionContent>{t("浏览器不能直接访问普通鼠标与键盘的受保护输入集合。设备需要额外提供可访问的 HID 接口。可以尝试 USB 数据线或无线接收器；如果仍未出现，这款设备可能无法通过 WebHID 连接。接收器可能对应多个设备，名称不一定是鼠标型号。")}</AccordionContent></AccordionItem>
          <AccordionItem value="support"><AccordionTrigger>{t("提交后就能调整 DPI 和回报率吗？")}</AccordionTrigger><AccordionContent>{t("目前还不能。上报有助于识别设备、归并资料和分析协议。DPI、回报率与按键映射仍需要开发对应驱动并通过实机测试。当前版本没有硬件写入功能，设备库中的「验证完成」也不会自动开启控制。")}</AccordionContent></AccordionItem>
          <AccordionItem value="privacy"><AccordionTrigger>{t("会上传哪些信息？")}</AccordionTrigger><AccordionContent>{t("只有确认提交后，才会上传 USB 厂商与产品编号、设备名、HID 集合与报告长度结构，以及你填写的型号、连接方式、固件和备注。不会读取序列号、系统账户、按键内容或指针轨迹。公开列表默认显示 USB 编号，原始上报仅管理员可见。请勿在备注中填写个人信息。为限制滥用，数据库会暂存轮换的 IP 摘要；托管服务或反向代理可能另有访问日志。")}</AccordionContent></AccordionItem>
          <AccordionItem value="revoke"><AccordionTrigger>{t("如何撤销设备授权？")}</AccordionTrigger><AccordionContent>{t("打开浏览器地址栏旁的站点设置，移除 HID 设备权限。清除本页设备只会清除页面状态，不会撤销浏览器授权。每次上报都需要你再次确认，连接设备不会自动上传资料。")}</AccordionContent></AccordionItem>
        </Accordion>
        <a className="source-link" href="https://developer.chrome.com/docs/capabilities/hid" target="_blank" rel="noreferrer">{t("查看 WebHID 官方说明")}<ExternalLink size={14} aria-hidden="true"/><span className="sr-only">{t("（在新标签页打开）")}</span></a>
      </section>
      <aside className="guide-sidebar" aria-label={t("连接须知")}>
        <section className="panel guide-note"><Monitor size={21} aria-hidden="true"/><h3>{t("连接前准备")}</h3><ul><li>{t("桌面 Chrome 或 Edge")}</li><li>{t("USB 数据线或无线接收器")}</li><li>{t("在独立浏览器标签页打开")}</li></ul></section>
        <section className="panel guide-note"><ShieldCheck size={21} aria-hidden="true"/><h3>{t("你掌握提交权限")}</h3><p>{t("连接后只读取设备结构。提交前可查看完整内容，不会修改鼠标设置。")}</p><div className="guide-note-foot"><span aria-hidden="true"/>{t("当前版本仅支持读取")}</div></section>
      </aside>
    </div>
  );
}
