# GitHub 构建与部署

仓库保持私有。提交中提供两个工作流文件；本次没有写入 GitHub Secrets，也没有从 GitHub 触发部署、创建公开 Release 或上传构建产物。

## 已配置的流程

| 工作流 | 触发方式 | 内容 |
| --- | --- | --- |
| `CI` | push、pull request，或被手动部署工作流调用 | Node.js 22、锁文件安装、TypeScript、VPS 前端构建、API/UI/Worker 边界测试、PostgreSQL 18 集成测试、Cloudflare SSR 构建 |
| `Deploy frontend manually` | 仅 `workflow_dispatch` | 对所选版本先执行完整 CI，再构建和部署已有 Cloudflare Worker |

CI 使用临时 PostgreSQL 18 service，`TEST_DATABASE_URL` 指向该 runner 的数据库。文件里的数据库密码只用于这次临时容器，不是 VPS 密码。数据库测试创建隔离 schema 后清理；CI 不连接生产 PostgreSQL、R2 或 VPS。

`build:vps` 输出 `dist-vps`。现有 `tests/rendered-html.test.mjs` 还需要旧预览入口 `dist/server/index.js`，因此 CI 额外执行一次 `vinext build` 生成测试输入，随后才运行全部测试。最终生产前端仍由 `npm run build:edge`、`vite.edge.config.ts` 和 `wrangler.jsonc` 构建。

两个官方 GitHub Actions 固定到已核实的 v6 提交哈希；Node.js 项目运行时固定为 22。GitHub token 只有 `contents: read`；checkout 不持久化凭证。PR 测试不继承 Cloudflare 或 SSH 密钥。没有自动部署 push 触发器，也没有 `pull_request_target`。

## 启用手动前端部署

1. 将工作流推送到仓库默认分支，使 GitHub 显示手动运行入口。
2. 在仓库的 `production` Environment 中设置 `CLOUDFLARE_API_TOKEN` secret；也支持同名 repository secret。若已配置 Environment 的部署分支或 reviewer 规则，GitHub 会按已有规则执行。
3. 在 Actions 中选择 `Deploy frontend manually` 和要发布的分支/版本，然后运行。

未设置 token 时，工作流会在部署前报出明确错误。token 只传给凭证存在检查和最终 Wrangler 部署步骤，不提供给依赖安装、构建或测试步骤。账户 ID 已在 `wrangler.jsonc`，不是密钥，无需另存同名 secret。该 ID 必须与 token 的账户范围一致。

Wrangler 使用 Vite 生成的部署配置跳转。最终命令是：

```sh
npx --no-install wrangler deploy --experimental-provision=false
```

这里显式关闭锁定 Wrangler 4.92.0 的资源自动创建功能。流程更新现有 Worker，沿用已有 R2 桶和 VPC Service，并发布配置中已有的 `mouselab.preludia.net` Custom Domain 绑定。缺失的桶、Tunnel 或数据库应单独处理；关闭资源自动创建不会跳过 Custom Domain 发布。

运行前检查所选版本的 `wrangler.jsonc` 仍指向 `mouselab` 和已有域名。Wrangler 4.92.0 在 GitHub runner 这类非交互环境中发布 Custom Domain 时，会允许覆盖冲突的域名绑定和 DNS 记录；该命令没有额外确认提示。新增或更换域名时，应先核实目标 hostname 的现有用途，再把变更提交到待部署版本。

## Cloudflare 权限与资源范围

当前 `wrangler.jsonc` 的目标是账户 `6696965ac96896c1bc2b55ee53132bbf` 下的 `mouselab` Worker、`mouselab-files` R2 桶及 `BACKEND` VPC Service，并将 `mouselab.preludia.net` 作为 Custom Domain，显式指定 `preludia.net` 的 zone ID `14dae6f82653d717bb0a1c12edfe88d5`。应将部署 token 的账户资源限制到这个账户；不要选择所有账户或使用 Global API Key。

- **Workers Scripts Edit / Write**：上传和部署 Worker 代码所需的账户 API 权限。官方上传接口列出的权限为 `Workers Scripts Write`。[Worker 上传接口](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/)
- **Connectivity Directory Bind**：token 所属用户还需要这个账户角色，才能绑定已有 VPC Service。本流程不创建 VPC Service，所以不要求 `Connectivity Directory Admin`。[VPC Service 角色说明](https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/)
- **R2**：运行中的 Worker 通过 `FILES` binding 读写指定桶，不使用 R2 Access Key。当前部署流程不调用 R2 对象 API，不创建桶，且关闭 Wrangler 自动资源检查/创建流程，因此不预先索取 `Workers R2 Storage Edit`。若以后单独增加桶查询/管理命令，查询对应 `Workers R2 Storage Read`，创建或修改桶对应 `Edit / Write`，应使用单独的基础设施 token。[R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)、[API 权限表](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)
- **Custom Domain**：官方 Attach Domain 接口接受账户级 `Workers Scripts Write`，与代码部署所需权限一致。当前 Wrangler 将 hostname 和显式 `zone_id` 传给 Worker 的域名发布接口，不直接调用 DNS 记录接口。因此不因配置了 Custom Domain 就额外授予 `DNS Edit` 或 `Zone Edit`。[Attach Domain 接口](https://developers.cloudflare.com/api/resources/workers/subresources/domains/methods/update/)
- **Zone Read / Workers Routes Edit**：当前配置的 `custom_domain: true` 使用 Custom Domain 路径，并未配置普通 zone route。显式 `zone_id` 可避免按域名查找 zone；若后续命令确实需要查询 zone，再增加仅限 `preludia.net` 的 `Zone Read`。普通 `custom_domain: false` 路由的写入接口才使用 `Workers Routes Write`，不要将它直接作为当前 Custom Domain 的必需权限。[List Zones 接口](https://developers.cloudflare.com/api/resources/zones/methods/list/)、[Create Route 接口](https://developers.cloudflare.com/api/resources/workers/subresources/routes/methods/create/)

以上按当前配置和锁定的 Wrangler 代码路径收窄。专用 GitHub token 尚未配置和实跑验权，不能把当前本机 OAuth 部署成功当成该 token 的验证结果。Cloudflare 的官方 CI 文档也要求把 token 放在 CI secret 中，并缩小账户/zone 范围。[Cloudflare GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)

## 后端继续从本机部署

目前后端发布脚本使用本机 `ssh CX23` 的管理入口，在 VPS 上写入 `/opt/mouselab/releases`、切换服务并导入目录。这份 root SSH 私钥不加入 GitHub Secrets，也不被上述工作流使用。

完成本地验证并准备后端依赖目录 `deployment/api` 后，按现有脚本发布：

```sh
npm ci --prefix deployment/api --omit=dev --no-audit --no-fund
node scripts/build-api-release.mjs
node scripts/deploy-vps.mjs
```

`build-api-release.mjs` 创建本地 `outputs/api-*.tgz`；`deploy-vps.mjs` 通过已配置的 SSH 别名发布。需要更换已授权的主机时，可设置 `MOUSELAB_SSH_HOST`。正式启动前应检查当前脚本包含预期的数据导入和备份步骤。

若要把 VPS 发布也放入 GitHub，下一步应建立独立部署账号和专用密钥：只允许上传至指定发布目录、执行固定的服务发布脚本，并固定服务器 host key；不要把现有 root 密钥直接复制进 CI。目前未添加自动 SSH 发布任务。

## 验证状态

2026-09-06，代码提交 `6940a2a` 的 [GitHub CI](https://github.com/milo417/Driverless/actions/runs/34022596950) 已通过，耗时 1 分 22 秒。干净 runner 上完成依赖安装、类型检查、两种测试构建、32 项测试（含 PostgreSQL 18）和 Cloudflare SSR 构建。专用 Cloudflare token 尚未配置，因此 GitHub 手动部署没有运行；本机 Wrangler 已完成正式站点发布。
