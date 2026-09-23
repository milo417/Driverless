"use client";
import { useI18n } from "@/lib/i18n";
import { Usb, ShieldCheck, SlidersHorizontal, Database, ExternalLink, Monitor } from 'lucide-react';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import './catalog-guide.css';

// The save rules here must match the controls: a switch or a choice button
// that stands on its own writes on click; anything with a Save or Apply
// button (typed values, button actions, grouped settings) writes on that button.
const steps = [
  {icon:Usb,title:'连接鼠标',copy:'在「鼠标」页点击「连接鼠标」，在浏览器弹窗中选择鼠标或无线接收器。列表只显示 Driverless 能设置的设备；找不到时，点「显示所有 HID 设备」。'},
  {icon:SlidersHorizontal,title:'调整设置',copy:'连接后会自动读取当前设置。单独的开关和选项按钮（如回报率、当前 DPI 档位）点击后立即写入鼠标；带「保存」或「应用」按钮的内容（如输入的 DPI 数值、按键动作、放在一组里的多项设置）要点这个按钮才会写入。每次写入后都会从鼠标读回确认。'},
  {icon:Database,title:'贡献设备资料',copy:'设备暂未支持时，可以预览并提交它的资料。提交需要你单独确认；相同设备结构会合并，适配进度可在设备库中查看。'},
];

export function Guide() {
  const { t } = useI18n();
  return (
    <div className="guide-layout">
      <section className="panel guide-main" aria-labelledby="guide-title">
        <h2 id="guide-title">{t("使用说明")}</h2>
        <p className="guide-lead">{t("连接鼠标，直接在页面上调整设置。不需要安装驱动，也不需要注册账号。")}</p>
        <ol className="guide-process">
          {steps.map(({icon:Icon,title,copy},index)=><li key={title}><span className="process-icon"><Icon size={20} aria-hidden="true"/></span><div><h3><span>{index+1}.</span>{t(title)}</h3><p>{t(copy)}</p></div></li>)}
        </ol>
        <h3 className="faq-title">{t("常见问题")}</h3>
        <Accordion type="single" collapsible>
          <AccordionItem value="browser"><AccordionTrigger>{t("哪些浏览器可以连接？")}</AccordionTrigger><AccordionContent>{t("连接需要支持 WebHID 的桌面 Chrome 或 Edge，以及 HTTPS 访问。手机、Safari 和 Firefox 可以查看设备库与演示，但通常不能连接设备。若从应用内打开，请切换到独立浏览器标签页。")}</AccordionContent></AccordionItem>
          <AccordionItem value="empty"><AccordionTrigger>{t("为什么授权列表里找不到鼠标？")}</AccordionTrigger><AccordionContent>{t("「连接鼠标」的列表只显示 Driverless 能设置的设备，找不到时可以点「显示所有 HID 设备」。浏览器不能直接访问普通鼠标与键盘的受保护输入集合，设备需要额外提供可访问的 HID 接口。可以尝试 USB 数据线或无线接收器；如果仍未出现，这款设备可能无法通过 WebHID 连接。接收器可能对应多个设备，名称不一定是鼠标型号。")}</AccordionContent></AccordionItem>
          <AccordionItem value="save"><AccordionTrigger>{t("改完设置要保存吗？")}</AccordionTrigger><AccordionContent>{t("看控件本身：单独的开关和选项按钮点击即写入，不需要再保存；旁边有「保存」或「应用」按钮的，要点这个按钮才会写入，只改输入框不会发送任何内容。写入后页面显示的是从鼠标读回的值；鼠标没有保存成功时，页面会提示。")}</AccordionContent></AccordionItem>
          <AccordionItem value="support"><AccordionTrigger>{t("提交后就能调整 DPI 和回报率吗？")}</AccordionTrigger><AccordionContent>{t("上报会进入研究队列，但上报本身不会开启设置。只有适配器能通过设备描述和协议确认的设备才会显示设置；目录收录或审核通过不会自动开启控制，未知型号仍需协议适配与实机验证。")}</AccordionContent></AccordionItem>
          <AccordionItem value="privacy"><AccordionTrigger>{t("会上传哪些信息？")}</AccordionTrigger><AccordionContent>{t("只有确认提交后，才会上传 USB 厂商与产品编号、设备名、HID 集合与报告长度结构，以及你填写的型号、连接方式、固件和备注。不会读取序列号、系统账户、按键内容或指针轨迹。公开列表默认显示 USB 编号，原始上报仅管理员可见。请勿在备注中填写个人信息。为限制滥用，数据库会暂存轮换的 IP 摘要；托管服务或反向代理可能另有访问日志。")}</AccordionContent></AccordionItem>
          <AccordionItem value="revoke"><AccordionTrigger>{t("如何撤销设备授权？")}</AccordionTrigger><AccordionContent>{t("打开浏览器地址栏旁的站点设置，移除 HID 设备权限。清除本页设备只会清除页面状态，不会撤销浏览器授权。每次上报都需要你再次确认，连接设备不会自动上传资料。")}</AccordionContent></AccordionItem>
        </Accordion>
        <a className="source-link" href="https://developer.chrome.com/docs/capabilities/hid" target="_blank" rel="noreferrer">{t("查看 WebHID 官方说明")}<ExternalLink size={14} aria-hidden="true"/><span className="sr-only">{t("（在新标签页打开）")}</span></a>
      </section>
      <aside className="guide-sidebar" aria-label={t("连接须知")}>
        <section className="panel guide-note"><Monitor size={21} aria-hidden="true"/><h3>{t("连接前准备")}</h3><ul><li>{t("桌面 Chrome 或 Edge")}</li><li>{t("USB 数据线或无线接收器")}</li><li>{t("在独立浏览器标签页打开")}</li></ul></section>
        <section className="panel guide-note"><ShieldCheck size={21} aria-hidden="true"/><h3>{t("什么时候写入鼠标")}</h3><p>{t("连接只读取设备资料和当前设置。只有你点击开关、选项，或点「保存」「应用」时才会写入鼠标。上报设备资料需要另行确认。")}</p><div className="guide-note-foot"><span aria-hidden="true"/>{t("点击才写入，上报另行确认")}</div></section>
      </aside>
    </div>
  );
}
