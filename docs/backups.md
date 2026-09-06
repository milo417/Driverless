# PostgreSQL 每日备份

已安装在 CX23。每天 **03:30 UTC** 后随机延迟 0–5 分钟运行；关机期间错过的执行在开机后补跑。2026-09-06 安装后的下一次执行时间为 **2026-09-07 03:33:09 UTC**。

## 数据路径

1. `pg_dump` 从生产 `mouselab` 数据库生成 custom 格式、gzip 6 压缩的临时文件。
2. 文件同步到磁盘后，原子发布到 `/var/lib/mouselab/backups/mouselab-YYYYMMDDTHHMMSSZ.dump`，同名文件不能被覆盖。
3. 上传到私有 R2 的 `backups/` 前缀，经过 Worker `/internal/backups/` 认证接口。上传上限为 32 MB。
4. 从 R2 重新下载，逐块核对实际字节数及 SHA-256。
5. 验证成功后写入同名 `.dump.json` 收据，再清理本机超过 7 天且有成功收据的旧备份。

文件上传失败时，完整本地备份会保留，失败临时文件会清理。没有上传成功收据的文件不会自动过期。R2 文件目前没有自动删除规则；如需调整云端保留期，应另行设置 bucket 生命周期策略。

备份脚本独立安装在 `/opt/mouselab/bin/backup-database.mjs`，不会随着 `/opt/mouselab/current` 切换发布版本而丢失。`flock` 防止服务重叠执行。服务以 `mouselab` 用户运行，内存上限 256 MB，完整执行上限 8 分钟；数据库连接、dump、HTTP 上传及下载分别有超时限制。

## 凭证与文件权限

`/etc/mouselab/backup.env` 由 root 持有，权限 **0600**，仅包含备份需要的 `DATABASE_URL`、`BACKUP_TOKEN`、`BACKUP_BASE_URL`、`BACKUP_DIR`。systemd 加载该文件后启动服务。它不依赖 API 发布目录中的环境文件。

备份目录为 `mouselab:mouselab` **0700**，dump 和收据为 **0600**。脚本为 `root:mouselab` **0640**。数据库连接字段通过 `PGHOST`、`PGPORT`、`PGDATABASE`、`PGUSER`、`PGPASSWORD` 环境变量交给 `pg_dump`，上传 Token 不会传给该子进程。凭证不会出现在命令行参数或成功日志中。

上传入口仍使用 `https://mouselab.litheria.workers.dev/internal/backups/`。它和前台正式域名独立，内部备份请求禁止自动重定向。

## 运维命令

```sh
sudo systemctl start mouselab-backup.service
sudo systemctl show mouselab-backup.service -p Result -p ExecMainStatus
sudo systemctl list-timers mouselab-backup.timer
sudo journalctl -u mouselab-backup.service --since today --no-pager
```

成功日志包含文件名、大小、SHA-256、远端校验时间及本地清理数量。失败日志包含失败阶段和退出状态，不输出数据库或 R2 凭证。目前失败记录在 systemd journal，尚未连接外部告警渠道。

更新备份实现时，将仓库脚本重新安装到 `/opt/mouselab/bin/`；更新 service/timer 后执行 `systemctl daemon-reload`。暂停定时执行：

```sh
sudo systemctl disable --now mouselab-backup.timer
```

## 实际恢复验证

2026-09-06 **08:38:31 UTC**，已从 R2 下载下面这个备份，并恢复到独立 PostgreSQL 临时数据库；未写入生产数据库或测试数据库。

| 项目 | 验证结果 |
| --- | --- |
| 备份文件 | `mouselab-20260906T083626Z.dump` |
| 本地生成时间 | 2026-09-06 08:36:26 UTC |
| 上传后远端 SHA 校验完成 | 2026-09-06 08:36:28 UTC |
| 大小 | 64,253 字节 |
| SHA-256 | `89c4186cfbeb0ffbbb7eb6e18d6dcad6c7482973f988e4a8cb81f9978aebe45f` |
| 恢复后的目录记录 | 589 |
| OpenMouse 记录 | 340 |
| 厂商公开目录记录 | 249 |
| 来源数 | 2 |
| 用户上报数 | 0 |
| 临时数据库 | `mouselab_restore_20260906_c1703b0f`，验证后已删除 |

VPS 保留了恢复证据：`/var/lib/mouselab/backups/restore-verification-mouselab-20260906T083626Z.json`。恢复使用真实 R2 下载文件，重新核对 SHA-256 后执行 `pg_restore --exit-on-error --no-owner --no-privileges`。

另外，使用故意无效的 R2 Token 做过负面测试：上传返回 401，脚本退出 1，完整本地 dump 保留，未产生成功收据，也未留下 `.partial` 文件。测试目录已清理。生产密码曾在安装期间轮换，本机和 VPS 的备份及 API 配置已同步，API 健康检查正常。

## 后续恢复演练

每天自动校验远端文件完整性。建议管理员每月、数据库升级后和重大迁移后做一次完整恢复。恢复需要创建和删除数据库的权限，因此不把该权限授予每日备份服务，也不将每日恢复演练自动指向生产实例。

执行演练时：

1. 选择一份成功收据，使用受保护的备份凭证下载对应 R2 文件到临时目录，权限设为 0600；核对文件大小和 SHA-256。
2. 以 PostgreSQL 管理员创建一个全新、名称以 `mouselab_restore_` 开头的数据库，模板使用 `template0`。
3. 对该临时数据库执行 `pg_restore --exit-on-error --no-owner --no-privileges`。
4. 查询 `compatibility_devices`、`compatibility_sources`、`devices`、`reports` 的行数，结合备份日期核对业务记录。保存验证时间和结果。
5. 删除临时数据库和下载的临时文件；确认生产和 `mouselab_test` 数据库始终未被作为恢复目标。

此备份不包含 PostgreSQL 集群角色、服务器设置、环境密钥或 R2 中的其他对象。灾难恢复时还需要从独立安全保管的位置恢复应用凭证，重建专用数据库角色及部署配置。文件超过 32 MB 时脚本保留本地完整 dump 并报错；届时应扩展上传通道或改为分片上传后，再修改本地上限。
