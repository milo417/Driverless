# Driverless

多品牌鼠标配置工作台：用户在浏览器中识别鼠标、查询设备资料、体验完整配置控件，并主动上报未知设备。已上线 [Driverless](https://driverless.click)；[设备目录](https://driverless.click/devices) 由 Cloudflare Worker 服务端渲染。

**当前有 589 条来源资料，尚无真实鼠标配置写入驱动。** 340 条来自 OpenMouse 公开目录，249 条来自厂商公开网页配置。同一鼠标可能有有线、接收器、固件或不同来源记录，不能把行数当成已适配型号数。上游验证声明与 Driverless 实机验证分开保存。

## 当前架构

```text
浏览器 → Cloudflare Worker：静态资源、SSR、同源 /api
                         ↓ BACKEND VPC Service
                 Cloudflare Tunnel → CX23 VPS
                         ↓ 127.0.0.1:3000
                  Node.js 22 API → PostgreSQL 18

Cloudflare Worker → 私有 R2：文件与备份
浏览器 → WebHID → 用户本机鼠标或 USB 接收器
```

Cloudflare 处理页面和入口；VPS 保存结构化业务数据。鼠标授权和未来的协议通信发生在用户电脑上，服务器不接收鼠标移动数据。R2 是对象存储，不代替 PostgreSQL。

## 已实现与边界

- WebHID 设备授权、只读 HID 结构采集、多接口选择和断开提示。
- 上报前的完整 JSON 预览与用户确认；字段白名单、大小限制、幂等提交和指纹归并。
- 公开目录查询、来源追踪、上游验证状态、共享 VID/PID 的多候选关系。
- 独立的用户上报、管理员审核、测试证据及审核历史。
- PostgreSQL 迁移和事务；Worker 到 VPS 的私有隧道与服务认证；私有 R2 备份通道。
- 界面支持中文和英文，首次按浏览器语言选择，可在右上角切换并记住偏好。切换语言保留设备连接、筛选和表单输入，原始设备数据不翻译。
- 独立首页、配置工作台 `/app`、设备目录 `/devices` 与六章中英文文档 `/docs`；官方产品照片及来源署名。
- 完整本地配置演示 `/app?demo=1`：DPI 档位、回报率、LOD、Motion Sync、直线修正、去抖、按键映射、宏步骤、RGB 与休眠设置。
- 演示草稿校验、修改对照、撤销、恢复默认值与 JSON 导出。宏仅编辑，不在电脑上执行；配置刷新后重置。
- 独立能力模型按功能描述范围和状态；KO-ONE、ULX Sakura 提供待验证能力清单，不填入虚构实机读数。

实机参数读取、设置写入和固件更新尚未接入；目前可操作控件用于本地演示。识别设备或导入公开资料不会自动启用硬件写入。本轮没有真实鼠标测试；上游目录与厂商声明也不能代替实机验证。功能拆分与芯片、固件、接收器差异见 [能力调研](docs/mouse-capabilities-research.md)，照片与字体依据见 [素材来源](docs/product-image-sources.md) 和 [设计参考](docs/design-reference-notes.md)。来源与许可证记录见 [公开数据导入](docs/upstream-data.md) 和 [厂商网页研究](docs/vendor-sources.md)。

## 本地开发

需要 Node.js 22.13 或更新的 Node.js 22 版本：

```sh
npm ci
npm run dev:local
```

默认地址 `http://127.0.0.1:4173`；页面与 API 同源，两个服务仅监听本机。启动器固定使用 SQLite：`.mouselab-local/mouselab.sqlite`，并显式清除继承的 `DATABASE_URL`、服务认证配置，关闭 API-only 模式。本地数据库不会自动与线上同步。

启动器使用临时管理员密钥，不读取线上部署密钥。可通过 `MOUSELAB_DEV_PORT` 固定本地端口。需要将公开目录导入本地 SQLite 时执行：

```sh
DATABASE_URL= DB_PATH=.mouselab-local/mouselab.sqlite node server/import-compatibility.mjs data/upstream/openmouse-catalog.json
DATABASE_URL= DB_PATH=.mouselab-local/mouselab.sqlite node server/import-compatibility.mjs data/upstream/vendor-catalog.json
```

上述导入命令也显式清空 `DATABASE_URL`，确保选择本地 SQLite。它们只更新对应来源目录，不伪造用户报告或验证状态。生产 SSR 开发入口为 `npm run dev:edge`；该配置的远程 `BACKEND` binding 会使用已配置的 Cloudflare VPC 服务，不能把它视为完全离线环境。

## 构建、验证和发布

```sh
npm run check:types
npm run build:vps
npx vinext build
node --test server/*.test.mjs tests/*.test.mjs
npm run build:edge
```

现有预览 HTML 测试仍依赖 `vinext build` 生成的 `dist/server/index.js`。PostgreSQL 集成测试需要专用 `TEST_DATABASE_URL`，未提供时会明确跳过；GitHub CI 配置了临时 PostgreSQL 18 来运行这些测试。

前端从本机发布：`npm run deploy:edge`。后端使用 `scripts/build-api-release.mjs` 和 `scripts/deploy-vps.mjs`。GitHub 的 CI 与手动前端部署工作流已写好，专用 `CLOUDFLARE_API_TOKEN` 尚未配置；当前线上版本由本机部署。详见 [部署说明](DEPLOY.md)、[GitHub Actions](docs/github-actions.md) 和 [备份与恢复](docs/backups.md)。

## 主要文件

| 位置 | 用途 |
| --- | --- |
| `app/page.tsx`, `components/site/` | 首页、共享导航与中英文文档 |
| `app/app/page.tsx`, `components/mouse-controls/`, `lib/mouse-config.ts` | 配置工作台、可复用控件与能力校验 |
| `app/devices/page.tsx` | 设备目录 SSR 页面与服务端搜索 |
| `components/device-panel.tsx`, `lib/hid.ts` | 浏览器授权、HID 结构与上报预览 |
| `worker/edge.ts`, `wrangler.jsonc` | Cloudflare SSR、API 代理、VPC 与 R2 bindings |
| `server/api.mjs`, `server/vps.mjs` | 共用业务 API 与 VPS HTTP 服务 |
| `server/postgres.mjs`, `server/migrations/postgres/` | 生产数据库适配与迁移 |
| `server/sqlite.mjs` | 本地开发和历史单机方案 |
| `server/compatibility.mjs`, `data/upstream/` | 可追溯的公开来源目录 |
| `deployment/`, `scripts/deploy-vps.mjs` | VPS 服务和发布入口 |
| `.github/workflows/` | CI 与手动前端部署 |

旧 Sites/D1、`worker/index.ts` 和默认 Vite 配置目前保留为历史预览/构建测试入口，不参与当前生产数据链路。旧 Docker Compose + SQLite 方案见 [历史替代部署](docs/legacy-vps-sqlite.md)。
