<!--
  知识点掌握热力图（M4-02）
  - 口径与 M4-01 一致：只有已发布且已判分的成绩进入统计，同人同任务取最新一次；
    得分率 = Σ本题得分 ÷ Σ本卷题位分值，全对率 = 满分条数 ÷ 明细条数；
  - 一题多标签各自独立计分；部门按员工当前归属；明细数 < 样本阈值标「样本不足」；
  - 图表一律走 BaseChart（ECharts 5.x heatmap + visualMap，见 §7.8）。
-->
<template>
  <div class="heatmap-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('analytics.knowledgeHeatmap.page.title') }}</h2>
        <p class="page-head__desc">{{ t('analytics.knowledgeHeatmap.page.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="load">
          {{ t('analytics.knowledgeHeatmap.page.refresh') }}
        </el-button>
      </div>
    </div>

    <el-card shadow="never" class="filter-card">
      <el-form :inline="true" @submit.prevent>
        <el-form-item :label="t('analytics.knowledgeHeatmap.filter.dateRange')">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            unlink-panels
            value-format="YYYY-MM-DD"
            range-separator="~"
            :start-placeholder="t('analytics.knowledgeHeatmap.filter.dateRange')"
            :end-placeholder="t('analytics.knowledgeHeatmap.filter.dateRange')"
            :clearable="false"
            style="width: 260px"
            @change="load"
          />
        </el-form-item>
        <el-form-item :label="t('analytics.knowledgeHeatmap.filter.task')">
          <el-select
            v-model="query.taskId"
            filterable
            remote
            clearable
            reserve-keyword
            :remote-method="searchTasks"
            :loading="taskLoading"
            :placeholder="t('analytics.knowledgeHeatmap.filter.taskPlaceholder')"
            style="width: 260px"
            @change="load"
          >
            <el-option v-for="item in taskOptions" :key="item.id" :label="taskLabel(item)" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="canFilterDept" :label="t('analytics.knowledgeHeatmap.filter.dept')">
          <el-tree-select
            v-model="query.deptId"
            :data="deptTree"
            :props="treeProps"
            node-key="id"
            check-strictly
            clearable
            filterable
            :placeholder="t('analytics.knowledgeHeatmap.filter.deptPlaceholder')"
            style="width: 200px"
            @change="load"
          />
        </el-form-item>
        <el-form-item :label="t('analytics.knowledgeHeatmap.filter.position')">
          <el-select
            v-model="query.positionId"
            clearable
            filterable
            :placeholder="t('analytics.knowledgeHeatmap.filter.positionPlaceholder')"
            style="width: 180px"
            @change="load"
          >
            <el-option v-for="item in positionOptions" :key="item.id" :label="positionLabel(item)" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('analytics.knowledgeHeatmap.filter.dimension')">
          <el-select v-model="query.dimension" style="width: 150px" @change="load">
            <el-option value="dept" :label="t('analytics.knowledgeHeatmap.filter.dimensionDept')" />
            <el-option value="task" :label="t('analytics.knowledgeHeatmap.filter.dimensionTask')" />
            <el-option value="type" :label="t('analytics.knowledgeHeatmap.filter.dimensionType')" />
            <el-option value="difficulty" :label="t('analytics.knowledgeHeatmap.filter.dimensionDifficulty')" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('analytics.knowledgeHeatmap.filter.minSample')">
          <el-input-number v-model="query.minSample" :min="1" :max="100" :step="1" style="width: 120px" @change="load" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" :loading="loading" @click="load">
            {{ t('analytics.knowledgeHeatmap.filter.search') }}
          </el-button>
          <el-button @click="handleReset">{{ t('analytics.knowledgeHeatmap.filter.reset') }}</el-button>
        </el-form-item>
      </el-form>
      <div class="filter-hint">{{ t('analytics.knowledgeHeatmap.filter.minSampleHint') }}</div>
    </el-card>

    <el-card v-if="empty" shadow="never">
      <el-empty :description="t('analytics.knowledgeHeatmap.page.empty')" />
    </el-card>

    <template v-else>
      <div class="kpi-grid">
        <div v-for="card in kpiCards" :key="card.key" class="kpi-card">
          <div class="kpi-card__label">{{ card.label }}</div>
          <div class="kpi-card__value">{{ card.value }}</div>
          <div v-if="card.hint" class="kpi-card__hint">{{ card.hint }}</div>
        </div>
      </div>
      <div v-if="summary" class="kpi-footnote">{{ coverageHint }}</div>

      <el-alert
        v-if="notEnoughCount > 0"
        type="warning"
        :closable="false"
        show-icon
        :title="t('analytics.knowledgeHeatmap.sample.alertTitle')"
        :description="
          t('analytics.knowledgeHeatmap.sample.alertBody', {
            count: notEnoughCount,
            minSample: summary?.minSample ?? query.minSample,
          })
        "
      />

      <el-card shadow="never">
        <template #header>
          <div class="chart-head">
            <span>{{ t('analytics.knowledgeHeatmap.chart.title') }}</span>
            <small>{{ t('analytics.knowledgeHeatmap.chart.subtitle') }}</small>
          </div>
        </template>
        <BaseChart :option="heatmapOption" :height="chartHeight" :loading="loading" />
        <div class="chart-hints">
          <span>{{ t('analytics.knowledgeHeatmap.chart.hintTag') }}</span>
          <span>{{ t('analytics.knowledgeHeatmap.chart.hintDept') }}</span>
        </div>
      </el-card>

      <div class="lower-grid">
        <el-card shadow="never">
          <template #header>
            <div class="chart-head">
              <span>{{ t('analytics.knowledgeHeatmap.table.title') }}</span>
              <small>{{ t('analytics.knowledgeHeatmap.weak.hint') }}</small>
            </div>
          </template>
          <el-table
            :data="tableRows"
            :row-class-name="rowClassName"
            size="small"
            border
            :empty-text="t('analytics.knowledgeHeatmap.table.empty')"
            @row-click="(row: ExamKnowledgeHeatmapRow) => focusRow(row)"
          >
            <el-table-column prop="code" :label="t('analytics.knowledgeHeatmap.table.code')" width="130" />
            <el-table-column :label="t('analytics.knowledgeHeatmap.table.name')" min-width="160">
              <template #default="{ row }">{{ rowLabel(row) }}</template>
            </el-table-column>
            <el-table-column
              prop="questionCount"
              :label="t('analytics.knowledgeHeatmap.table.questionCount')"
              width="100"
              align="right"
              sortable
            />
            <el-table-column
              prop="answeredCount"
              :label="t('analytics.knowledgeHeatmap.table.answered')"
              width="110"
              align="right"
              sortable
            />
            <el-table-column
              prop="scoreRate"
              :label="t('analytics.knowledgeHeatmap.table.scoreRate')"
              width="120"
              align="right"
              sortable
            >
              <template #default="{ row }">{{ row.answeredCount > 0 ? `${num(row.scoreRate)}%` : '—' }}</template>
            </el-table-column>
            <el-table-column
              prop="correctRate"
              :label="t('analytics.knowledgeHeatmap.table.correctRate')"
              width="120"
              align="right"
              sortable
            >
              <template #default="{ row }">{{ row.answeredCount > 0 ? `${num(row.correctRate)}%` : '—' }}</template>
            </el-table-column>
            <el-table-column :label="t('analytics.knowledgeHeatmap.table.sample')" width="100" align="center">
              <template #default="{ row }">
                <el-tag v-if="row.answeredCount === 0" type="info" size="small">—</el-tag>
                <el-tag v-else-if="row.sampleEnough" type="success" size="small">
                  {{ t('analytics.knowledgeHeatmap.table.sampleEnough') }}
                </el-tag>
                <el-tag v-else type="warning" size="small">
                  {{ t('analytics.knowledgeHeatmap.table.sampleNotEnough') }}
                </el-tag>
              </template>
            </el-table-column>
          </el-table>
        </el-card>

        <el-card shadow="never" class="weak-card">
          <template #header>
            <div class="chart-head">
              <span>{{ t('analytics.knowledgeHeatmap.weak.title') }}</span>
              <small>{{ t('analytics.knowledgeHeatmap.weak.subtitle') }}</small>
            </div>
          </template>
          <el-empty
            v-if="weakRows.length === 0"
            :image-size="60"
            :description="t('analytics.knowledgeHeatmap.weak.empty')"
          />
          <ul v-else class="weak-list">
            <li
              v-for="(row, index) in weakRows"
              :key="row.knowledgePointId"
              class="weak-item"
              :class="{ 'is-focus': focusKpId === row.knowledgePointId }"
              @click="focusRow(row)"
            >
              <span class="weak-item__rank">{{ index + 1 }}</span>
              <span class="weak-item__name">{{ rowLabel(row) }}</span>
              <span class="weak-item__rate">{{ num(row.scoreRate) }}%</span>
              <span class="weak-item__meta">
                {{ t('analytics.knowledgeHeatmap.weak.answered', { count: row.answeredCount }) }}
                <el-tag v-if="!row.sampleEnough" type="warning" size="small" effect="plain">
                  {{ t('analytics.knowledgeHeatmap.weak.sampleNotEnough') }}
                </el-tag>
              </span>
            </li>
          </ul>
        </el-card>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Refresh, Search } from '@element-plus/icons-vue';
import type {
  DeptNode,
  ExamAnalyticsDimension,
  ExamKnowledgeHeatmapColumn,
  ExamKnowledgeHeatmapRow,
  ExamKnowledgeHeatmapSummary,
  ExamTaskListItem,
  PositionOption,
} from '@em/shared';
import type { EChartsCoreOption } from 'echarts/core';
import BaseChart from '@/components/BaseChart.vue';
import { deptApi } from '@/api/dept';
import { examAnalyticsApi } from '@/api/examAnalytics';
import { examTaskApi } from '@/api/examTask';
import { skillApi } from '@/api/skill';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

/** 默认统计区间：近 90 天（含今天），与 M4-01 一致 */
function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function defaultRange(): [string, string] {
  const today = new Date();
  const start = new Date(today.getTime() - 89 * 24 * 60 * 60 * 1000);
  return [toDateKey(start), toDateKey(today)];
}

const loading = ref(false);
const summary = ref<ExamKnowledgeHeatmapSummary | null>(null);
const dateRange = ref<[string, string]>(defaultRange());
const focusKpId = ref('');

const query = reactive({
  taskId: '',
  deptId: '',
  positionId: '',
  dimension: 'dept' as ExamAnalyticsDimension,
  minSample: 3,
});

const taskLoading = ref(false);
const taskOptions = ref<ExamTaskListItem[]>([]);
const deptTree = ref<DeptNode[]>([]);
const positionOptions = ref<PositionOption[]>([]);

/** 无 system:dept:read 的角色（如班组长）不显示部门筛选，避免无意义下拉与 403 */
const canFilterDept = computed(() => authStore.hasPermission('system:dept:read'));

const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const empty = computed(() => !loading.value && (summary.value?.kpi.answeredCount ?? 0) === 0);

const rows = computed<ExamKnowledgeHeatmapRow[]>(() => summary.value?.rows ?? []);
const columns = computed<ExamKnowledgeHeatmapColumn[]>(() => summary.value?.columns ?? []);

/** 知识点名称：随界面语言，英语缺失回落中文（与 M4-01 一致） */
function rowLabel(row: ExamKnowledgeHeatmapRow): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return row.nameVi || row.nameZh;
  if (locale.startsWith('en')) return row.nameEn || row.nameZh;
  return row.nameZh;
}

function columnLabel(column: ExamKnowledgeHeatmapColumn): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return column.labelVi || column.labelZh;
  if (locale.startsWith('en')) return column.labelEn || column.labelZh;
  return column.labelZh;
}

function taskLabel(item: ExamTaskListItem): string {
  const locale = appStore.locale.toLowerCase();
  const title = locale.startsWith('vi')
    ? item.titleVi || item.titleZh
    : locale.startsWith('en')
      ? item.titleEn || item.titleZh
      : item.titleZh;
  return `${item.code} ${title}`;
}

/** 岗位字典只有中越名称（PositionOption 无 nameEn），英语界面回落中文 */
function positionLabel(item: PositionOption): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return item.nameVi || item.nameZh;
  return item.nameZh;
}

function num(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return String(Math.round(value * 100) / 100);
}

const notEnoughCount = computed(
  () => rows.value.filter((row) => row.answeredCount > 0 && !row.sampleEnough).length,
);

const kpiCards = computed(() => {
  const kpi = summary.value?.kpi;
  if (!kpi) return [];
  return [
    {
      key: 'answered',
      label: t('analytics.knowledgeHeatmap.kpi.answered'),
      value: String(kpi.answeredCount),
      hint: t('analytics.knowledgeHeatmap.kpi.answeredHint', { count: kpi.knowledgePointCount }),
    },
    {
      key: 'avgScoreRate',
      label: t('analytics.knowledgeHeatmap.kpi.avgScoreRate'),
      value: `${num(kpi.avgScoreRate)}%`,
      hint: '',
    },
    {
      key: 'avgCorrectRate',
      label: t('analytics.knowledgeHeatmap.kpi.avgCorrectRate'),
      value: `${num(kpi.avgCorrectRate)}%`,
      hint: '',
    },
    {
      key: 'weak',
      label: t('analytics.knowledgeHeatmap.kpi.weak'),
      value: String(kpi.weakKnowledgePointCount),
      hint: t('analytics.knowledgeHeatmap.kpi.weakHint'),
    },
  ];
});

/** KPI 副文案：标签覆盖率（方案 §6.2：4 张卡 + 覆盖率副文案） */
const coverageHint = computed(() => {
  const kpi = summary.value?.kpi;
  if (!kpi) return '';
  return t('analytics.knowledgeHeatmap.kpi.coverageHint', {
    coverage: num(kpi.tagCoverage),
    count: kpi.untaggedAnsweredCount,
  });
});

/** 明细表：默认按得分率升序（无样本排最后），列头可本地排序 */
const tableRows = computed(() =>
  [...rows.value].sort((a, b) => {
    if (a.answeredCount === 0 && b.answeredCount === 0) return a.code.localeCompare(b.code);
    if (a.answeredCount === 0) return 1;
    if (b.answeredCount === 0) return -1;
    return a.scoreRate - b.scoreRate;
  }),
);

const weakRows = computed(() => summary.value?.weakest ?? []);

const chartHeight = computed(() => Math.max(320, rows.value.length * 38 + 110));

/** 命中高亮的行：单元格加主色描边（本期只做高亮，不做下钻） */
const focusCells = computed(() => new Set<string>(focusKpId.value ? [focusKpId.value] : []));

const heatmapOption = computed<EChartsCoreOption>(() => {
  const data = summary.value;
  if (!data || data.rows.length === 0 || data.columns.length === 0) return {};

  const rowIndex = new Map(data.rows.map((row, index) => [row.knowledgePointId, index]));
  const colIndex = new Map(data.columns.map((column, index) => [column.key, index]));
  const cellMap = new Map(data.cells.map((cell) => [`${cell.rowKey}|${cell.colKey}`, cell]));

  const points: Record<string, unknown>[] = [];
  data.rows.forEach((row) => {
    data.columns.forEach((column) => {
      const cell = cellMap.get(`${row.knowledgePointId}|${column.key}`);
      // 无样本（该知识点在该列没有作答）不画格，避免误导成 0 分
      if (!cell || cell.answeredCount === 0) return;
      const focused = focusCells.value.has(row.knowledgePointId);
      points.push({
        value: [colIndex.get(column.key) ?? 0, rowIndex.get(row.knowledgePointId) ?? 0, cell.scoreRate],
        kpName: rowLabel(row),
        colName: columnLabel(column),
        correctRate: cell.correctRate,
        answeredCount: cell.answeredCount,
        sampleEnough: cell.sampleEnough,
        itemStyle: {
          borderColor: focused ? '#409eff' : 'transparent',
          borderWidth: focused ? 2 : 0,
          // 样本不足用斜纹，与图例、副标题口径一致
          decal: cell.sampleEnough
            ? undefined
            : {
                symbol: 'rect',
                dashArrayX: [1, 0],
                dashArrayY: [4, 3],
                rotation: -Math.PI / 4,
                color: 'rgba(0, 0, 0, 0.22)',
              },
        },
        label: { color: cell.scoreRate >= 55 ? '#1f2328' : '#ffffff' },
      });
    });
  });

  return {
    grid: { left: 170, right: 24, top: 16, bottom: 76 },
    tooltip: {
      trigger: 'item',
      formatter: (params: any) => {
        const point = params?.data;
        if (!point || !Array.isArray(point.value)) return '';
        const lines = [
          `<b>${point.kpName}</b>`,
          `${point.colName}`,
          `${t('analytics.knowledgeHeatmap.table.scoreRate')}: ${num(point.value[2])}%`,
          `${t('analytics.knowledgeHeatmap.table.correctRate')}: ${num(point.correctRate)}%`,
          `${t('analytics.knowledgeHeatmap.table.answered')}: ${point.answeredCount}`,
        ];
        if (!point.sampleEnough) lines.push(`<i>${t('analytics.knowledgeHeatmap.table.sampleNotEnough')}</i>`);
        return lines.join('<br/>');
      },
    },
    xAxis: {
      type: 'category',
      data: data.columns.map((column) => columnLabel(column)),
      splitArea: { show: true },
      axisLabel: { interval: 0, rotate: data.columns.length > 6 ? 30 : 0 },
    },
    yAxis: {
      type: 'category',
      data: data.rows.map((row) => rowLabel(row)),
      splitArea: { show: true },
      axisLabel: { width: 160, overflow: 'truncate' },
    },
    visualMap: {
      min: 0,
      max: 100,
      calculable: true,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      itemHeight: 140,
      text: [t('analytics.knowledgeHeatmap.chart.legendHigh'), t('analytics.knowledgeHeatmap.chart.legendLow')],
      inRange: { color: ['#b42318', '#e8590c', '#f2b544', '#a9d08e', '#2f7d32'] },
    },
    series: [
      {
        type: 'heatmap',
        data: points,
        label: {
          show: true,
          formatter: (params: any) => {
            const point = params?.data;
            if (!point || !Array.isArray(point.value)) return '';
            return `${num(point.value[2])}${t('analytics.knowledgeHeatmap.chart.unitPercent')}`;
          },
        },
        emphasis: { itemStyle: { borderColor: '#1f2328', borderWidth: 2 } },
      },
    ],
  };
});

function params(): {
  from: string;
  to: string;
  taskId?: string;
  deptId?: string;
  positionId?: string;
  dimension: ExamAnalyticsDimension;
  minSample: number;
} {
  return {
    from: dateRange.value[0],
    to: dateRange.value[1],
    taskId: query.taskId || undefined,
    deptId: canFilterDept.value && query.deptId ? query.deptId : undefined,
    positionId: query.positionId || undefined,
    dimension: query.dimension,
    minSample: query.minSample,
  };
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    summary.value = await examAnalyticsApi.knowledgeHeatmap(params());
  } catch {
    // 错误文案由 http 层按错误码弹出（含 4050/4051/4052 三语）
    summary.value = null;
  } finally {
    loading.value = false;
  }
}

function handleReset(): void {
  dateRange.value = defaultRange();
  query.taskId = '';
  query.deptId = '';
  query.positionId = '';
  query.dimension = 'dept';
  query.minSample = 3;
  focusKpId.value = '';
  void load();
}

function focusRow(row: ExamKnowledgeHeatmapRow): void {
  focusKpId.value = focusKpId.value === row.knowledgePointId ? '' : row.knowledgePointId;
}

function rowClassName({ row }: { row: ExamKnowledgeHeatmapRow }): string {
  return row.knowledgePointId === focusKpId.value ? 'is-focus' : '';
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
  if (!canFilterDept.value) return;
  try {
    deptTree.value = await deptApi.tree({ __silent: true });
  } catch {
    deptTree.value = [];
  }
}

/** 岗位下拉：借用技能矩阵的岗位清单，无权限时静默隐藏选项 */
async function loadPositions(): Promise<void> {
  try {
    positionOptions.value = await skillApi.positions();
  } catch {
    positionOptions.value = [];
  }
}

onMounted(() => {
  void load();
  void searchTasks();
  void loadDeptTree();
  void loadPositions();
});
</script>

<style scoped>
.heatmap-page {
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

.kpi-footnote {
  margin-top: -4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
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

.chart-hints {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.lower-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(280px, 1fr);
  gap: 16px;
}

@media (max-width: 1200px) {
  .lower-grid {
    grid-template-columns: 1fr;
  }
}

.weak-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.weak-item {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) 64px;
  gap: 4px 8px;
  align-items: center;
  padding: 8px 6px;
  border-bottom: 1px dashed var(--el-border-color-lighter);
  cursor: pointer;
}

.weak-item:last-child {
  border-bottom: none;
}

.weak-item:hover,
.weak-item.is-focus {
  background: var(--el-color-primary-light-9);
}

.weak-item__rank {
  color: var(--el-text-color-secondary);
  font-weight: 600;
  text-align: center;
}

.weak-item__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.weak-item__rate {
  color: var(--el-color-danger);
  font-weight: 600;
  text-align: right;
}

.weak-item__meta {
  grid-column: 2 / 4;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

:deep(.el-table__row.is-focus) {
  background: var(--el-color-primary-light-9);
}

:deep(.el-table__row) {
  cursor: pointer;
}
</style>