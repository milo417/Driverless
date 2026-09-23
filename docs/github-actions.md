# GitHub 构建与部署

提交中提供 CI、手动部署和研究工作流。本文描述代码中的流程与配置，不代表已在 GitHub 设置 Secrets、执行部署或完成生产验权。

## 已配置的流程

| 工作流 | 触发方式 | 内容 |
| --- | --- | --- |
| `CI` | 推送到 `main`、pull request，或被手动部署工作流调用 | Node.js 22、锁文件安装、TypeScript、VPS 网站构建、HTML/API/UI/Worker 边界测试和 PostgreSQL 18 集成测试 |
| `Deploy frontend manually` | 仅 `workflow_dispatch` | 对所选版本先执行完整 CI，再发布并验证 VPS 网站，最后部署匹配的 Cloudflare 静态资源与网关 Worker |
| `Protocol research` | 相关 PR、手动运行或每周调度；没有 push 触发 | 先核对已提交派生快照，再对 `research/protocols` 做类型检查并运行全部 `research/tests`（`npm run test:research`）；公开来源刷新保持独立 |

`CI` 调用与本地相同的 `node scripts/verify.mjs --shard=N/4`。排序后的全部 `server/*.test.mjs` 和 `tests/*.test.mjs` 以索引取模分片，每个文件恰好进入一片，`research/tests` 不在其中；4 片最多并行 2 片，每片最多并行 2 个文件。每片都保留类型检查、VPS 客户端、SSR 运行包和 Wrangler dry-run，25 分钟上限不变。`fail-fast: false` 保留其他片的独立诊断；最终 `Types, builds and database tests` 只有全部片成功才成功，取消、跳过和失败均不得放行手动部署。同一 PR 的新推送会取消旧运行；`main` 推送和部署调用的运行不会被取消。

文件期限包含加载、执行和清理，默认 300 秒。已实测较慢的 `tests/hid-koone.test.mjs`、`tests/hid-razer.test.mjs`、`tests/hid-gwolves-new.test.mjs` 和 `tests/hid-compx.test.mjs` 使用 900 秒；采用完整相对路径匹配，不扩大到其他 HID 测试。`runTests` 显式传入的 `timeoutMs` 优先于专属值和默认值，未传入时才自动选择；零、负数或非法值被拒绝。TAP 和逐文件 JSON 状态在 `outputs/verify-tests/`，每行 `files[].timeoutMs` 记录实际预算；顶层 `timeoutMs` 为显式覆盖值，自动选择时为 `null`，`defaultTimeoutMs` 为 300000。启动与结束日志也输出实际预算。CI 使用 `always()` 保留已产生的结果 7 天。Nape 浏览器与 DOM 测试的默认诊断目录也在此上传范围内，可分别通过 `NAPE_UI_OUTPUT_DIR`、`NAPE_DOM_OUTPUT_DIR` 覆盖；浏览器可用 `CHROME_BIN` 指定，缺失时测试明确失败。

POSIX 进程组先 TERM、1 秒后 KILL；本地 Windows 只保证直属子进程终止，未验证 Windows 进程树清理。超时仍返回非零，进程未结束不能仅凭最后一个 `ok` 判为通过；`queued/running` 只表示未完成。900 秒专属预算只代表时限选择，完整通过仍须正常退出和最终 TAP 统计；远端分片吞吐及 25 分钟 job 总预算以对应提交的 CI 结果验收。不可改动生产 USB 等待、跳过测试或删除时序断言来压缩耗时。

派生快照必须在共享源码合并后重建。`driver-coverage` 的传递输入哈希改变也会触发失配；不要只看设备计数。按 README 的生成/复查命令更新两份 ledger；`Protocol research` 工作流只检查、不重建，也不跳过依赖缺失的证据测试。

CI 使用临时 PostgreSQL 18 service，`TEST_DATABASE_URL` 指向该 runner 的数据库。文件里的数据库密码只用于这次临时容器，不是 VPS 密码。数据库测试创建隔离 schema 后清理；CI 不连接生产 PostgreSQL、R2 或 VPS。

`npm run build:website` 生成欧洲 VPS 使用的 SSR 运行包和客户端资源；`npm run build:edge` 是该构建的兼容别名。Cloudflare Worker 本身只负责静态资源、公开入口和经 VPC/Tunnel 到 VPS 的代理，不在 Cloudflare 执行 SSR。

两个官方 GitHub Actions 固定到已核实的 v6 提交哈希；Node.js 项目运行时固定为 22。GitHub token 只有 `contents: read`；checkout 不持久化凭证。PR 测试不继承 Cloudflare 或 SSH 密钥。没有自动部署 push 触发器，也没有 `pull_request_target`。

## 启用手动前端部署

1. 将工作流推送到仓库默认分支，使 GitHub 显示手动运行入口。
2. 在仓库的 `production` Environment 中设置 `CLOUDFLARE_API_TOKEN`、`MOUSELAB_SSH_PRIVATE_KEY`、`MOUSELAB_SSH_KNOWN_HOSTS` 和 `MOUSELAB_SSH_HOST` secrets。Cloudflare token 也支持同名 repository secret；VPS 三项由工作流安装为受限 SSH 配置并先验证连接。若已配置 Environment 的部署分支或 reviewer 规则，GitHub 会按已有规则执行。
3. 在 Actions 中选择 `Deploy frontend manually` 和要发布的分支/版本，然后运行。

未设置 token 时，工作流会在部署前报出明确错误；SSH 未配置时会在 VPS 发布前失败，不会更新 Cloudflare 网关。token 只传给凭证存在检查和最终部署 job，不提供给依赖安装或验证 job。账户 ID 已在 `wrangler.jsonc`，不是密钥，无需另存同名 secret。该 ID 必须与 token 的账户范围一致。

Wrangler 必须直接使用仓库中的 Worker 配置，避免把 VPS SSR 构建输出当成 Worker 入口。最终命令是：

```sh
npx --no-install wrangler deploy --config wrangler.jsonc --experimental-provision=false
```

这里显式关闭锁定 Wrangler 4.92.0 的资源自动创建功能。流程只更新现有网关 Worker 和允许公开的客户端资源，沿用已有 R2 桶、VPC Service 和 Custom Domain 绑定。缺失的桶、Tunnel、VPS 服务或数据库应单独处理；关闭资源自动创建不会跳过 Custom Domain 发布。

运行前检查所选版本的 `wrangler.jsonc` 仍指向 `mouselab` 和已有域名。Wrangler 4.92.0 在 GitHub runner 这类非交互环境中发布 Custom Domain 时，会允许覆盖冲突的域名绑定和 DNS 记录；该命令没有额外确认提示。新增或更换域名时，应先核实目标 hostname 的现有用途，再把变更提交到待部署版本。

## Cloudflare 权限与资源范围

当前 `wrangler.jsonc` 的目标是账户 `6696965ac96896c1bc2b55ee53132bbf` 下的 `mouselab` Worker、`mouselab-files` R2 桶及 `BACKEND` VPC Service，并将 `mouselab.preludia.net` 作为 Custom Domain，显式指定 `preludia.net` 的 zone ID `14dae6f82653d717bb0a1c12edfe88d5`。应将部署 token 的账户资源限制到这个账户；不要选择所有账户或使用 Global API Key。

- **Workers Scripts Edit / Write**：上传和部署 Worker 代码所需的账户 API 权限。官方上传接口列出的权限为 `Workers Scripts Write`。[Worker 上传接口](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/)
- **Connectivity Directory Bind**：token 所属用户还需要这个账户角色，才能绑定已有 VPC Service。本流程不创建 VPC Service，所以不要求 `Connectivity Directory Admin`。[VPC Service 角色说明](https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/)
- **R2**：运行中的 Worker 通过 `FILES` binding 读写指定桶，不使用 R2 Access Key。当前部署流程不调用 R2 对象 API，不创建桶，且关闭 Wrangler 自动资源检查/创建流程，因此不预先索取 `Workers R2 Storage Edit`。若以后单独增加桶查询/管理命令，查询对应 `Workers R2 Storage Read`，创建或修改桶对应 `Edit / Write`，应使用单独的基础设施 token。[R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)、[API 权限表](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)
- **Custom Domain**：官方 Attach Domain 接口接受账户级 `Workers Scripts Write`，与代码部署所需权限一致。当前 Wrangler 将 hostname 和显式 `zone_id` 传给 Worker 的域名发布接口，不直接调用 DNS 记录接口。因此不因配置了 Custom Domain 就额外授予 `DNS Edit` 或 `Zone Edit`。[Attach Domain 接口](https://developers.cloudflare.com/api/resources/workers/subresources/domains/methods/update/)
- **Zone Read / Workers Routes Edit**：当前配置的 `custom_domain: true` 使用 Custom Domain 路径，并未配置普通 zone route。显式 `zone_id` 可避免按域名查找 zone；若后续命令确实需要查询 zone，再增加仅限 `preludia.net` 的 `Zone Read`。普通 `custom_domain: false` 路由的写入接口才使用 `Workers Routes Write`，不要将它直接作为当前 Custom Domain 的必需权限。[List Zones 接口](https://developers.cloudflare.com/api/resources/zones/methods/list/)、[Create Route 接口](https://developers.cloudflare.com/api/resources/workers/subresources/routes/methods/create/)

以上按当前配置和锁定的 Wrangler 代码路径收窄。专用 GitHub token 尚未配置和实跑验权，不能把当前本机 OAuth 部署成功当成该 token 的验证结果。Cloudflare 的官方 CI 文档也要求把 token 放在 CI secret 中，并缩小账户/zone 范围。[Cloudflare GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)

## VPS 网站与 API 继续从本机部署

网站和 API 发布脚本默认使用本机 `ssh CX23` 的管理入口，目标是 `hel1-dc2` / `eu-central` 的 `2.29.35.88`；GitHub 工作流通过 `MOUSELAB_SSH_*` secrets 使用单独配置的目标与凭据。现有本机 root 私钥不加入 GitHub Secrets。

网站由以下命令构建和发布：

```sh
npm run build:website
npm run deploy:website
```

`deploy:website` 只通过 SSH 上传 SSR 运行包、客户端资源和小型入口模块，使用版本目录、原子 symlink、健康检查和失败回退；完整 npm 命令会在 VPS 验证成功后继续发布 Cloudflare 网关。网站环境只保存 `PUBLIC_ORIGIN`、`ORIGIN_SHARED_SECRET`、`BACKEND_ORIGIN`、`PORT` 和 `HOST`；数据库、管理员与备份凭据只属于 API 环境。

完成本地验证并准备后端依赖目录 `deployment/api` 后，按现有脚本发布：

```sh
npm ci --prefix deployment/api --omit=dev --no-audit --no-fund
node scripts/build-api-release.mjs
node scripts/deploy-vps.mjs
```

`build-api-release.mjs` 创建本地 `outputs/api-*.tgz`；`deploy-vps.mjs` 通过已配置的 SSH 别名发布。需要更换已授权的主机时，可设置 `MOUSELAB_SSH_HOST`。正式启动前应检查当前脚本包含预期的数据导入和备份步骤。

工作流会先检查 `MOUSELAB_SSH_PRIVATE_KEY`、`MOUSELAB_SSH_KNOWN_HOSTS` 和 `MOUSELAB_SSH_HOST`，安装受限权限的 SSH 配置并验证连接，再按“先 VPS、后 Cloudflare”的顺序发布。应使用独立部署账号和专用密钥，只允许上传至指定发布目录、执行固定服务发布脚本，并固定服务器 host key；不要把现有 root 密钥复制进 CI。缺少任一项都会在发布前停止。

## 验证状态

2026-09-06，代码提交 `6940a2a` 的 [GitHub CI](https://github.com/milo417/Driverless/actions/runs/34022596950) 已通过，耗时 1 分 22 秒。干净 runner 上完成依赖安装、类型检查、两种测试构建、32 项测试（含 PostgreSQL 18）和 Cloudflare SSR 构建。专用 Cloudflare token 尚未配置，因此 GitHub 手动部署没有运行；本机 Wrangler 已完成正式站点发布。
