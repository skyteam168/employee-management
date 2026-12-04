<script setup lang="ts">
import { computed, onMounted, reactive, ref, type Component } from 'vue';
import { useI18n } from 'vue-i18n';
import { Bell, Calendar, Notebook, Refresh, User } from '@element-plus/icons-vue';
import { useRouter } from 'vue-router';
import type {
  CertificateExpirySummary,
  ExamTaskListItem,
  ExamTaskSummary,
  ExpiringCertificateItem,
  TalkFollowUpItem,
  TalkFollowUpSummary,
} from '@em/shared';
import { useAuthStore } from '@/stores/auth';
import { employeeApi } from '@/api/employee';
import { employeeSkillApi } from '@/api/employeeSkill';
import { examTaskApi } from '@/api/examTask';
import { talkApi } from '@/api/talk';
import { currentLocale } from '@/locales';
import { groupMenus, menuLabel, resolveMenuIcon } from '@/utils/menu';
import { APP_MILESTONE, APP_RELEASE_DATE, APP_VERSION } from '@/constants/release';

const { t } = useI18n();
const auth = useAuthStore();
const router = useRouter();

/** 各业务页路径（与 @em/shared permissions 的 routePath 保持一致） */
const ROUTES = {
  employees: '/employees',
  certificates: '/certificates',
  followUps: '/talk-follow-ups',
  examTasks: '/exam/tasks',
} as const;

const scopeLabel = computed(() => {
  if (auth.dataScope === 'ALL') return t('layout.allData');
  if (auth.dataScope === 'DEPT') return t('layout.deptScope');
  return t('layout.selfScope');
});

const newPermission = {
  employees: 'employee:profile:read',
  exams: 'exam:task:read',
  followUps: 'talk:followup:read',
  certificates: 'employee:certificate:read',
} as const;

const can = computed(() => ({
  employees: auth.hasPermission(newPermission.employees),
  exams: auth.hasPermission(newPermission.exams),
  followUps: auth.hasPermission(newPermission.followUps),
  certificates: auth.hasPermission(newPermission.certificates),
}));

// ---------- 工具 ----------

const pad = (value: number): string => String(value).padStart(2, '0');

/** 纯日期串直接切片，避免 new Date('YYYY-MM-DD') 按 UTC 解析跨时区差一天 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** MM/DD：兼容 YYYY-MM-DD 与 ISO 时间串 */
function monthDay(value?: string | null): string {
  if (!value) return '—';
  if (DATE_ONLY.test(value)) return `${value.slice(5, 7)}/${value.slice(8, 10)}`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.length >= 10 ? value.slice(5, 10).replace('-', '/') : value;
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

/** MM/DD HH:mm：考试时间窗用 */
function monthDayTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${monthDay(value)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 当前界面语言下的日期标题：2026年12月4日星期四 / Dec 4, 2026 Thursday … */
const todayText = computed(() =>
  new Intl.DateTimeFormat(currentLocale(), {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date()),
);

/** 按时段问候：早上 / 下午 / 晚上 */
const greetingText = computed(() => {
  const hour = new Date().getHours();
  const key =
    hour < 12
      ? 'dashboard.greetingMorning'
      : hour < 18
        ? 'dashboard.greetingAfternoon'
        : 'dashboard.greetingEvening';
  return t(key, { name: auth.displayName });
});

function deptLabel(item: { deptNameZh?: string | null; deptNameVi?: string | null }): string {
  const locale = currentLocale();
  if (locale === 'vi-VN') return item.deptNameVi || item.deptNameZh || '';
  return item.deptNameZh || item.deptNameVi || '';
}

function examTitle(item: ExamTaskListItem): string {
  const locale = currentLocale();
  if (locale === 'vi-VN') return item.titleVi || item.titleZh;
  if (locale === 'en-US') return item.titleEn || item.titleZh;
  return item.titleZh;
}

// ---------- 数据 ----------

const headcount = ref<number | null>(null);
const followUpSummary = ref<TalkFollowUpSummary | null>(null);
const followUps = ref<TalkFollowUpItem[]>([]);
const certSummary = ref<CertificateExpirySummary | null>(null);
const certItems = ref<ExpiringCertificateItem[]>([]);
const examStats = ref<ExamTaskSummary | null>(null);
const examTasks = ref<ExamTaskListItem[]>([]);
const updatedAt = ref('');
const loading = reactive({ headcount: true, followUps: true, certificates: true, exams: true });

/** 在职员工数：只取 total，不拉整页数据 */
async function loadHeadcount(): Promise<void> {
  if (!can.value.employees) {
    headcount.value = null;
    loading.headcount = false;
    return;
  }
  loading.headcount = true;
  try {
    const result = await employeeApi.list({ page: 1, pageSize: 1, employmentStatus: 'ACTIVE' });
    headcount.value = result.total;
  } catch {
    headcount.value = null;
  } finally {
    loading.headcount = false;
  }
}

/** 谈话跟进：统计（逾期 / 7 天内）+ 最近的 5 条待办 */
async function loadFollowUps(): Promise<void> {
  if (!can.value.followUps) {
    followUpSummary.value = null;
    followUps.value = [];
    loading.followUps = false;
    return;
  }
  loading.followUps = true;
  try {
    const [summary, page] = await Promise.all([
      talkApi.followUpSummary({}),
      talkApi.followUpList({ page: 1, pageSize: 5, status: 'PENDING' }),
    ]);
    followUpSummary.value = summary;
    followUps.value = page.items ?? [];
  } catch {
    followUpSummary.value = null;
    followUps.value = [];
  } finally {
    loading.followUps = false;
  }
}

/** 证书：30 天内到期汇总 + 最紧急的 5 条（已过期排最前） */
async function loadCertificates(): Promise<void> {
  if (!can.value.certificates) {
    certSummary.value = null;
    certItems.value = [];
    loading.certificates = false;
    return;
  }
  loading.certificates = true;
  try {
    const result = await employeeSkillApi.expiring({ days: 30 });
    certSummary.value = result.summary;
    certItems.value = [...(result.items ?? [])]
      .sort((a, b) => (a.daysLeft ?? Number.MAX_SAFE_INTEGER) - (b.daysLeft ?? Number.MAX_SAFE_INTEGER))
      .slice(0, 5);
  } catch {
    certSummary.value = null;
    certItems.value = [];
  } finally {
    loading.certificates = false;
  }
}

/** 考试：已发布任务的指标 + 时间窗内 / 即将开始的 5 条 */
async function loadExams(): Promise<void> {
  if (!can.value.exams) {
    examStats.value = null;
    examTasks.value = [];
    loading.exams = false;
    return;
  }
  loading.exams = true;
  try {
    const [stats, page] = await Promise.all([
      examTaskApi.stats({}),
      examTaskApi.list({ page: 1, pageSize: 20, status: 'PUBLISHED' }),
    ]);
    examStats.value = stats;
    const order: Record<ExamTaskListItem['windowState'], number> = {
      ONGOING: 0,
      NOT_STARTED: 1,
      ENDED: 2,
    };
    examTasks.value = [...(page.items ?? [])]
      .sort((a, b) => {
        const diff = order[a.windowState] - order[b.windowState];
        if (diff !== 0) return diff;
        return new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
      })
      .slice(0, 5);
  } catch {
    examStats.value = null;
    examTasks.value = [];
  } finally {
    loading.exams = false;
  }
}

async function reloadAll(): Promise<void> {
  await Promise.all([loadHeadcount(), loadFollowUps(), loadCertificates(), loadExams()]);
  updatedAt.value = monthDayTime(new Date().toISOString());
}

const refreshing = computed(
  () => loading.headcount || loading.followUps || loading.certificates || loading.exams,
);

// ---------- KPI ----------

interface MetricCard {
  key: string;
  label: string;
  value: string | number;
  hint: string;
  icon: Component;
  tone: 'blue' | 'green' | 'amber' | 'red';
  to?: string;
  clickable: boolean;
}

const metricCards = computed<MetricCard[]>(() => {
  const value = (n: number | null | undefined): string | number => (n === null || n === undefined ? '—' : n);
  return [
    {
      key: 'employees',
      label: t('dashboard.metric.employees'),
      value: value(headcount.value),
      hint: can.value.employees
        ? t('dashboard.metric.employeesHint', { scope: scopeLabel.value })
        : t('dashboard.metric.noPermission'),
      icon: User,
      tone: 'blue',
      to: ROUTES.employees,
      clickable: can.value.employees,
    },
    {
      key: 'exams',
      label: t('dashboard.metric.ongoingExams'),
      value: value(examStats.value?.ongoing),
      hint: examStats.value
        ? t('dashboard.metric.examHint', {
            upcoming: examStats.value.upcoming,
            published: examStats.value.published,
          })
        : can.value.exams
          ? ''
          : t('dashboard.metric.noPermission'),
      icon: Calendar,
      tone: 'green',
      to: ROUTES.examTasks,
      clickable: can.value.exams,
    },
    {
      key: 'followUps',
      label: t('dashboard.metric.pendingFollowUps'),
      value: value(followUpSummary.value?.pending),
      hint: followUpSummary.value
        ? t('dashboard.metric.followUpHint', {
            overdue: followUpSummary.value.overdue,
            dueSoon: followUpSummary.value.dueSoon,
          })
        : can.value.followUps
          ? ''
          : t('dashboard.metric.noPermission'),
      icon: Notebook,
      tone: 'amber',
      to: ROUTES.followUps,
      clickable: can.value.followUps,
    },
    {
      key: 'certs',
      label: t('dashboard.metric.expiringCerts'),
      value: value(certSummary.value?.within30),
      hint: certSummary.value
        ? t('dashboard.metric.certHint', {
            expired: certSummary.value.expired,
            within60: certSummary.value.within60,
          })
        : can.value.certificates
          ? ''
          : t('dashboard.metric.noPermission'),
      icon: Bell,
      tone: 'red',
      to: ROUTES.certificates,
      clickable: can.value.certificates,
    },
  ];
});

function openMetric(card: MetricCard): void {
  if (card.clickable && card.to) router.push(card.to);
}

// ---------- 账号与快捷入口 ----------

const accountStats = computed(() => [
  { key: 'menu', label: t('dashboard.menuCount'), value: auth.menus.length },
  { key: 'perm', label: t('dashboard.permCount'), value: auth.permissions.size },
  { key: 'role', label: t('dashboard.roleCount'), value: auth.roles.length },
]);

const roleNames = computed(() => {
  const locale = currentLocale();
  return auth.roles
    .map((role) => {
      if (locale === 'vi-VN') return role.nameVi || role.nameZh || role.code;
      if (locale === 'en-US') return role.nameEn || role.nameZh || role.code;
      return role.nameZh || role.code;
    })
    .slice(0, 3);
});

const menuGroups = computed(() => groupMenus(auth.menus));

function openMenu(routePath?: string | null): void {
  if (routePath) router.push(routePath);
}

// ---------- 待办行的文案 ----------

function followUpTag(item: TalkFollowUpItem): { type: 'danger' | 'warning' | 'info'; text: string } {
  if (item.overdueDays > 0) {
    return { type: 'danger', text: t('dashboard.overdueDays', { n: item.overdueDays }) };
  }
  if (item.daysLeft === 0) return { type: 'warning', text: t('dashboard.dueToday') };
  if (item.daysLeft > 0 && item.daysLeft <= 7) {
    return { type: 'warning', text: t('dashboard.daysLeft', { n: item.daysLeft }) };
  }
  return { type: 'info', text: t('dashboard.daysLeft', { n: item.daysLeft }) };
}

function certTag(item: ExpiringCertificateItem): { type: 'danger' | 'warning' | 'info'; text: string } {
  const days = item.daysLeft;
  if (days === null || days === undefined) return { type: 'info', text: t('dashboard.noExpiry') };
  if (days < 0) return { type: 'danger', text: t('dashboard.expired') };
  if (days === 0) return { type: 'danger', text: t('dashboard.dueToday') };
  return { type: days <= 7 ? 'warning' : 'info', text: t('dashboard.daysLeft', { n: days }) };
}

function examWindowTag(item: ExamTaskListItem): { type: 'success' | 'warning' | 'info'; text: string } {
  if (item.windowState === 'ONGOING') return { type: 'success', text: t('dashboard.windowOngoing') };
  if (item.windowState === 'NOT_STARTED') return { type: 'warning', text: t('dashboard.windowNotStarted') };
  return { type: 'info', text: t('dashboard.windowEnded') };
}

// ---------- 版本与交付状态（保留原文，另项下线） ----------

const apiDocsUrl = computed(() => {
  const origin = window.location.origin.replace(/:\d+$/, ':3200');
  return `${origin}/docs`;
});

onMounted(() => {
  void reloadAll();
});
</script>

<template>
  <div class="dashboard">
    <!-- 欢迎区：今日 / 数据范围 / 账号权限小计 -->
    <section class="hero page-card">
      <div class="hero-main">
        <div class="hero-eyebrow">
          <span class="hero-date">{{ todayText }}</span>
          <span class="hero-dot" aria-hidden="true"></span>
          <span>{{ scopeLabel }}</span>
        </div>
        <h2 class="hero-title">{{ greetingText }}</h2>
        <p class="hero-sub">{{ t('dashboard.subtitle', { username: auth.user?.username }) }}</p>
        <div class="hero-chips">
          <span v-for="role in roleNames" :key="role" class="chip">{{ role }}</span>
          <span class="chip chip--scope">{{ t('dashboard.dataScope') }} · {{ scopeLabel }}</span>
        </div>
        <div class="hero-actions">
          <el-button :loading="refreshing" :icon="Refresh" size="small" @click="reloadAll">
            {{ refreshing ? t('dashboard.refreshing') : t('dashboard.refresh') }}
          </el-button>
          <span v-if="updatedAt" class="hero-updated">
            {{ t('dashboard.updatedAt', { time: updatedAt }) }}
          </span>
        </div>
      </div>
      <div class="hero-side">
        <div v-for="item in accountStats" :key="item.key" class="hero-stat">
          <strong>{{ item.value }}</strong>
          <span>{{ item.label }}</span>
        </div>
      </div>
    </section>

    <!-- KPI：数字 + 业务提示，可点击进入对应页面 -->
    <section class="kpi-grid">
      <article
        v-for="card in metricCards"
        :key="card.key"
        class="kpi page-card"
        :class="[`kpi--${card.tone}`, { 'kpi--clickable': card.clickable }]"
        :role="card.clickable ? 'button' : undefined"
        :tabindex="card.clickable ? 0 : undefined"
        @click="openMetric(card)"
        @keydown.enter="openMetric(card)"
      >
        <div class="kpi-head">
          <span class="kpi-label">{{ card.label }}</span>
          <span class="kpi-icon">
            <el-icon :size="18"><component :is="card.icon" /></el-icon>
          </span>
        </div>
        <strong class="kpi-value">{{ card.value }}</strong>
        <span class="kpi-hint">{{ card.hint || '\u00a0' }}</span>
      </article>
    </section>

    <!-- 待办与提醒 + 考试安排 -->
    <section class="board">
      <article class="panel page-card">
        <header class="panel-head">
          <h3 class="panel-title">
            <el-icon :size="16"><Bell /></el-icon>
            {{ t('dashboard.todoTitle') }}
          </h3>
        </header>

        <div class="subblock">
          <div class="subblock-head">
            <span>
              {{ t('dashboard.followUps') }}
              <em v-if="followUpSummary" class="subblock-count">{{ followUpSummary.pending }}</em>
            </span>
            <button v-if="can.followUps" class="panel-link" type="button" @click="router.push(ROUTES.followUps)">
              {{ t('dashboard.viewAll') }}
            </button>
          </div>
          <ul v-if="followUps.length" class="todo-list">
            <li v-for="item in followUps" :key="item.id" class="todo-row">
              <div class="todo-main">
                <span class="todo-title">{{ item.title }}</span>
                <span class="todo-meta">
                  {{ item.employeeName }}
                  <template v-if="deptLabel(item)"> · {{ deptLabel(item) }}</template>
                  · {{ t('dashboard.dueDate') }} {{ monthDay(item.dueDate) }}
                </span>
              </div>
              <el-tag :type="followUpTag(item).type" size="small" effect="light">
                {{ followUpTag(item).text }}
              </el-tag>
            </li>
          </ul>
          <p v-else class="empty-line">
            {{ can.followUps ? t('dashboard.noFollowUps') : t('dashboard.metric.noPermission') }}
          </p>
        </div>

        <div class="subblock">
          <div class="subblock-head">
            <span>
              {{ t('dashboard.certificates') }}
              <em v-if="certSummary" class="subblock-count">{{ certSummary.within30 }}</em>
            </span>
            <button v-if="can.certificates" class="panel-link" type="button" @click="router.push(ROUTES.certificates)">
              {{ t('dashboard.viewAll') }}
            </button>
          </div>
          <ul v-if="certItems.length" class="todo-list">
            <li v-for="item in certItems" :key="item.id" class="todo-row">
              <div class="todo-main">
                <span class="todo-title">{{ item.displayName }} · {{ item.certName }}</span>
                <span class="todo-meta">
                  <template v-if="deptLabel(item)">{{ deptLabel(item) }} · </template>
                  {{ t('dashboard.expireDate') }} {{ monthDay(item.expireDate) }}
                  <template v-if="item.certNo"> · {{ item.certNo }}</template>
                </span>
              </div>
              <el-tag :type="certTag(item).type" size="small" effect="light">{{ certTag(item).text }}</el-tag>
            </li>
          </ul>
          <p v-else class="empty-line">
            {{ can.certificates ? t('dashboard.noCertificates') : t('dashboard.metric.noPermission') }}
          </p>
        </div>
      </article>

      <article class="panel page-card">
        <header class="panel-head">
          <h3 class="panel-title">
            <el-icon :size="16"><Calendar /></el-icon>
            {{ t('dashboard.exams') }}
          </h3>
          <button v-if="can.exams" class="panel-link" type="button" @click="router.push(ROUTES.examTasks)">
            {{ t('dashboard.viewAll') }}
          </button>
        </header>
        <ul v-if="examTasks.length" class="todo-list">
          <li v-for="item in examTasks" :key="item.id" class="todo-row">
            <div class="todo-main">
              <span class="todo-title">{{ examTitle(item) }}</span>
              <span class="todo-meta">
                {{ item.code }} · {{ monthDayTime(item.startAt) }} — {{ monthDayTime(item.endAt) }}
              </span>
              <span class="todo-meta">
                {{ item.targetSummary }} · {{ t('dashboard.participantCount', { n: item.participantCount }) }}
              </span>
            </div>
            <el-tag :type="examWindowTag(item).type" size="small" effect="light">
              {{ examWindowTag(item).text }}
            </el-tag>
          </li>
        </ul>
        <p v-else class="empty-line">
          {{ can.exams ? t('dashboard.noExams') : t('dashboard.metric.noPermission') }}
        </p>
      </article>
    </section>

    <!-- 快捷入口：按业务模块分组 -->
    <section class="quick page-card">
      <header class="section-head">
        <h3>{{ t('dashboard.quickNav') }}</h3>
        <span>{{ t('dashboard.quickNavHint') }}</span>
      </header>
      <el-empty v-if="!menuGroups.length" :description="t('dashboard.noMenu')" />
      <div v-else class="quick-groups">
        <div v-for="group in menuGroups" :key="group.module" class="quick-group">
          <div class="quick-group-label">{{ group.label }}</div>
          <div class="quick-grid">
            <button
              v-for="item in group.items"
              :key="item.code"
              class="quick-item"
              type="button"
              @click="openMenu(item.routePath)"
            >
              <el-icon :size="16"><component :is="resolveMenuIcon(item.icon)" /></el-icon>
              <span>{{ menuLabel(item) }}</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- 版本与交付状态：本次保留原文，另项处理下线 -->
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
  </div>
</template>

<style scoped>
.dashboard {
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--fk-text);
  max-width: 1500px;
}

/* ===== 欢迎区 ===== */
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 28px;
  padding: 22px 28px 20px;
  background:
    radial-gradient(circle at 88% 12%, var(--fk-hero-glow), transparent 58%),
    linear-gradient(135deg, var(--fk-hero-from), var(--fk-hero-to));
}

.hero-main {
  min-width: 0;
}

.hero-eyebrow {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--fk-text-muted);
}

.hero-dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
}

.hero-title {
  margin: 10px 0 6px;
  font-size: 24px;
  font-weight: 650;
  line-height: 1.25;
  color: var(--fk-text-strong);
}

.hero-sub {
  margin: 0;
  font-size: 12px;
  color: var(--fk-text-muted);
}

.hero-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}

.chip {
  padding: 3px 10px;
  border: 1px solid var(--fk-border);
  border-radius: 999px;
  background: var(--fk-surface);
  font-size: 12px;
  line-height: 18px;
  color: var(--fk-text);
}

.chip--scope {
  color: var(--fk-blue);
  border-color: var(--fk-primary-soft);
  background: var(--fk-primary-soft);
}

.hero-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
}

.hero-updated {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.hero-side {
  display: grid;
  grid-template-columns: repeat(3, minmax(86px, 1fr));
  gap: 10px;
  align-content: center;
}

.hero-stat {
  min-width: 86px;
  padding: 12px 14px;
  border: 1px solid var(--fk-border);
  border-radius: 10px;
  background: var(--fk-surface);
  text-align: center;
}

.hero-stat strong {
  display: block;
  font-size: 20px;
  line-height: 1.2;
  color: var(--fk-text-strong);
  font-variant-numeric: tabular-nums;
}

.hero-stat span {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: var(--fk-text-muted);
}

/* ===== KPI ===== */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.kpi {
  position: relative;
  padding: 16px 18px 14px;
  overflow: hidden;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.kpi::before {
  content: '';
  position: absolute;
  inset: 0 0 auto 0;
  height: 3px;
  background: var(--kpi-color, var(--fk-blue));
  opacity: 0.85;
}

.kpi--clickable {
  cursor: pointer;
}

.kpi--clickable:hover,
.kpi--clickable:focus-visible {
  transform: translateY(-2px);
  box-shadow: var(--fk-shadow-md);
  outline: none;
}

.kpi--blue {
  --kpi-color: var(--fk-blue);
  --kpi-icon-color: var(--fk-blue);
  --kpi-icon-bg: var(--fk-primary-soft);
}

.kpi--green {
  --kpi-color: #1f8a63;
  --kpi-icon-color: #1f7a5c;
  --kpi-icon-bg: #e7f5ee;
}

.kpi--amber {
  --kpi-color: #d98b1f;
  --kpi-icon-color: #b26400;
  --kpi-icon-bg: #fdf2e0;
}

.kpi--red {
  --kpi-color: #d75445;
  --kpi-icon-color: #c0392b;
  --kpi-icon-bg: #fdecea;
}

:global(html.dark) .kpi--green {
  --kpi-icon-color: #6fd6ab;
  --kpi-icon-bg: rgba(111, 214, 171, 0.14);
}

:global(html.dark) .kpi--amber {
  --kpi-icon-color: #f0b45f;
  --kpi-icon-bg: rgba(240, 180, 95, 0.14);
}

:global(html.dark) .kpi--red {
  --kpi-icon-color: #f38d80;
  --kpi-icon-bg: rgba(243, 141, 128, 0.14);
}

.kpi-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.kpi-label {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.kpi-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--kpi-icon-bg);
  color: var(--kpi-icon-color);
}

.kpi-value {
  display: block;
  margin-top: 6px;
  font-size: 28px;
  font-weight: 650;
  line-height: 1.15;
  color: var(--fk-text-strong);
  font-variant-numeric: tabular-nums;
}

.kpi-hint {
  display: block;
  margin-top: 6px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--fk-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ===== 待办 / 考试 ===== */
.board {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.panel {
  padding: 16px 20px 10px;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--fk-border);
}

.panel-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--fk-text-strong);
}

.panel-link {
  padding: 0;
  border: none;
  background: none;
  font-size: 12px;
  color: var(--fk-blue);
  cursor: pointer;
}

.panel-link:hover {
  text-decoration: underline;
}

.subblock {
  padding: 6px 0 4px;
}

.subblock + .subblock {
  margin-top: 6px;
  border-top: 1px dashed var(--fk-border);
}

.subblock-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 6px 0 2px;
  font-size: 13px;
  font-weight: 600;
  color: var(--fk-text);
}

.subblock-count {
  margin-left: 6px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--fk-primary-soft);
  font-size: 11px;
  font-style: normal;
  font-weight: 500;
  line-height: 18px;
  color: var(--fk-blue);
}

.todo-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.todo-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 0;
  border-bottom: 1px solid var(--fk-border);
}

.todo-row:last-child {
  border-bottom: none;
}

.todo-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.todo-title {
  font-size: 13px;
  color: var(--fk-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.todo-meta {
  font-size: 11px;
  color: var(--fk-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty-line {
  margin: 0;
  padding: 22px 0;
  text-align: center;
  font-size: 12px;
  color: var(--fk-text-muted);
}

/* ===== 快捷入口 ===== */
.quick {
  padding: 18px 24px 22px;
}

.section-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 14px;
}

.section-head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--fk-text-strong);
}

.section-head span {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.quick-groups {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.quick-group-label {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--fk-text-muted);
}

.quick-group-label::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--fk-border);
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}

.quick-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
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

/* ===== 版本与交付状态（保留原文） ===== */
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

/* ===== 响应式 ===== */
@media (max-width: 1280px) {
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 1180px) {
  .board {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 860px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
  }

  .hero-side {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .kpi-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .hero {
    padding: 18px 20px;
  }
}
</style>