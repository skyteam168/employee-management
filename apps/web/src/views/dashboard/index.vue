<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { employeeApi } from '@/api/employee';
import { employeeSkillApi } from '@/api/employeeSkill';
import { examTaskApi } from '@/api/examTask';
import { talkApi } from '@/api/talk';
import { menuLabel, resolveMenuIcon } from '@/utils/menu';
import { APP_MILESTONE, APP_RELEASE_DATE, APP_RELEASE_LABEL, APP_VERSION } from '@/constants/release';

const { t } = useI18n();
const auth = useAuthStore();
const router = useRouter();

const scopeLabel = computed(() => {
  if (auth.dataScope === 'ALL') return t('layout.allData');
  if (auth.dataScope === 'DEPT') return t('layout.deptScope');
  return t('layout.selfScope');
});

/**
 * 工作台概览：四块业务数字都按当前账号权限单独取，
 * 没权限的留 null（卡片显示 — 与原因），不会触发 403 弹窗。
 */
const overview = ref<{
  employees: number | null;
  ongoingExams: number | null;
  pendingFollowUps: number | null;
  expiringCerts: number | null;
}>({ employees: null, ongoingExams: null, pendingFollowUps: null, expiringCerts: null });

async function loadOverview(): Promise<void> {
  const tasks: Array<Promise<unknown>> = [];
  if (auth.hasPermission('employee:profile:read')) {
    tasks.push(
      employeeApi
        .list({ page: 1, pageSize: 1, employmentStatus: 'ACTIVE' })
        .then((result) => {
          overview.value.employees = result.total;
        })
        .catch(() => undefined),
    );
  }
  if (auth.hasPermission('exam:task:read')) {
    tasks.push(
      examTaskApi
        .stats({})
        .then((result) => {
          overview.value.ongoingExams = result.ongoing;
        })
        .catch(() => undefined),
    );
  }
  if (auth.hasPermission('talk:followup:read')) {
    tasks.push(
      talkApi
        .followUpSummary({})
        .then((result) => {
          overview.value.pendingFollowUps = result.pending;
        })
        .catch(() => undefined),
    );
  }
  if (auth.hasPermission('employee:certificate:read')) {
    tasks.push(
      employeeSkillApi
        .expiring({ days: 30 })
        .then((result) => {
          overview.value.expiringCerts = result.summary.within30;
        })
        .catch(() => undefined),
    );
  }
  await Promise.all(tasks);
}

const metricCards = computed(() => {
  const value = (n: number | null) => (n === null ? '—' : n);
  const hint = (n: number | null, hasPermission: boolean) =>
    hasPermission ? '' : t('dashboard.metric.noPermission');
  return [
    {
      key: 'employees',
      label: t('dashboard.metric.employees'),
      value: value(overview.value.employees),
      hint: hint(overview.value.employees, auth.hasPermission('employee:profile:read')),
    },
    {
      key: 'exams',
      label: t('dashboard.metric.ongoingExams'),
      value: value(overview.value.ongoingExams),
      hint: hint(overview.value.ongoingExams, auth.hasPermission('exam:task:read')),
    },
    {
      key: 'followUps',
      label: t('dashboard.metric.pendingFollowUps'),
      value: value(overview.value.pendingFollowUps),
      hint: hint(overview.value.pendingFollowUps, auth.hasPermission('talk:followup:read')),
    },
    {
      key: 'certs',
      label: t('dashboard.metric.expiringCerts'),
      value: value(overview.value.expiringCerts),
      hint: hint(overview.value.expiringCerts, auth.hasPermission('employee:certificate:read')),
    },
  ];
});

const accountStats = computed(() => [
  { key: 'menu', label: t('dashboard.menuCount'), value: auth.menus.length },
  { key: 'perm', label: t('dashboard.permCount'), value: auth.permissions.size },
  { key: 'role', label: t('dashboard.roleCount'), value: auth.roles.length },
  { key: 'scope', label: t('dashboard.dataScope'), value: scopeLabel.value },
]);

const apiDocsUrl = computed(() => {
  const origin = window.location.origin.replace(/:\d+$/, ':3200');
  return `${origin}/docs`;
});

onMounted(() => {
  void loadOverview();
});
</script>

<template>
  <div class="dashboard">
    <section class="hero page-card">
      <div>
        <h2>{{ t('dashboard.greeting', { name: auth.displayName }) }}</h2>
        <p>{{ t('dashboard.subtitle', { username: auth.user?.username }) }}</p>
      </div>
      <el-tag type="success" effect="plain" size="large">
        {{ APP_RELEASE_LABEL }}
      </el-tag>
    </section>

    <section class="stats">
      <div v-for="item in metricCards" :key="item.key" class="stat page-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
        <span v-if="item.hint" class="stat-hint">{{ item.hint }}</span>
      </div>
    </section>

    <section class="stats stats--account">
      <div v-for="item in accountStats" :key="item.key" class="stat page-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </div>
    </section>

    <section class="release page-card">
      <div class="section-head">
        <h3>{{ t('dashboard.release.title') }}</h3>
        <span>{{ t('dashboard.release.milestone', { milestone: APP_MILESTONE, version: APP_VERSION }) }}</span>
      </div>
      <ul class="release-list">
        <li>
          <span>{{ t('dashboard.release.modules') }}</span>
          <strong>{{ t('dashboard.release.modulesValue') }}</strong>
        </li>
        <li>
          <span>{{ t('dashboard.release.pending') }}</span>
          <strong>{{ t('dashboard.release.pendingValue') }}</strong>
        </li>
        <li>
          <span>{{ t('dashboard.release.updated') }}</span>
          <strong>{{ APP_RELEASE_DATE }}</strong>
        </li>
      </ul>
      <a :href="apiDocsUrl" target="_blank" rel="noopener">{{ t('dashboard.apiDoc') }}</a>
    </section>

    <section class="page-card quick">
      <div class="section-head">
        <h3>{{ t('dashboard.quickNav') }}</h3>
        <span>{{ t('dashboard.overview') }}</span>
      </div>
      <div v-if="auth.menus.length" class="quick-grid">
        <button
          v-for="menu in auth.menus"
          :key="menu.code"
          type="button"
          class="quick-item"
          @click="router.push(menu.routePath ?? '/')"
        >
          <el-icon :size="18"><component :is="resolveMenuIcon(menu.icon)" /></el-icon>
          <span>{{ menuLabel(menu) }}</span>
        </button>
      </div>
      <el-empty v-else :description="t('dashboard.noMenu')" />
    </section>
  </div>
</template>

<style scoped>
.dashboard {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.hero {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 26px;
  overflow: hidden;
  /* M6-26：渐变与柔光全部走主题变量（由 stores/theme.ts 按主色 + 明暗派生） */
  background: radial-gradient(70% 150% at 100% 0%, var(--fk-hero-glow) 0%, transparent 68%),
    linear-gradient(96deg, var(--fk-hero-from) 0%, var(--fk-hero-to) 100%);
}

/* 左侧主色高光条：换主色 / 切暗色都跟着走 */
.hero::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 4px;
  background: linear-gradient(180deg, var(--fk-blue) 0%, var(--fk-blue-deep) 100%);
}

.hero h2 {
  margin: 0 0 6px;
  font-size: 20px;
  font-weight: 700;
  color: var(--fk-text);
}

.hero p {
  margin: 0;
  font-size: 12px;
  color: var(--fk-text-muted);
}

/* 版本徽标：暗色下绿色 plain 标签对比偏低，改为跟随主题描边 + 主色字 */
.hero :deep(.el-tag) {
  border-color: var(--fk-border);
  background: var(--fk-surface);
  color: var(--fk-blue);
}

.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 18px 20px;
}

.stat-label {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.stat-value {
  font-size: 26px;
  font-weight: 700;
  color: var(--fk-blue);
}

.stat-hint {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.stats--account .stat-value {
  font-size: 18px;
  color: var(--fk-text);
}

.release {
  padding: 18px 24px 20px;
}

.release-list {
  margin: 0 0 10px;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
}

.release-list li {
  display: flex;
  gap: 12px;
  line-height: 1.7;
}

.release-list li > span {
  flex: 0 0 96px;
  color: var(--fk-text-muted);
}

.release-list li > strong {
  font-weight: 500;
  color: var(--fk-text);
}

.release a {
  font-size: 12px;
  color: var(--fk-blue);
}

.quick {
  padding: 20px 24px 24px;
}

.section-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 16px;
}

.section-head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.section-head span {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 12px;
}

.quick-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border: 1px solid var(--fk-border);
  border-radius: 10px;
  background: var(--fk-surface);
  color: var(--fk-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
}

.quick-item:hover {
  border-color: var(--fk-blue);
  box-shadow: var(--fk-shadow-sm);
  transform: translateY(-1px);
  color: var(--fk-blue);
}
</style>