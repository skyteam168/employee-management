<!--
  试卷列表（M3-03 组卷）
  - 指标卡与列表同口径：后端同一个 where（关键字 + 组卷方式 + 状态），指标随筛选联动；
  - 总分 / 及格线 / 题数由服务端按题目或规则算出，列表只做展示；
  - 草稿可编辑、发布、删除；已发布冻结，需先撤回再改（与题库的审核流转一致）；
  - 新增/编辑走右侧抽屉，手动挑题或写随机规则，保存前可试算。
-->
<template>
  <div class="exam-paper-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('exam.paper.title') }}</h2>
        <p class="page-head__desc">{{ t('exam.paper.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="refresh">
          {{ t('exam.paper.action.refresh') }}
        </el-button>
        <el-button v-if="canManage" type="primary" :icon="Plus" @click="openCreate">
          {{ t('exam.paper.action.create') }}
        </el-button>
      </div>
    </div>

    <el-row :gutter="12" class="metric-row">
      <el-col v-for="card in metricCards" :key="card.key" :xs="12" :sm="8" :md="4">
        <el-card shadow="never" class="metric-card">
          <div class="metric-card__label">{{ card.label }}</div>
          <div class="metric-card__value" :class="card.tone">{{ card.value }}</div>
          <div class="metric-card__hint">{{ card.hint }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="list-card">
      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('exam.paper.filter.keyword')">
          <el-input
            v-model="query.keyword"
            clearable
            :placeholder="t('exam.paper.filter.keywordPlaceholder')"
            style="width: 240px"
            @keyup.enter="search"
          />
        </el-form-item>
        <el-form-item :label="t('exam.paper.filter.mode')">
          <el-select v-model="query.mode" clearable style="width: 160px">
            <el-option :label="t('exam.paper.filter.allModes')" value="" />
            <el-option :label="t('exam.paper.mode.MANUAL')" value="MANUAL" />
            <el-option :label="t('exam.paper.mode.RANDOM')" value="RANDOM" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('exam.paper.filter.status')">
          <el-select v-model="query.status" clearable style="width: 150px">
            <el-option :label="t('exam.paper.filter.allStatuses')" value="" />
            <el-option :label="t('exam.paper.status.DRAFT')" value="DRAFT" />
            <el-option :label="t('exam.paper.status.PUBLISHED')" value="PUBLISHED" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="search">
            {{ t('exam.paper.filter.search') }}
          </el-button>
          <el-button @click="reset">{{ t('exam.paper.filter.reset') }}</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="loading" :data="rows" border size="small" row-key="id">
        <el-table-column prop="code" :label="t('exam.paper.table.code')" width="132" />
        <el-table-column :label="t('exam.paper.table.title')" min-width="220">
          <template #default="{ row }">
            <div class="content-zh">{{ row.titleZh }}</div>
            <div class="content-vi">{{ row.titleVi }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.paper.table.mode')" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="row.mode === 'RANDOM' ? 'warning' : 'info'">
              {{ t(`exam.paper.mode.${row.mode}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="questionCount" :label="t('exam.paper.table.questionCount')" width="80" />
        <el-table-column :label="t('exam.paper.table.totalScore')" width="90">
          <template #default="{ row }">{{ row.totalScore }}</template>
        </el-table-column>
        <el-table-column :label="t('exam.paper.table.passScore')" width="90">
          <template #default="{ row }">{{ row.passScore }}</template>
        </el-table-column>
        <el-table-column
          prop="durationMinutes"
          :label="t('exam.paper.table.duration')"
          width="110"
        />
        <el-table-column :label="t('exam.paper.table.status')" width="96">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'PUBLISHED' ? 'success' : 'info'">
              {{ t(`exam.paper.status.${row.status}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.paper.table.publishedAt')" width="170">
          <template #default="{ row }">
            {{ formatDateTime(row.publishedAt ?? row.updatedAt) }}
          </template>
        </el-table-column>
        <el-table-column
          v-if="canManage || canPublish"
          :label="t('exam.paper.table.actions')"
          width="200"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              v-if="canManage && row.status === 'DRAFT'"
              link
              type="primary"
              @click="openEdit(row)"
            >
              {{ t('exam.paper.action.edit') }}
            </el-button>
            <el-button
              v-if="canPublish && row.status === 'DRAFT'"
              link
              type="success"
              @click="publish(row)"
            >
              {{ t('exam.paper.action.publish') }}
            </el-button>
            <el-button
              v-if="canPublish && row.status === 'PUBLISHED'"
              link
              type="warning"
              @click="withdraw(row)"
            >
              {{ t('exam.paper.action.withdraw') }}
            </el-button>
            <el-button
              v-if="canManage && row.status === 'DRAFT'"
              link
              type="danger"
              @click="remove(row)"
            >
              {{ t('exam.paper.action.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="table-footer">
        <span class="table-footer__hint">
          {{ t('exam.paper.countHint', { total }) }}
        </span>
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[10, 20, 50, 100]"
          layout="total, sizes, prev, pager, next"
          @current-change="fetchList"
          @size-change="search"
        />
      </div>
    </el-card>

    <ExamPaperFormDrawer v-model="drawerVisible" :paper-id="editingId" @saved="onSaved" />
  </div>
</template>

<script setup lang="ts">
/**
 * 试卷列表：筛选 + 指标 + 分页 + 发布/撤回/删除。
 * 数据范围：试卷为全厂配置，不做部门裁剪，权限到 exam:paper:* 即可。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Plus, Refresh, Search } from '@element-plus/icons-vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type {
  ExamPaperListItem,
  ExamPaperMode,
  ExamPaperStatus,
  ExamPaperSummary,
} from '@em/shared';
import { examPaperApi } from '@/api/exam';
import { formatDateTime } from '@/utils/datetime';
import { useAuthStore } from '@/stores';
import ExamPaperFormDrawer from './ExamPaperFormDrawer.vue';

const { t } = useI18n();
const authStore = useAuthStore();

const canManage = computed(() => authStore.hasPermission('exam:paper:manage'));
const canPublish = computed(() => authStore.hasPermission('exam:paper:publish'));

const loading = ref(false);
const rows = ref<ExamPaperListItem[]>([]);
const total = ref(0);
const summary = ref<ExamPaperSummary | null>(null);

const drawerVisible = ref(false);
const editingId = ref<string | null>(null);

const query = reactive<{
  page: number;
  pageSize: number;
  keyword: string;
  mode: ExamPaperMode | '';
  status: ExamPaperStatus | '';
}>({
  page: 1,
  pageSize: 20,
  keyword: '',
  mode: '',
  status: '',
});

const metricCards = computed(() => {
  const data = summary.value;
  return [
    {
      key: 'total',
      label: t('exam.paper.metric.total'),
      value: data ? String(data.total) : '—',
      hint: t('exam.paper.countHint', { total: data?.total ?? 0 }),
      tone: '',
    },
    {
      key: 'draft',
      label: t('exam.paper.metric.draft'),
      value: data ? String(data.draft) : '—',
      hint: t('exam.paper.status.DRAFT'),
      tone: '',
    },
    {
      key: 'published',
      label: t('exam.paper.metric.published'),
      value: data ? String(data.published) : '—',
      hint: t('exam.paper.status.PUBLISHED'),
      tone: '',
    },
    {
      key: 'manual',
      label: t('exam.paper.metric.manual'),
      value: data ? String(data.manual) : '—',
      hint: t('exam.paper.mode.MANUAL'),
      tone: '',
    },
    {
      key: 'random',
      label: t('exam.paper.metric.random'),
      value: data ? String(data.random) : '—',
      hint: t('exam.paper.mode.RANDOM'),
      tone: '',
    },
    {
      key: 'passRate',
      label: t('exam.paper.metric.passRate'),
      value: data ? `${data.avgPassRate}%` : '—',
      hint: data ? `${data.avgPassScore} / ${data.avgTotalScore}` : '',
      tone: data && data.avgPassRate > 80 ? 'is-warn' : '',
    },
  ];
});

function buildQuery() {
  return {
    page: query.page,
    pageSize: query.pageSize,
    keyword: query.keyword.trim() || undefined,
    mode: query.mode || undefined,
    status: query.status || undefined,
  };
}

async function fetchList(): Promise<void> {
  loading.value = true;
  try {
    const [page, stats] = await Promise.all([
      examPaperApi.list(buildQuery()),
      examPaperApi.stats({
        keyword: query.keyword.trim() || undefined,
        mode: query.mode || undefined,
        status: query.status || undefined,
      }),
    ]);
    rows.value = page.items;
    total.value = page.total;
    summary.value = stats;
  } finally {
    loading.value = false;
  }
}

function search(): void {
  query.page = 1;
  void fetchList();
}

function reset(): void {
  query.keyword = '';
  query.mode = '';
  query.status = '';
  search();
}

function refresh(): void {
  void fetchList();
}

function openCreate(): void {
  editingId.value = null;
  drawerVisible.value = true;
}

function openEdit(row: ExamPaperListItem): void {
  editingId.value = row.id;
  drawerVisible.value = true;
}

function onSaved(): void {
  void fetchList();
}

async function publish(row: ExamPaperListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.paper.message.publishConfirm', { code: row.code }),
      t('exam.paper.action.publish'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await examPaperApi.publish(row.id, row.version);
  ElMessage.success(t('exam.paper.message.published'));
  void fetchList();
}

async function withdraw(row: ExamPaperListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.paper.message.withdrawConfirm', { code: row.code }),
      t('exam.paper.action.withdraw'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await examPaperApi.withdraw(row.id, row.version);
  ElMessage.success(t('exam.paper.message.withdrawn'));
  void fetchList();
}

async function remove(row: ExamPaperListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.paper.message.deleteConfirm', { code: row.code }),
      t('exam.paper.action.delete'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await examPaperApi.remove(row.id, row.version);
  ElMessage.success(t('exam.paper.message.deleted'));
  void fetchList();
}

onMounted(() => {
  void fetchList();
});
</script>

<style scoped>
.exam-paper-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.page-head__title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.page-head__desc {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.metric-card__label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.metric-card__value {
  margin-top: 6px;
  font-size: 26px;
  font-weight: 600;
  line-height: 1.2;
}

.metric-card__value.is-warn {
  color: var(--el-color-warning);
}

.metric-card__hint {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  min-height: 18px;
}

.filter-form {
  margin-bottom: 4px;
}

.content-zh {
  font-size: 13px;
  line-height: 1.4;
}

.content-vi {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
}

.table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
}

.table-footer__hint {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>