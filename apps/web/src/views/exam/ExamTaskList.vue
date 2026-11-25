<!--
  考试下发列表（M3-04）
  - 指标卡与列表同口径：后端同一个 where（关键字 + 状态 + 时间窗），指标随筛选联动；
  - 每行展示下发目标摘要与参与人数（服务端快照），发放/撤回/关闭/删除按状态给不同操作：
    草稿 → 编辑/发布/删除；已发布且未开始 → 撤回/关闭；其余 → 只读 + 参与人；
  - 「参与人」弹窗看参与人名单与剩余作答次数，用于核对「重考次数」是否够用。
-->
<template>
  <div class="exam-task-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('exam.task.title') }}</h2>
        <p class="page-head__desc">{{ t('exam.task.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="refresh">
          {{ t('exam.task.action.refresh') }}
        </el-button>
        <el-button v-if="canManage" type="primary" :icon="Plus" @click="openCreate">
          {{ t('exam.task.action.create') }}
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
        <el-form-item :label="t('exam.task.filter.keyword')">
          <el-input
            v-model="query.keyword"
            clearable
            :placeholder="t('exam.task.filter.keyword')"
            style="width: 220px"
            @keyup.enter="search"
          />
        </el-form-item>
        <el-form-item :label="t('exam.task.filter.status')">
          <el-select v-model="query.status" clearable style="width: 150px">
            <el-option :label="t('exam.task.filter.all')" value="" />
            <el-option :label="t('exam.task.status.DRAFT')" value="DRAFT" />
            <el-option :label="t('exam.task.status.PUBLISHED')" value="PUBLISHED" />
            <el-option :label="t('exam.task.status.CLOSED')" value="CLOSED" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('exam.task.filter.window')">
          <el-select v-model="query.window" clearable style="width: 150px">
            <el-option :label="t('exam.task.filter.all')" value="" />
            <el-option :label="t('exam.task.window.NOT_STARTED')" value="NOT_STARTED" />
            <el-option :label="t('exam.task.window.ONGOING')" value="ONGOING" />
            <el-option :label="t('exam.task.window.ENDED')" value="ENDED" />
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
        <el-table-column prop="code" :label="t('exam.task.table.code')" width="128" />
        <el-table-column :label="t('exam.task.table.title')" min-width="230">
          <template #default="{ row }">
            <div class="content-zh">{{ row.titleZh }}</div>
            <div class="content-vi">{{ row.titleVi }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.task.table.paper')" min-width="180">
          <template #default="{ row }">
            <div class="content-zh">{{ row.paperCode }} {{ row.paperTitleZh }}</div>
            <div class="content-vi">{{ t('exam.task.detail.score') }}：{{ row.paperTotalScore }} / {{ row.paperPassScore }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.task.table.window')" width="220">
          <template #default="{ row }">
            <div class="content-zh">{{ formatDateTime(row.startAt) }}</div>
            <div class="content-vi">~ {{ formatDateTime(row.endAt) }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.task.table.attempts')" width="120">
          <template #default="{ row }">
            <div class="content-zh">{{ row.maxAttempts }}</div>
            <div class="content-vi">{{ t('exam.task.table.retake', { count: row.retakeCount }) }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.task.table.targets')" min-width="170">
          <template #default="{ row }">
            <div class="content-zh">{{ row.targetSummary || '—' }}</div>
            <div class="content-vi">{{ t('exam.task.table.participants', { count: row.participantCount }) }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.task.table.status')" width="150">
          <template #default="{ row }">
            <el-tag
              size="small"
              :type="row.status === 'PUBLISHED' ? 'success' : row.status === 'CLOSED' ? 'info' : 'warning'"
            >
              {{ t(`exam.task.status.${row.status}`) }}
            </el-tag>
            <el-tag v-if="row.status === 'PUBLISHED'" size="small" effect="plain" class="window-tag">
              {{ t(`exam.task.window.${row.windowState}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.task.table.actions')" width="290" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openParticipants(row)">
              {{ t('exam.task.action.participants') }}
            </el-button>
            <el-button v-if="canProgress && row.status !== 'DRAFT'" link type="primary" @click="openProgress(row)">
              {{ t('examAttempt.progress.entry') }}
            </el-button>
            <el-button
              v-if="canManage && row.status === 'DRAFT'"
              link
              type="primary"
              @click="openEdit(row)"
            >
              {{ t('exam.task.action.edit') }}
            </el-button>
            <el-button
              v-if="canManage && row.status === 'DRAFT'"
              link
              type="success"
              @click="publish(row)"
            >
              {{ t('exam.task.action.publish') }}
            </el-button>
            <el-button
              v-if="canManage && row.status === 'PUBLISHED' && row.windowState === 'NOT_STARTED'"
              link
              type="warning"
              @click="withdraw(row)"
            >
              {{ t('exam.task.action.withdraw') }}
            </el-button>
            <el-button
              v-if="canManage && row.status === 'PUBLISHED'"
              link
              type="danger"
              @click="closeTask(row)"
            >
              {{ t('exam.task.action.close') }}
            </el-button>
            <el-button
              v-if="canManage && row.status === 'DRAFT'"
              link
              type="danger"
              @click="remove(row)"
            >
              {{ t('exam.task.action.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="table-footer">
        <span class="table-footer__hint">{{ t('exam.task.countHint', { total }) }}</span>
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

    <ExamTaskFormDrawer v-model="drawerVisible" :task-id="editingId" @saved="onSaved" />

    <el-dialog v-model="participantVisible" :title="participantTitle" width="720px" destroy-on-close>
      <el-input
        v-model="participantKeyword"
        clearable
        :placeholder="t('exam.task.form.pickEmployee')"
        style="width: 240px; margin-bottom: 10px"
        @keyup.enter="fetchParticipants"
      />
      <el-table v-loading="participantLoading" :data="participantRows" border size="small">
        <el-table-column prop="employeeNo" :label="t('exam.task.table.employeeNo')" width="110" />
        <el-table-column prop="displayName" :label="t('exam.task.table.employeeName')" min-width="110" />
        <el-table-column prop="deptName" :label="t('exam.task.table.dept')" min-width="120" />
        <el-table-column prop="positionName" :label="t('exam.task.table.position')" min-width="110" />
        <el-table-column :label="t('exam.task.table.attempts')" width="150">
          <template #default="{ row }">
            {{ t('exam.task.detail.attemptUsed', { count: row.attemptCount }) }} /
            {{ t('exam.task.detail.remaining', { count: row.remainingAttempts }) }}
          </template>
        </el-table-column>
      </el-table>
      <el-pagination
        v-model:current-page="participantQuery.page"
        v-model:page-size="participantQuery.pageSize"
        :total="participantTotal"
        layout="total, prev, pager, next"
        class="participant-pagination"
        @current-change="fetchParticipants"
      />
    </el-dialog>

    <!-- 作答进度（M3-05 决策 3：并入本列表行操作，不新增菜单） -->
    <ExamAttemptProgressDrawer v-model="progressVisible" :task="progressTask" />
  </div>
</template>

<script setup lang="ts">
/**
 * 考试下发列表：筛选 + 指标 + 分页 + 状态流转（发布/撤回/关闭/删除）+ 参与人核对。
 * 数据范围由后端按任务目标与参与人裁剪，页面不重复判断。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Plus, Refresh, Search } from '@element-plus/icons-vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type {
  ExamTaskListItem,
  ExamTaskParticipantItem,
  ExamTaskStatus,
  ExamTaskSummary,
  ExamTaskWindowState,
} from '@em/shared';
import { examTaskApi, type ExamTaskQuery } from '@/api/examTask';
import { formatDateTime } from '@/utils/datetime';
import { useAuthStore } from '@/stores';
import ExamTaskFormDrawer from './ExamTaskFormDrawer.vue';
import ExamAttemptProgressDrawer from './ExamAttemptProgressDrawer.vue';

const { t } = useI18n();
const authStore = useAuthStore();
const canManage = computed(() => authStore.hasPermission('exam:task:manage'));
const canProgress = computed(() => authStore.hasPermission('exam:attempt:read'));

const query = reactive({
  page: 1,
  pageSize: 20,
  keyword: '',
  status: '' as ExamTaskStatus | '',
  window: '' as ExamTaskWindowState | '',
});
const rows = ref<ExamTaskListItem[]>([]);
const total = ref(0);
const loading = ref(false);
const summary = ref<ExamTaskSummary | null>(null);

const drawerVisible = ref(false);
const editingId = ref<string | null>(null);

const participantVisible = ref(false);
const participantLoading = ref(false);
const participantKeyword = ref('');
const participantRows = ref<ExamTaskParticipantItem[]>([]);
const participantTotal = ref(0);
const participantTask = ref<ExamTaskListItem | null>(null);
const participantQuery = reactive({ page: 1, pageSize: 20 });

const progressVisible = ref(false);
const progressTask = ref<ExamTaskListItem | null>(null);

function openProgress(row: ExamTaskListItem): void {
  progressTask.value = row;
  progressVisible.value = true;
}

const participantTitle = computed(() =>
  participantTask.value
    ? t('exam.task.detail.participants', { count: participantTask.value.participantCount })
    : t('exam.task.action.participants'),
);

const metricCards = computed(() => {
  const data = summary.value;
  return [
    {
      key: 'total',
      label: t('exam.task.metric.total'),
      value: data?.total ?? 0,
      hint: `${t('exam.task.metric.participants')} ${data?.totalParticipants ?? 0}`,
      tone: '',
    },
    { key: 'draft', label: t('exam.task.metric.draft'), value: data?.draft ?? 0, hint: '', tone: 'is-muted' },
    { key: 'published', label: t('exam.task.metric.published'), value: data?.published ?? 0, hint: '', tone: 'is-success' },
    { key: 'ongoing', label: t('exam.task.metric.ongoing'), value: data?.ongoing ?? 0, hint: '', tone: 'is-primary' },
    { key: 'upcoming', label: t('exam.task.metric.upcoming'), value: data?.upcoming ?? 0, hint: '', tone: 'is-muted' },
    {
      key: 'attempts',
      label: t('exam.task.metric.avgAttempts'),
      value: data?.avgMaxAttempts ?? 0,
      hint: t('exam.task.table.retake', { count: Math.max(0, Number(((data?.avgMaxAttempts ?? 1) - 1).toFixed(1))) }),
      tone: '',
    },
  ];
});

async function fetchList(): Promise<void> {
  loading.value = true;
  try {
    const page = await examTaskApi.list(listParams());
    rows.value = page.items;
    total.value = page.total;
  } catch (err) {
    handleActionError(err);
  } finally {
    loading.value = false;
  }
}

async function fetchSummary(): Promise<void> {
  try {
    summary.value = await examTaskApi.stats(listParams());
  } catch {
    summary.value = null;
  }
}

/** 下拉清空后的空串归一成 undefined，避免后端把 '' 当成非法枚举 */
function listParams(): ExamTaskQuery {
  return {
    page: query.page,
    pageSize: query.pageSize,
    keyword: query.keyword || undefined,
    status: query.status || undefined,
    window: query.window || undefined,
  };
}

function refresh(): void {
  void fetchList();
  void fetchSummary();
}

function search(): void {
  query.page = 1;
  refresh();
}

function reset(): void {
  query.keyword = '';
  query.status = '';
  query.window = '';
  search();
}

function openCreate(): void {
  editingId.value = null;
  drawerVisible.value = true;
}

function openEdit(row: ExamTaskListItem): void {
  editingId.value = row.id;
  drawerVisible.value = true;
}

function onSaved(): void {
  refresh();
}

/** 乐观锁冲突（9003）时提示并自动重载，避免用户拿陈旧 version 反复重试 */
function handleActionError(err: unknown): void {
  const code = (err as { code?: number } | null)?.code ?? 0;
  if (code === 9003) {
    ElMessage.warning(t('exam.task.message.staleReload'));
    refresh();
    return;
  }
  ElMessage.error((err as Error).message);
}

async function publish(row: ExamTaskListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.task.message.publishConfirm', { code: row.code }),
      t('exam.task.action.publish'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await examTaskApi.publish(row.id, row.version);
    ElMessage.success(t('exam.task.message.published'));
    refresh();
  } catch (err) {
    handleActionError(err);
  }
}

async function withdraw(row: ExamTaskListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.task.message.withdrawConfirm', { code: row.code }),
      t('exam.task.action.withdraw'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await examTaskApi.withdraw(row.id, row.version);
    ElMessage.success(t('exam.task.message.withdrawn'));
    refresh();
  } catch (err) {
    handleActionError(err);
  }
}

async function closeTask(row: ExamTaskListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.task.message.closeConfirm', { code: row.code }),
      t('exam.task.action.close'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await examTaskApi.close(row.id, row.version);
    ElMessage.success(t('exam.task.message.closed'));
    refresh();
  } catch (err) {
    handleActionError(err);
  }
}

async function remove(row: ExamTaskListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.task.message.deleteConfirm', { code: row.code }),
      t('exam.task.action.delete'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await examTaskApi.remove(row.id, row.version);
    ElMessage.success(t('exam.task.message.deleted'));
    refresh();
  } catch (err) {
    handleActionError(err);
  }
}

async function openParticipants(row: ExamTaskListItem): Promise<void> {
  participantTask.value = row;
  participantKeyword.value = '';
  participantQuery.page = 1;
  participantVisible.value = true;
  await fetchParticipants();
}

async function fetchParticipants(): Promise<void> {
  const task = participantTask.value;
  if (!task) return;
  participantLoading.value = true;
  try {
    const page = await examTaskApi.participants(task.id, {
      page: participantQuery.page,
      pageSize: participantQuery.pageSize,
      keyword: participantKeyword.value || undefined,
    });
    participantRows.value = page.items;
    participantTotal.value = page.total;
  } catch (err) {
    handleActionError(err);
  } finally {
    participantLoading.value = false;
  }
}

onMounted(refresh);
</script>

<style scoped>
.exam-task-page {
  padding: 4px;
}
.metric-row {
  margin-bottom: 12px;
}
.window-tag {
  margin-left: 4px;
}
.table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
}
.table-footer__hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.participant-pagination {
  margin-top: 12px;
}
</style>