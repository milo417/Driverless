# Driverless 当前部署

当前入口：[https://driverless.click](https://driverless.click)。2026-09-14 已发布：网站 `website-20260914T091301236Z`，Cloudflare Worker `58d75331-4a73-44ae-b3e3-45a2e9d38935`。页面由欧洲 VPS 渲染，Cloudflare 负责入口和静态资源；首页、Mouse、支持目录、Docs、RSC 与 API 健康检查均已通过。2026-09-07 已发布版本的 Worker 为 `2d364207-69b1-4332-b2d4-b6ea29214d93`，VPS API 为 `api-20260907T235621157Z`；当时的发布、验证、旧代码归档和回退位置见 [发布记录](docs/releases/2026-09-07.md)。

此前的 [GitHub CI](https://github.com/milo417/Driverless/actions/runs/34022596950) 对应旧基础版本。2026-09-07 的发布实际使用已有本机 Cloudflare 登录；GitHub 专用部署凭据当时尚未配置。

2026-09-06 验证：线上目录 SSR、接口和 HTTPS 正常；本地及 GitHub 的 32 项测试通过；私有 R2 备份经重新下载校验并恢复出全部 589 条目录记录。该次基础部署的 Worker 版本为 `144ff8c7-73ae-4379-8a6b-239decb3f7b7`；后续品牌与双语更新以 Git 提交及 Cloudflare 发布历史为准。

正式域名为 `driverless.click`。旧 `https://mouselab.preludia.net` 和 `https://mouselab.litheria.workers.dev` 的页面请求以 308 跳转到新域名，保留路径和查询参数；内部 API 和备份路径保留兼容入口。

项目与 GitHub 仓库已由 MouseLab 更名为 Driverless。现有 Worker、VPC、数据库、系统账号、备份文件名及 API 字段保留 `mouselab` / `mouseLabStatus` 内部标识，以兼容已存数据和定时备份。

## 1. 生产资源与请求路径

| 部分 | 当前配置 |
| --- | --- |
| Cloudflare Worker | `mouselab`，HTTPS 入口、客户端静态资源和同源网关；不在 Cloudflare 执行 SSR |
| 网站 SSR | CX23 上的 Node.js 22 进程，监听 `127.0.0.1:3001` |
| 私有后端连接 | Worker `BACKEND` VPC Service binding，服务 `mouselab-api` |
| 隧道 | CX23 上的 `cloudflared`，向 Cloudflare 建立出站连接 |
| VPS | SSH 别名 `CX23`，`hel1-dc2` / `eu-central`，服务器 `2.29.35.88` |
| API 入口 | Node.js 22，监听 `127.0.0.1:3000`；处理 API，并把页面请求送到同机 SSR |
| 数据库 | VPS 上的 PostgreSQL 18，应用专用数据库/角色 |
| 文件存储 | 私有 R2 桶 `mouselab-files`，Worker binding `FILES` |

```text
浏览器
  └─ HTTPS → Cloudflare Worker mouselab
                  ├─ 客户端静态资源
                  ├─ FILES → 私有 R2
                  └─ BACKEND → VPC Service → cloudflared → 127.0.0.1:3000
                                                          ├─ /api/* → Node API → PostgreSQL
                                                          └─ 页面 → SSR 127.0.0.1:3001
```

页面 HTML 在欧洲 CX23 VPS 上渲染；Cloudflare 提供静态资源并作为所有页面和 API 请求的公开入口。VPS 不需要暴露公网 3000、3001 或 PostgreSQL 端口。WebHID 仅在用户浏览器与本机设备间通信，SSR 不连接用户鼠标。

## 2. 数据状态

已导入两种独立来源：

- `openmouse-mouse-protocol`：345 条 OpenMouse 公开目录记录，固定 Git 提交并记录来源文件。
- `vendor-public-catalog`：249 条厂商公开网页/JSON 候选，使用输入快照 SHA-256 revision。

合计 **594 条来源记录**，不是 594 款独立型号，也不是 594 款已适配鼠标。重复来源、接收器、固件 PID、键盘和演示身份分别保留。10 条 OpenMouse 上游身份来自协议回复，不能作为 USB PID 直接匹配；厂商资料还包含多型号共用 VID/PID 的情况。

来源记录保持 `mouseLabStatus: "catalog-only"`。上游的 16 条明确验证声明是上游证据，不是 Driverless 的实机验证。目录视图还补入 318 条仅来自当前适配器注册表的型号/身份记录，再按产品归并为 **530 个目录组**：301 个支持、2 个只读、227 个暂未接入。补入记录不会写回 594 条来源数据，也不会把上游验证直接当作 Driverless 实机验收。

公开目录放在 `compatibility_sources`、`compatibility_devices`、`compatibility_identifiers`；真实用户上报与人工审核放在 `reports`、`devices`、`review_events`。导入不会修改用户上报次数或把候选提升为已验证。具体 schema、复现和授权记录见 [公开数据说明](docs/upstream-data.md)。

## 3. 配置位置与信任关系

`wrangler.jsonc` 保存非秘密配置：Worker、账户、VPC Service、R2 binding、`PUBLIC_ORIGIN` 和后端请求 origin。`PUBLIC_ORIGIN` 必须为当前准确的 HTTPS origin，无路径和末尾斜杠。

Worker Secrets 与 VPS 的服务环境文件保存凭证，不写入 Git。生产 API 环境包含数据库、管理员、限流与服务认证配置：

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

网站 SSR 使用单独的环境文件，只包含以下字段，不复制数据库、管理员或备份凭据：

```dotenv
PUBLIC_ORIGIN=https://driverless.click
ORIGIN_SHARED_SECRET=与API一致的服务密钥
BACKEND_ORIGIN=http://127.0.0.1:3000
HOST=127.0.0.1
PORT=3001
```

## 4. 从本机发布网站与 Cloudflare 入口

在项目根目录使用 Node.js 22 和已有 Cloudflare 登录：

```sh
npm ci
npm run check:types
npm run deploy:website
```

`deploy:website` 先运行 `build:website`，只打包 SSR 运行依赖和客户端资源，并排除 `.git`、研究资料、测试、环境文件、source map 以及公开/客户端的构建 manifest。SSR 启动所需的 server、RSC 与 SSR manifest 保留在运行包中。随后 `scripts/deploy-website.mjs` 上传到 CX23 的版本目录，检查网站服务和本机健康入口后原子切换 symlink；检查失败会恢复上一版网站链接。VPS 验证成功后，命令才会用显式 `wrangler.jsonc` 发布匹配的 Cloudflare 网关和客户端资源。

Cloudflare 构建不再包含 SSR 运行时。`npm run build:edge` 保留为 `build:website` 的兼容别名。需要单独修复网关时，Wrangler 命令必须显式指定源配置，确保只打包网关 Worker 和允许公开的客户端静态资源：

```sh
npx --no-install wrangler deploy --config wrangler.jsonc --experimental-provision=false
```

完成 VPS 与 Worker 两侧发布后，再检查公开健康入口与目录：

```sh
curl --fail https://driverless.click/api/v1/health
curl --fail https://driverless.click/api/v1/compatibility
```

在浏览器打开 `/support` 检查 VPS 返回的服务端 HTML 和目录，再验证设备授权与上报预览。页面能打开只说明服务可达，不代表真实鼠标协议已经适配。

## 5. 从本机发布 VPS API

生产 API 由 `deployment/mouselab-api.service` 管理，网站 SSR 使用独立服务，隧道配置对应 `deployment/mouselab-tunnel.service`。当前发布使用本地 `ssh CX23` 的管理入口；不把现有 root 私钥加入 GitHub。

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

- `CI`：push/PR 验证类型、网站 SSR 构建、HTML、API/UI/Worker 边界测试和临时 PostgreSQL 18。
- `Deploy frontend manually`：仅手动触发，对所选版本通过 CI 后先发布并验证 VPS 网站，再部署匹配的 Cloudflare Worker 与静态资源。

GitHub 专用 Cloudflare 与 SSH secrets 尚未完成实跑验权，因此不能宣称 GitHub 发布链路已经运行成功。本次发布仍从本机进行；工作流已支持受限部署账号、专用密钥和固定 host key，配置后需单独验证。权限与启用步骤见 [GitHub Actions](docs/github-actions.md)。

## 7. 备份与恢复

生产数据库是 PostgreSQL，使用 `pg_dump --format=custom` 生成一致性备份，并通过私有备份通道存入 R2。当前 Worker 备份入口的单文件上限为 **32 MiB（33,554,432 字节）**，超过上限会拒绝上传并使备份失败；应监控失败结果，数据库增长后再调整上传方式和限制，不能把失败当作已经备份。每日任务、保留策略、凭证配置和隔离恢复演练以 [备份与恢复说明](docs/backups.md) 及服务器 timer 实际状态为准。

`server/backup.mjs` 仅用于本地/历史 SQLite，不能备份生产 PostgreSQL。管理员 JSON 导出也不能代替数据库备份。R2 桶保持私有，诊断包和数据库备份不设公开下载域名。

## 8. 本地环境与历史方案

`npm run dev:local` 保留轻量 SPA + SQLite 开发入口，默认地址为 `http://127.0.0.1:4173`。启动器显式清空继承的 `DATABASE_URL` 和 `ORIGIN_SHARED_SECRET`，并设置 `API_ONLY=0`，固定走本地 SQLite 与页面服务。本地开发数据库与生产 PostgreSQL 不自动同步。

Cloudflare 网关的开发入口使用远程 `BACKEND` binding 时可以调用真实 VPC 服务。它不等于 SQLite 本地模式，测试提交前应确认调用目标。

旧的 Docker Compose / Caddy / SQLite 部署说明保存在 [历史替代部署](docs/legacy-vps-sqlite.md)。Sites/D1、`worker/index.ts` 和默认 Vite 配置目前只保留历史预览和构建测试用途；当前公开入口是 `worker/edge.ts`，HTML 由 VPS SSR 生成，生产数据源是 VPS PostgreSQL，没有使用 Supabase 或 D1。
