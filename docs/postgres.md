# PostgreSQL 后端与公开设备目录

PostgreSQL 是唯一的数据库。Cloudflare Worker 提供静态资源和同源 `/api/*` 入口；VPS 从同一个发布目录运行 `server/vps.mjs`（API）与 `server/website.mjs`（SSR），数据在 PostgreSQL。鼠标的 WebHID 通信继续在用户浏览器本机发生。R2 保存文件与备份，不代替关系数据库。

## 运行配置

VPS 通过服务管理器注入以下环境变量，密钥不写入 Git：

```dotenv
DATABASE_URL=postgresql://mouselab:CHANGE_ME@127.0.0.1:5432/mouselab
PUBLIC_ORIGIN=https://your-frontend.example
ADMIN_TOKEN=CHANGE_ME_TO_A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS
RATE_LIMIT_SALT=CHANGE_ME_TO_A_SEPARATE_RANDOM_SECRET
ORIGIN_SHARED_SECRET=CHANGE_ME_TO_A_SEPARATE_RANDOM_SECRET_AT_LEAST_32_CHARACTERS
HOST=127.0.0.1
PORT=3000
```

```sh
node server/migrate.mjs   # 发布时先执行，见下文
node server/vps.mjs
```

`RATE_LIMIT_SALT` 也是 VPS 启动必填项：缺少或空值会在数据库连接和端口监听前被拒绝，不能再省略并依赖管理员密钥。发布前显式设置独立随机盐值，并在普通重启或发布时保持不变；更换它会改变限流摘要，让正在使用的时间窗口从新计数开始。此规则不改变直接 `handleApi` 调用的兼容回退。

`DATABASE_URL` 是必填项，缺少时 API 拒绝启动。设置 `WEBSITE_ORIGIN`（生产写在 systemd 单元里）时，非 API 路径转发到同机 SSR；未设置时返回 404。PostgreSQL 连接池上限默认为 8，每条语句超时 15 秒。

`ORIGIN_SHARED_SECRET` 默认必须存在：缺少密钥、少于 32 字符或仍是 `REPLACE_` 示例值都会让 API 拒绝启动。之后包括健康检查在内的所有 API 请求和页面请求都必须包含匹配的 `x-mouselab-origin-token`。Worker 从服务端 Secret 添加这个头，浏览器无法获得该密钥。Worker 覆盖浏览器传来的同名头，并用 Cloudflare 的客户端地址写入 `x-mouselab-client-ip`。VPS 仅在密钥验证成功后信任这个地址；忽略客户端的 `cf-connecting-ip`、`x-forwarded-for`。管理员接口仍然另外检查 `Authorization: Bearer ADMIN_TOKEN`，写请求仍然检查精确 `Origin`。反向代理与隧道不应记录认证头。只有本机开发可以不设密钥：`PUBLIC_ORIGIN` 是 `localhost` / `127.0.0.1`，并且 `HOST` 也是回环地址（未设置时默认 `127.0.0.1`）。

生产中不要暴露 PostgreSQL 端口。为应用使用独立数据库和角色，避免使用 PostgreSQL 超级用户。

## 迁移：发布时的显式步骤

`server/migrations/postgres/*.sql` 按文件名排序，由 `node server/migrate.mjs`（或 `npm run db:migrate`）应用，结果记录在 `_mouselab_migrations`：

- 所有待应用的文件在同一个事务里执行；任何一个失败，整次运行回滚，账本不变，命令以状态 1 结束并输出 `FAILED (SQLSTATE): …`。
- 事务级 advisory lock 让同时运行的迁移排队；已经记录的文件不会重跑。
- 日志逐行带 UTC 时间：目标数据库（主机、端口、库名，从不输出用户名或密码）、已应用与待应用数量、每个文件名、最终提交结果。

`server/vps.mjs` 与 `server/import-compatibility.mjs` 启动时**不修改** schema，只检查本版本的每个迁移文件是否都已记录；缺少任何一个就拒绝启动，并提示先运行 `server/migrate.mjs`。账本里多出的、更新版本的迁移不影响启动，所以应用回退到旧版本后仍能运行。这也意味着迁移必须对上一版本兼容：只增加表、列和约束；删除或改名分两次发布进行。

发布脚本在切换发布目录、重启服务之前执行迁移，失败即停止发布，细节见 [部署说明](../DEPLOY.md) 第 5 节。

原有 `devices`、`reports`、`review_events`、`rate_limits` 保留，`devices` 的 VID/PID 由检查约束限制在 0–65535，上报、审核和功能证据通过外键引用设备。所有 SQL 参数绑定，不拼接用户值。上报和审核使用可串行化事务；发生序列化冲突或死锁时最多尝试 4 次。这些重试只涉及数据库事务，不执行任何鼠标命令。

公开上游目录使用独立表：

| 表 | 用途 |
| --- | --- |
| `compatibility_sources` | 来源仓库、commit、许可证状态、快照哈希和导入时间 |
| `compatibility_devices` | 型号、协议、上游验证声明、原始公开记录 |
| `compatibility_identifiers` | USB VID/PID 查询索引，一个标识可以对应多个候选型号 |

导入目录不会生成用户上报、修改已有审核记录，也不会把上游的 `verified` 当作 Driverless 实机验证。

## 导入公开快照

```sh
DATABASE_URL=… node server/import-compatibility.mjs data/upstream/openmouse-catalog.json
```

该 CLI 从本地文件读取 schemaVersion 1 快照，校验全部记录后在同一事务替换对应来源。相同文件重复导入返回 `unchanged: true`；其他来源和用户上报不受影响。输入文件限制为 20 MB、10,000 条记录，单条记录限制为 128 KB。Git 来源必须包含可追溯的仓库 URL、40 位 commit 和许可证信息；厂商公开网页快照使用 `sourceKind: "vendor-public-snapshot"`、真实 `sourceUrls` 和 `revision: "sha256:…"`，Git 字段必须为 null，不能伪造仓库或 commit。内部旧列 `commit_hash` 保存 Git commit 或 SHA-256 revision，`metadata_json` 原样保存来源元数据。CLI 不提供远程文件抓取或未经认证的导入 HTTP 端点。每次发布在迁移之后导入两份快照；`npm run dev` 启动时也做同样的导入。

查询接口：`GET /api/v1/compatibility`。支持 `query`、`brand`、`protocol`、`vendorId`、`productId`、`verified`、`offset`、`limit` 和 `catalogRevision`。VID/PID 可用十进制或 `0x` 十六进制。`verified` 只筛选上游声明。每页默认 50、上限 200，排序和总数用于稳定分页。

返回 `devices`、`stats`、`pagination` 和 `catalogRevision`（全部来源的 SHA-256 摘要）；带上第一页的 `catalogRevision` 请求后续页时，目录若已重新导入则返回 409。每条记录保留 `mouseLabStatus: "catalog-only"`。只有设备标识匹配还不能证明固件协议兼容，因此该接口不启用任何设备写入。

## 本地数据库与测试

`npm run dev` 在 `.mouselab-local/postgres` 运行本机 PostgreSQL 18（npm 开发依赖 `embedded-postgres`，不需要 Docker），启动时迁移并导入目录。选择它而不是 PGlite 或 Docker 的原因见 [部署说明](../DEPLOY.md) 第 8 节。

```sh
node --test server/*.test.mjs tests/*.test.mjs
# 改用已有的 PostgreSQL（例如 CI 服务），绝不指向生产数据库：
TEST_DATABASE_URL=postgresql://user:pass@127.0.0.1:5432/test node --test server/postgres.test.mjs
```

测试辅助 `tests/helpers/test-database.mjs` 为每个测试进程启动一个临时 PostgreSQL（设置了 `TEST_DATABASE_URL` 时改用该服务器），每个测试数据库是随机命名的 schema，用完删除。所有数据库测试（并发上报、审核历史原子性、目录导入回滚、迁移原子性与幂等、VID/PID 范围和外键）在两种情况下都会运行，而且两种情况下都是真正的 PostgreSQL 服务器，并发请求是真正并行的事务。

PostgreSQL 备份使用 `pg_dump --format=custom` 生成一致性备份，再通过部署侧的私有 R2 上传通道归档；定期在独立数据库演练 `pg_restore`，不能仅以文件上传成功作为可恢复的证据。见 [备份与恢复](backups.md)。
