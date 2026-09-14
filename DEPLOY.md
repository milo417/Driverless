# Driverless 当前部署

当前入口：[https://driverless.click](https://driverless.click)。2026-09-07 新版已从本机发布：Worker `2d364207-69b1-4332-b2d4-b6ea29214d93`，VPS API `api-20260907T235621157Z`。包含新版工作台、完整目录、九章中英文 Docs 和透明品牌标志；新增 PostgreSQL 功能证据迁移已应用。发布、验证、旧代码归档和回退位置见 [本次发布记录](docs/releases/2026-09-07.md)。

此前的 [GitHub CI](https://github.com/milo417/Driverless/actions/runs/34022596950) 对应旧基础版本。手动前端发布仍待配置 GitHub 专用 Cloudflare token；本次实际使用已有本机登录完成。

2026-09-06 验证：线上目录 SSR、接口和 HTTPS 正常；本地及 GitHub 的 32 项测试通过；私有 R2 备份经重新下载校验并恢复出全部 589 条目录记录。该次基础部署的 Worker 版本为 `144ff8c7-73ae-4379-8a6b-239decb3f7b7`；后续品牌与双语更新以 Git 提交及 Cloudflare 发布历史为准。

正式域名为 `driverless.click`。旧 `https://mouselab.preludia.net` 和 `https://mouselab.litheria.workers.dev` 的页面请求以 308 跳转到新域名，保留路径和查询参数；内部 API 和备份路径保留兼容入口。

项目与 GitHub 仓库已由 MouseLab 更名为 Driverless。现有 Worker、VPC、数据库、系统账号、备份文件名及 API 字段保留 `mouselab` / `mouseLabStatus` 内部标识，以兼容已存数据和定时备份。

## 1. 生产资源与请求路径

| 部分 | 当前配置 |
| --- | --- |
| Cloudflare Worker | `mouselab`，前端静态资源、SSR、同源 API 入口 |
| 目录 SSR | `/devices`，在服务端读取 VPS 目录数据并生成 HTML |
| 私有后端连接 | Worker `BACKEND` VPC Service binding，服务 `mouselab-api` |
| 隧道 | CX23 上的 `cloudflared`，向 Cloudflare 建立出站连接 |
| VPS | SSH 别名 `CX23`，服务器 `2.29.35.88` |
| 后端进程 | Node.js 22，监听 `127.0.0.1:3000`，`API_ONLY=1` |
| 数据库 | VPS 上的 PostgreSQL 18，应用专用数据库/角色 |
| 文件存储 | 私有 R2 桶 `mouselab-files`，Worker binding `FILES` |

```text
浏览器
  └─ HTTPS → Cloudflare Worker mouselab
                  ├─ 静态资源 / SSR 页面
                  ├─ FILES → 私有 R2
                  └─ BACKEND → VPC Service → cloudflared → 127.0.0.1:3000
                                                          └─ Node API → PostgreSQL
```

页面初始渲染和浏览器后续交互都通过 Worker 的同源 `/api/*` 入口调用后端。VPS 不需要暴露公网 3000 或 PostgreSQL 端口。WebHID 仅在用户浏览器与本机设备间通信，SSR 不连接用户鼠标。

## 2. 数据状态

已导入两种独立来源：

- `openmouse-mouse-protocol`：340 条 OpenMouse 公开目录记录，固定 Git 提交并记录来源文件。
- `vendor-public-catalog`：249 条厂商公开网页/JSON 候选，使用输入快照 SHA-256 revision。

合计 **589 条来源记录**，不是 589 款独立型号，也不是 589 款已适配鼠标。重复来源、接收器、固件 PID、键盘和演示身份分别保留。8 条上游身份来自协议回复，不能作为 USB PID 直接匹配；厂商资料还包含多型号共用 VID/PID 的情况。

所有记录均保持 `mouseLabStatus: "catalog-only"`。上游的 16 条明确验证声明是上游的证据，不是 Driverless 的实机验证。这描述来源目录的状态。当前网页另按精确 USB 身份提供实验性只读、部分 Logitech 当前 DPI/回报率调节和 VIA 单键修改，并不会把来源验证直接当作 Driverless 实机验收。运行时补入 7 条适配器记录后，界面显示 596 条记录；源数据库仍为 589 条。

公开目录放在 `compatibility_sources`、`compatibility_devices`、`compatibility_identifiers`；真实用户上报与人工审核放在 `reports`、`devices`、`review_events`。导入不会修改用户上报次数或把候选提升为已验证。具体 schema、复现和授权记录见 [公开数据说明](docs/upstream-data.md)。

## 3. 配置位置与信任关系

`wrangler.jsonc` 保存非秘密配置：Worker、账户、VPC Service、R2 binding、`PUBLIC_ORIGIN` 和后端请求 origin。`PUBLIC_ORIGIN` 必须为当前准确的 HTTPS origin，无路径和末尾斜杠。

Worker Secrets 与 VPS 的 `/etc/mouselab/api.env` 保存服务凭证，不写入 Git。生产 API 环境包含：

```dotenv
DATABASE_URL=postgresql://mouselab:数据库密码@127.0.0.1:5432/mouselab
PUBLIC_ORIGIN=https://driverless.click
ADMIN_TOKEN=独立管理员随机密钥
RATE_LIMIT_SALT=独立随机盐值
ORIGIN_SHARED_SECRET=与Worker一致的独立服务密钥
API_ONLY=1
HOST=127.0.0.1
PORT=3000
```

以上是字段说明，不能原样用示例值启动。管理员与服务密钥至少 32 字符；数据库连接只在后端使用。

Worker 覆盖客户端伪造的服务认证头，再向 VPS 添加 `x-mouselab-origin-token`；VPS 校验后才信任 Worker 转发的客户端地址。管理员 API 仍检查独立的 Bearer 管理密钥；写入 API 继续检查精确 Origin。R2 通过 Worker binding 访问，不向浏览器分发存储密钥。细节见 [PostgreSQL 与 API](docs/postgres.md)。

## 4. 从本机发布前端

在项目根目录使用 Node.js 22 和已有 Cloudflare 登录：

```sh
npm ci
npm run check:types
npm run deploy:edge
```

`deploy:edge` 先执行 `npm run build:edge`，用 `vite.edge.config.ts` 生成真正的 SSR Worker 和浏览器资源，再执行 Wrangler 发布。Vite 生成部署配置跳转，Wrangler 会使用对应的构建输出。

这条入口不会将 `dist-vps` 当作生产 SSR 产物。不要用旧 Sites 发布入口替换当前 Worker 配置。发布后可检查公开健康入口与目录：

```sh
curl --fail https://driverless.click/api/v1/health
curl --fail https://driverless.click/api/v1/compatibility
```

在浏览器打开 `/devices` 检查服务端内容和分页，再验证设备授权与上报预览。页面能打开只说明服务可达，不代表真实鼠标协议已经适配。

## 5. 从本机发布 VPS API

生产 API 由 `deployment/mouselab-api.service` 管理，隧道配置对应 `deployment/mouselab-tunnel.service`。当前发布使用本地 `ssh CX23` 的管理入口；不把现有 root 私钥加入 GitHub。

准备发布依赖并生成独立 API 包：

```sh
npm ci --prefix deployment/api --omit=dev --no-audit --no-fund
node scripts/build-api-release.mjs
node scripts/deploy-vps.mjs
```

构建脚本复制 `server`、`shared`、迁移、公开数据及 API 依赖到 `outputs/api-*.tgz`。发布脚本上传到服务器，再执行：

1. 解包到 `/opt/mouselab/releases/<release>`。
2. 读取 `/etc/mouselab/api.env`，以 `mouselab` 运行账号导入两个目录来源。
3. 切换 `/opt/mouselab/current`，重启 `mouselab-api`。
4. 用服务凭证执行本地健康检查；失败时恢复之前的应用链接并重启。

数据库迁移按记录执行；目录导入先完整校验，在事务中替换对应来源，重复文件可幂等处理。**应用链接回退不等于数据库回退**：目录导入、已提交迁移和用户数据不会随 symlink 自动恢复。发布前应准备有效数据库备份；不兼容的数据迁移需要单独的恢复方案。

默认 SSH 别名为 `CX23`；更换已授权服务器时可设置 `MOUSELAB_SSH_HOST`。检查状态可以使用：

```sh
ssh CX23 'systemctl is-active mouselab-api mouselab-tunnel'
```

不要输出或粘贴 `/etc/mouselab/api.env` 的内容。

## 6. GitHub CI 与手动发布

[私有仓库](https://github.com/milo417/Driverless) 中已提供：

- `CI`：push/PR 验证类型、VPS 构建、现有预览 HTML 测试构建、全部 Node 测试、临时 PostgreSQL 18 和生产 SSR 构建。
- `Deploy frontend manually`：仅手动触发，对所选版本通过 CI 后部署 Worker。

GitHub 专用 `CLOUDFLARE_API_TOKEN` 尚未设置，因此不能宣称 GitHub 发布链路已经运行成功。本机 Cloudflare 登录与 GitHub token 是不同凭证。VPS 发布仍从本机进行；建立受限部署账号和固定 host key 后再接入 SSH CI。权限与启用步骤见 [GitHub Actions](docs/github-actions.md)。

## 7. 备份与恢复

生产数据库是 PostgreSQL，使用 `pg_dump --format=custom` 生成一致性备份，并通过私有备份通道存入 R2。当前 Worker 备份入口的单文件上限为 **32 MiB（33,554,432 字节）**，超过上限会拒绝上传并使备份失败；应监控失败结果，数据库增长后再调整上传方式和限制，不能把失败当作已经备份。每日任务、保留策略、凭证配置和隔离恢复演练以 [备份与恢复说明](docs/backups.md) 及服务器 timer 实际状态为准。

`server/backup.mjs` 仅用于本地/历史 SQLite，不能备份生产 PostgreSQL。管理员 JSON 导出也不能代替数据库备份。R2 桶保持私有，诊断包和数据库备份不设公开下载域名。

## 8. 本地环境与历史方案

`npm run dev:local` 保留轻量 SPA + SQLite 开发入口，默认地址为 `http://127.0.0.1:4173`。启动器显式清空继承的 `DATABASE_URL` 和 `ORIGIN_SHARED_SECRET`，并设置 `API_ONLY=0`，固定走本地 SQLite 与页面服务。本地开发数据库与生产 PostgreSQL 不自动同步。

`npm run dev:edge` 使用生产式 Worker 配置，其中远程 `BACKEND` binding 可以调用真实 VPC 服务。它不等于 SQLite 本地模式，测试提交前应确认调用目标。

旧的 Docker Compose / Caddy / SQLite 部署说明保存在 [历史替代部署](docs/legacy-vps-sqlite.md)。Sites/D1、`worker/index.ts` 和默认 Vite 配置目前只保留历史预览和构建测试用途；当前生产前端入口是 `worker/edge.ts`，生产数据源是 VPS PostgreSQL，没有使用 Supabase 或 D1。
