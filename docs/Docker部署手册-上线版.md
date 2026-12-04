# Docker 部署手册（上线版）

> 适用：在一台内网 Linux 服务器上用 Docker 部署「Flyknit 员工管理系统」。
> 目标：照本手册敲完，浏览器打开 `https://<内网IP>` 能登录、能登记员工。
> 范围：只讲部署与运维，不含功能开发。全程约 40 分钟（含首次镜像构建）。
> 详细配置项解释见 `docs/部署与配置手册.md`，本文件是能直接执行的版本。

---

## 0. 运行形态

| 容器 | 镜像 | 作用 | 端口 |
|---|---|---|---|
| `em-api` | `em-api:<版本>` | NestJS API，启动时自动执行 `prisma migrate deploy` | 只在内部网络 3200，不对外映射 |
| `em-web` | `em-web:<版本>` | Nginx：托管前端 + 反代 `/api/`、`/mcp` | 宿主 `80`（301 跳 443）、`443` |
| `em-mysql` | `mysql:8.0` | 数据库（也可复用现有实例，见 §2.2） | 不需要对局域网开放 |

两个挂载点，删容器不丢数据：

- `infra/certs` → `/etc/nginx/certs`：HTTPS 证书
- `infra/uploads` → `/data/uploads`：员工照片、附件

```mermaid
flowchart LR
  U["车间浏览器"] -->|"443 HTTPS"| W["em-web (nginx)"]
  W -->|"/api/ 反代"| A["em-api :3200"]
  A -->|"3306 内网"| D[("em-mysql")]
  H["宿主目录 infra/uploads"] -.挂载.-> A
  C["宿主目录 infra/certs"] -.挂载.-> W
```

---

## 1. 服务器准备

**1.1 硬件与系统**：4 核 / 8 GB / 100 GB SSD，Ubuntu 22.04 或 Rocky 9；固定内网 IP（下文以 `10.10.1.20` 为例，证书和访问地址都用它）。

**1.2 装 Docker**（有外网时）

```bash
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker --version && docker compose version    # 必须是 compose v2：docker compose，不是 docker-compose
```

**1.3 时区与防火墙**

```bash
timedatectl set-timezone Asia/Ho_Chi_Minh

# Rocky / CentOS
firewall-cmd --add-service=http --add-service=https --permanent && firewall-cmd --reload
# Ubuntu
# ufw allow 80/tcp && ufw allow 443/tcp
```

只放行 80/443。`3200`（API）、`3308`（数据库宿主端口）不要对局域网开放。

**1.4 放代码**

```bash
mkdir -p /opt && cd /opt
git clone https://github.com/skyteam168/employee-management.git
cd employee-management
git log --oneline -1        # 记下这一行，出问题回滚要用
```

---

## 2. 数据库

### 2.1 方案 A（推荐，全新服务器）：MySQL 也跑容器

两个硬约束，先记住：

1. 容器名必须是 `em-mysql`；
2. 必须把这个容器接进 `em_net` 网络 —— API 容器靠容器名 `em-mysql` 找库。

为什么必须叫 `em-mysql`：`infra/deploy.sh` 发版前会强制备份，`infra/backup.sh` 是 `docker exec` 进这个容器做 `mysqldump` 的。容器不在，备份失败，部署会在构建之前就中止（这是设计如此，不是 bug）。

```bash
cd /opt/employee-management

# 起库（沿用仓库自带的 compose，含 utf8mb4 与 +07:00 时区配置）
docker compose -f infra/docker-compose.yml up -d mysql

# 建生产网络并接入（prod compose 会复用同名网络 em_net）
docker network create em_net 2>/dev/null || true
docker network connect em_net em-mysql

# 等 healthy
docker inspect --format '{{.State.Health.Status}}' em-mysql
```

建库与账号（把 `在这里换成24位强口令` 换成你自己的口令，只写进 `.env.prod`，不要写进任何文档）：

```bash
ROOTPW=$(docker logs em-mysql 2>&1 | grep -oE 'GENERATED ROOT PASSWORD: \S+' | awk '{print $4}')

docker exec -e MYSQL_PWD="$ROOTPW" em-mysql mysql -uroot -e "
CREATE DATABASE IF NOT EXISTS employee_manager DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS employee_manager_shadow DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'em_app'@'%' IDENTIFIED BY '在这里换成24位强口令';
GRANT SELECT,INSERT,UPDATE,DELETE,CREATE,ALTER,INDEX,REFERENCES,DROP ON employee_manager.* TO 'em_app'@'%';
GRANT SELECT,INSERT,UPDATE,DELETE,CREATE,ALTER,INDEX,REFERENCES,DROP ON employee_manager_shadow.* TO 'em_app'@'%';
FLUSH PRIVILEGES;"
```

### 2.2 方案 B：复用现有 MySQL 实例

- `DATABASE_URL` 里的 host 填现有实例的内网 IP 即可，API 正常连接；
- **但备份脚本仍然要求本机存在 `em-mysql` 容器**。没有的话每次发版都会卡在「发版前备份失败」。上线初期建议直接用方案 A，省掉这个坑。

---

## 3. 配置文件

### 3.1 生成 `.env.prod`

```bash
cd /opt/employee-management
cp infra/.env.prod.example infra/.env.prod
chmod 600 infra/.env.prod
```

只需改下面几项，其余保持模板默认：

| 配置项 | 填什么 |
|---|---|
| `DATABASE_URL` | `mysql://em_app:<上面那个口令>@em-mysql:3306/employee_manager?connection_limit=20&pool_timeout=30` |
| `EM_HTTP_PORT` / `EM_HTTPS_PORT` | `80` / `443`（被占用时改，例如 8080/8443） |
| `INIT_ADMIN_USERNAME` | `admin` |
| `INIT_ADMIN_PASSWORD` | ≥12 位强口令，仅首次初始化用 |
| `INIT_ADMIN_DISPLAY_NAME` | 系统管理员 |
| `CORS_ORIGINS` | 留空（前后端同源部署） |
| `MCP_LEGACY_BEARER` | `false`（保持默认） |

### 3.2 生成密钥（不要手写）

```bash
./infra/gen-secrets.sh

# 自检：应输出 5
grep -cE '^[A-Z_]+=[0-9a-f]{64}$' infra/.env.prod
```

脚本会生成 `JWT_SECRET`、`JWT_REFRESH_SECRET`、`FIELD_ENCRYPT_KEY`、`WEBHOOK_SECRET_KEY`、`MCP_TOKEN_SECRET` 五个 64 位十六进制密钥。

⚠️ `FIELD_ENCRYPT_KEY` 加密的是身份证号等敏感字段，上线后不能随手更换 —— 换了存量密文就解不开。确需轮换，按 `infra/.env.prod.example` 头部注释的顺序：先跑 `apps/api/scripts/m6-30-4-rekey.mjs` 重加密，再发版。

### 3.3 生成自签证书

```bash
./infra/ssl/gen-self-signed.sh 10.10.1.20
ls -l infra/certs/server.crt infra/certs/server.key
```

有效期 10 年。浏览器首次访问会提示「证书不受信任」，把 `server.crt` 导入客户端「受信任的根证书颁发机构」后就不再提示。内网没有域名时，这是最省事的做法；有域名就把域名作为第二个参数追加进去重新生成。

---

## 4. 首次部署

```bash
cd /opt/employee-management
RUN_SEED=1 ./infra/deploy.sh
```

脚本按顺序做这些事，**任一步失败即中止，容器保持上一个成功状态**：

1. 前置检查：docker、compose、`.env.prod`、证书是否齐、是否还有未填的 `〔占位符〕`
2. 密钥强度预检：4 个密钥不是 64 位十六进制或仍是开发默认值 → 直接拒绝
3. 发版前强制备份：空库（还没有 `sys_user` 表）跳过；有数据则备份 + 校验 sha256，失败即中止
4. 构建镜像 `em-api:<时间戳>` / `em-web:<时间戳>`
5. 起容器（api 启动时自动跑数据库迁移）
6. 等 `em-api` healthy，最多 180 秒
7. 校验 `https://127.0.0.1:<端口>/` 返回 200、`/meta/health` 通
8. `RUN_SEED=1` 时初始化：权限基线 + SUPER_ADMIN 角色 + 一个 `admin` 账号（不导入任何演示数据）

首次构建约 5～15 分钟。`RUN_SEED=1` 只在第一次用；以后升级不要再带（带了也不会覆盖已有账号口令）。

---

## 5. 上线验收（5 分钟，逐条打勾）

1. `https://10.10.1.20` 打开登录页
2. `admin` + `INIT_ADMIN_PASSWORD` 登录 → 被强制改密 → 改完整进入首页
3. 组织架构里新建一个车间部门（如「一车间 / WS01」）
4. 用户管理里建一个车间账号并分配角色
5. 用该账号登录 → 能查到本车间员工、能修改员工档案
6. 给一个员工上传照片 → 页面能回显
7. 服务器上 `ls infra/uploads/employee-photo` 能看到文件（证明挂载生效）

**已知限制（不影响登记基础信息）**：现有 8 个角色里只有 `SUPER_ADMIN` / `HR_ADMIN` 有「新建员工」权限，车间经理只能改不能新建。车间要自己录新人，先由 HR 账号建，或调整权限矩阵后再授权。

---

## 6. 日常运维

### 6.1 每日自动备份

```bash
mkdir -p /var/backups/employee_manager

cat >/etc/cron.d/em-backup <<'EOF'
30 1 * * * root cd /opt/employee-management && OUT_DIR=/var/backups/employee_manager KEEP_DAYS=30 ENV_FILE=/opt/employee-management/infra/.env.prod MYSQL_CONTAINER=em-mysql ./infra/backup.sh >> /var/log/em-backup.log 2>&1
EOF

chmod 644 /etc/cron.d/em-backup
```

产物：`employee_manager-<时间戳>.sql.gz` + 同名 `-uploads.tar.gz`（员工照片）+ 各自 `.sha256`，默认保留 30 天，脚本自带完整性校验（gzip 校验 + 尾部 `Dump completed` 检测）。

- 每周把 `/var/backups/employee_manager` 拷到另一台机器，同盘备份救不回盘坏。
- 恢复：`./infra/restore.sh`（带校验的恢复演练脚本是 Windows 版 `infra/restore-verify.ps1`，可在办公机上对备份包做验证）。

### 6.2 升级发版

```bash
cd /opt/employee-management
./infra/deploy.sh
```

自动执行：`git pull --ff-only` → 强制备份 → 构建新镜像 → 迁移 → 起容器 → 健康检查。当前版本与回滚点记在 `infra/.deploy-state`。

### 6.3 回滚

```bash
./infra/rollback.sh                 # 只回退代码/镜像到上一版（库不动）
./infra/rollback-db.sh --confirm    # 连数据库一起回到发版前（读 infra/.deploy-state）
```

数据库迁移只前进不回退：坏版本带了迁移时，只回滚代码会让「新结构 + 旧代码」错配，必须走 `rollback-db.sh`。

---

## 7. 排障

| 现象 | 先查什么 |
|---|---|
| 部署卡在「发版前备份失败」 | `em-mysql` 容器没起，或没接进 `em_net`：`docker ps \| grep mysql`、`docker network inspect em_net` |
| `em-api` 一直 unhealthy | `docker logs em-api --tail 100`，多为 `DATABASE_URL` 连不上（宿主名/口令）或迁移失败 |
| 443 打不开、80 通 | 证书缺失或权限不对：`ls -l infra/certs`，日志 `docker logs em-web` |
| 浏览器提示证书不受信任 | 正常现象，把 `infra/certs/server.crt` 导入客户端受信任根证书 |
| 登录 401，口令确认没错 | 同一账号 15 分钟内失败多次会被锁定（`apps/api/src/modules/auth/auth.service.ts`），等 15 分钟或看登录日志 |
| 上传照片失败 | 先看 `docker logs em-api`；再看 `infra/nginx/nginx.conf` 的 `client_max_body_size`；最后确认 `infra/uploads` 写权限 |
| 80/443 端口被占用 | 改 `.env.prod` 的 `EM_HTTP_PORT` / `EM_HTTPS_PORT` 后重新 `up -d` |
| 磁盘占满 | `docker system df -v` 定位；日志已按 20MB×5 轮转；旧镜像 `docker image prune -f` |

---

## 8. 服务器没有外网时（离线部署）

在有外网的 x86_64 机器上构建并导出：

```bash
cd /opt/employee-management
./infra/deploy.sh        # 首次构建出 em-api:<tag> / em-web:<tag>

docker save em-api:<tag> em-web:<tag> | gzip > em-images-<tag>.tar.gz
```

拷到服务器后导入并启动：

```bash
gzip -dc em-images-<tag>.tar.gz | docker load
EM_VERSION=<tag> docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod up -d
```

注意：这种起法跳过了 `deploy.sh` 的备份与健康检查，正式发版仍应走 `deploy.sh`。

---

## 9. 附录：常用环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `RUN_SEED` | `0` | 置 `1` 时执行管理员初始化（仅首次） |
| `SKIP_PULL` | `0` | 置 `1` 不 `git pull`，用当前工作区代码部署 |
| `SKIP_PRE_DEPLOY_BACKUP` | `0` | **仅应急**：跳过发版前备份，会打印警告 |
| `MYSQL_CONTAINER` | `em-mysql` | 备份脚本 `docker exec` 的目标容器 |
| `EM_UPLOAD_DIR` | `infra/uploads` | 上传目录的宿主路径 |
| `EM_BACKUP_DIR` | `/var/backups/employee_manager` | 备份输出目录 |
| `BACKUP_KEEP_DAYS` | `30` | 备份保留天数 |
| `EM_HTTP_PORT` / `EM_HTTPS_PORT` | `80` / `443` | 宿主端口 |

---

**部署完成后请做一件事**：把 `infra/.env.prod` 与 `infra/certs/` 另外抄一份到密码管理器的安全位置。这两个东西丢了，备份包里的敏感字段也解不开。---

## 10. 附录：上线前核对清单（v1.0.0 · 2026-12-04）

上线当天按顺序勾选，任一项不满足就不要放开全体用户：

| # | 核对项 | 怎么确认 | 不满足的症状 |
|---|---|---|---|
| 1 | 代码与版本一致 | 服务器 `git log -1` 就是本次发布的提交；顶栏 / 工作台版本号与 `/meta/health` 都返回 `1.0.0` | 显示旧版本号 → 镜像没重建，跑的仍是旧代码 |
| 2 | 镜像已重建 | `./infra/deploy.sh` 日志里有「构建新镜像」段，`docker images` 里 `em-api` / `em-web` 的 `CREATED` 是当天 | 只 `docker compose restart` 不会应用新代码 |
| 3 | 备份可用 | `infra/backups`（或 `EM_BACKUP_DIR`）有当日 `<库名>-<时间戳>.sql.gz` 与 `-uploads.tar.gz`，`.sha256` 校验通过；`crontab -l` 有每日备份任务（见 `docs/部署与配置手册.md` §9.3） | 备份失败时 `deploy.sh` 会在构建前中止（设计如此） |
| 4 | 数据干净 | `hr_employee` 是真实导入人数；`sys_user` 里没有 demo / test 账号；新建账号 `mustChangePassword=1` | 出现演示员工或演示试卷 → 演示数据没清 |
| 5 | 首次改密有效 | 管理员首次登录被强制跳到改密页，改密后旧口令登录返回 401 | 旧口令还能登录 → 口令策略没生效 |
| 6 | 冒烟通过 | `https://<内网IP>` 登录 → 员工列表照片正常 → 一次交卷 → 成绩页可见；`/meta/health` 200 | 任一环节 5xx 或空白页 → 先回滚，别硬撑 |

> 版本号变更需同步三处 `package.json`（根目录 / `apps/api` / `apps/web`）与 `apps/api/src/core/app-version.ts`（`/meta/health` 与 Swagger 读它）。界面不展示版本号与交付状态（M6-34 起移除），前端无需再同步版本常量。