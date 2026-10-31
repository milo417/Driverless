# 历史替代部署：VPS SPA + SQLite

> 这是旧版 Docker Compose / Caddy / SQLite 部署说明，保留用于历史交付包和单机替代环境。**当前线上架构已经改为 Cloudflare SSR + VPS API + PostgreSQL + 私有 R2**，请优先阅读 [当前部署说明](../DEPLOY.md)。下文的 Node 24 容器、D1 私有预览和 SQLite 持久卷均不代表当前生产状态。文中的命令在项目根目录执行。

---

# Driverless VPS 部署

这是一套独立实现的设备发现与支持队列。当前版本没有任何鼠标的配置写入驱动。

## 1. 准备

- 一台安装了 Docker Engine 和 Compose v2 的 Linux VPS。
- 一个域名，例如 `mouse.example.com`，A 记录指向 VPS。若没有可用 IPv6，请勿保留指向其他机器的 AAAA 记录。
- 允许公网访问 80/443，保留你自己的 SSH 管理端口。不需要开放 3000 或数据库端口。
- 首次构建需要下载 npm 依赖与容器镜像，建议至少 2 GB 空闲内存。

## 2. 配置与启动

在项目目录复制 `.env.example` 为 `.env`，编辑以下值：

```dotenv
DOMAIN=mouse.example.com
ADMIN_TOKEN=单独生成的随机管理密钥
RATE_LIMIT_SALT=另一份单独生成的随机密钥
```

运行两次 `openssl rand -hex 32`，分别填写两个密钥。不要使用示例字符串，不要提交 `.env` 到 Git。建议设置 `.env` 权限为 `600`。

```bash
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 app
```

打开 `https://你的域名`。Caddy 自动申请 HTTPS 证书。进入 `/admin`，使用你配置的 `ADMIN_TOKEN`。

如果已有 Nginx/Caddy 占用 80/443，请先合并反向代理配置，不要直接启动第二个占用相同端口的网关。不要为了方便而公开 app 的 3000 端口。`TRUST_PROXY=1` 仅适用于网关是唯一调用方的当前 Compose 网络。

## 3. 运行架构

网页 React SPA → 同源 `/api/v1` → Node 24 API → SQLite WAL 持久卷。

- 容器以非 root 用户运行，app 仅暴露内部端口。
- SQLite 文件位于命名卷 `mouselab_data` 的 `/data/mouselab.sqlite`。
- 更新镜像、重启容器不会清空命名卷。不要运行 `docker compose down -v`，该命令会删除持久卷。
- 当前 app 使用 Node 的内置 SQLite API。上线前应锁定并定期更新你验证过的 Node 24 与 Caddy 镜像版本或 digest。
- 默认不配置 Caddy 访问日志；基础设施、CDN 和主机可能有独立日志，应按你的隐私声明管理。

## 4. 用户发现新鼠标后的流程

1. 用户点击连接并在浏览器中选择设备。
2. 页面只读取公开的 HID 描述结构，不开启读写通道，不收集输入报告。
3. 用户可填写真实型号、连接方式、固件版本，并预览完整 JSON。
4. 勾选同意后，服务器严格校验字段与 64 KB 上限。
5. VID、PID 与描述结构计算 SHA-256 归并键。人工型号、设备名称不进入归并键。
6. 原始观察进入 `reports`；聚合设备进入 `devices` 的 `new` 状态。
7. 管理员记录协议、测试条件与证据。审核事件进入 `review_events`。

同一 `submissionId` 重试不会重复计数；重新连接后的新上报会计为新的上报次数。上报次数不能当成独立设备数、用户数或销量。不同接口/固件可能产生不同指纹；同一结构也可能被多个型号复用。所有用户资料均为不可信线索，服务器不能证明请求来自真实硬件。

## 5. 备份

SQLite WAL 运行时不能只复制主文件。使用随附的一致性备份脚本，目标文件必须不存在。脚本先完成临时备份，再原子创建目标文件；即使其他进程在检查后创建同名文件，也不会覆盖它。目标文件权限为0600，目标文件系统须支持硬链接：

```bash
docker compose exec app node server/backup.mjs /data/backup-2026-09-04.sqlite
docker compose cp app:/data/backup-2026-09-04.sqlite ./backup-2026-09-04.sqlite
```

更换日期后重复，另存到异地备份。备份会包含原始上报和审核记录，应限制访问。恢复前先停 app、备份现有数据，再恢复到同一卷的正确路径并检查所有权。恢复流程应先在隔离环境演练，避免覆盖唯一可用副本。

后台 JSON 导出最多 1,000 条聚合设备，不含完整原始上报，不能替代数据库备份。

## 6. 在线预览与 VPS 的数据关系

交付的私有在线预览使用独立的云端 D1 数据库。VPS 使用本地 SQLite。两者 API 与数据结构相同，但数据不会自动同步。

建议用预览验证交互，正式用户直接使用 VPS 域名。若已经在预览积累了真实数据，应先安排完整数据库导出与迁移，不能把后台的部分 JSON 导出当作全库迁移。当前未实现 D1 到 SQLite 的一键迁移工具。

## 7. 当前边界和下一步

- 当前 0 个硬件写入适配器。DPI、回报率、宏、按键映射、灯效、固件更新均未实现。
- WebHID 不能直接访问受保护的标准键鼠输入集合。不是每只鼠标都会出现在浏览器授权列表。
- 接收器 ID 不能可靠等同于鼠标 ID。本版人工填写连接方式与型号，没有自动读取厂商固件版本。
- 自动采集固件、扫描私有 Feature Report、抓取原始 USB 包、桌面桥接、邀请测试者、账号系统均未实现。
- 采用共享管理员密钥，适用于单人维护 MVP；多人运营应升级为独立身份、最小权限、操作人审计和密钥轮换。
- 内建限流用于 MVP 的基本防滥用。公网扩量前建议增加网关限流、风险检测、提交配额、监控与清理策略。
- 未设置原始上报自动过期机制，运营者需确定保留期限与删除流程。自由文本不要索取个人信息。
- 后台“验证完成”必须提供协议、固件、连接方式与测试证据，仍不会自动启用硬件控制。

## 8. 验证与开发

```bash
npm ci
node --test server/api.test.mjs
npx tsc --noEmit
npx vite build --config vite.vps.config.ts
node --test server/vps.test.mjs
```

Node API 可在本地使用 `DB_PATH`、`PUBLIC_ORIGIN=http://localhost:3000`、`ADMIN_TOKEN` 环境变量启动：`node server/vps.mjs`。

云端预览的 Vinext 构建使用项目现有构建脚本。VPS SPA 构建使用 `vite.vps.config.ts`。两种部署共享组件和 `server/api.mjs`，避免维护两套业务逻辑。

参考：[Chrome WebHID 官方文档](https://developer.chrome.com/docs/capabilities/hid)、[Node SQLite 官方文档](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)。
