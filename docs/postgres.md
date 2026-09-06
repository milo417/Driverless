# PostgreSQL 后端与公开设备目录

Cloudflare Worker 提供前端、SSR 和同源 `/api/*` 入口；VPS 运行 `server/vps.mjs` API 与 PostgreSQL。鼠标的 WebHID 通信继续在用户浏览器本机发生。R2 保存文件与备份，不代替关系数据库。

## 运行配置

VPS 通过服务管理器注入以下环境变量，密钥不写入 Git：

```dotenv
DATABASE_URL=postgresql://mouselab:CHANGE_ME@127.0.0.1:5432/mouselab
PUBLIC_ORIGIN=https://your-frontend.example
ADMIN_TOKEN=CHANGE_ME_TO_A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS
RATE_LIMIT_SALT=CHANGE_ME_TO_A_SEPARATE_RANDOM_SECRET
ORIGIN_SHARED_SECRET=CHANGE_ME_TO_A_SEPARATE_RANDOM_SECRET_AT_LEAST_32_CHARACTERS
API_ONLY=1
HOST=127.0.0.1
PORT=3000
```

```sh
node server/vps.mjs
```

`DATABASE_URL` 存在时启用 PostgreSQL；缺省时沿用 SQLite 的 `DB_PATH`，方便本地开发。`API_ONLY=1` 不读取前端构建目录，所有非 API 路径返回 404。PostgreSQL 连接池上限默认为 8，每条语句超时 15 秒。

配置 `ORIGIN_SHARED_SECRET` 后，包括健康检查在内的所有 API 请求必须包含匹配的 `x-mouselab-origin-token`。Worker 从服务端 Secret 添加这个头，浏览器无法获得该密钥。Worker 应覆盖浏览器传来的同名头，并用 Cloudflare 的客户端地址写入 `x-mouselab-client-ip`。VPS 仅在密钥验证成功后信任这个地址；忽略客户端的 `cf-connecting-ip`、`x-forwarded-for`。管理员接口仍然另外检查 `Authorization: Bearer ADMIN_TOKEN`，写请求仍然检查精确 `Origin`。反向代理与隧道不应记录认证头。

生产中不要暴露 PostgreSQL 端口。为应用使用独立数据库和角色，避免使用 PostgreSQL 超级用户。

## 迁移与业务一致性

启动时按名称执行 `server/migrations/postgres/*.sql`，结果记录在 `_mouselab_migrations`。事务级 advisory lock 防止多个进程同时跑迁移；已经成功应用的迁移不会重跑。

原有 `devices`、`reports`、`review_events`、`rate_limits` 保留。所有 SQL 参数绑定，不拼接用户值。上报和审核使用可串行化事务；发生序列化冲突或死锁时最多尝试 4 次。这些重试只涉及数据库事务，不执行任何鼠标命令。

公开上游目录使用独立表：

| 表 | 用途 |
| --- | --- |
| `compatibility_sources` | 来源仓库、commit、许可证状态、快照哈希和导入时间 |
| `compatibility_devices` | 型号、协议、上游验证声明、原始公开记录 |
| `compatibility_identifiers` | USB VID/PID 查询索引，一个标识可以对应多个候选型号 |

导入目录不会生成用户上报、修改已有审核记录，也不会把上游的 `verified` 当作 Driverless 实机验证。

## 导入公开快照

```sh
node server/import-compatibility.mjs data/upstream/openmouse-catalog.json
```

该 CLI 从本地文件读取 schemaVersion 1 快照，校验全部记录后在同一事务替换对应来源。相同文件重复导入返回 `unchanged: true`；其他来源和用户上报不受影响。输入文件限制为 20 MB、10,000 条记录，单条记录限制为 128 KB。Git 来源必须包含可追溯的仓库 URL、40 位 commit 和许可证信息；厂商公开网页快照使用 `sourceKind: "vendor-public-snapshot"`、真实 `sourceUrls` 和 `revision: "sha256:…"`，Git 字段必须为 null，不能伪造仓库或 commit。内部旧列 `commit_hash` 保存 Git commit 或 SHA-256 revision，API 原样区分这两种来源。CLI 不提供远程文件抓取或未经认证的导入 HTTP 端点。

例如本地开发：

```sh
DB_PATH=.mouselab-local/mouselab.sqlite node server/import-compatibility.mjs data/upstream/openmouse-catalog.json
```

查询接口：`GET /api/v1/compatibility`（`/api/compatibility` 是别名）。支持 `query`、`brand`、`protocol`、`vendorId`、`productId`、`verified`、`offset`、`limit`。VID/PID 可用十进制或 `0x` 十六进制。`verified` 只筛选上游声明。每页默认 50、上限 200，排序和总数用于稳定分页。

返回 `devices`、`sources`、`stats`、`pagination` 和 `hardwareControlAvailable: false`；每条记录保留 `mouseLabStatus: "catalog-only"`。只有设备标识匹配还不能证明固件协议兼容，因此该接口不启用任何设备写入。

## 验证与备份

```sh
node --test server/*.test.mjs
# 对专用测试数据库执行 PostgreSQL 集成验证，绝不指向生产数据库：
node --env-file=.mouselab-local/test-db.env --test server/postgres.test.mjs
```

环境文件中的名称是 `TEST_DATABASE_URL`。测试创建随机临时 schema，验证并发上报、审核历史原子性、目录导入回滚和迁移幂等性，结束后删除该 schema。未设置测试连接时 PostgreSQL 集成测试明确显示 skip，其余测试仍运行。

`server/backup.mjs` 仅用于 SQLite。PostgreSQL 应用 `pg_dump --format=custom` 生成一致性备份，再通过部署侧的私有 R2 上传通道归档；定期在独立数据库演练 `pg_restore`，不能仅以文件上传成功作为可恢复的证据。
