# M6-30-4 生产密钥轮换与 CORS 白名单（实施记录）

> 所属：M6-30「上线前 P0 整改」第 4 项 ｜ 来源：`docs/上线可行性评估报告-2026-11-28.md` 第三节 P0-4
> 实施：2026-11-28 10:22 ～ 11:0x ｜ 环境：本机 8443 生产栈（em-web/em-api/em-mysql）
> 结论：**已完成并实测通过**；过程中修正了 3 处口径、发现了 1 个脚本缺陷（已修复）。

---

## 1. 风险原状

| 项 | 评估报告口径 | 实测核查结果 |
| --- | --- | --- |
| `JWT_SECRET` | 仍是开发默认值 | ✅ 属实，容器内为 `em-dev-…` |
| `JWT_REFRESH_SECRET` | 仍是开发默认值 | ✅ 属实 |
| `FIELD_ENCRYPT_KEY` | 长度够但未确认来源 | 64 位十六进制，但为早期固定值，需一并轮换 |
| `WEBHOOK_SECRET_KEY` | 报告未列 | ⚠ **补充发现**：同为开发默认串 `em-dev-jwt-secret-change-me-in-production-9f2c`，会被 sha256 派生后用于加密 webhook 密钥 |
| `MCP_TOKEN_SECRET` | 报告未列 | ⚠ **补充发现**：同为开发默认串 |
| `CORS_ORIGINS` | 为空 | ✅ 属实（容器内 `CORS_ORIGINS=`） |

**关键修正**：评估报告写「生成 3 个独立随机密钥（≥32 字符）」，实测代码约束是：

- `apps/api/src/common/utils/crypto.util.ts`：`FIELD_ENCRYPT_KEY` 必须是 **64 位十六进制（32 字节）**，否则启动即抛错；
- `apps/api/src/core/outbox/outbox-secret.service.ts`：`WEBHOOK_SECRET_KEY` 为 64 hex 时按 hex 用，否则取 `sha256(字符串)`；两者都缺时才回落到 `sha256('flyknit-webhook:' + JWT_SECRET)`。

因此实际要轮换的是 **5 个密钥**，口径统一为「64 位十六进制」。

## 2. 最大坑：换钥会废掉库内已有密文

换钥不是改 `.env` 重启那么简单。实测库内已有加密数据（只读探查脚本 `_work/m6-30-4-db-audit.mjs`）：

| 表 / 字段 | 加密密钥 | 数据量 |
| --- | --- | --- |
| `hr_employee.idCardNo` | `FIELD_ENCRYPT_KEY`（AES-256-GCM） | 20 行员工中 **5 行有密文** |
| `webhook_subscription.secretCipher` | `WEBHOOK_SECRET_KEY`（AES-256-GCM） | 1 条订阅 |
| `agent_client.clientSecretHash` | 单向 sha256 哈希 | 4 条，**不受影响** |

若直接换钥上线，这 6 行数据将**永久解不开**（GCM 认证失败 → `decryptField` 返回空串，页面上身份证号静默变空）。所以本项必须「先重加密、再切钥」。

## 3. 交付物

| 文件 | 作用 |
| --- | --- |
| `infra/gen-secrets.sh` | Linux 生产机生成/轮换 5 个密钥，就地改写 `.env.prod`，改动前自动备份为 `.env.prod.bak.<时间戳>`；默认只补「缺失或仍是开发默认值」的键，`--force` 全量轮换；结束时打印后续步骤提醒 |
| `infra/gen-secrets.ps1` | 同上 Windows 版（`RandomNumberGenerator` 取 32 字节随机数；检查 ACL 是否过宽；检测文件是否被 git 忽略） |
| `apps/api/scripts/m6-30-4-rekey.mjs` | **存量密文重加密**：用旧钥解密 → 新钥加密 → 回读校验；默认 dry-run，`--apply` 才写库；新钥已能解的行自动跳过（幂等）；支持 webhook 主密钥的「显式配置」与「JWT 兜底派生」两种历史候选 |
| `infra/deploy.sh` | 新增密钥预检：5 个密钥为空 / 含 `em-dev`、`change-me` 字样 / 非 64 位十六进制 → **直接中止发布**；并校验 `CORS_ORIGINS` 每项必须是 `http(s)://` 完整来源 |
| `infra/.env.prod.example` | 生成方式改为指 `gen-secrets`，补轮换顺序说明、CORS 填写规则与验证命令 |
| `infra/.gitignore` | 新增忽略 `.env.prod.bak.*`、`.env.secrets*`（备份文件含明文密钥，此前未被忽略） |
| `docs/部署与配置手册.md` | 4.3/4.4 口径修正、新增 **4.10 密钥生成与轮换**、5.3 首次部署改为一键生成 |

## 4. 轮换流程（本次实际执行）

```mermaid
flowchart TD
  A["10:25 infra/gen-secrets.ps1 -Force<br/>生成 5 个新钥，备份 .env.prod.bak.20261128-102559"] --> B["10:26 rekey dry-run<br/>idCardNo 5 行可迁、webhook 1 行旧钥解不开"]
  B --> C["10:26 定位 webhook 历史密钥<br/>创建时 WEBHOOK_SECRET_KEY 未配 → 用 JWT 兜底派生"]
  C --> D["10:26 脚本改为多候选旧钥<br/>dry-run 通过：6 行全部可迁"]
  D --> E["10:27 写入新密文（注：dry-run 缺陷导致提前写入，见 §6）"]
  E --> F["10:27 docker compose up -d --force-recreate api<br/>新钥生效，health=200"]
  F --> G["10:28 六项验证全通过"]
```

**耗时**：约 5 分钟（含容器重建）。

## 5. 验证结果（2026-11-28 10:28，全部通过）

| # | 验证项 | 方法 | 结果 |
| --- | --- | --- | --- |
| 1 | 密钥已生效且非默认值 | 比对 `.env.prod` 与容器环境变量的 SHA-256 前 8 位 | 5 个密钥文件=容器 **全部 MATCH**，均 64 位十六进制 |
| 2 | 库内身份证密文可读 | 容器内用新钥解密 | `hr_employee.idCardNo` 5/5 行可解，失败 0 |
| 3 | webhook 密钥可读 | 同上，并校验 `secretLast4` | 可解，尾 4 位一致 |
| 4 | 旧 accessToken 失效 | 轮换前保存令牌再访问 `/employees` | **401** |
| 5 | 旧 refreshToken 失效 | 轮换前保存令牌调 `/auth/refresh` | **401** |
| 6 | 新密钥下可正常登录 | 同一账号重新登录 | **201**，新令牌访问 `/employees` **200** |
| 7 | CORS 白名单内 | `Origin: https://10.10.131.188:8443` | 返回 `access-control-allow-origin` |
| 8 | CORS 白名单外 | `Origin: https://evil.example.com` | 无 ACAO，日志：`[CORS] 拒绝跨域来源 https://evil.example.com（不在 CORS_ORIGINS 白名单）` |
| 9 | 密钥不入库 / 不入 git | `git check-ignore -v` | `.env.prod`、`.env.prod.bak.*` 均被忽略 |
| 10 | 生成脚本可用（Linux） | 容器内对模板跑 `gen-secrets.sh --force` | 5 键均 64 hex，55 行注释与原配置保留 |

**CORS 当前值**（本机验证栈，上线前需换成厂区真实地址）：

```ini
CORS_ORIGINS=https://10.10.131.188:8443,http://10.10.131.188:8080,https://127.0.0.1:8443,http://127.0.0.1:8080,https://localhost:8443,http://localhost:8080
```

> 同源部署（nginx 反代 `/api/v1`）本身不产生跨域，留空 = 默认拒绝跨域也是安全态；前端与 API 分机、或手机端直连 API 时必须填白名单。

## 6. 过程记录：一个自己引入的缺陷

`m6-30-4-rekey.mjs` 初版把写库动作写成 `if (write) await write(next)`，而 `write` 函数总是被传入，**导致 dry-run 也写了库**（首次 dry-run 输出「迁移 5」，实际已落盘）。发现方式：第二次 dry-run 显示「已是新钥 5」，与首次不一致。

处理：①立即改为 `if (apply) await write(next)`；②连续两次 dry-run 输出一致（0 迁移 / 已是新钥），确认真幂等；③因为那一刻库内已是新钥密文、而运行中的容器还是旧钥（这段时间身份证号在页面上会显示为空，**约 1 分钟**），所以随即重建容器把新钥切上去，缩短不一致窗口。

教训：**凡「默认不写入」的脚本，必须用只读方式反证一次（跑两次看结果是否变化），不能只看它打印了「未写入」。**

## 7. 后续运维约定

1. **常规轮换**：建议每 6～12 个月，或运维/开发人员离场、疑似泄露时立即执行；流程固定为本文件 §4。
2. **轮换前**：先备份数据库（`infra/backup.ps1` / `infra/backup.sh`），再跑 `gen-secrets`；`.env.prod.bak.*` 用完即删（脚本已提示）。
3. **禁止**：手工把 `em-dev-*` 写回生产；`JWT_SECRET` 与 `JWT_REFRESH_SECRET` 取同一个值。
4. **上线后**：把 `CORS_ORIGINS` 收敛为厂区实际访问地址（含 8080/8443 或不带端口），删除 `127.0.0.1` / `localhost` 这类本机来源。
5. **验收**：任何一次轮换都用 §5 的 10 项清单跑一遍，尤其第 2、3 项（数据可读性）。

## 8. 仍需领导决定的事

- 生产环境的 `CORS_ORIGINS` 最终填哪个地址（厂区访问域名/IP + 端口），确认后我改 `.env.prod` 并重建 web/api 即可，不影响数据。
- 是否需要顺带把 `MCP_TOKEN_SECRET` 也纳入 6 个月定期轮换清单（本项已换，但影响 MCP 客户端，需要通知对接方）。