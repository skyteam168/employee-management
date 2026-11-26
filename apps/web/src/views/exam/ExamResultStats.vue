<!--
  成绩统计（M4-01）
  - 口径：只算已发布成绩（publishedAt 落在筛选区间），同人同任务取最新一次；
    参考率 = 实考人数 ÷ 应考人数（参与人快照，含未发布交卷）；
  - 图表一律走 BaseChart（ECharts 5.x）；分布按得分率 5 档、趋势按日/周；
  - 导出走 /exam-results/export（CSV，表头随界面语言，20000 行上限）。
-->
<template>
  <div class="exam-result-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('examResult.page.title') }}</h2>
        <p class="page-head__desc">{{ t('examResult.page.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="load">
          {{ t('examResult.page.refresh') }}
        </el-button>
        <el-button
          v-if="canExport"
          type="primary"
          :icon="Download"
          :loading="exporting"
          :disabled="!summary"
          @click="handleExport"
        >
          {{ exporting ? t('examResult.page.exporting') : t('examResult.page.export') }}
        </el-button>
      </div>
    </div>

    <el-card shadow="never" class="filter-card">
      <el-form :inline="true" @submit.prevent>
        <el-form-item :label="t('examResult.filter.dateRange')">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            unlink-panels
            value-format="YYYY-MM-DD"
            range-separator="~"
            :start-placeholder="t('examResult.filter.dateRange')"
            :end-placeholder="t('examResult.filter.dateRange')"
            :clearable="false"
            style="width: 260px"
            @change="load"
          />
        </el-form-item>
        <el-form-item :label="t('examResult.filter.task')">
          <el-select
            v-model="query.taskId"
            filterable
            remote
            clearable
            reserve-keyword
            :remote-method="searchTasks"
            :loading="taskLoading"
            :placeholder="t('examResult.filter.taskPlaceholder')"
            style="width: 280px"
            @change="load"
          >
            <el-option v-for="item in taskOptions" :key="item.id" :label="taskLabel(item)" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="canFilterDept" :label="t('examResult.filter.dept')">
          <el-tree-select
            v-model="query.deptId"
            :data="deptTree"
            :props="treeProps"
            node-key="id"
            check-strictly
            clearable
            filterable
            :placeholder="t('examResult.filter.deptPlaceholder')"
            style="width: 200px"
            @change="load"
          />
        </el-form-item>
        <el-form-item :label="t('examResult.filter.granularity')">
          <el-select v-model="query.granularity" style="width: 130px" @change="load">
            <el-option value="auto" :label="t('examResult.filter.granularityAuto')" />
            <el-option value="day" :label="t('examResult.filter.granularityDay')" />
            <el-option value="week" :label="t('examResult.filter.granularityWeek')" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="load">
            {{ t('examResult.filter.search') }}
          </el-button>
          <el-button @click="resetFilter">{{ t('examResult.filter.reset') }}</el-button>
        </el-form-item>
      </el-form>
      <div class="filter-hint">{{ t('examResult.hint.publishedOnly') }} · {{ t('examResult.hint.latestOnly') }}</div>
    </el-card>

    <el-card v-if="empty" shadow="never">
      <el-empty :description="t('examResult.page.empty')" />
    </el-card>

    <template v-else>
      <div class="kpi-grid">
        <div v-for="card in kpiCards" :key="card.key" class="kpi-card">
          <div class="kpi-card__label">{{ card.label }}</div>
          <div class="kpi-card__value">{{ card.value }}</div>
          <div v-if="card.hint" class="kpi-card__hint">{{ card.hint }}</div>
        </div>
      </div>

      <div class="chart-grid">
        <el-card shadow="never">
          <template #header>
            <div class="chart-head">
              <span>{{ t('examResult.chart.distributionTitle') }}</span>
              <small>{{ t('examResult.chart.distributionSubtitle') }}</small>
            </div>
          </template>
          <BaseChart :option="distributionOption" :height="300" :loading="loading" />
        </el-card>
        <el-card shadow="never">
          <template #header>
            <div class="chart-head">
              <span>{{ t('examResult.chart.trendTitle') }}</span>
              <small>{{ t('examResult.chart.trendSubtitle') }}</small>
            </div>
          </template>
          <BaseChart :option="trendOption" :height="300" :loading="loading" />
        </el-card>
      </div>

      <el-card shadow="never">
        <template #header>
          <span>{{ t('examResult.table.title') }}</span>
        </template>
        <el-table :data="summary?.byTask ?? []" size="small" border :empty-text="t('examResult.table.empty')">
          <el-table-column :label="t('examResult.table.taskCode')" width="140" fixed>
            <template #default="{ row }">{{ row.code }}</template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.taskName')" min-width="220">
            <template #default="{ row }">{{ taskTitle(row) }}</template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.paper')" width="140">
            <template #default="{ row }">{{ row.paperCode }}</template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.participant')" width="80" align="right">
            <template #default="{ row }">{{ row.participantCount }}</template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.attempted')" width="80" align="right">
            <template #default="{ row }">{{ row.attemptedCount }}</template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.published')" width="90" align="right">
            <template #default="{ row }">{{ row.publishedCount }}</template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.passRate')" width="100" align="right">
            <template #default="{ row }">{{ row.publishedCount > 0 ? `${row.passRate}%` : '—' }}</template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.avgScore')" width="100" align="right">
            <template #default="{ row }">
              {{ row.publishedCount > 0 ? `${num(row.avgScore)} / ${num(row.totalScore)}` : '—' }}
            </template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.avgScoreRate')" width="120" align="right">
            <template #default="{ row }">{{ row.publishedCount > 0 ? `${row.avgScoreRate}%` : '—' }}</template>
          </el-table-column>
          <el-table-column :label="t('examResult.table.lastPublishedAt')" width="150">
            <template #default="{ row }">{{ formatDateTime(row.lastPublishedAt) }}</template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import { Download, Refresh, Search } from '@element-plus/icons-vue';
import type { DeptNode, ExamResultSummary, ExamTaskListItem } from '@em/shared';
import type { EChartsCoreOption } from 'echarts/core';
import BaseChart from '@/components/BaseChart.vue';
import { deptApi } from '@/api/dept';
import { examResultApi } from '@/api/examResult';
import { examTaskApi } from '@/api/examTask';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { saveBlob } from '@/utils/download';
import { formatDateTime } from '@/utils/datetime';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

/** 默认统计区间：近 90 天（含今天） */
function defaultRange(): [string, string] {
  const today = new Date();
  const start = new Date(today.getTime() - 89 * 24 * 60 * 60 * 1000);
  return [toDateKey(start), toDateKey(today)];
}

function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const loading = ref(false);
const exporting = ref(false);
const summary = ref<ExamResultSummary | null>(null);
const dateRange = ref<[string, string]>(defaultRange());

const query = reactive({
  taskId: '',
  deptId: '',
  granularity: 'auto' as 'auto' | 'day' | 'week',
});

const taskLoading = ref(false);
const taskOptions = ref<ExamTaskListItem[]>([]);
const deptTree = ref<DeptNode[]>([]);

const canExport = computed(() => authStore.hasPermission('exam:result:export'));
/** 无 system:dept:read 的角色（如班组长）不显示部门筛选，避免无意义下拉与 403 */
const canFilterDept = computed(() => authStore.hasPermission('system:dept:read'));

const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const empty = computed(() => !loading.value && (summary.value?.kpi.publishedCount ?? 0) === 0);

function num(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return String(Math.round(value * 100) / 100);
}

function taskTitle(row: { titleZh: string; titleVi: string; titleEn?: string | null }): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return row.titleVi || row.titleZh;
  if (locale.startsWith('en')) return row.titleEn || row.titleZh;
  return row.titleZh;
}

function taskLabel(item: ExamTaskListItem): string {
  return `${item.code} · ${taskTitle(item)}`;
}

const kpiCards = computed(() => {
  const kpi = summary.value?.kpi;
  return [
    { key: 'participant', label: t('examResult.kpi.participant'), value: String(kpi?.participantCount ?? 0), hint: '' },
    { key: 'attempted', label: t('examResult.kpi.attempted'), value: String(kpi?.attemptedCount ?? 0), hint: `${t('examResult.kpi.attemptCount')}${t('examResult.kpi.hintSep')}${kpi?.attemptCount ?? 0}` },
    { key: 'attendance', label: t('examResult.kpi.attendance'), value: `${kpi?.attendanceRate ?? 0}%`, hint: '' },
    { key: 'published', label: t('examResult.kpi.published'), value: String(kpi?.publishedCount ?? 0), hint: `${t('examResult.kpi.pendingPublish')}${t('examResult.kpi.hintSep')}${kpi?.pendingPublishCount ?? 0}` },
    { key: 'passRate', label: t('examResult.kpi.passRate'), value: `${kpi?.passRate ?? 0}%`, hint: '' },
    { key: 'avgScore', label: t('examResult.kpi.avgScore'), value: num(kpi?.avgScore ?? 0), hint: `${t('examResult.kpi.maxScore')} ${num(kpi?.maxScore ?? 0)} / ${t('examResult.kpi.minScore')} ${num(kpi?.minScore ?? 0)}` },
    { key: 'avgScoreRate', label: t('examResult.kpi.avgScoreRate'), value: `${kpi?.avgScoreRate ?? 0}%`, hint: '' },
  ];
});

const bucketLabels = computed<Record<string, string>>(() => ({
  lt60: t('examResult.bucket.lt60'),
  b60: t('examResult.bucket.b60'),
  b70: t('examResult.bucket.b70'),
  b80: t('examResult.bucket.b80'),
  b90: t('examResult.bucket.b90'),
}));

const distributionOption = computed<EChartsCoreOption>(() => {
  const buckets = summary.value?.distribution.scoreRate ?? [];
  const labels = bucketLabels.value;
  return {
    tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    legend: { bottom: 0, type: 'scroll' },
    series: [
      {
        type: 'pie',
        radius: ['45%', '70%'],
        center: ['50%', '45%'],
        avoidLabelOverlap: true,
        label: { formatter: '{b}\n{c}' },
        data: buckets.map((bucket) => ({ name: labels[bucket.bucket] ?? bucket.bucket, value: bucket.count })),
      },
    ],
  };
});

const trendOption = computed<EChartsCoreOption>(() => {
  const points = summary.value?.trend ?? [];
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: [t('examResult.chart.passRate'), t('examResult.chart.avgScoreRate'), t('examResult.chart.published')], top: 0 },
    grid: { left: 48, right: 48, top: 48, bottom: 40 },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: points.map((point) => point.bucket),
      axisLabel: { hideOverlap: true },
    },
    yAxis: [
      { type: 'value', min: 0, max: 100, name: t('examResult.chart.unitPercent'), axisLabel: { formatter: '{value}%' } },
      { type: 'value', minInterval: 1, name: t('examResult.chart.unitCount'), splitLine: { show: false } },
    ],
    series: [
      {
        name: t('examResult.chart.passRate'),
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: points.map((point) => point.passRate),
      },
      {
        name: t('examResult.chart.avgScoreRate'),
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: points.map((point) => point.avgScoreRate),
      },
      {
        name: t('examResult.chart.published'),
        type: 'bar',
        yAxisIndex: 1,
        barMaxWidth: 12,
        data: points.map((point) => point.publishedCount),
      },
    ],
  };
});

function params(): Record<string, string> {
  const result: Record<string, string> = { from: dateRange.value[0], to: dateRange.value[1] };
  if (query.taskId) result.taskId = query.taskId;
  if (query.deptId) result.deptId = query.deptId;
  if (query.granularity !== 'auto') result.granularity = query.granularity;
  return result;
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    summary.value = await examResultApi.summary(params());
  } catch {
    // 错误提示由 http 拦截器统一给出，这里只清空避免展示旧数据
    summary.value = null;
  } finally {
    loading.value = false;
  }
}

function resetFilter(): void {
  dateRange.value = defaultRange();
  query.taskId = '';
  query.deptId = '';
  query.granularity = 'auto';
  void load();
}

async function handleExport(): Promise<void> {
  exporting.value = true;
  try {
    const blob = await examResultApi.exportCsv(params());
    saveBlob(blob, `exam-results-${dateRange.value[0]}_${dateRange.value[1]}.csv`);
    ElMessage.success(t('examResult.page.exportDone', { count: summary.value?.kpi.publishedCount ?? 0 }));
  } finally {
    exporting.value = false;
  }
}

/** 任务下拉：首屏取最近 30 个，输入关键字再远程查 */
async function searchTasks(keyword = ''): Promise<void> {
  taskLoading.value = true;
  try {
    const result = await examTaskApi.list({ page: 1, pageSize: 30, keyword: keyword || undefined });
    taskOptions.value = result.items;
  } catch {
    taskOptions.value = [];
  } finally {
    taskLoading.value = false;
  }
}

async function loadDeptTree(): Promise<void> {
  if (!canFilterDept.value || deptTree.value.length > 0) return;
  try {
    deptTree.value = await deptApi.tree({ __silent: true });
  } catch {
    deptTree.value = [];
  }
}

onMounted(() => {
  void load();
  void searchTasks();
  void loadDeptTree();
});
</script>

<style scoped>
.exam-result-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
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

.page-head__actions {
  display: flex;
  gap: 8px;
}

.filter-hint {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
}

.kpi-card {
  padding: 14px 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.kpi-card__label {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.kpi-card__value {
  margin-top: 6px;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.2;
}

.kpi-card__hint {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.chart-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
  gap: 16px;
}

.chart-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.chart-head small {
  color: var(--el-text-color-secondary);
}
</style>