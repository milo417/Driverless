'use client';

import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { SiteHeader, SiteFooter } from './site-header';
import { DocsDiagram } from './docs-diagram';
import { SUPPORT_OVERVIEW } from '@/lib/support-overview';
import { DOC_CHAPTERS, type DocSlug } from '@/lib/docs-chapters';
import './docs.css';

type Localize = (zh: string, en: string) => string;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="docs-section" aria-labelledby={`docs-${id}`}>
      <h2 id={`docs-${id}`}>{title}</h2>
      {children}
    </section>
  );
}
function Source({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}
function Table({ headers, children, label }: { headers: string[]; children: ReactNode; label: string }) {
  return (
    <div className="docs-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {headers.map(header => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function GettingStarted({ l }: { l: Localize }) {
  return (
    <>
      <Section id="available" title={l('当前可以做什么', 'What is available')}>
        <p>
          {l(
            'Driverless 可以在网页中设置多品牌鼠标和 VIA / Vial 键盘，无需安装客户端。先在设备目录搜索型号，查看支持的连接方式和功能，再打开工作台连接。',
            'Driverless configures mice from multiple brands and VIA / Vial keyboards in your browser, without a desktop client. Find your model in the catalog, check its supported connections and features, then open the workspace to connect.'
          )}
        </p>
        <p>
          {l(
            '匹配的鼠标可读取当前设置，并使用适配器已开放的 DPI、回报率、传感器、按键或灯光控件。实际出现的选项取决于设备身份、连接方式、固件与读回结果。VIA / Vial 键盘可读取键位层并确认单键修改。',
            'Matching mice can read current settings and use the DPI, polling, sensor, button or lighting controls exposed by their adapter. Available options depend on the device identity, connection, firmware and readback. VIA / Vial keyboards can read layers and confirm a single-key edit.'
          )}
        </p>
        <p>
          <a href="/support">{l('查看设备支持', 'Check device support')}</a>
          {l(
            '，确认你的型号能调什么。还没有鼠标在手边，也可以先体验演示。',
            ' to see the controls available for your model. You can also try the demo without a mouse connected.'
          )}
        </p>
      </Section>
      <Section id="try" title={l('体验设置', 'Try the controls')}>
        <ol>
          <li>
            {l(
              '打开工作台，选择「体验演示」。不需要连接鼠标。',
              'Open the workspace and choose Try demo. No mouse connection is needed.'
            )}
          </li>
          <li>
            {l(
              '在「虚拟 Scyrox」中切换性能、按键、宏、灯光和电源，体验该模拟配置支持的选项。',
              'In the virtual Scyrox demo, explore Performance, Buttons, Macros, Lighting and Power using the options supported by its simulated configuration.'
            )}
          </li>
          <li>
            {l(
              '逐项保存到本页演示。在「其他设置」中可以恢复演示默认值或导出演示配置。',
              'Save each control to this page’s demo. Other settings lets you restore demo defaults or export the simulated configuration.'
            )}
          </li>
        </ol>
        <p>
          {l(
            '这些修改只保留在当前页面，刷新后重置，不会改变鼠标。连接真实鼠标后，页面会显示该型号可用的设置。',
            'These changes stay on the current page and reset on refresh. They do not change your mouse. Connecting a real mouse shows the settings available for that model.'
          )}
        </p>
        <a className="site-text-link docs-action" href="/mouse?demo=1">
          {l('打开演示', 'Open demo')}
          <ArrowRight size={16} />
        </a>
      </Section>
      <Section id="connect" title={l('连接真实鼠标', 'Connect a mouse')}>
        <ol>
          <li>
            {l(
              '在桌面 Chrome 或 Edge 打开 Driverless，接入 USB 接收器或支持数据传输的 USB 线。',
              'Open Driverless in desktop Chrome or Edge and connect a USB receiver or a USB cable that supports data transfer.'
            )}
          </li>
          <li>
            {l(
              '点击「连接鼠标」，在浏览器选择器中选择对应的设备。',
              'Choose Connect mouse, then select your device in the browser picker.'
            )}
          </li>
          <li>
            {l(
              '授权后，页面会自动核对设备身份与接口，并读取匹配适配器的设置。核对设备名称、连接方式和读回值，再使用出现的控件。',
              'After authorization, the page automatically checks the device identity and interface and reads settings through a matching adapter. Check the name, connection and returned values before using the available controls.'
            )}
          </li>
        </ol>
        <p>
          {l(
            'Safari、Firefox 和部分内嵌浏览器不提供所需的 WebHID 接口，仍可查看目录、文档与演示。蓝牙模式是否能配置取决于设备暴露的接口，不能仅根据光标能否移动判断。',
            'Safari, Firefox and some embedded browsers do not provide the required WebHID interface. You can still use the catalog, documentation and demo. Configuration over Bluetooth depends on the interface the device exposes; a moving pointer alone does not confirm support.'
          )}
        </p>
      </Section>
      <Section id="keyboard-start" title={l('连接 VIA / Vial 键盘', 'Connect a VIA / Vial keyboard')}>
        <p>
          {l(
            '打开键盘工作台。Vial 键盘可直接点击「连接 Vial」；VIA 键盘需先导入与型号、PCB 版本和固件对应的 VIA JSON，再连接并读取键位。选择层和按键后，可以确认保存一个基础键码。JSON 是设备与布局定义，不是固件。',
            'Open the keyboard workspace. For Vial, choose Connect Vial. For VIA, import the JSON matching the model, PCB revision and firmware, then connect and read the keymap. Select a layer and key to confirm saving a basic keycode. The JSON describes the device and layout; it is not firmware.'
          )}
        </p>
        <p>
          <a href="/docs/keyboard">
            {l('查看 VIA / Vial 操作步骤与范围', 'Read the VIA / Vial steps and limits')}
          </a>
        </p>
      </Section>
      <Section id="connection-help" title={l('找不到设备', 'If your device is missing')}>
        <ul>
          <li>
            {l(
              '检查无线鼠标是否已开机，接收器是否插好；数据线可能只能充电。',
              'Check that the mouse is on and the receiver is connected. Some USB cables only carry power.'
            )}
          </li>
          <li>
            {l(
              '关闭正在占用设备的原厂配置程序或其他驱动网页，再重试。',
              'Close any manufacturer utility or other configuration page using the device, then try again.'
            )}
          </li>
          <li>
            {l(
              '尝试鼠标的有线模式或原装接收器。不同连接方式可能暴露不同接口。',
              'Try wired mode or the original receiver. Different connections can expose different interfaces.'
            )}
          </li>
          <li>
            {l(
              '已授权过的设备可以用「恢复已授权设备」重新选择。取消选择不会修改鼠标。',
              'Use Restore authorized devices to select a previously authorized device. Canceling the picker does not change your mouse.'
            )}
          </li>
        </ul>
        <p>
          <a href="/docs/contributing">
            {l(
              '仍未识别？查看怎样提供设备资料。',
              'Still unrecognized? See how to contribute device details.'
            )}
          </a>
        </p>
      </Section>
    </>
  );
}

function HowItWorks({ l }: { l: Localize }) {
  const language = l('zh', 'en');
  return (
    <>
      <Section
        id="device-path"
        title={l('设备通信发生在本机', 'Device communication stays on your computer')}
      >
        <p>
          {l(
            '页面将操作交给对应的协议适配器，再通过浏览器的 WebHID 接口与设备固件通信。用户先选择并授权设备；硬件读写不会经过目录服务器。',
            'The page passes an operation to a protocol adapter, which communicates with device firmware through the browser’s WebHID interface. You select and authorize the device first. Hardware reads and writes do not pass through the catalog server.'
          )}
        </p>
        <DocsDiagram
          kind="how-it-works"
          language={language}
          alt={l(
            '网页通过浏览器与本机鼠标或键盘双向通信。',
            'The page communicates with your mouse or keyboard through the browser.'
          )}
          caption={l(
            '请求送往设备，响应沿完整链路返回，转换成面板上的值。',
            'Requests travel to the device; replies return through the same layers and become values on the panel.'
          )}
        />
        <p>
          {l(
            '普通光标移动和键盘输入仍由操作系统处理。Driverless 使用设备开放的配置接口，不采集实际按键或指针轨迹。浏览器授权也不等于设备已经适配，更不会完成接收器配对。',
            'The operating system continues to handle ordinary pointer movement and keyboard input. Driverless uses the device’s configuration interface and does not collect real keystrokes or pointer trails. Browser permission does not establish protocol support or pair a receiver.'
          )}
        </p>
        <p>
          <Source href="https://developer.chrome.com/docs/capabilities/hid">
            {l('WebHID 接口与授权机制', 'WebHID interfaces and permissions')}
          </Source>
        </p>
      </Section>
      <Section id="read-write" title={l('读取与修改的区别', 'Reading and changing settings')}>
        <h3>{l('读取：询问设备当前值', 'Read: ask for the current value')}</h3>
        <p>
          {l(
            '授权后，适配器先核对设备身份与接口，再发送指定查询，将设备回复转换成 DPI、电量或键码等值。「只读」也会发送查询，但不会修改设置。',
            'After authorization, the adapter checks the device identity and interface, sends scoped queries and converts replies into values such as DPI, battery level or keycodes. Read-only access sends queries without changing settings.'
          )}
        </p>
        <h3>{l('修改：写入后，再读取核对', 'Change: write, then read back')}</h3>
        <p>
          {l(
            '只有已开放的设置可以修改。点击应用或标有「点击即应用」的控件后，程序核对最新设置和可用范围，发送该功能所需的命令，再读取核对。一次修改可能包含多个关联步骤；面板只在回读匹配后确认成功。',
            'Only available settings can be changed. Choosing Apply or a control marked Click to apply authorizes the operation. The application checks current settings and allowed values, sends the commands required for that feature, then reads back. One change may involve several linked steps; the panel confirms success only when readback matches.'
          )}
        </p>
        <DocsDiagram
          kind="setting-write"
          language={language}
          alt={l(
            '读取当前值，用户应用变更后发送设置命令，再回读核对。一致时更新面板；不一致或超时则结果未确认。',
            'Read the current value, apply the user’s change, send setting commands and read back. A match updates the panel; a mismatch or timeout leaves the result unconfirmed.'
          )}
          caption={l(
            '图中展示一次修改的流程；具体功能可能需要多个命令。回读核对后更新当前值。',
            'The diagram shows one change; individual features may require multiple commands. Verified readback updates the current value.'
          )}
        />
        <p>
          {l(
            '真实设备的 DPI 档位表和分组设置先保留为草稿，再通过对应的应用按钮提交。切档会直接应用，部分开关会标明「点击即应用」。请按控件提示操作，并非每次修改都会再弹出确认框。演示草稿只影响本页。',
            'DPI tables and grouped hardware settings keep edits as drafts until you use their Apply button. Stage selection applies immediately; some toggles are labeled Click to apply. Follow the control’s label; an additional confirmation dialog does not appear for every change. Demo drafts affect this page only.'
          )}
        </p>
        <p>
          {l(
            '回读成功只证明固件当前返回了目标值。若写入之后断开或回读失败，修改仍可能已经生效；取消、关闭网页或报错不会自动撤销。重新连接后先读取核对。',
            'Successful readback confirms the value currently returned by firmware. A write may already have taken effect if a disconnect or readback failure follows. Canceling, closing the page or encountering an error does not roll it back. Reconnect and read before continuing.'
          )}
        </p>
      </Section>
      <Section
        id="server-path"
        title={l('目录与上报由服务器处理', 'The server handles catalog data and reports')}
      >
        <p>
          {l(
            '浏览目录、查询候选型号和主动提交设备资料会使用网站 API。页面托管、数据库与私有备份的关系，以及一份上报如何变成其他用户可查看的摘要，见下一章。',
            'Catalog browsing, candidate lookups and voluntary device reports use the website API. The next chapter shows page hosting, the database and private backups, and how a report becomes a summary other users can read.'
          )}
        </p>
        <a className="site-text-link docs-action" href="/docs/data-and-hosting">
          {l('查看数据与托管图解', 'See data and hosting diagrams')}
          <ArrowRight size={16} />
        </a>
      </Section>
      <Section id="protocol-research" title={l('协议与逆向工程', 'Protocols and reverse engineering')}>
        <p>
          {l(
            '不同设备可能使用不同的命令编号、寄存器、报文字段和保存方式。协议研究通过公开规范、可核对的通信记录和固件分析，确定这些字段的含义、适用型号与回复规则，再实现范围明确的适配器。',
            'Devices can use different command IDs, registers, packet fields and storage behavior. Protocol research combines public specifications, traceable communication records and firmware analysis to establish field meanings, applicable models and response rules before implementing scoped adapters.'
          )}
        </p>
        <p>
          {l(
            '本项目的来源包括作者对 KO-ONE／TD013 的完整固件逆向、PAW3950 寄存器研究与实测记录，也包括其他设备的公开协议资料和官方网页应用分析。各适配器分别记录来源与验证范围。',
            'Sources include the author’s complete KO-ONE/TD013 firmware reverse engineering, PAW3950 register research and hardware records, as well as public protocols and analyses of official web applications for other devices. Sources and validation scope are recorded per adapter.'
          )}
        </p>
        <p>
          <a href="/docs/about#docs-references">{l('查看协议来源', 'View protocol sources')}</a>
          {l('，或阅读', ', or read ')}{' '}
          <a href="/docs/contributing#docs-protocol-contribution">
            {l('协议研究贡献要求', 'how to contribute protocol research')}
          </a>
          {l('。', '.')}
        </p>
      </Section>
    </>
  );
}

function DataAndHosting({ l }: { l: Localize }) {
  const language = l('zh', 'en');
  return (
    <>
      <Section id="hosting" title={l('页面与数据托管在哪里', 'Where pages and data are hosted')}>
        <p>
          {l(
            'Driverless 由 Cloudflare 和项目维护的欧洲 VPS 共同托管。Cloudflare 提供 HTTPS 入口和静态资源，并通过私有连接把页面与 API 请求送到 VPS。页面 HTML 由 VPS 上的网站进程渲染；API 访问同机 PostgreSQL。',
            'Driverless is hosted by Cloudflare and a project-managed European VPS. Cloudflare provides the HTTPS entry point and static assets, then sends page and API requests to the VPS over a private connection. A website process on the VPS renders HTML, while the API accesses PostgreSQL on the same server.'
          )}
        </p>
        <DocsDiagram
          kind="hosting"
          language={language}
          alt={l(
            '浏览器连接 Cloudflare；私有连接通往欧洲 VPS 的 API 入口。API 入口把页面交给同机网站 SSR，并读写 PostgreSQL；备份保存在私有 R2。',
            'The browser connects to Cloudflare. A private connection reaches the API gateway on the European VPS. It sends pages to website SSR on the same server and reads or writes PostgreSQL; backups remain in private R2.'
          )}
          caption={l(
            '网站的数据请求走这条路径；设备的 WebHID 读写发生在用户电脑上。',
            'Website data requests follow this path. WebHID device reads and writes happen on the user’s computer.'
          )}
        />
        <Table
          label={l('托管职责', 'Hosting responsibilities')}
          headers={[l('位置', 'Location'), l('保存或处理的内容', 'What it stores or handles')]}
        >
          <tr>
            <th scope="row">Cloudflare Worker</th>
            <td>
              {l(
                'HTTPS 入口、客户端静态资源和私有网关。浏览器不直接连接 VPS 或数据库。',
                'HTTPS entry point, client static assets and private gateway. The browser does not connect directly to the VPS or database.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">VPS 网站 SSR</th>
            <td>
              {l(
                '在欧洲服务器上生成页面 HTML，并通过同机 API 读取公开目录。',
                'Generates page HTML on the European server and reads the public catalog through the API on the same host.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">VPS API / PostgreSQL</th>
            <td>
              {l(
                '处理数据请求，保存公开来源目录、用户确认提交的设备报告、归并记录、管理员审核与功能证据。',
                'Handles data requests and stores sourced catalog records, device reports submitted with consent, grouped records, administrator reviews and feature evidence.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('私有 R2 存储', 'Private R2 storage')}</th>
            <td>
              {l(
                '数据库备份通过受保护的备份通道保存。备份可能包含已提交的报告，仅供管理与恢复使用，不提供公开下载。日常查询与报告写入由 PostgreSQL 处理。',
                'Database backups are saved through a protected backup channel. They may include submitted reports and are restricted to administration and recovery, with no public download. PostgreSQL handles ordinary queries and report storage.'
              )}
            </td>
          </tr>
        </Table>
      </Section>
      <Section id="data-actions" title={l('你的操作会发送什么', 'What your actions send')}>
        <Table
          label={l('操作与数据', 'Actions and data')}
          headers={[l('操作', 'Action'), l('数据如何流动', 'How data moves')]}
        >
          <tr>
            <th scope="row">{l('打开网页、浏览目录', 'Open pages and browse')}</th>
            <td>
              {l(
                '请求网页和公开目录。完整目录加载后，当前筛选在浏览器内进行，不会因此上传所连接设备的描述符。',
                'The browser requests pages and public records. Once the full catalog loads, filters run in the browser; this does not upload a connected device’s descriptor.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('连接并读取设备', 'Connect and read a device')}</th>
            <td>
              {l(
                '浏览器与本机设备通信，回读用于当前会话。连接本身不会自动提交报告。',
                'The browser communicates with the local device and uses readback in the current session. Connecting does not automatically submit a report.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('查询候选型号', 'Look up candidate models')}</th>
            <td>
              {l(
                '另行同意后，发送 USB 编号与 HID 报告结构进行匹配，返回候选资料。不会因此保存一份设备报告。',
                'With separate consent, USB IDs and HID report structures are sent for matching and candidate records are returned. This does not save a device report.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('贡献设备资料', 'Contribute device details')}</th>
            <td>
              {l(
                '预览、同意并确认提交后，发送设备结构和你填写的资料，校验通过后保存到数据库。',
                'After preview, consent and confirmation, device structures and the details you entered are sent, validated and stored in the database.'
              )}
            </td>
          </tr>
        </Table>
      </Section>
      <Section id="contribution-flow" title={l('一份上报如何帮助其他用户', 'How a report helps other users')}>
        <p>
          {l(
            '服务器按 USB 标识和 HID 结构归并设备，保留每次有效提交。公开摘要与完整报告分别提供：其他用户可以查询摘要，管理员可以查看完整资料、核对型号并补充验证记录。',
            'The server groups devices by USB IDs and HID structure while retaining valid submissions. Public summaries and full reports are served separately: other users can query summaries, while administrators review full details, check model identities and add verification records.'
          )}
        </p>
        <DocsDiagram
          kind="contribution-flow"
          language={language}
          alt={l(
            '用户预览并同意提交；服务端校验与归并后保存私有报告，并提供公开摘要供其他用户查询。管理员查看完整资料后可更新摘要与审核信息；原始报告不直接公开。',
            'A user previews and consents to a submission. The server validates and groups it, stores the private report and provides a public summary for other users. Administrators can review full details and update the summary and review information; raw reports are not directly public.'
          )}
          caption={l(
            '基础摘要提交后即可查询；审核可以补充型号与验证信息。',
            'A basic summary is available after submission; review can add model and verification details.'
          )}
        />
        <p>
          {l(
            '公开摘要默认包含 USB 编号、适配阶段和上报次数等信息，不直接展示原始 HID 结构、设备名称原文或备注。审核后的型号名称、测试固件和连接方式可以公开。提交数量只表示资料记录，不能证明某项功能已经可用。',
            'Public summaries initially include USB IDs, support progress and report counts, without directly displaying raw HID structures, the submitted device-name text or notes. Reviewed model names, tested firmware and connection details can become public. Submission counts represent records and do not prove a feature works.'
          )}
        </p>
        <p>
          {l(
            '原始资料不会自动清除你填入的个人信息。提交前请检查预览；具体字段、访问记录和授权管理见',
            'Personal information you enter is not automatically removed from raw reports. Check the preview before submitting. For exact fields, access records and permission management, read '
          )}{' '}
          <a href="/docs/privacy">{l('隐私说明', 'Privacy')}</a>
          {l('。', '.')}
        </p>
      </Section>
      <Section id="data-limits" title={l('使用与数据边界', 'Usage and data boundaries')}>
        <p>
          {l(
            'Driverless 是完全免费的公益项目。浏览、连接、使用已开放的功能和贡献设备资料都不收费；使用这些功能不需要付费订阅或解锁。',
            'Driverless is a completely free public-interest project. Browsing, connecting, using available features and contributing device information are free, with no paid subscription or feature unlocks.'
          )}
        </p>
        <p>
          {l(
            '服务会保存用于限制滥用的短期 IP 摘要，托管平台也可能保留访问日志。清除页面或撤销 WebHID 授权不会删除已经提交的数据库记录或备份。',
            'The service keeps short-lived IP hashes for abuse limits, and hosting platforms may retain access logs. Clearing the page or revoking WebHID access does not delete previously submitted database records or backups.'
          )}
        </p>
        <p>
          {l(
            '本地开发预览使用独立的本地数据库，不会自动同步到线上。',
            'Local development previews use a separate local database and do not automatically sync with the live service.'
          )}
        </p>
      </Section>
    </>
  );
}

function Keyboard({ l }: { l: Localize }) {
  return (
    <>
      <Section id="via-scope" title={l('当前范围', 'Current scope')}>
        <p>
          {l(
            '键盘工作台支持 VIA 协议 9–13，以及使用 VIA 协议 9 的 Vial 协议 0–6。VIA 需要导入对应定义；Vial 从固件读取定义。连接后可以读取键位层、查看保存的键码，并确认修改单个基础键码。设备必须通过接口、定义与协议检查；当前没有实机键盘验证记录。',
            'The keyboard workspace supports VIA protocols 9–13 and Vial protocols 0–6 using VIA protocol 9. VIA requires a matching definition file; Vial reads its definition from firmware. After connecting, you can read layers, inspect stored keycodes and confirm a single basic-keycode edit. The device must pass interface, definition and protocol checks. Physical keyboard validation is still pending.'
          )}
        </p>
        <p>
          {l(
            '目前不支持宏、灯光、旋钮、磁轴触发行程、快速触发或固件更新。这些能力不能通过导入一个 VIA JSON 自动获得。',
            'Macros, lighting, encoders, Hall-effect actuation, rapid trigger and firmware updates are not implemented. Importing a VIA JSON does not add these capabilities.'
          )}
        </p>
      </Section>
      <Section id="via-steps" title={l('读取和改键', 'Read and remap a key')}>
        <ol>
          <li>
            {l(
              '使用桌面 Chrome 或 Edge，连接键盘的数据线。',
              'Use desktop Chrome or Edge and connect the keyboard’s data cable.'
            )}
          </li>
          <li>
            <p>
              {l(
                'Vial 键盘：点击「连接 Vial」，在浏览器选择器中授权对应键盘，等待固件定义和键位读取完成。',
                'For Vial, choose Connect Vial, authorize the keyboard in the browser picker and wait for its firmware definition and keymap to load.'
              )}
            </p>
            <p>
              {l(
                'VIA 键盘：先导入与型号、PCB 版本和固件对应的 VIA JSON，再点击「连接并读取」并授权。JSON 提供设备标识、矩阵和布局，不会刷写固件。',
                'For VIA, import the JSON matching the model, PCB revision and firmware, then choose “Connect and read” and authorize the keyboard. The JSON provides identity, matrix and layout information; it does not flash firmware.'
              )}
            </p>
          </li>
          <li>
            {l(
              '选择层和按键，核对行列位置与当前键码，再选择目标键码。',
              'Select a layer and key, check its row, column and current keycode, then choose a replacement.'
            )}
          </li>
          <li>
            {l(
              '确认单键保存。程序重新读取原值、执行修改，并单独回读核对。',
              'Confirm saving the key. The application checks the original value again, sends the edit and reads it back separately.'
            )}
          </li>
        </ol>
        <p>
          {l(
            '复杂布局可能显示为行列矩阵，请核对位置后再改键。如果提示 Vial 物理解锁正在进行，请在 Vial 中完成解锁，或重新插拔键盘后再连接。Driverless 只读取解锁状态，不执行物理解锁。',
            'Complex layouts may appear as an electrical matrix; check the position before editing. If Vial physical unlock is in progress, finish it in Vial or replug the keyboard before reconnecting. Driverless reads unlock status; it does not perform physical unlocking.'
          )}
        </p>
        <a className="site-text-link docs-action" href="/keyboard">
          {l('打开键盘工作台', 'Open the keyboard workspace')}
          <ArrowRight size={16} />
        </a>
      </Section>
      <Section id="via-saving" title={l('保存与导出', 'Saving and exporting')}>
        <p>
          {l(
            'VIA / Vial 单键修改可能写入键盘的非易失存储。关闭网页不能作为撤销方式；回读成功也不等于已经验证断电保存。若结果不确定，重新连接并核对该键，避免连续重复写入。',
            'A VIA / Vial key edit may update the keyboard’s nonvolatile storage. Closing the page does not undo it, and readback is not proof of power-cycle persistence. If the result is uncertain, reconnect and inspect the key before repeating a write.'
          )}
        </p>
        <p>
          {l(
            '「未完成的修改」只记录待核对的编辑，不表示已经保存，也不会自动重试。清除记录不会撤销键盘上的修改。',
            'The Unfinished edits list reminds you to review an edit. It does not confirm a save or retry automatically. Dismissing it does not undo a keyboard change.'
          )}
        </p>
        <p>
          {l(
            '导出的 JSON 是 Driverless 的 VIA / Vial 键位回读记录，用于检查或保留当前读取结果。当前不支持从记录恢复键位，它不是可恢复的通用 VIA / Vial 备份。键盘演示只修改本页数据。',
            'The exported JSON is a Driverless VIA / Vial keymap readback record for inspecting or keeping the current result. Restoring a keymap from a record is unavailable, so it is not a restorable general-purpose VIA / Vial backup. The keyboard demo changes page data only.'
          )}
        </p>
        <p>
          <Source href="https://www.usevia.app/">VIA</Source>
          {l(' 的 ', ' ')}
          <Source href="https://caniusevia.com/docs/specification/">
            {l('定义格式说明', 'definition specification')}
          </Source>
        </p>
      </Section>
    </>
  );
}

function Settings({ l }: { l: Localize }) {
  return (
    <>
      <nav className="docs-topics" aria-label={l('本页内容', 'On this page')}>
        <a href="#docs-dpi">DPI</a>
        <a href="#docs-polling">{l('回报率', 'Polling rate')}</a>
        <a href="#docs-sensor">{l('传感器', 'Sensor')}</a>
        <a href="#docs-buttons">{l('按键与宏', 'Buttons and macros')}</a>
        <a href="#docs-lighting-power">{l('灯光与电源', 'Lighting and power')}</a>
      </nav>
      <Section id="dpi" title="DPI">
        <p>
          {l(
            'DPI 表示鼠标每移动一英寸产生多少计数。在相同的系统和游戏设置下，较高的数值通常让光标移动得更远。DPI 不是精度评分，也不是越高越好。',
            'DPI describes the number of counts produced per inch of movement. With the same operating system and game settings, a higher value generally moves the pointer farther. DPI is not an accuracy score, and higher is not always better.'
          )}
        </p>
        <p>
          {l(
            '支持档位表的真实设备可以编辑各档 DPI，并在允许时添加、删除档位或分别调整 X/Y；范围、步进和最大档数以当前控件为准。表格修改需要应用，切换当前档位则按按钮提示直接生效。未应用的草稿会在切换设置标签页时保留，并暂时锁定切档或相关模式切换。',
            'On devices with a DPI table, you can edit stages and, where supported, add or remove stages or adjust X and Y separately. The controls show the allowed range, increment and stage limit. Table edits require Apply; active-stage buttons apply as labeled. Unapplied drafts survive switching settings tabs and temporarily lock stage selection or related mode switches.'
          )}
        </p>
        <p>
          {l(
            '表格中的 X/Y 同步选项只控制这份草稿的编辑方式；设备的独立轴模式是另一项设置。如果设备要求关闭独立轴前各档 X/Y 相同，请先同步并应用档位表，再关闭模式。',
            'The table’s X/Y linking option only changes how you edit the draft; the device’s independent-axis mode is a separate setting. If disabling that mode requires equal X and Y values, first link the axes and apply the table, then disable the mode.'
          )}
        </p>
      </Section>
      <Section id="polling" title={l('回报率', 'Polling rate')}>
        <p>
          {l(
            '回报率是鼠标每秒向电脑发送数据的次数。1000 Hz 的报告间隔是 1 ms，8000 Hz 是 0.125 ms；这只是报告间隔，不是整机端到端延迟。',
            'Polling rate is how many times per second the mouse reports to your computer. A 1000 Hz rate has a 1 ms report interval; 8000 Hz has a 0.125 ms interval. That interval is not the total end-to-end latency.'
          )}
        </p>
        <p>
          {l(
            '可用档位由鼠标、接收器、两端固件及连接方式共同决定。提高回报率可能增加功耗和主机负担，不应仅按最大值选择。先使用稳定的档位，再根据游戏和电脑表现调整。',
            'Available rates depend on the mouse, receiver, firmware on both ends and connection type. Higher polling can increase power use and host workload. Start with a stable rate and adjust based on how your games and computer respond.'
          )}
        </p>
        <p>
          {l(
            '例如，同一型号的有线和无线档位也可能不同。',
            'Even the wired and wireless rate lists for the same model can differ.'
          )}{' '}
          <Source href="https://www.logitechg.com/en-gb/products/gaming-mice/pro-x-superlight-2-dex.910-007358.html?intsrc=CATF_7085">
            {l('Logitech 官方规格示例', 'Example: Logitech’s official specifications')}
          </Source>
        </p>
      </Section>
      <Section id="sensor" title={l('抬升高度与传感器选项', 'Lift-off distance and sensor options')}>
        <Table
          label={l('传感器设置说明', 'Sensor setting descriptions')}
          headers={[l('设置', 'Setting'), l('作用', 'What it does')]}
        >
          <tr>
            <th scope="row">{l('抬升高度（LOD）', 'Lift-off distance (LOD)')}</th>
            <td>
              {l(
                '页面从鼠标读回当前的追踪停止设定。型号资料已确认毫米映射时，显示厂商标称毫米值；仅确认等级时，保留该型号的官方等级名称。修改成功以再次读回的设置为准。',
                'The page reads the current tracking cutoff setting from the mouse. A verified model-specific mapping is shown in manufacturer-nominal millimeters; otherwise, the model’s confirmed level names are retained. Changes are confirmed by reading the setting again.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">Motion Sync</th>
            <td>
              {l(
                '协调传感器采样与数据上报的时机。实际行为取决于传感器与固件；不是每只鼠标都能手动开关。',
                'Coordinates sensor sampling with report timing. Behavior depends on the sensor and firmware, and not every mouse exposes a toggle.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('直线修正', 'Angle snapping')}</th>
            <td>
              {l(
                '把接近直线的运动修正为直线。它会改变原始运动，是否使用取决于你的用途。',
                'Adjusts nearly straight movements toward a straight line. It changes the original motion; whether to use it depends on your task.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('按键去抖', 'Debounce')}</th>
            <td>
              {l(
                '过滤开关信号抖动的处理。可调时间、按下与释放算法会因开关和固件而异，光学开关不应直接套用机械开关的设置。',
                'Filters switch signal bounce. Timing and press/release behavior vary by switch and firmware. A mechanical switch’s settings should not be assumed to apply to an optical switch.'
              )}
            </td>
          </tr>
        </Table>
        <p>
          {l(
            '部分设备把按下、释放或不同触发方式的消抖分成多个字段，请编辑后一起应用。预设会填写草稿，仍需应用。Ninjutso 的 Slam-Click 低、中、高是厂商等级，不是毫秒值。只显示已确认含义且能读回的选项。',
            'Some devices expose separate debounce fields for press, release or different trigger behavior; edit and apply them together. Presets fill the draft and still require Apply. Ninjutso’s Low, Medium and High Slam-Click values are manufacturer levels, not milliseconds. Controls appear only for values with established meanings and readback.'
          )}
        </p>
        <p>
          {l(
            '例如，Ninjutso Sora V2 8K 的官方标称档位为 0.7、1、2 mm；已确认的旧款协议保留官方“低 / 中”等级，当前没有采用推测的毫米数。网页读取的是设备配置，真实离垫停止高度需要实物测量。',
            'For example, Ninjutso Sora V2 8K lists nominal settings of 0.7, 1 and 2 mm. The reviewed older protocol retains the official Low / Medium levels without an assumed millimeter conversion. The page reads device configuration; the physical height at which tracking stops requires measurement.'
          )}{' '}
          <Source href="https://ninjutso.com/products/ninjutso-sora-v2">
            {l('Ninjutso 官方规格', 'Ninjutso specifications')}
          </Source>
        </p>
      </Section>
      <Section id="buttons" title={l('按键映射与宏', 'Button mapping and macros')}>
        <p>
          {l(
            '连接后，按键页会列出该型号支持的动作。KO-ONE、LAMZU、WLMOUSE、ATK 等提供按键映射和快捷键，部分型号还支持 DPI 动作、媒体控制或宏绑定。修改时会保留至少一个左键；无法识别的原绑定会保留。',
            'After connecting, the Buttons page lists the actions supported by your model. KO-ONE, LAMZU, WLMOUSE and ATK offer button mapping and shortcuts; select models also support DPI actions, media controls or macro bindings. Edits preserve at least one left click and retain unrecognized existing bindings.'
          )}
        </p>
        <p>
          {l(
            'KO-ONE、LAMZU、WLMOUSE、ATK、VGN、Scyrox 及部分 G-Wolves 已提供设备宏。连接后可以查看设备支持的槽位、容量和触发方式，再编辑、保存并绑定到按键。宏通常由按下、释放和延迟组成。演示中的宏只用于体验，不会执行真实按键。',
            'KO-ONE, LAMZU, WLMOUSE, ATK, VGN, Scyrox and selected G-Wolves models offer onboard macros. Connect to see the available slots, capacity and triggers, then edit, save and assign a macro to a button. Macros usually contain presses, releases and delays. Demo macros never produce real input.'
          )}
        </p>
        <p>
          {l(
            '板载宏和依赖桌面软件的宏不同。即使鼠标有板载内存，也需要确认它能保存哪些操作。',
            'Onboard macros differ from macros that depend on desktop software. Even when a mouse has onboard memory, the actions it can store still need to be confirmed.'
          )}
        </p>
      </Section>
      <Section id="lighting-power" title={l('灯光与电源', 'Lighting and power')}>
        <p>
          {l(
            '真实设备可能提供 DPI 档位颜色，部分 G-Wolves 还提供关闭、常亮和呼吸灯效。可调区域、模式和参数以读回后出现的控件为准；DPI 指示色、接收器状态灯和鼠标 RGB 是不同功能。虚拟 Scyrox 演示提供该模拟配置的档位颜色、指示灯模式、亮度和速度。',
            'Hardware may expose DPI-stage colors, and some G-Wolves devices also offer Off, Static and Breathing effects. Available zones, modes and parameters depend on the controls shown after readback. DPI indicator colors, receiver status LEDs and mouse RGB are separate features. The virtual Scyrox demo offers its modeled stage colors, indicator modes, brightness and speed.'
          )}
        </p>
        <p>
          {l(
            '休眠时间是无操作后进入低功耗状态的等待时间。支持的真实设备会显示可选时长；未知或特殊值可能保持只读。虚拟 Scyrox 演示只模拟可选休眠时长，不预测续航，也不会改变鼠标的电源状态。',
            'Sleep time is the idle period before entering a low-power state. Supported devices show their allowed durations; unknown or special values may remain read-only. The virtual Scyrox demo only simulates the available sleep durations. It does not estimate battery life or change your mouse’s power state.'
          )}
        </p>
      </Section>
      <Section id="apply" title={l('应用、撤销与导出', 'Apply, revert and export')}>
        <p>
          {l(
            '真实设备按控件分别应用和回读；应用期间请等待结果。撤销草稿只放弃未提交的编辑，不能撤回已经发给鼠标的修改。若结果未确认，重新读取后再判断。断开后的恢复和断电保存取决于设备及固件，不能由一次回读推定。Logitech 当前值调节不写入板载配置。',
            'Hardware controls apply and read back their own changes; wait for the result. Reverting a draft discards unsent edits and cannot undo a change already sent to the mouse. If the result is unconfirmed, read again before deciding what to do. Restoration on disconnect and persistence across power cycles depend on the device and firmware; one readback does not establish either. Logitech current-value controls do not write onboard profiles.'
          )}
        </p>
        <p>
          {l(
            '演示与设备共用控件，逐项保存只更新本页模拟状态；未保存的输入可以恢复到模拟值。「恢复演示默认值」清除本页草稿并载入模拟初始值，不是鼠标出厂重置。',
            'The demo shares device controls. Saving a control only updates this page’s simulation; unsaved inputs can be restored to simulated values. Restore demo defaults clears page drafts and loads the initial modeled state. It is not a mouse factory reset.'
          )}
        </p>
        <p>
          {l(
            '从演示导出的 JSON 标记为演示配置，方便保存或分享。它不能直接导入原厂驱动，也不是已经写入鼠标的证明。',
            'JSON exported from the demo is marked as a demo configuration so you can save or share it. It is not a manufacturer-utility import file or evidence that settings were written to a mouse.'
          )}
        </p>
      </Section>
    </>
  );
}

function Compatibility({ l }: { l: Localize }) {
  return (
    <>
      <Section id="status" title={l('怎样看支持状态', 'Understanding support')}>
        <p>
          {l(
            '支持表示 Driverless 已提供对应驱动，可以读取或修改该型号的部分设置。具体支持的功能会逐项列出。',
            'Supported means Driverless has a driver that can read or change settings for the model. The available features are listed for each model.'
          )}
        </p>
        <Table
          label={l('支持状态说明', 'Support status guide')}
          headers={[l('状态', 'Status'), l('你可以做什么', 'What you can do')]}
        >
          <tr>
            <th scope="row">{l('支持', 'Supported')}</th>
            <td>
              {l(
                '连接后读取设置，并使用该型号已提供的调节功能。',
                'Connect, read settings and use the controls available for that model.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('实验性支持', 'Experimental support')}</th>
            <td>
              {l(
                '可以使用，但此前研究发现了尚未解决的协议冲突或功能问题。型号详情会说明具体问题。',
                'Usable, with unresolved protocol conflicts or feature issues identified in prior research. Model details describe the issue.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('只读设备', 'Read-only device')}</th>
            <td>
              {l(
                '查看设备信息或当前设置，暂不提供修改。',
                'View device information or current settings. Editing is not available.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('暂未接入', 'Not yet supported')}</th>
            <td>
              {l(
                '已有型号资料，但尚未接入可用驱动。可以提交设备资料帮助适配。',
                'A catalog record exists, but a working driver has not been added. You can contribute device details.'
              )}
            </td>
          </tr>
        </Table>

        <p>
          {l(
            '功能表中的勾表示可调节，空心圈表示仅可读取，横线表示未提供。虚线圈表示功能依型号或连接方式而异，不影响整款鼠标的支持状态；实验性支持中的待确认功能会另外标注「需连接确认」。',
            'In the feature table, a check means adjustable, an empty circle means read-only, and a dash means unavailable. A dashed circle marks a feature that varies by model or connection; this does not change the mouse’s support status. Uncertain features on experimental models additionally say “Connect to confirm”.'
          )}
        </p>
        <DocsDiagram
          kind="support"
          language={l('zh', 'en')}
          alt={l(
            '四种状态：支持、实验性支持、只读设备、暂未接入。',
            'Four statuses: supported, experimental support, read-only device and not yet supported.'
          )}
          caption={l('先找到型号，再看你需要的功能。', 'Find your model, then check the features you need.')}
        />
      </Section>
      <Section id="adapter-scope" title={l('各品牌支持什么', 'Support by brand')}>
        <p>
          {l(
            '以下是当前已接入的品牌与型号范围。表中列出主要功能；同名鼠标的有线、接收器和不同版本可能有所区别。点击品牌查看具体型号与连接方式。',
            'These brands and model families currently have drivers. The table lists their main features; wired, receiver and hardware variants can differ. Select a brand to find exact models and connections.'
          )}
        </p>
        <Table
          label={l('品牌与支持功能', 'Brands and supported features')}
          headers={[l('品牌与型号', 'Brand and models'), l('支持功能', 'Supported features')]}
        >
          {SUPPORT_OVERVIEW.map(row => (
            <tr key={row.brand}>
              <th scope="row">
                <a href={`/support?query=${encodeURIComponent(row.query)}`}>{row.brand}</a>
                <br />
                <span className="docs-model-list">{l(row.models.zh, row.models.en)}</span>
              </th>
              <td>{l(row.features.zh, row.features.en)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">
              <a href="/docs/keyboard">VIA / Vial {l('键盘', 'keyboards')}</a>
            </th>
            <td>
              {l(
                '支持 VIA 9–13，以及使用 VIA 9 的 Vial 0–6：读取键位层并修改单个基础键码。VIA 需要导入定义；Vial 从固件读取定义。',
                'VIA 9–13 and Vial 0–6 using VIA 9: read layers and edit a single basic keycode. VIA requires an imported definition; Vial reads its definition from firmware.'
              )}
            </td>
          </tr>
        </Table>
        <p>
          {l(
            '共享平台不代表所有型号都已接入。Redragon、Microsoft、moddoMOUSE 等仍只有研究或离线模块，暂不列为网站支持。',
            'A shared platform does not mean every model has a driver. Redragon, Microsoft and moddoMOUSE currently have research or offline modules only and are not listed as website support.'
          )}
        </p>
        <a className="site-text-link docs-action" href="/support">
          {l('查询我的鼠标', 'Find my mouse')}
          <ArrowRight size={16} />
        </a>
      </Section>
      <Section id="catalog" title={l('怎样找到对应型号', 'Finding your model')}>
        <ol>
          <li>
            {l(
              '输入品牌或型号，再选择有线或接收器连接。',
              'Search for a brand or model, then select wired or receiver mode.'
            )}
          </li>
          <li>
            {l(
              '查看 DPI、回报率等功能标记；展开详情可查看其他设置和版本限制。',
              'Check the DPI, polling and other feature indicators. Open Details for additional controls and version limits.'
            )}
          </li>
          <li>
            {l(
              '连接鼠标后，网页会读取实际设置。以面板显示的选项和范围进行调节。',
              'Connect your mouse to read its settings. Use the options and ranges shown in the panel.'
            )}
          </li>
        </ol>
        <p>
          {l(
            '目录会合并同名型号的来源记录和连接方式；不同硬件版本仍可能分别列出。因此条目数表示目录覆盖范围，不是严格去重的零售型号总数。',
            'The catalog combines source records and connections for matching model names. Hardware variants may remain separate, so the entry count describes catalog coverage rather than a fully deduplicated retail-model total.'
          )}
        </p>
      </Section>
      <Section id="parts" title={l('同一型号为什么会有不同功能', 'Why versions can differ')}>
        <p>
          {l(
            '鼠标、接收器和固件共同决定可调功能。同一传感器不代表设置方式相同，换用 1K、4K 或 8K 接收器也可能改变回报率范围。如果目录写支持但无法连接，先关闭原厂驱动，再尝试有线或原装接收器。',
            'The mouse, receiver and firmware determine available controls. Sharing a sensor does not guarantee identical settings, and switching between 1K, 4K and 8K receivers can change the polling range. If a supported model will not connect, close the manufacturer utility and try wired mode or the original receiver.'
          )}
        </p>
        <p>
          <a href="/docs/contributing">
            {l('提供型号和使用结果，帮助完善支持', 'Contribute your model and results to improve support')}
          </a>
        </p>
      </Section>
    </>
  );
}

function Privacy({ l }: { l: Localize }) {
  return (
    <>
      <Section
        id="connection"
        title={l('连接不会自动提交设备资料', 'Connecting does not submit a device report')}
      >
        <p>
          {l(
            '浏览器会让你选择授权的 HID 设备。当前版本读取厂商与产品编号、设备名称，以及浏览器开放的 HID 集合和报告长度结构。连接本身不会把这份设备快照上传到兼容性数据库。',
            'Your browser asks you to select the HID device to authorize. The current version reads vendor and product IDs, the device name, and exposed HID collections and report-length structures. Connecting does not upload that snapshot to the compatibility database.'
          )}
        </p>
        <p>
          {l(
            'Driverless 不采集硬件序列号、系统账户、真实按键输入或指针轨迹。设备参数查询和设置修改分别通过明确的读取入口与确认流程执行。VIA 读取的是保存的键位配置，不是实时按键记录。',
            'Driverless does not collect hardware serial numbers, system accounts, real keystrokes or pointer trails. Setting queries and changes use explicit read actions and confirmation flows. VIA reads stored keymap configuration, not real-time keypress records.'
          )}
        </p>
      </Section>
      <Section id="lookup" title={l('兼容性查询会发送什么', 'What a compatibility lookup sends')}>
        <p>
          {l(
            '「查询候选型号」另行请求同意发送 USB 编号与 HID 报告格式，用于查找可能匹配的型号，不会创建设备报告。浏览公开目录需要向服务器请求资料；完整目录加载后的当前筛选在浏览器内进行。',
            'Look up candidate models separately requests consent to send USB IDs and HID report formats to find possible matches. It does not create a device report. Browsing the public catalog requests records from the server; filters run in the browser after the full catalog loads.'
          )}
        </p>
        <p>
          <a href="/docs/data-and-hosting">
            {l('查看服务器托管与上报流程图', 'View hosting and report-flow diagrams')}
          </a>
        </p>
      </Section>
      <Section id="submission" title={l('确认提交时会发送什么', 'What a confirmed report sends')}>
        <Table
          label={l('上报内容', 'Report contents')}
          headers={[l('内容', 'Content'), l('用途', 'Purpose')]}
        >
          <tr>
            <th scope="row">{l('USB 标识与设备名称', 'USB IDs and device name')}</th>
            <td>{l('识别型号与连接端点。', 'Identify the model and connection endpoint.')}</td>
          </tr>
          <tr>
            <th scope="row">{l('HID 结构', 'HID structure')}</th>
            <td>
              {l(
                '比较接口与报告格式。包含结构和长度，不包含真实输入事件。',
                'Compare interfaces and report formats. This includes structures and lengths, not real input events.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('你填写的补充信息', 'Details you enter')}</th>
            <td>
              {l(
                '型号、连接方式、固件版本和备注，帮助核对设备差异。',
                'Model, connection type, firmware version and notes help distinguish device variants.'
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">{l('提交与同意记录', 'Submission and consent record')}</th>
            <td>
              {l('记录这次提交并避免重复保存。', 'Record the submission and prevent duplicate storage.')}
            </td>
          </tr>
        </Table>
        <p>
          {l(
            '只有你预览内容、勾选同意并点击「确认上报」后才会提交。演示资料不能提交到真实数据库。',
            'A report is sent only after you preview it, check consent and choose Submit report. Demo records cannot be submitted to the real database.'
          )}
        </p>
      </Section>
      <Section id="visibility" title={l('哪些内容会公开', 'What becomes public')}>
        <p>
          {l(
            '公开设备列表默认显示 USB 编号，以及适配阶段、上报次数等资料。管理员审核后可以更新型号名称与验证信息。完整的原始上报和备注需要管理员权限，不会直接出现在公开列表中。',
            'Public device listings initially show USB IDs, support progress, report counts and related information. An administrator can update model names and verification information after review. Full raw reports and notes require administrator access and are not directly shown in the public listing.'
          )}
        </p>
        <p>
          {l(
            '请不要在备注、设备名称或公开 GitHub issue 中填写序列号、姓名、联系方式或其他不希望公开的信息。',
            'Avoid including serial numbers, names, contact details or other private information in notes, device names or public GitHub issues.'
          )}
        </p>
      </Section>
      <Section id="local-data" title={l('本地数据与访问记录', 'Local data and access records')}>
        <p>
          {l(
            '语言选择保存在此浏览器的本地存储中。演示设置保留在当前页面内存，刷新后重置；导出的文件由你保存在本机。',
            'Your language choice is stored locally in this browser. Demo settings stay in the current page’s memory and reset on refresh. Exported files are saved by you on your computer.'
          )}
        </p>
        <p>
          {l(
            '为了限制滥用，服务会暂存按时间轮换的 IP 摘要，过期后清理。该数据库限流记录不保存原始 IP；托管服务和反向代理可能另有访问日志。因此，浏览网站本身不能被描述为完全不产生服务器记录。',
            'To limit abuse, the service temporarily stores time-rotating IP hashes and cleans up expired entries. These database rate-limit records do not store raw IP addresses. Hosting providers and reverse proxies may keep separate access logs, so browsing the site should not be described as producing no server records at all.'
          )}
        </p>
      </Section>
      <Section id="revoke" title={l('撤销授权', 'Revoke access')}>
        <p>
          {l(
            '在浏览器地址栏旁打开站点设置，移除 Driverless 的 HID 设备权限。「清除本页设备」只清除页面状态，不会撤销浏览器授权，也不会删除已提交的报告。',
            'Open site settings beside the browser address bar and remove Driverless’s HID device permission. Clear device from page resets the page only. It does not revoke browser authorization or delete reports already submitted.'
          )}
        </p>
      </Section>
    </>
  );
}

function Contributing({ l }: { l: Localize }) {
  return (
    <>
      <Section id="report-device" title={l('提供设备资料', 'Share device details')}>
        <ol>
          <li>
            {l(
              '在工作台连接鼠标，核对设备名称和 USB 标识。',
              'Connect the mouse in the workspace and check its name and USB IDs.'
            )}
          </li>
          <li>
            {l(
              '选择「贡献设备资料」，填写实际型号与连接方式。知道固件版本时再填写，不确定可以留空。',
              'Choose Contribute device details and enter the actual model and connection type. Add a firmware version if you know it; otherwise leave it blank.'
            )}
          </li>
          <li>
            {l(
              '查看完整上报内容，确认不含个人信息后勾选同意并提交。',
              'Review the full report, check that it contains no personal information, then give consent and submit.'
            )}
          </li>
        </ol>
        <p>
          {l(
            '第一次提交不需要注册账号。相同设备结构的上报会归并，提交次数不等于独立鼠标型号数或独立用户数。',
            'No account is needed for a first submission. Reports with the same device structure are grouped together. Report counts are not counts of unique mouse models or unique users.'
          )}
        </p>
        <a className="site-text-link docs-action" href="/mouse">
          {l('连接设备', 'Connect a device')}
          <ArrowRight size={16} />
        </a>
      </Section>
      <Section id="useful-report" title={l('什么信息最有帮助', 'What makes a useful report')}>
        <ul>
          <li>
            {l(
              '准确型号与版本，包括 SE、8K 或特别版等后缀。',
              'The exact model and revision, including suffixes such as SE, 8K or a special edition.'
            )}
          </li>
          <li>
            {l(
              '使用数据线、2.4 GHz 接收器还是蓝牙；接收器的具体版本。',
              'Whether you use a cable, 2.4 GHz receiver or Bluetooth, and which receiver version.'
            )}
          </li>
          <li>
            {l(
              '鼠标与接收器的固件版本，以及原厂工具能看到哪些选项。',
              'Mouse and receiver firmware versions, plus the options visible in the manufacturer’s utility.'
            )}
          </li>
          <li>
            {l(
              '明确的复现步骤：你执行了什么、期望发生什么、实际发生什么。',
              'Clear reproduction steps: what you did, what you expected and what happened.'
            )}
          </li>
        </ul>
        <p>
          {l(
            '截图请先遮住序列号与个人信息。没有实际测过的功能写「未验证」，不要把猜测写成支持声明。',
            'Redact serial numbers and personal information from screenshots. Mark functions you have not tested as unverified rather than presenting an assumption as support.'
          )}
        </p>
      </Section>
      <Section
        id="protocol-contribution"
        title={l('贡献协议与逆向研究', 'Contribute protocol and reverse-engineering work')}
      >
        <p>
          {l(
            '提供准确型号、USB 标识、连接方式及两端固件版本。记录原厂工具版本、公开来源地址或研究文件的校验值，并说明操作前后的设置与对应报文。寄存器、报文字段和推断结论应分别注明证据与置信范围。',
            'Provide the exact model, USB IDs, connection type and firmware at both ends. Record the manufacturer utility version, public source URLs or research-file hashes, and relate before/after settings to packet exchanges. Register mappings, packet fields and inferences should each state their evidence and limits.'
          )}
        </p>
        <ol>
          <li>
            {l(
              '先核对只读查询、身份与回复匹配。',
              'Start with read-only queries, identity and response matching.'
            )}
          </li>
          <li>
            {l(
              '为字段、范围和异常回复建立可复现测试。',
              'Add reproducible checks for fields, ranges and malformed replies.'
            )}
          </li>
          <li>
            {l(
              '逐项核验写入、回读、恢复与重连结果。',
              'Verify each write, readback, restoration and reconnect result.'
            )}
          </li>
          <li>
            {l(
              '分别提交模拟测试与实机记录，未测项目写明未验证。',
              'Separate simulated tests from hardware records and label untested behavior.'
            )}
          </li>
        </ol>
        <p>
          {l(
            '保留来源说明，不提交无权分发的厂商程序、固件，或包含个人输入与标识的完整抓包。已有代码能运行，不代表所有型号和固件都已验证。',
            'Preserve attribution. Do not submit manufacturer programs or firmware you cannot redistribute, or complete captures containing personal inputs or identifiers. Working code does not establish validation for every model and firmware.'
          )}
        </p>
      </Section>
      <Section id="development" title={l('参与开发', 'Contribute code')}>
        <p>
          {l(
            'Driverless 按功能拆分控件，把通用的设置界面与具体鼠标的通信实现分开。新设备适配应先说明来源与适用型号，再提供只读核对，最后验证逐项修改与回读。',
            'Driverless separates reusable setting controls from device-specific communication. A new adapter should document its sources and applicable models, establish read-only checks, and then verify individual changes and readback.'
          )}
        </p>
        <p>
          {l(
            '界面修改请同时检查中英文、键盘操作和窄屏。设备协议修改需要说明实际测试的型号、固件和连接方式；模拟测试不能代替硬件结果。',
            'For interface changes, check both languages, keyboard use and narrow screens. Protocol changes should state the tested model, firmware and connection type. Simulated tests do not replace hardware results.'
          )}
        </p>
        <p>
          {l(
            '只提交有权使用的代码与资料，并保留来源。当前版本没有固件升级功能。',
            'Contribute code and information you have permission to use, and preserve attribution. The current version does not include firmware updates.'
          )}
        </p>
      </Section>
      <Section id="github" title={l('问题与建议', 'Issues and suggestions')}>
        <p>
          {l(
            '可以在 GitHub 提交问题、资料更正或改进建议。设备名、USB 标识和固件版本通常比单独一句「连接不上」更有用。公开 issue 对所有人可见。',
            'Use GitHub for bug reports, source corrections and improvement suggestions. Device names, USB IDs and firmware versions are more useful than a report that only says a connection failed. Public issues are visible to everyone.'
          )}
        </p>
        <p>
          <Source href="https://github.com/milo417/Driverless/issues">
            {l('打开 GitHub Issues', 'Open GitHub Issues')}
          </Source>
        </p>
      </Section>
    </>
  );
}

function About({ l }: { l: Localize }) {
  return (
    <>
      <Section id="project" title="Driverless">
        <p>
          {l(
            'Driverless 是完全免费的公益项目，希望让更多人直接在浏览器里了解和使用自己的外设。浏览、连接、使用已开放的功能和贡献设备资料都不收费，不需要付费订阅或解锁。',
            'Driverless is a completely free public-interest project that helps people understand and use their peripherals directly in a browser. Browsing, connecting, using available features and contributing device details are free, with no paid subscription or feature unlocks.'
          )}
        </p>
        <p>
          {l(
            'Driverless 是浏览器里的鼠标与 VIA / Vial 键盘工作台，提供设备资料、多品牌驱动和设置控件。适配范围以当前代码、设备身份和验证记录为准。',
            'Driverless is a browser workspace for mice and VIA / Vial keyboards, with sourced device records, drivers for multiple brands and setting controls. Scope is tied to the current code, device identities and validation records.'
          )}
        </p>
        <p>
          {l(
            '虚拟 Scyrox 使用设备控件提供本地演示，连接支持的鼠标后可读取和修改真实设置。未知鼠标保持结构只读，设备上传需确认。项目不隶属于任何鼠标厂商；产品图片、目录记录或上游声明均不代表厂商背书或实机验证。',
            'A virtual Scyrox uses device controls for the local demo, with real settings available after connecting a supported mouse. Unknown mice remain descriptor-only, and uploads require consent. The project is independent of manufacturers; images, catalog records and upstream claims do not establish endorsement or hardware validation.'
          )}
        </p>
        <p>
          <Source href="https://github.com/milo417/Driverless">{l('项目代码', 'Project repository')}</Source>
        </p>
      </Section>
      <Section id="references" title={l('设备与功能资料', 'Device and feature references')}>
        <p>
          {l(
            '设备目录与协议实现分别保留来源。KO-ONE 使用作者既有的固件逆向与实测资料作为研究依据；其他适配器也记录所参考的规范、协议资料和官方应用。',
            'Catalog data and protocol implementations retain separate sources. KO-ONE research includes the author’s firmware reverse engineering and hardware records. Other adapters document their specifications, protocol references and official applications.'
          )}
        </p>
        <ul className="docs-source-list">
          <li>
            <Source href="https://preludia.net/panel/">CRDRAKO panel</Source>
            <span>
              {l(
                '作者在 CRDRAKO 官方授权合作下，为 KO-ONE 制作的测试版 Web 驱动。基于完整固件逆向、内部寄存器与配置参数分析，包含 PAW3950 研究及真实设备的读取、修改、回读和恢复记录。',
                'The author’s test web driver for KO-ONE, developed in an authorized collaboration with CRDRAKO. It is based on complete firmware reverse engineering, internal register and configuration analysis, including PAW3950 research and recorded hardware reads, changes, readback and restoration.'
              )}
            </span>
          </li>
          <li>
            <Source href="https://finalmouse.com/products/ulx-sakura">Finalmouse ULX Sakura</Source>
            <span>
              {l(
                '产品与 ULX 功能资料；配置工具为 ',
                'Product and ULX feature information; configuration utility: '
              )}
              <Source href="https://xpanel.finalmouse.com/">Xpanel</Source>
              {l('。', '.')}
            </span>
          </li>
          <li>
            <Source href="https://www.logitechg.com/en-gb/products/gaming-mice/pro-x-superlight-2-dex.910-007358.html?intsrc=CATF_7085">
              Logitech G
            </Source>
            <span>
              {l(
                '连接方式、回报率与板载功能的产品规格。',
                'Product specifications for connection modes, polling rates and onboard features.'
              )}
            </span>
          </li>
          <li>
            <Source href="https://www.razer.com/technology/razer-focus-x-sensor">Razer</Source>
            <span>
              {l('传感器功能与 DPI 步进比较。', 'Comparison of sensor features and DPI increments.')}
            </span>
          </li>
          <li>
            <Source href="https://www.pixart.com/products-comparison/cn/7/Optical_Mouse_Sensor">
              PixArt
            </Source>
            <span>
              {l('原厂光学鼠标传感器规格。', 'Manufacturer specifications for optical mouse sensors.')}
            </span>
          </li>
          <li>
            <Source href="https://www.nordicsemi.com/Products/nRF52840">Nordic Semiconductor</Source>
            <span>
              {l(
                'MCU、存储与无线接口的硬件资料。',
                'Hardware information on the MCU, storage and wireless interfaces.'
              )}
            </span>
          </li>
          <li>
            <Source href="https://developer.chrome.com/docs/capabilities/hid">WebHID</Source>
            <span>{l('Chrome 的设备接口说明。', 'Chrome documentation for device access.')}</span>
          </li>
          <li>
            <Source href="https://github.com/libratbag/libratbag/tree/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21">
              libratbag
            </Source>
            <span>
              {l(
                'Logitech HID++ 命令、字段与设备标识的固定参考版本。',
                'Pinned Logitech HID++ command, field and device-identity reference.'
              )}
            </span>
          </li>
          <li>
            <Source href="https://github.com/openrazer/openrazer">OpenRazer</Source>
            <span>
              {l(
                'Razer 协议资料，结合公开 USB 记录核对读取字段。',
                'Razer protocol references, checked alongside public USB records.'
              )}
            </span>
          </li>
          <li>
            <Source href="https://docs.qmk.fm/features/rawhid">QMK Raw HID</Source>
            <span>
              {l(
                '与 VIA 官方协议资料共同用于键盘接口和基础命令核对。',
                'Used with VIA’s official protocol material to check keyboard interfaces and basic commands.'
              )}
            </span>
          </li>
        </ul>
      </Section>
      <Section id="images" title={l('产品图片', 'Product images')}>
        <p>
          {l(
            '首页使用以下产品图片，部分图片来自 EloShapes，型号按原产品页标注。',
            'The homepage uses these product images, including images from EloShapes, labeled with the models on their original product pages.'
          )}
        </p>
        <ul className="docs-source-list">
          <li>
            <Source href="https://www.logitechg.com/en-us/shop/p/pro-x-superlight-2-se.910-006628">
              Logitech G PRO X SUPERLIGHT 2 SE
            </Source>
            <span>{l('白色，顶部视图。', 'White, top view.')}</span>
          </li>
          <li>
            <Source href="https://www.razer.com/gaming-mice/Razer-Viper-V3-Pro/RZ01-05120200-R3G1">
              Razer Viper V3 Pro
            </Source>
            <span>{l('白色，顶部视图。', 'White, top view.')}</span>
          </li>
          <li>
            <Source href="https://www.eloshapes.com/mouse/compare?p=pulsar-x2-v3">Pulsar X2 v3</Source>
            <span>{l('EloShapes，透明背景产品图。', 'EloShapes, transparent product image.')}</span>
          </li>
          <li>
            <Source href="https://www.eloshapes.com/mouse/compare?p=wlmouse-beast-x">WLMOUSE Beast X</Source>
            <span>{l('EloShapes，透明背景产品图。', 'EloShapes, transparent product image.')}</span>
          </li>
          <li>
            <Source href="https://www.eloshapes.com/mouse/compare?p=endgame-gear-xm2w-4k">
              Endgame Gear XM2w 4k
            </Source>
            <span>{l('EloShapes，透明背景产品图。', 'EloShapes, transparent product image.')}</span>
          </li>
          <li>
            <Source href="https://www.eloshapes.com/mouse/compare?p=pulsar-x2h">Pulsar X2H</Source>
            <span>{l('EloShapes，透明背景产品图。', 'EloShapes, transparent product image.')}</span>
          </li>
          <li>
            <Source href="https://www.eloshapes.com/mouse/compare?p=wlmouse-sword-x">WLMOUSE Sword X</Source>
            <span>{l('EloShapes，透明背景产品图。', 'EloShapes, transparent product image.')}</span>
          </li>
          <li>
            <Source href="https://www.eloshapes.com/mouse/compare?p=endgame-gear-op1w-4k">
              Endgame Gear OP1w 4k
            </Source>
            <span>{l('EloShapes，透明背景产品图。', 'EloShapes, transparent product image.')}</span>
          </li>
        </ul>
        <p>
          {l(
            '图片与商标属于各自所有者，不属于 Driverless 的代码授权范围。Driverless 未获得这些厂商的赞助、认证或背书。',
            'Images and trademarks belong to their respective owners and are not covered by Driverless’s code license. Driverless is not sponsored, certified or endorsed by these manufacturers.'
          )}
        </p>
        <p>
          <Source href="https://github.com/milo417/Driverless/blob/main/docs/product-image-sources.md">
            {l('查看完整图片来源记录', 'View the full image source record')}
          </Source>
        </p>
      </Section>
    </>
  );
}

function DocumentationContent({ slug = '' }: { slug?: string }) {
  const { locale } = useI18n();
  const l: Localize = (zh, en) => (locale === 'zh' ? zh : en);
  const index = DOC_CHAPTERS.findIndex(chapter => chapter.slug === slug);
  const chapter = DOC_CHAPTERS[index];
  const previous = DOC_CHAPTERS[index - 1];
  const next = DOC_CHAPTERS[index + 1];
  const href = (doc: { slug: DocSlug }) => (doc.slug ? `/docs/${doc.slug}` : '/docs');
  const contents: Record<DocSlug, ReactNode> = {
    '': <GettingStarted l={l} />,
    'how-it-works': <HowItWorks l={l} />,
    'data-and-hosting': <DataAndHosting l={l} />,
    settings: <Settings l={l} />,
    keyboard: <Keyboard l={l} />,
    compatibility: <Compatibility l={l} />,
    privacy: <Privacy l={l} />,
    contributing: <Contributing l={l} />,
    about: <About l={l} />
  };
  return (
    <div className="site-page docs-page" lang={locale === 'zh' ? 'zh-CN' : 'en'}>
      <a className="docs-skip" href="#docs-main">
        {l('跳到正文', 'Skip to content')}
      </a>
      <SiteHeader active="docs" />
      <div className="docs-layout">
        <aside className="docs-sidebar">
          <nav aria-label={l('文档章节', 'Documentation chapters')}>
            {DOC_CHAPTERS.map(item => (
              <a key={item.slug} href={href(item)} aria-current={item.slug === slug ? 'page' : undefined}>
                {item.title[locale]}
              </a>
            ))}
          </nav>
        </aside>
        <main className="docs-main" id="docs-main" tabIndex={-1}>
          <article>
            <header className="docs-heading">
              <h1>{chapter.title[locale]}</h1>
              <p>{chapter.intro[locale]}</p>
            </header>
            <div className="docs-prose">{contents[chapter.slug]}</div>
            <nav className="docs-pagination" aria-label={l('相邻章节', 'Adjacent chapters')}>
              {previous && (
                <a
                  href={href(previous)}
                  aria-label={l(`上一章：${previous.title.zh}`, `Previous: ${previous.title.en}`)}
                >
                  <ArrowLeft size={16} />
                  {previous.title[locale]}
                </a>
              )}
              {next && (
                <a href={href(next)} aria-label={l(`下一章：${next.title.zh}`, `Next: ${next.title.en}`)}>
                  {next.title[locale]}
                  <ArrowRight size={16} />
                </a>
              )}
            </nav>
          </article>
        </main>
      </div>
      <SiteFooter />
    </div>
  );
}

export function Documentation({ slug }: { slug?: string }) {
  return (
    <I18nProvider>
      <DocumentationContent slug={slug} />
    </I18nProvider>
  );
}
