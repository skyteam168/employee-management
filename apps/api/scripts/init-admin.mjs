#!/usr/bin/env node
/**
 * ============================================================================
 * M6-30-1 首次部署初始化管理员（生产用，一次性）
 * ----------------------------------------------------------------------------
 * 只做四件事，不导入任何演示数据：
 *   1) 写权限基线：按 @em/shared 的 PERMISSIONS 幂等 upsert 全部权限项；
 *   2) 同步角色预设：按 @em/shared 的 ROLE_PRESETS 补角色（缺则建，已有只改名称，不动授权）；
 *   3) 建/修 SUPER_ADMIN 角色：授予全部权限 + 全厂数据范围（ALL）；
 *   4) 建一个管理员账号并绑 SUPER_ADMIN 角色，口令用 bcrypt 存哈希。
 *
 * 只补角色、不碰账号（已上线库加新角色用，例如 M6-31 的车间登记员）：
 *   docker compose ... run --rm --no-deps --entrypoint node api scripts/init-admin.mjs --roles-only
 *
 * 为什么不直接用 prisma/seed.ts：seed.ts 是**演示数据**播种器（五个演示账号、
 * 演示员工、agent 客户端、演示考试记录），上生产会把假数据写进正式库。
 *
 * 运行方式（由 infra/deploy.sh 在首次部署时触发）：
 *   RUN_SEED=1 ./infra/deploy.sh
 * 等价于：
 *   docker compose ... run --rm --no-deps --entrypoint node api scripts/init-admin.mjs
 *
 * 环境变量（都在 infra/.env.prod）：
 *   INIT_ADMIN_USERNAME        必填，3~32 位字母数字及 . _ -
 *   INIT_ADMIN_PASSWORD        必填，≥8 位；首次登录会被要求改密
 *   INIT_ADMIN_DISPLAY_NAME    可选，默认「系统管理员」
 *   INIT_ADMIN_MUST_CHANGE_PASSWORD  可选，置 0 则首次登录不强制改密（默认强制）
 *   INIT_ADMIN_FORCE_RESET     可选，置 1 且账号已存在时**重置口令**并强制改密；
 *                              默认不碰已有账号的口令（幂等，可反复执行）
 *
 * 安全：
 *   - 口令只从环境读取，不落日志、不回显（只打印长度）；
 *   - 账号已存在时默认**不覆盖口令**，避免重跑发版脚本把线上口令改回模板值。
 * ============================================================================
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { PERMISSIONS, ROLE_PRESETS, hasPermission } from '@em/shared';

const ROLE_CODE = 'SUPER_ADMIN';
const BCRYPT_ROUNDS = 10;

const prisma = new PrismaClient();

function log(msg) {
  console.log(`[init-admin] ${msg}`);
}
function warn(msg) {
  console.warn(`[init-admin] 注意：${msg}`);
}
function fail(msg) {
  console.error(`[init-admin] 失败：${msg}`);
}

/** 把 DATABASE_URL 里的口令遮掉，只留 host/db，便于运维确认打到了哪个库 */
function maskDatabaseUrl(url) {
  if (!url) return '(未设置)';
  return url.replace(/:\/\/([^:/@]+):[^@]*@/, '://$1:***@');
}

/** 读环境变量并做入口校验；不合法时返回 null（已打印原因） */
function readConfig() {
  const cfg = {
    username: (process.env.INIT_ADMIN_USERNAME || '').trim(),
    password: process.env.INIT_ADMIN_PASSWORD || '',
    displayName: (process.env.INIT_ADMIN_DISPLAY_NAME || '').trim() || '系统管理员',
    forceReset: process.env.INIT_ADMIN_FORCE_RESET === '1',
    mustChange: process.env.INIT_ADMIN_MUST_CHANGE_PASSWORD !== '0',
  };

  if (!cfg.username) {
    fail('缺少 INIT_ADMIN_USERNAME（在 infra/.env.prod 里设置）');
    return null;
  }
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(cfg.username)) {
    fail(`INIT_ADMIN_USERNAME 不合法：${cfg.username}（只允许字母数字及 . _ -，长度 3~32）`);
    return null;
  }
  if (!cfg.password) {
    fail('缺少 INIT_ADMIN_PASSWORD（在 infra/.env.prod 里设置，不要提交到 git）');
    return null;
  }
  if (cfg.password.length < 8) {
    fail(`INIT_ADMIN_PASSWORD 太短（当前 ${cfg.password.length} 位，至少 8 位）`);
    return null;
  }
  if (/^〔.*〕$/.test(cfg.password)) {
    fail('INIT_ADMIN_PASSWORD 还是模板占位符，请改成真实口令');
    return null;
  }
  if (cfg.password.length < 12) {
    warn(`管理员口令只有 ${cfg.password.length} 位，建议 ≥12 位且含大小写/数字/符号`);
  }
  if (cfg.displayName.length > 100) {
    fail('INIT_ADMIN_DISPLAY_NAME 超过 100 字');
    return null;
  }
  return cfg;
}

/** 1) 权限基线：与 seed.ts 同一份来源（@em/shared 的 PERMISSIONS），幂等 */
async function syncPermissions() {
  for (const p of PERMISSIONS) {
    const data = {
      nameZh: p.nameZh,
      nameVi: p.nameVi,
      nameEn: p.nameEn,
      module: p.module,
      type: p.type,
      parentCode: p.parentCode ?? null,
      routePath: p.routePath ?? null,
      icon: p.icon ?? null,
      sortOrder: p.sortOrder ?? 0,
    };
    await prisma.permission.upsert({
      where: { code: p.code },
      update: data,
      create: { id: randomUUID(), code: p.code, ...data },
    });
  }
  const total = await prisma.permission.count();
  log(`权限基线：${PERMISSIONS.length} 项已同步（库内共 ${total} 项）`);
}

/**
 * 2b) 角色预设（M6-31）：把 @em/shared 的 ROLE_PRESETS 落到库里。
 *
 * 为什么需要：M6-30-6 给 seed-demo.ts 加了 SEED_DEMO=1 硬闸，角色预设原本只写在演示种子里，
 * 本脚本又只建 SUPER_ADMIN —— 空库上线后系统里只有一个角色，车间开账号时选不到「车间经理」
 * 「车间登记员」这些预设。所以预设上移到 shared，由这里统一补齐。
 *
 * 幂等策略：
 *   · 角色不存在 → 建角色 + 按 patterns 展开授权 + 写数据范围；
 *   · 角色已存在 → 只更新名称/描述，**不动授权和数据范围**（避免冲掉管理员在界面上调过的授权）；
 *   · 确需按预设重置授权：加 --sync-role-permissions（或 SYNC_ROLE_PERMISSIONS=1）。
 *
 * 数据范围：预设里写了 deptCode 且库里有该部门编码时才绑具体部门；否者 scopeId 留空，
 * 表示「按账号关联员工的所属部门动态解析」（apps/api/src/core/access/access.service.ts），
 * 这样生产库里部门编码与演示库不同也能用，新增车间不必回来改角色。
 */
async function syncRolePresets(opts = {}) {
  const force = !!opts.force;
  const perms = await prisma.permission.findMany({ select: { id: true, code: true } });
  const depts = await prisma.dept.findMany({ select: { id: true, code: true } });
  const deptIdByCode = new Map(depts.map((d) => [d.code, d.id]));

  let created = 0;
  let renamed = 0;
  let grantsWritten = 0;

  for (const preset of ROLE_PRESETS) {
    for (const pattern of preset.patterns) {
      if (!perms.some((p) => hasPermission([pattern], p.code))) {
        warn(`角色 ${preset.code} 的权限模式「${pattern}」没有匹配到任何权限码，请检查拼写`);
      }
    }

    const meta = {
      nameZh: preset.nameZh,
      nameVi: preset.nameVi,
      nameEn: preset.nameEn,
      description: preset.description,
      isSystem: true,
    };
    const existing = await prisma.role.findUnique({ where: { code: preset.code }, select: { id: true } });
    const role = existing
      ? await prisma.role.update({ where: { code: preset.code }, data: meta })
      : await prisma.role.create({ data: { id: randomUUID(), code: preset.code, ...meta } });
    if (existing) renamed++;
    else created++;

    if (existing && !force) continue;

    const permissionIds = perms.filter((p) => hasPermission(preset.patterns, p.code)).map((p) => p.id);
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    if (permissionIds.length > 0) {
      await prisma.rolePermission.createMany({
        data: permissionIds.map((permissionId) => ({ roleId: role.id, permissionId })),
        skipDuplicates: true,
      });
    }

    await prisma.roleDataScope.deleteMany({ where: { roleId: role.id } });
    for (const scope of preset.scopes) {
      const scopeId = scope.deptCode ? deptIdByCode.get(scope.deptCode) ?? null : null;
      await prisma.roleDataScope.create({
        data: { id: randomUUID(), roleId: role.id, scopeType: scope.type, scopeId },
      });
    }

    grantsWritten++;
    log(`  角色 ${preset.code}：${permissionIds.length} 项权限，${preset.scopes.length} 条数据范围`);
  }

  log(
    `角色预设：共 ${ROLE_PRESETS.length} 个（新建 ${created}，更新名称 ${renamed}，写入授权 ${grantsWritten}` +
      `${force ? '，--sync-role-permissions 已按预设重置' : '，已存在角色的授权保持不变'}）`,
  );
}

/** 2) SUPER_ADMIN 角色：全权限 + 全厂数据范围 */
async function syncSuperAdminRole() {
  const role = await prisma.role.upsert({
    where: { code: ROLE_CODE },
    update: {
      nameZh: '超级管理员',
      nameVi: 'Quản trị hệ thống',
      nameEn: 'Super Admin',
      description: '拥有全部功能与全厂数据权限',
      isSystem: true,
    },
    create: {
      id: randomUUID(),
      code: ROLE_CODE,
      nameZh: '超级管理员',
      nameVi: 'Quản trị hệ thống',
      nameEn: 'Super Admin',
      description: '拥有全部功能与全厂数据权限',
      isSystem: true,
    },
  });

  const perms = await prisma.permission.findMany({ select: { id: true } });
  await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
  if (perms.length > 0) {
    await prisma.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
      skipDuplicates: true,
    });
  }

  // SUPER_ADMIN 的数据范围恒为 ALL；被改成别的范围会让管理员看不到全厂数据
  await prisma.roleDataScope.deleteMany({ where: { roleId: role.id } });
  await prisma.roleDataScope.create({
    data: { id: randomUUID(), roleId: role.id, scopeType: 'ALL', scopeId: null },
  });

  log(`角色 ${ROLE_CODE}：${perms.length} 项权限，数据范围 ALL`);
  return role;
}

/** 3) 管理员账号 */
async function ensureAdminUser(cfg, role) {
  const existing = await prisma.user.findUnique({
    where: { username: cfg.username },
    select: { id: true, displayName: true, status: true, deletedAt: true, userRoles: { select: { roleId: true } } },
  });

  if (!existing) {
    const hash = await bcrypt.hash(cfg.password, BCRYPT_ROUNDS);
    const created = await prisma.user.create({
      data: {
        id: randomUUID(),
        username: cfg.username,
        password: hash,
        displayName: cfg.displayName,
        status: 1,
        mustChangePassword: cfg.mustChange,
      },
      select: { id: true },
    });
    await prisma.userRole.create({ data: { userId: created.id, roleId: role.id } });
    log(`账号 ${cfg.username} 已创建（显示名：${cfg.displayName}，首次登录${cfg.mustChange ? '需' : '不'}改密）`);
    return 'created';
  }

  if (existing.deletedAt) {
    warn(`账号 ${cfg.username} 处于已删除状态（deletedAt=${existing.deletedAt.toISOString()}），本次未改动；如需启用请先在系统里恢复`);
  }
  if (existing.status !== 1) {
    warn(`账号 ${cfg.username} 状态为 ${existing.status}（非启用），本次未自动启用`);
  }

  if (!existing.userRoles.some((ur) => ur.roleId === role.id)) {
    await prisma.userRole.create({ data: { userId: existing.id, roleId: role.id } });
    log(`账号 ${cfg.username} 已存在，补绑 ${ROLE_CODE} 角色`);
  }

  if (cfg.forceReset) {
    const hash = await bcrypt.hash(cfg.password, BCRYPT_ROUNDS);
    await prisma.user.update({
      where: { id: existing.id },
      data: { password: hash, mustChangePassword: true, loginFailCount: 0, lockedUntil: null },
    });
    log(`账号 ${cfg.username} 口令已按 INIT_ADMIN_FORCE_RESET=1 重置，并解除登录失败锁定`);
    return 'password-reset';
  }

  log(`账号 ${cfg.username} 已存在（显示名：${existing.displayName}），按幂等策略**未改口令**`);
  log('  确需重置口令：INIT_ADMIN_FORCE_RESET=1 再跑一次（会同时要求下次登录改密）');
  return 'kept';
}

async function main() {
  // M6-31：--roles-only 只补角色预设，不建管理员账号（已上线库补新角色用）；
  // --sync-role-permissions 连授权与数据范围一起按预设重置（会冲掉界面上的手工调整）
  const argv = process.argv.slice(2);
  const rolesOnly = argv.includes('--roles-only');
  const forceGrants = argv.includes('--sync-role-permissions') || process.env.SYNC_ROLE_PERMISSIONS === '1';

  log(`目标库：${maskDatabaseUrl(process.env.DATABASE_URL)}`);

  let cfg = null;
  if (!rolesOnly) {
    cfg = readConfig();
    if (!cfg) {
      process.exitCode = 1;
      return;
    }
  }

  await prisma.$queryRaw`SELECT 1`;
  log('数据库连接正常');

  await syncPermissions();
  await syncRolePresets({ force: forceGrants });

  if (rolesOnly) {
    log('----------------------------------------');
    log('完成：只同步了权限基线与角色预设（--roles-only，未改动任何账号）');
    return;
  }

  const role = await syncSuperAdminRole();
  const action = await ensureAdminUser(cfg, role);

  log('----------------------------------------');
  log(`完成：账号=${cfg.username}，口令长度=${cfg.password.length}（不回显）`);
  log(`结果：${action}`);
  log('后续：');
  log('  1) 用该账号登录系统，首次登录按提示改密（如已关闭强制改密请自行定期更换）');
  log('  2) 下一次发版不要再带 RUN_SEED=1（普通 ./infra/deploy.sh 即可）');
}

main()
  .catch((err) => {
    fail(err && err.message ? err.message : String(err));
    if (err && err.code) console.error(`[init-admin] Prisma 错误码：${err.code}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });