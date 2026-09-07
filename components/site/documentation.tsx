"use client";
/* eslint-disable @next/next/no-html-link-for-pages -- Shared with the standalone Vite entry, which has no Next router. */

import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { SiteHeader, SiteFooter } from './site-header';
import './docs.css';

const docSlugs = ['settings', 'compatibility', 'privacy', 'contributing', 'about'] as const;
export const validDocSlugs: readonly string[] = docSlugs;
type DocSlug = '' | typeof docSlugs[number];
type Text = { zh: string; en: string };
type Localize = (zh: string, en: string) => string;

const chapters: { slug: DocSlug; title: Text; intro: Text }[] = [
  { slug: '', title: { zh: '开始使用', en: 'Getting started' }, intro: { zh: '先体验设置，再连接鼠标了解它的适配状态。', en: 'Explore the controls, then connect a mouse to check its support status.' } },
  { slug: 'settings', title: { zh: '设置说明', en: 'Mouse settings' }, intro: { zh: '了解每项设置的作用，以及演示中怎样调整。', en: 'What each setting does and how to try it in the demo.' } },
  { slug: 'compatibility', title: { zh: '兼容性与硬件', en: 'Compatibility and hardware' }, intro: { zh: '功能相似的鼠标，也可能需要不同的控制方式。', en: 'Mice with similar features can still require different controls.' } },
  { slug: 'privacy', title: { zh: '隐私说明', en: 'Privacy' }, intro: { zh: '连接、演示和提交资料分别会发生什么。', en: 'What happens when you connect, try the demo or submit a report.' } },
  { slug: 'contributing', title: { zh: '参与适配', en: 'Contributing' }, intro: { zh: '提供准确的型号、连接信息和验证结果，帮助下一位使用者。', en: 'Help the next user with accurate device details and test results.' } },
  { slug: 'about', title: { zh: '关于与来源', en: 'About and sources' }, intro: { zh: 'Driverless 的范围、参考资料与图片来源。', en: 'The project’s scope, references and product image credits.' } },
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section className="docs-section" aria-labelledby={`docs-${id}`}><h2 id={`docs-${id}`}>{title}</h2>{children}</section>;
}
function Source({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}
function Table({ headers, children, label }: { headers: string[]; children: ReactNode; label: string }) {
  return <div className="docs-table-wrap" role="region" aria-label={label} tabIndex={0}><table><thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

function GettingStarted({ l }: { l: Localize }) {
  return <>
    <Section id="available" title={l('当前可以做什么', 'What is available')}>
      <p>{l('工作台可以读取浏览器开放的设备身份和 HID 结构，查询设备资料，并在你确认后提交兼容性报告。DPI、回报率、按键、宏、灯光和电源控件现阶段提供完整的本地演示。', 'The workspace can identify a device, inspect the HID structure exposed by your browser, look up device records and submit a compatibility report with your confirmation. DPI, polling rate, buttons, macros, lighting and power controls are currently available as a complete local demo.')}</p>
      <p>{l('真实设备的设置仍待协议适配和实机验证。连接成功或在目录中找到型号，都不会自动开放硬件写入。', 'Hardware settings still require a compatible protocol and testing on a real device. Connecting successfully or finding a model in the catalog does not enable hardware writes.')}</p>
    </Section>
    <Section id="try" title={l('体验设置', 'Try the controls')}>
      <ol>
        <li>{l('打开工作台，选择「体验演示」。不需要连接鼠标。', 'Open the workspace and choose Try demo. No mouse connection is needed.')}</li>
        <li>{l('在「完整功能演示」中切换性能、按键、宏、灯光和电源，调整你想了解的选项。', 'In Full feature demo, explore Performance, Buttons, Macros, Lighting and Power, and change the options you want to understand.')}</li>
        <li>{l('在「配置」中查看修改，选择「应用到演示」。也可以撤销修改或导出配置文件。', 'Review changes under Configuration and choose Apply to demo. You can also revert changes or export a configuration file.')}</li>
      </ol>
      <p>{l('这些修改只保留在当前页面，刷新后重置，不会改变鼠标。选择某个真实型号时，看到的是它的待验证功能清单。', 'These changes stay on the current page and reset on refresh. They do not change your mouse. Selecting a real model shows its list of features awaiting verification.')}</p>
      <a className="site-text-link docs-action" href="/app?demo=1">{l('打开演示', 'Open demo')}<ArrowRight size={16}/></a>
    </Section>
    <Section id="connect" title={l('连接真实鼠标', 'Connect a mouse')}>
      <ol>
        <li>{l('在桌面 Chrome 或 Edge 打开 Driverless，接入 USB 接收器或支持数据传输的 USB 线。', 'Open Driverless in desktop Chrome or Edge and connect a USB receiver or a USB cable that supports data transfer.')}</li>
        <li>{l('点击「连接鼠标」，在浏览器选择器中选择对应的设备。', 'Choose Connect mouse, then select your device in the browser picker.')}</li>
        <li>{l('核对设备名称与 USB 标识。技术资料中可以查看浏览器开放的接口结构。', 'Check the device name and USB IDs. Technical details show the interface structure exposed by the browser.')}</li>
      </ol>
      <p>{l('Safari、Firefox 和部分内嵌浏览器不提供所需的 WebHID 接口，仍可查看目录、文档与演示。蓝牙模式是否能配置取决于设备暴露的接口，不能仅根据光标能否移动判断。', 'Safari, Firefox and some embedded browsers do not provide the required WebHID interface. You can still use the catalog, documentation and demo. Configuration over Bluetooth depends on the interface the device exposes; a moving pointer alone does not confirm support.')}</p>
    </Section>
    <Section id="connection-help" title={l('找不到设备', 'If your device is missing')}>
      <ul>
        <li>{l('检查无线鼠标是否已开机，接收器是否插好；数据线可能只能充电。', 'Check that the mouse is on and the receiver is connected. Some USB cables only carry power.')}</li>
        <li>{l('关闭正在占用设备的原厂配置程序或其他驱动网页，再重试。', 'Close any manufacturer utility or other configuration page using the device, then try again.')}</li>
        <li>{l('尝试鼠标的有线模式或原装接收器。不同连接方式可能暴露不同接口。', 'Try wired mode or the original receiver. Different connections can expose different interfaces.')}</li>
        <li>{l('已授权过的设备可以用「恢复已授权设备」重新选择。取消选择不会修改鼠标。', 'Use Restore authorized devices to select a previously authorized device. Canceling the picker does not change your mouse.')}</li>
      </ul>
      <p><a href="/docs/contributing">{l('仍未识别？查看怎样提供设备资料。', 'Still unrecognized? See how to contribute device details.')}</a></p>
    </Section>
  </>;
}

function Settings({ l }: { l: Localize }) {
  return <>
    <p className="docs-note">{l('本页介绍设置的含义。当前控件仅在本地演示中生效，示例范围不代表你的鼠标规格。', 'This page explains the settings. Controls currently affect the local demo only; its example ranges are not your mouse’s specifications.')}</p>
    <nav className="docs-topics" aria-label={l('本页内容', 'On this page')}>
      <a href="#docs-dpi">DPI</a><a href="#docs-polling">{l('回报率', 'Polling rate')}</a><a href="#docs-sensor">{l('传感器', 'Sensor')}</a><a href="#docs-buttons">{l('按键与宏', 'Buttons and macros')}</a><a href="#docs-lighting-power">{l('灯光与电源', 'Lighting and power')}</a>
    </nav>
    <Section id="dpi" title="DPI">
      <p>{l('DPI 表示鼠标每移动一英寸产生多少计数。在相同的系统和游戏设置下，较高的数值通常让光标移动得更远。DPI 不是精度评分，也不是越高越好。', 'DPI describes the number of counts produced per inch of movement. With the same operating system and game settings, a higher value generally moves the pointer farther. DPI is not an accuracy score, and higher is not always better.')}</p>
      <p>{l('演示提供多档编辑：选择当前档位、输入数值，或添加和删除档位。可用范围与步进会显示在控件旁。实际鼠标的档位数量、最小步进和 X/Y 独立调节需要分别确认。', 'The demo lets you select an active stage, edit its value, and add or remove stages. The range and increment appear beside the control. A real mouse’s stage count, minimum increment and independent X/Y adjustment need separate verification.')}</p>
    </Section>
    <Section id="polling" title={l('回报率', 'Polling rate')}>
      <p>{l('回报率是鼠标每秒向电脑发送数据的次数。1000 Hz 的报告间隔是 1 ms，8000 Hz 是 0.125 ms；这只是报告间隔，不是整机端到端延迟。', 'Polling rate is how many times per second the mouse reports to your computer. A 1000 Hz rate has a 1 ms report interval; 8000 Hz has a 0.125 ms interval. That interval is not the total end-to-end latency.')}</p>
      <p>{l('可用档位由鼠标、接收器、两端固件及连接方式共同决定。提高回报率可能增加功耗和主机负担，不应仅按最大值选择。先使用稳定的档位，再根据游戏和电脑表现调整。', 'Available rates depend on the mouse, receiver, firmware on both ends and connection type. Higher polling can increase power use and host workload. Start with a stable rate and adjust based on how your games and computer respond.')}</p>
      <p>{l('例如，同一型号的有线和无线档位也可能不同。', 'Even the wired and wireless rate lists for the same model can differ.')} <Source href="https://www.logitechg.com/en-gb/products/gaming-mice/pro-x-superlight-2-dex.910-007358.html?intsrc=CATF_7085">{l('Logitech 官方规格示例', 'Example: Logitech’s official specifications')}</Source></p>
    </Section>
    <Section id="sensor" title={l('抬升高度与传感器选项', 'Lift-off distance and sensor options')}>
      <Table label={l('传感器设置说明', 'Sensor setting descriptions')} headers={[l('设置', 'Setting'), l('作用', 'What it does')]}>
        <tr><th scope="row">{l('抬升高度（LOD）', 'Lift-off distance (LOD)')}</th><td>{l('抬起鼠标后停止追踪的高度。有的设备显示毫米数，有的仅显示低、中、高；不同鼠标的相同档位不一定对应相同高度。', 'The height at which tracking stops when you lift the mouse. Some devices use millimeters and others use Low, Medium or High. The same label can represent different heights on different mice.')}</td></tr>
        <tr><th scope="row">Motion Sync</th><td>{l('协调传感器采样与数据上报的时机。实际行为取决于传感器与固件；不是每只鼠标都能手动开关。', 'Coordinates sensor sampling with report timing. Behavior depends on the sensor and firmware, and not every mouse exposes a toggle.')}</td></tr>
        <tr><th scope="row">{l('直线修正', 'Angle snapping')}</th><td>{l('把接近直线的运动修正为直线。它会改变原始运动，是否使用取决于你的用途。', 'Adjusts nearly straight movements toward a straight line. It changes the original motion; whether to use it depends on your task.')}</td></tr>
        <tr><th scope="row">{l('按键去抖', 'Debounce')}</th><td>{l('过滤开关信号抖动的处理。可调时间、按下与释放算法会因开关和固件而异，光学开关不应直接套用机械开关的设置。', 'Filters switch signal bounce. Timing and press/release behavior vary by switch and firmware. A mechanical switch’s settings should not be assumed to apply to an optical switch.')}</td></tr>
      </Table>
      <p>{l('厂商还可能提供独立落地高度、传感器旋转或滚轮过滤。这些是单独的能力，不会因为支持 LOD 就自动开放。', 'Manufacturers may also expose separate landing distance, sensor rotation or scroll filtering. These are independent features and do not become available merely because LOD is supported.')} <Source href="https://www.razer.com/technology/razer-focus-x-sensor">{l('Razer 的传感器功能比较', 'Razer’s sensor feature comparison')}</Source></p>
    </Section>
    <Section id="buttons" title={l('按键映射与宏', 'Button mapping and macros')}>
      <p>{l('按键映射为可编程按键分配鼠标操作、快捷键、媒体操作、DPI 切换或宏。演示会保留至少一个主点击操作，避免把所有按键都改成无法正常点击的状态。', 'Button mapping assigns mouse actions, keyboard shortcuts, media actions, DPI switching or macros to programmable buttons. The demo requires at least one primary-click assignment so ordinary clicking remains possible.')}</p>
      <p>{l('宏是按下、释放和延迟组成的序列。你可以添加事件、调整顺序和循环次数。每个按下事件都需要对应的释放事件；超过容量、延迟无效或引用失效时，先修正再应用。演示不会执行宏或模拟真实按键。', 'A macro is a sequence of presses, releases and delays. Add events, change their order and set the repeat count. Each press needs a matching release. Capacity errors, invalid delays and missing references must be fixed before applying. The demo does not execute macros or simulate real input.')}</p>
      <p>{l('板载宏和依赖桌面软件的宏不同。即使鼠标有板载内存，也需要确认它能保存哪些操作。', 'Onboard macros differ from macros that depend on desktop software. Even when a mouse has onboard memory, the actions it can store still need to be confirmed.')}</p>
    </Section>
    <Section id="lighting-power" title={l('灯光与电源', 'Lighting and power')}>
      <p>{l('灯光演示包含关闭、常亮、呼吸和色彩循环，以及颜色、亮度和速度。真实设备需要实际存在且可编程的灯区。接收器状态灯与鼠标 RGB 不是同一个功能。', 'The lighting demo includes Off, Static, Breathing and Color cycle, with color, brightness and speed controls. A real device needs an actual programmable lighting zone. A receiver status LED is a different feature from mouse RGB.')}</p>
      <p>{l('休眠时间是无操作后进入低功耗状态的等待时间。低电量阈值是否可调、调节后如何影响性能由固件决定。当前演示不预测续航，也不会改变鼠标的电源状态。', 'Sleep time is the idle period before entering a low-power state. Firmware determines whether a low-battery threshold is adjustable and what it changes. The demo neither estimates battery life nor changes your mouse’s power state.')}</p>
    </Section>
    <Section id="apply" title={l('应用、撤销与导出', 'Apply, revert and export')}>
      <p>{l('「配置」页显示已应用值与草稿的差异。「应用到演示」只更新本页的演示基线；「撤销修改」恢复到这份基线。「恢复演示默认值」载入示例初始值，不是鼠标出厂重置。', 'Configuration shows the difference between applied values and your draft. Apply to demo updates the current page’s demo baseline; Revert changes restores that baseline. Restore demo defaults loads the original example values. It is not a factory reset for your mouse.')}</p>
      <p>{l('导出的 JSON 标记为演示配置，方便保存或分享。它不能直接导入原厂驱动，也不是已经写入鼠标的证明。', 'Exported JSON is marked as a demo configuration so you can save or share it. It is not a manufacturer-utility import file or evidence that settings were written to a mouse.')}</p>
    </Section>
  </>;
}

function Compatibility({ l }: { l: Localize }) {
  return <>
    <Section id="support" title={l('找到型号之后', 'After finding a model')}>
      <p>{l('设备目录汇总厂商公开资料、上游目录与社区上报。某个型号出现在目录里，表示有资料可供研究，并不等于 Driverless 已实现它的全部控制功能。相同鼠标的有线、接收器和不同来源可能分别出现。', 'The device library combines public manufacturer information, upstream catalogs and community reports. A listed model has information available for research; it does not mean Driverless implements all its controls. Wired connections, receivers and different sources can produce separate records for the same mouse.')}</p>
      <Table label={l('能力状态', 'Capability states')} headers={[l('状态', 'State'), l('含义', 'Meaning')]}>
        <tr><th scope="row">{l('待实机验证', 'Hardware verification needed')}</th><td>{l('资料或协议线索已有，但没有足够的 Driverless 实机证据。', 'Sources or protocol clues exist, but there is not enough hardware evidence from Driverless.')}</td></tr>
        <tr><th scope="row">{l('只读', 'Read-only')}</th><td>{l('可以显示已确认读取的信息，不允许修改。', 'Confirmed readback information can be displayed, but editing is unavailable.')}</td></tr>
        <tr><th scope="row">{l('不支持', 'Unsupported')}</th><td>{l('已有明确依据，当前设备或连接不提供此功能。', 'There is evidence that the current device or connection does not provide this feature.')}</td></tr>
        <tr><th scope="row">{l('可编辑', 'Editable')}</th><td>{l('该环境允许调整这项功能。当前完整可编辑环境是本地演示。', 'The current environment permits edits to the feature. The complete editable environment currently available is the local demo.')}</td></tr>
      </Table>
      <p>{l('目录中的上游验证声明会保留来源。它不等于 Driverless 的验证，也不会直接启用设置。', 'Upstream verification claims retain their source. They are separate from Driverless verification and do not directly enable settings.')}</p>
    </Section>
    <Section id="parts" title={l('MCU、传感器、固件和接收器', 'MCU, sensor, firmware and receiver')}>
      <Table label={l('硬件部件与功能', 'Hardware components and features')} headers={[l('部分', 'Part'), l('主要影响', 'Main influence')]}>
        <tr><th scope="row">{l('传感器', 'Sensor')}</th><td>{l('负责读取移动，影响 DPI、追踪和抬升相关能力。镜头、安装高度及固件也参与最终表现。', 'Reads movement and affects DPI, tracking and lift-off capabilities. The lens, mounting height and firmware also affect the result.')}</td></tr>
        <tr><th scope="row">MCU</th><td>{l('鼠标里的处理器，运行固件并协调按键、传感器、存储与通信。芯片型号本身不能证明某项功能已经开放。', 'The processor running firmware and coordinating buttons, the sensor, storage and communication. Its model alone does not prove that a feature is exposed.')}</td></tr>
        <tr><th scope="row">{l('固件', 'Firmware')}</th><td>{l('决定设置范围、信号处理、板载保存和控制方式。同一款鼠标升级固件后，可用选项也可能变化。', 'Defines setting ranges, signal processing, onboard storage and control behavior. Available options can change after a firmware update on the same mouse.')}</td></tr>
        <tr><th scope="row">{l('接收器', 'Receiver')}</th><td>{l('负责无线链路与 USB 上报，也有自己的固件。1K、4K、8K 接收器不能视为相同设备。', 'Handles the wireless link and USB reports, with firmware of its own. A 1K, 4K and 8K receiver should not be treated as the same device.')}</td></tr>
      </Table>
      <p>{l('功能控件可以共享，但实际选项必须根据这些条件确认。使用相同传感器，不代表支持相同宏、灯光或回报率；使用相同 USB 标识，也可能还需要接口和固件信息来区分。', 'Controls can be shared, but their actual options must be confirmed against these conditions. The same sensor does not imply the same macros, lighting or polling rates. Shared USB IDs may also require interface and firmware details to distinguish devices.')}</p>
    </Section>
    <Section id="first-devices" title={l('优先核对的设备', 'Devices being investigated first')}>
      <h3>CRDRAKO KO-ONE</h3>
      <p>{l('已有项目资料包含 DPI 多档和独立 X/Y、回报率、LOD、按键、宏与休眠选项。它还会根据读回的传感器标记调整 DPI 上限和 LOD 列表。因此不能只凭型号，把最高范围直接应用到设备。', 'Existing project information covers DPI stages and independent X/Y, polling rate, LOD, buttons, macros and sleep options. It also adjusts the DPI ceiling and LOD list using a sensor identifier read from the device. The model name alone is not enough to apply the largest range.')} <Source href="https://preludia.net/panel/">{l('已有项目', 'Existing project')}</Source></p>
      <h3>Finalmouse ULX Sakura</h3>
      <p>{l('官方资料声明支持 8000 Hz 无线，ULX 资料还介绍了板载保存与 Tournament Scroll 滚轮过滤。具体固件的可调选项仍需实机确认，不能假设它和 KO-ONE 具有相同的宏或灯光功能。', 'Official information lists 8000 Hz wireless support, and ULX documentation describes onboard storage and Tournament Scroll filtering. Adjustable options for a specific firmware still need hardware verification. Macros and lighting should not be assumed to match the KO-ONE.')} <Source href="https://finalmouse.com/products/ulx-sakura">{l('官方产品页', 'Official product page')}</Source></p>
      <p>{l('这两款设备目前都没有 Driverless 的实机写入验证。选择它们只会显示待核对的能力，不会出现猜测的设置值。', 'Neither device currently has hardware write verification in Driverless. Selecting them shows capabilities awaiting investigation, without guessed setting values.')}</p>
    </Section>
    <Section id="verified" title={l('怎样才算确认可用', 'What confirms support')}>
      <p>{l('需要核对确切型号、鼠标与接收器固件、连接方式，并将读回值与原厂工具对照。之后逐项验证修改、回读和重连后的保存情况。资料来源、模拟测试和实机结果会分开记录。', 'The exact model, mouse and receiver firmware, and connection type must be recorded, with readback compared to the manufacturer’s utility. Changes then need to be checked individually, read back and checked again after reconnecting. Source information, simulated tests and hardware results are recorded separately.')}</p>
      <p><a href="/docs/contributing">{l('提供设备资料或验证结果', 'Contribute device information or test results')}</a></p>
    </Section>
  </>;
}

function Privacy({ l }: { l: Localize }) {
  return <>
    <Section id="connection" title={l('连接不会自动提交设备资料', 'Connecting does not submit a device report')}>
      <p>{l('浏览器会让你选择授权的 HID 设备。当前版本读取厂商与产品编号、设备名称，以及浏览器开放的 HID 集合和报告长度结构。连接本身不会把这份设备快照上传到兼容性数据库。', 'Your browser asks you to select the HID device to authorize. The current version reads vendor and product IDs, the device name, and exposed HID collections and report-length structures. Connecting does not upload that snapshot to the compatibility database.')}</p>
      <p>{l('程序没有读取硬件序列号、系统账户、真实按键内容或指针轨迹，也没有发送修改鼠标设置的命令。设备名和你填写的备注仍可能包含个人信息，请在提交前检查。', 'The application does not read hardware serial numbers, system accounts, real keystrokes or pointer trails, and it does not send commands that modify mouse settings. Device names and notes you enter may still contain personal information, so review them before submitting.')}</p>
    </Section>
    <Section id="submission" title={l('确认提交时会发送什么', 'What a confirmed report sends')}>
      <Table label={l('上报内容', 'Report contents')} headers={[l('内容', 'Content'), l('用途', 'Purpose')]}>
        <tr><th scope="row">{l('USB 标识与设备名称', 'USB IDs and device name')}</th><td>{l('识别型号与连接端点。', 'Identify the model and connection endpoint.')}</td></tr>
        <tr><th scope="row">{l('HID 结构', 'HID structure')}</th><td>{l('比较接口与报告格式。包含结构和长度，不包含真实输入事件。', 'Compare interfaces and report formats. This includes structures and lengths, not real input events.')}</td></tr>
        <tr><th scope="row">{l('你填写的补充信息', 'Details you enter')}</th><td>{l('型号、连接方式、固件版本和备注，帮助核对设备差异。', 'Model, connection type, firmware version and notes help distinguish device variants.')}</td></tr>
        <tr><th scope="row">{l('提交与同意记录', 'Submission and consent record')}</th><td>{l('记录这次提交并避免重复保存。', 'Record the submission and prevent duplicate storage.')}</td></tr>
      </Table>
      <p>{l('只有你预览内容、勾选同意并点击「确认上报」后才会提交。演示资料不能提交到真实数据库。', 'A report is sent only after you preview it, check consent and choose Submit report. Demo records cannot be submitted to the real database.')}</p>
    </Section>
    <Section id="visibility" title={l('哪些内容会公开', 'What becomes public')}>
      <p>{l('公开设备列表默认显示 USB 编号，以及适配阶段、上报次数等资料。管理员审核后可以更新型号名称与验证信息。完整的原始上报和备注需要管理员权限，不会直接出现在公开列表中。', 'Public device listings initially show USB IDs, support progress, report counts and related information. An administrator can update model names and verification information after review. Full raw reports and notes require administrator access and are not directly shown in the public listing.')}</p>
      <p>{l('请不要在备注、设备名称或公开 GitHub issue 中填写序列号、姓名、联系方式或其他不希望公开的信息。', 'Avoid including serial numbers, names, contact details or other private information in notes, device names or public GitHub issues.')}</p>
    </Section>
    <Section id="local-data" title={l('本地数据与访问记录', 'Local data and access records')}>
      <p>{l('语言选择保存在此浏览器的本地存储中。演示设置保留在当前页面内存，刷新后重置；导出的文件由你保存在本机。', 'Your language choice is stored locally in this browser. Demo settings stay in the current page’s memory and reset on refresh. Exported files are saved by you on your computer.')}</p>
      <p>{l('为了限制滥用，服务会暂存按时间轮换的 IP 摘要，过期后清理。该数据库限流记录不保存原始 IP；托管服务和反向代理可能另有访问日志。因此，浏览网站本身不能被描述为完全不产生服务器记录。', 'To limit abuse, the service temporarily stores time-rotating IP hashes and cleans up expired entries. These database rate-limit records do not store raw IP addresses. Hosting providers and reverse proxies may keep separate access logs, so browsing the site should not be described as producing no server records at all.')}</p>
    </Section>
    <Section id="revoke" title={l('撤销授权', 'Revoke access')}>
      <p>{l('在浏览器地址栏旁打开站点设置，移除 Driverless 的 HID 设备权限。「清除本页设备」只清除页面状态，不会撤销浏览器授权，也不会删除已提交的报告。', 'Open site settings beside the browser address bar and remove Driverless’s HID device permission. Clear device from page resets the page only. It does not revoke browser authorization or delete reports already submitted.')}</p>
    </Section>
  </>;
}

function Contributing({ l }: { l: Localize }) {
  return <>
    <Section id="report-device" title={l('提供设备资料', 'Share device details')}>
      <ol>
        <li>{l('在工作台连接鼠标，核对设备名称和 USB 标识。', 'Connect the mouse in the workspace and check its name and USB IDs.')}</li>
        <li>{l('选择「贡献设备资料」，填写实际型号与连接方式。知道固件版本时再填写，不确定可以留空。', 'Choose Contribute device details and enter the actual model and connection type. Add a firmware version if you know it; otherwise leave it blank.')}</li>
        <li>{l('查看完整上报内容，确认不含个人信息后勾选同意并提交。', 'Review the full report, check that it contains no personal information, then give consent and submit.')}</li>
      </ol>
      <p>{l('第一次提交不需要注册账号。相同设备结构的上报会归并，提交次数不等于独立鼠标型号数或独立用户数。', 'No account is needed for a first submission. Reports with the same device structure are grouped together. Report counts are not counts of unique mouse models or unique users.')}</p>
      <a className="site-text-link docs-action" href="/app">{l('连接设备', 'Connect a device')}<ArrowRight size={16}/></a>
    </Section>
    <Section id="useful-report" title={l('什么信息最有帮助', 'What makes a useful report')}>
      <ul>
        <li>{l('准确型号与版本，包括 SE、8K 或特别版等后缀。', 'The exact model and revision, including suffixes such as SE, 8K or a special edition.')}</li>
        <li>{l('使用数据线、2.4 GHz 接收器还是蓝牙；接收器的具体版本。', 'Whether you use a cable, 2.4 GHz receiver or Bluetooth, and which receiver version.')}</li>
        <li>{l('鼠标与接收器的固件版本，以及原厂工具能看到哪些选项。', 'Mouse and receiver firmware versions, plus the options visible in the manufacturer’s utility.')}</li>
        <li>{l('明确的复现步骤：你执行了什么、期望发生什么、实际发生什么。', 'Clear reproduction steps: what you did, what you expected and what happened.')}</li>
      </ul>
      <p>{l('截图请先遮住序列号与个人信息。没有实际测过的功能写「未验证」，不要把猜测写成支持声明。', 'Redact serial numbers and personal information from screenshots. Mark functions you have not tested as unverified rather than presenting an assumption as support.')}</p>
    </Section>
    <Section id="development" title={l('参与开发', 'Contribute code')}>
      <p>{l('Driverless 按功能拆分控件，把通用的设置界面与具体鼠标的通信实现分开。新设备适配应先说明来源与适用型号，再提供只读核对，最后验证逐项修改与回读。', 'Driverless separates reusable setting controls from device-specific communication. A new adapter should document its sources and applicable models, establish read-only checks, and then verify individual changes and readback.')}</p>
      <p>{l('界面修改请同时检查中英文、键盘操作和窄屏。设备协议修改需要说明实际测试的型号、固件和连接方式；模拟测试不能代替硬件结果。', 'For interface changes, check both languages, keyboard use and narrow screens. Protocol changes should state the tested model, firmware and connection type. Simulated tests do not replace hardware results.')}</p>
      <p>{l('只提交有权使用的代码与资料，并保留来源。当前版本没有固件升级功能。', 'Contribute code and information you have permission to use, and preserve attribution. The current version does not include firmware updates.')}</p>
    </Section>
    <Section id="github" title={l('问题与建议', 'Issues and suggestions')}>
      <p>{l('可以在 GitHub 提交问题、资料更正或改进建议。设备名、USB 标识和固件版本通常比单独一句「连接不上」更有用。公开 issue 对所有人可见。', 'Use GitHub for bug reports, source corrections and improvement suggestions. Device names, USB IDs and firmware versions are more useful than a report that only says a connection failed. Public issues are visible to everyone.')}</p>
      <p><Source href="https://github.com/milo417/Driverless/issues">{l('打开 GitHub Issues', 'Open GitHub Issues')}</Source></p>
    </Section>
  </>;
}

function About({ l }: { l: Localize }) {
  return <>
    <Section id="project" title="Driverless">
      <p>{l('Driverless 是浏览器里的鼠标工作台。项目从设备识别、资料归并和独立的设置控件开始，逐步积累可以核对的适配结果。', 'Driverless is a browser workspace for mice. It starts with device identification, sourced records and reusable setting controls, building support through results that can be checked.')}</p>
      <p>{l('当前完整设置用于本地演示，真实鼠标提供只读身份与结构信息。项目不隶属于任何鼠标厂商；产品图片、目录记录或上游声明均不代表厂商背书或已经适配。', 'Complete settings currently run in the local demo, while real mice expose read-only identity and structure information. The project is independent of mouse manufacturers. Images, catalog records and upstream claims do not imply endorsement or completed support.')}</p>
      <p><Source href="https://github.com/milo417/Driverless">{l('项目代码', 'Project repository')}</Source></p>
    </Section>
    <Section id="references" title={l('设备与功能资料', 'Device and feature references')}>
      <p>{l('设备目录保留来源，功能研究优先使用原厂资料与可以追溯的公开记录。OpenMouse 的公开目录提供了设备研究线索，Driverless 没有复制其界面或接入其驱动实现。', 'Catalog records retain their sources. Feature research prioritizes manufacturer documentation and traceable public records. OpenMouse’s public catalog provides research leads; Driverless has not copied its interface or integrated its driver implementations.')}</p>
      <ul className="docs-source-list">
        <li><Source href="https://github.com/OpenMouse-Project/mouse-protocol/tree/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf">OpenMouse mouse-protocol</Source><span>{l('公开设备目录的固定研究版本。', 'Pinned research snapshot of the public device catalog.')}</span></li>
        <li><Source href="https://preludia.net/panel/">CRDRAKO panel</Source><span>{l('项目作者之前的 KO-ONE 工作台，作为功能核对来源。', 'The project author’s earlier KO-ONE workspace, used to investigate features.')}</span></li>
        <li><Source href="https://finalmouse.com/products/ulx-sakura">Finalmouse ULX Sakura</Source><span>{l('产品与 ULX 功能资料；配置工具为 ', 'Product and ULX feature information; configuration utility: ')}<Source href="https://xpanel.finalmouse.com/">Xpanel</Source>{l('。', '.')}</span></li>
        <li><Source href="https://www.logitechg.com/en-gb/products/gaming-mice/pro-x-superlight-2-dex.910-007358.html?intsrc=CATF_7085">Logitech G</Source><span>{l('连接方式、回报率与板载功能的产品规格。', 'Product specifications for connection modes, polling rates and onboard features.')}</span></li>
        <li><Source href="https://www.razer.com/technology/razer-focus-x-sensor">Razer</Source><span>{l('传感器功能与 DPI 步进比较。', 'Comparison of sensor features and DPI increments.')}</span></li>
        <li><Source href="https://www.pixart.com/products-comparison/cn/7/Optical_Mouse_Sensor">PixArt</Source><span>{l('原厂光学鼠标传感器规格。', 'Manufacturer specifications for optical mouse sensors.')}</span></li>
        <li><Source href="https://www.nordicsemi.com/Products/nRF52840">Nordic Semiconductor</Source><span>{l('MCU、存储与无线接口的硬件资料。', 'Hardware information on the MCU, storage and wireless interfaces.')}</span></li>
        <li><Source href="https://developer.chrome.com/docs/capabilities/hid">WebHID</Source><span>{l('Chrome 的设备接口说明。', 'Chrome documentation for device access.')}</span></li>
      </ul>
    </Section>
    <Section id="images" title={l('产品图片', 'Product images')}>
      <p>{l('首页使用以下厂商提供的产品图片，型号按原产品页标注。图片用于展示对应硬件，不会被当作已连接设备的识别结果。', 'The homepage uses the following manufacturer product images, labeled with the models listed on their original product pages. Images illustrate that hardware and are not treated as identification of a connected device.')}</p>
      <ul className="docs-source-list">
        <li><Source href="https://www.logitechg.com/en-us/shop/p/pro-x-superlight-2-se.910-006628">Logitech G PRO X SUPERLIGHT 2 SE</Source><span>{l('白色，顶部视图。', 'White, top view.')}</span></li>
        <li><Source href="https://www.razer.com/gaming-mice/Razer-Viper-V3-Pro/RZ01-05120200-R3G1">Razer Viper V3 Pro</Source><span>{l('白色，顶部视图。', 'White, top view.')}</span></li>
        <li><Source href="https://endgamegear.com/products/op1-8k-v2-wired-gaming-mouse">Endgame Gear OP1 8k v2</Source><span>{l('黑色，有线，顶部视图。', 'Black, wired, top view.')}</span></li>
      </ul>
      <p>{l('图片与商标属于各自所有者，不属于 Driverless 的代码授权范围。Driverless 未获得这些厂商的赞助、认证或背书。', 'Images and trademarks belong to their respective owners and are not covered by Driverless’s code license. Driverless is not sponsored, certified or endorsed by these manufacturers.')}</p>
      <p><Source href="https://github.com/milo417/Driverless/blob/main/docs/product-image-sources.md">{l('查看完整图片来源记录', 'View the full image source record')}</Source></p>
    </Section>
  </>;
}

function DocumentationContent({ slug = '' }: { slug?: string }) {
  const { locale } = useI18n();
  const l: Localize = (zh, en) => locale === 'zh' ? zh : en;
  const index = chapters.findIndex(chapter => chapter.slug === slug);
  const chapter = chapters[index];
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  const href = (doc: { slug: DocSlug }) => doc.slug ? `/docs/${doc.slug}` : '/docs';
  const contents: Record<DocSlug, ReactNode> = {
    '': <GettingStarted l={l}/>, settings: <Settings l={l}/>, compatibility: <Compatibility l={l}/>, privacy: <Privacy l={l}/>, contributing: <Contributing l={l}/>, about: <About l={l}/>,
  };
  return <div className="site-page docs-page" lang={locale === 'zh' ? 'zh-CN' : 'en'}>
    <a className="docs-skip" href="#docs-main">{l('跳到正文', 'Skip to content')}</a>
    <SiteHeader active="docs"/>
    <div className="docs-layout">
      <aside className="docs-sidebar"><nav aria-label={l('文档章节', 'Documentation chapters')}>{chapters.map(item => <a key={item.slug} href={href(item)} aria-current={item.slug === slug ? 'page' : undefined}>{item.title[locale]}</a>)}</nav></aside>
      <main className="docs-main" id="docs-main" tabIndex={-1}>
        {chapter ? <article>
          <header className="docs-heading"><h1>{chapter.title[locale]}</h1><p>{chapter.intro[locale]}</p></header>
          <div className="docs-prose">{contents[chapter.slug]}</div>
          <nav className="docs-pagination" aria-label={l('相邻章节', 'Adjacent chapters')}>
            {previous && <a href={href(previous)} aria-label={l(`上一章：${previous.title.zh}`, `Previous: ${previous.title.en}`)}><ArrowLeft size={16}/>{previous.title[locale]}</a>}
            {next && <a href={href(next)} aria-label={l(`下一章：${next.title.zh}`, `Next: ${next.title.en}`)}>{next.title[locale]}<ArrowRight size={16}/></a>}
          </nav>
        </article> : <article><header className="docs-heading"><h1>{l('没有找到这篇文档', 'Documentation not found')}</h1><p>{l('这个地址没有对应章节。', 'There is no chapter at this address.')}</p></header><a className="site-text-link" href="/docs">{l('返回开始使用', 'Back to getting started')}<ArrowRight size={16}/></a></article>}
      </main>
    </div>
    <SiteFooter/>
  </div>;
}

export function Documentation({ slug }: { slug?: string }) {
  return <I18nProvider><DocumentationContent slug={slug}/></I18nProvider>;
}
