# Driverless 当前部署

当前入口：[https://driverless.click](https://driverless.click)。2026-09-14 已发布：网站 `website-20260914T092111878Z`，Cloudflare Worker `3bd8e640-d823-4dc4-a878-3f58515eb8e9`。页面由欧洲 VPS 渲染，Cloudflare 负责入口和静态资源；首页、Mouse、支持目录、Docs、RSC 与 API 健康检查均已通过。2026-09-07 已发布版本的 Worker 为 `2d364207-69b1-4332-b2d4-b6ea29214d93`，VPS API 为 `api-20260907T235621157Z`；当时的发布、验证、旧代码归档和回退位置见 [发布记录](docs/releases/2026-09-07.md)。

上面两次发布仍使用旧的分开发布脚本（`build-api-release.mjs` / `deploy-vps.mjs` 与旧版 `deploy-website.mjs`）。本文第 4、5 节描述的是之后的发布方式：API 与网站同一个包、同一个提交、同一次切换；该方式尚未在生产执行过。

正式域名为 `driverless.click`。旧 `https://mouselab.preludia.net` 和 `https://mouselab.litheria.workers.dev` 的页面请求以 308 跳转到新域名，保留路径和查询参数；内部 API 和备份路径保留兼容入口。

项目与 GitHub 仓库已由 MouseLab 更名为 Driverless。现有 Worker、VPC、数据库、系统账号、备份文件名及 API 字段保留 `mouselab` / `mouseLabStatus` 内部标识，以兼容已存数据和定时备份。

**PostgreSQL 是唯一的数据库。** SQLite 存储、Cloudflare Sites/D1 预览和旧的 Docker Compose / Caddy 单机部署已从仓库删除；需要查看旧实现时，以提交 `4202507` 之前的 Git 历史为准。

## 1. 生产资源与请求路径

| 部分 | 当前配置 |
| --- | --- |
| Cloudflare Worker | `mouselab`（`worker/edge.ts`），HTTPS 入口、客户端静态资源和同源网关；不在 Cloudflare 执行 SSR |
| 私有后端连接 | Worker `BACKEND` VPC Service binding，服务 `mouselab-api` |
| 隧道 | CX23 上的 `cloudflared`，向 Cloudflare 建立出站连接 |
| VPS | SSH 别名 `CX23`，`hel1-dc2` / `eu-central`，服务器 `2.29.35.88` |
| 发布目录 | `/opt/mouselab/current` → `/opt/mouselab/releases/release-<时间>`，API 与 SSR 来自同一个目录 |
| API 入口 | `mouselab-api`：Node.js 22 运行 `server/vps.mjs`，监听 `127.0.0.1:3000`；处理 API，并把页面请求送到同机 SSR |
| 网站 SSR | `mouselab-website`：Node.js 22 运行 `server/website.mjs`，监听 `127.0.0.1:3001` |
| 数据库 | VPS 上的 PostgreSQL 18，应用专用数据库/角色 |
| 文件存储 | 私有 R2 桶 `mouselab-files`，Worker binding `FILES` |

```text
浏览器
  └─ HTTPS → Cloudflare Worker mouselab
                  ├─ 客户端静态资源
                  ├─ FILES → 私有 R2
                  └─ BACKEND → VPC Service → cloudflared → 127.0.0.1:3000  (mouselab-api)
                                                          ├─ /api/* → server/api.mjs → PostgreSQL
                                                          └─ 页面 → 127.0.0.1:3001  (mouselab-website，同一发布目录)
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

Worker Secrets 与 VPS 的服务环境文件保存凭证，不写入 Git。`/etc/mouselab/api.env` 是 API、数据库迁移和目录导入共用的环境：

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

以上是字段说明，不能原样用示例值启动。管理员与服务密钥至少 32 字符；数据库连接只在后端使用。`WEBSITE_ORIGIN=http://127.0.0.1:3001` 写在 `deployment/mouselab-api.service` 里，不放进环境文件。

**服务密钥默认必须存在。** `PUBLIC_ORIGIN` 不是 `localhost` / `127.0.0.1` 时，`server/vps.mjs` 在缺少 `ORIGIN_SHARED_SECRET`、密钥短于 32 字符或仍是 `REPLACE_` 示例值时拒绝启动。只有本机开发（回环 `PUBLIC_ORIGIN`）可以不设。启动时还会检查数据库：缺少 `DATABASE_URL`，或数据库少了本版本需要的迁移，API 都拒绝启动并提示先运行迁移。

Worker 覆盖客户端伪造的服务认证头，再向 VPS 添加 `x-mouselab-origin-token`；VPS 校验后才信任 Worker 转发的客户端地址，页面请求同样需要该密钥。管理员 API 仍检查独立的 Bearer 管理密钥；写入 API 继续检查精确 Origin。R2 通过 Worker binding 访问，不向浏览器分发存储密钥。细节见 [PostgreSQL 与 API](docs/postgres.md)。

网站 SSR 的 `/etc/mouselab/website.env` 由每次发布从 `api.env` 生成，只包含以下字段，不复制数据库、管理员或备份凭据：

```dotenv
PUBLIC_ORIGIN=https://driverless.click
ORIGIN_SHARED_SECRET=与API一致的服务密钥
BACKEND_ORIGIN=http://127.0.0.1:3000
HOST=127.0.0.1
PORT=3001
```

## 4. 发布：一个包，一个提交

在项目根目录使用 Node.js 22、已有 Cloudflare 登录和 `ssh CX23`：

```sh
npm ci
npm run check:types
npm run deploy:website
```

`deploy:website` 依次执行三步，任何一步失败都会停止，后面的步骤不会运行：

1. **构建**（`npm run build:website`，即 `scripts/build-website-release.mjs`）。在同一个目录 `outputs/release-<时间>/` 里放入 SSR 网站（`dist-website`、`server/website.mjs`）、API（`server/`、`shared/`、`lib/protocol-capture.mjs`、迁移、两份公开目录快照）、两个 systemd 单元，以及它们实际用到的 npm 包（网站的 vinext 外部依赖加上 API 的 `pg`、`zod`）。测试、说明文件、以点开头的文件、source map 和研究资料不会进包。`release.json` 记录构建时的 Git 提交，以及工作区是否有未提交的改动或未跟踪的文件（`git status --porcelain` 非空即算）。打包前会运行两个冒烟检查：原有的网站 SSR 检查，以及 `scripts/smoke-release.mjs`：在一个临时的本机 PostgreSQL 上按发布顺序执行迁移和目录导入，再从这个发布目录启动 API 与网站，运行与生产相同的发布检查。
2. **VPS 发布**（`scripts/deploy-website.mjs`）。只接受干净构建：`release.json` 显示有未提交改动或未跟踪文件，或构建提交与当前 `HEAD` 不一致时直接拒绝，需要提交（或移走未跟踪文件）后重新构建。之后只把这一个 `.tgz` 传到 VPS，并以 root 执行第 5 节的步骤。
3. **Cloudflare 网关**：`wrangler deploy --config wrangler.jsonc --experimental-provision=false`，发布同一次构建产生的客户端资源。

以前的发布会复制上一版 API 目录，再用工作区的 `vps.mjs`、`website-proxy.mjs` 覆盖，API 可能同时运行两个版本的代码。现在 API 和网站永远来自同一个发布目录，两个 systemd 单元的 `WorkingDirectory` 都是 `/opt/mouselab/current`，一次切换同时生效。

需要单独修复网关时，Wrangler 命令必须显式指定源配置，确保只打包网关 Worker 和允许公开的客户端静态资源：

```sh
npx --no-install wrangler deploy --config wrangler.jsonc --experimental-provision=false
```

完成 VPS 与 Worker 两侧发布后，再检查公开健康入口与目录：

```sh
curl --fail https://driverless.click/api/v1/health
curl --fail https://driverless.click/api/v1/compatibility
```

在浏览器打开 `/support` 检查 VPS 返回的服务端 HTML 和目录，再验证设备授权与上报预览。页面能打开只说明服务可达，不代表真实鼠标协议已经适配。

## 5. VPS 上的发布步骤与数据库迁移

`scripts/deploy-website.mjs` 通过 SSH 执行的脚本（`remoteDeployScript`）按以下顺序运行。每一步都写入 `/var/log/mouselab/deploys.log`，带 UTC 时间和发布名：

1. 解包到 `/opt/mouselab/releases/release-<时间>`，属主 `root:mouselab`，其他用户无权限。此时正在运行的服务不受影响。
2. **数据库迁移（显式步骤）**：读取 `/etc/mouselab/api.env`，以 `mouselab` 账号运行 `node server/migrate.mjs`。输出同时追加到 `/var/log/mouselab/migrations.log`：目标数据库（只含主机、端口、库名，不含密码）、已应用与待应用数量、每个迁移文件名和最终结果。所有待应用迁移在**同一个事务**里执行，事务级 advisory lock 防止并发；任何一个失败都会整体回滚，账本 `_mouselab_migrations` 不变。**迁移失败时发布立即以非零状态结束：还没有切换链接、没有改 systemd 单元、没有重启服务，旧版本继续运行。**
3. 导入两份公开目录快照（`node server/import-compatibility.mjs data/upstream/…`），输出同样写入 `migrations.log`。相同快照重复导入返回 `unchanged: true`。失败同样在切换前停止发布。
4. 备份将被替换的文件（两个 systemd 单元、旧的 `mouselab-api.service.d/website.conf`、`website.env`），生成新的 `website.env`，从发布包安装 `mouselab-api.service` 与 `mouselab-website.service`，删除旧的 `website.conf`（`WEBSITE_ORIGIN` 已在 API 单元里）。
5. 把 `/opt/mouselab/current` 指向新目录，`systemctl daemon-reload`，启用并重启 `mouselab-api` 与 `mouselab-website`。
6. 运行发布包里的 `node server/release-check.mjs`：网站根页面返回 `Driverless`，API 健康检查返回 `ok: true`，经 API 入口取得的 `/support` 服务端页面包含目录分组（`compatibility-brand-group`，只有目录数据真正从 API 取回并渲染时才出现）。每项最多重试 20 次、间隔 0.5 秒，输出不包含密钥。
7. 第 4 步之后的任何失败（包括发布检查）都会触发回退：恢复原来的链接和第 4 步备份的文件、`daemon-reload`、重启两个服务，并以非零状态结束。成功时删除上传的包，日志记录 `release … is live`。

**应用回退不等于数据库回退。** 迁移已提交、目录已导入、用户数据都不会随链接恢复。因此迁移必须对上一版本兼容（只增加表、列、约束，删除与改名分两次发布进行）。API 启动时只检查“本版本需要的迁移是否都已应用”，数据库比代码新（回退后的旧版本）时仍可启动。发布前应准备有效数据库备份；不兼容的数据迁移需要单独的恢复方案。

需要单独查看或执行迁移时（例如在维护窗口先迁移）：

```sh
ssh CX23 'tail -n 50 /var/log/mouselab/migrations.log /var/log/mouselab/deploys.log'
# 在 VPS 的当前发布目录内，以服务账号执行：
#   set -a; . /etc/mouselab/api.env; set +a; cd /opt/mouselab/current
#   runuser -u mouselab --preserve-environment -- node server/migrate.mjs
```

本地对任意数据库执行同一步骤：`DATABASE_URL=… npm run db:migrate`。

默认 SSH 别名为 `CX23`；更换已授权服务器时可设置 `MOUSELAB_SSH_HOST`。检查状态可以使用：

```sh
ssh CX23 'systemctl is-active mouselab-api mouselab-website mouselab-tunnel; readlink /opt/mouselab/current'
```

不要输出或粘贴 `/etc/mouselab/api.env` 的内容。

**从旧布局第一次发布时**：旧的 `/opt/mouselab/website-current`、`/opt/mouselab/website-releases/` 和 `/opt/mouselab/releases/` 下的 `api-*`、`gateway-*` 目录不会被删除，新单元不再使用它们；回退会恢复旧单元，因此旧布局仍能直接回到上一版本。确认新发布稳定后再手动清理这些旧目录。部署脚本从未在生产运行过，第一次发布应有人在场观察 `deploys.log`。

## 6. GitHub CI 与手动发布

[私有仓库](https://github.com/milo417/Driverless) 中已提供：

- `CI`：push/PR 验证类型、网站与发布包构建（含上面的发布冒烟检查）、HTML、API/UI/Worker 边界测试；数据库测试使用工作流里的临时 PostgreSQL 18 服务（`TEST_DATABASE_URL`）。
- `Deploy frontend manually`：仅手动触发，对所选版本通过 CI 后运行同样的 `build:website` 与 `deploy-website.mjs`（因此也执行数据库迁移），再部署匹配的 Cloudflare Worker 与静态资源。

GitHub 专用 Cloudflare 与 SSH secrets 尚未完成实跑验权，因此不能宣称 GitHub 发布链路已经运行成功。本次发布仍从本机进行；工作流已支持受限部署账号、专用密钥和固定 host key，配置后需单独验证。权限与启用步骤见 [GitHub Actions](docs/github-actions.md)。

## 7. 备份与恢复

生产数据库是 PostgreSQL，使用 `pg_dump --format=custom` 生成一致性备份，并通过私有备份通道存入 R2。当前 Worker 备份入口的单文件上限为 **32 MiB（33,554,432 字节）**，超过上限会拒绝上传并使备份失败；应监控失败结果，数据库增长后再调整上传方式和限制，不能把失败当作已经备份。每日任务、保留策略、凭证配置和隔离恢复演练以 [备份与恢复说明](docs/backups.md) 及服务器 timer 实际状态为准。

管理员 JSON 导出不能代替数据库备份。R2 桶保持私有，诊断包和数据库备份不设公开下载域名。

## 8. 本地开发与测试

`npm run dev:local`（`npm run dev` 是同一命令）启动页面与 API，默认地址 `http://127.0.0.1:4173`。启动器在 `.mouselab-local/postgres` 运行一个本机 PostgreSQL 18（首次启动时创建，之后保留数据），执行与发布相同的迁移和目录导入，然后启动 `server/vps.mjs`。它显式替换继承的 `DATABASE_URL`，清空 `ORIGIN_SHARED_SECRET`，设置 `API_ONLY=0`；本地数据库只监听 `127.0.0.1`，与生产 PostgreSQL 不同步。旧的 `.mouselab-local/mouselab.sqlite` 不再读取，数据不会自动迁移，需要时自行删除。

测试不需要任何准备：`npm test`、`node --test server/*.test.mjs` 或 `node scripts/verify.mjs` 里的数据库测试，每个测试进程按需启动一个临时 PostgreSQL，每个测试数据库是一个随机 schema，结束后删除服务器和数据目录。设置 `TEST_DATABASE_URL` 时改用该服务器（CI 的临时 PostgreSQL 18 服务），同样按 schema 隔离；不要把它指向生产库。

**为什么用 embedded-postgres。** 本地与测试的 PostgreSQL 来自 npm 开发依赖 [`embedded-postgres`](https://github.com/leinelissen/embedded-postgres)：它附带各平台的真实 PostgreSQL 18 二进制（macOS arm64 约 140 MB，Linux x64 约 60 MB，只安装当前平台的一份），作为子进程运行，创建并启动一个临时库约 1 秒（机器首次运行、磁盘缓存为空时实测约 5 秒），不需要 Docker 或系统安装。生产代码仍只有一条路径：`server/postgres.mjs` 通过 `pg` 驱动连接普通的 `DATABASE_URL`，本地、测试和生产走同一段代码。评估过的另外两种方式：

- **PGlite + `@electric-sql/pglite-socket`**（进程内 WASM PostgreSQL，`pg` 驱动可以直接连）：它只有一个后端连接，socket 服务按单条协议消息在连接之间交替执行。实测真实集成测试并发上报时报 `portal "" does not exist`，另一个并发事务的最小复现直接挂起；即使修好，也测不到真实的并发事务。因此不采用。
- **Docker 数据库**（`postgres:18` 容器）：需要 Docker 守护进程在运行，否则 `npm test` 直接失败；开发机上 Docker Desktop 当前就没有运行。CI 已经用 GitHub 的 PostgreSQL 服务容器，本地不需要再依赖 Docker。

限制：PostgreSQL 不能以 root 运行（CI 与开发机都是普通用户）；二进制只覆盖 macOS、Linux 常见架构和 Windows x64。

Cloudflare 网关的开发入口 `npm run dev:edge` 使用远程 `BACKEND` binding 时可以调用真实 VPC 服务，测试提交前应确认调用目标。当前公开入口是 `worker/edge.ts`，HTML 由 VPS SSR 生成，生产数据源是 VPS PostgreSQL，没有使用 Supabase 或 D1。
