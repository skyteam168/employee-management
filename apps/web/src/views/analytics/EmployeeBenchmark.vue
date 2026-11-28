<!--
  车间/班组排名与个人成长曲线（M4-03）
  - 口径：只有已发布且已判分的成绩进入统计（`publishedAt` 落在区间内），同人同任务取最新一次；
    主排序键 = 得分率（Σ得分 ÷ Σ满分），通过率 / 参与率 / 考核均分只展示不参与排序；
  - 组织层级受 `minSample` 门槛约束（默认 3，可调），样本不足不排名只标注；个人榜不设门槛；
  - 成长曲线 X 轴按考试任务序列（`endAt` 升序），附班组 / 全厂基准线，数据点不足 2 个标「数据不足」；
  - 图表一律走 BaseChart（rule.md §7.8），不新增图表依赖。
-->
<template>
  <div class="benchmark-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('analytics.employeeRanking.page.title') }}</h2>
        <p class="page-head__desc">{{ t('analytics.employeeRanking.page.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button
          v-if="canExport"
          type="primary"
          :icon="Download"
          :loading="exporting"
          :disabled="!summary || orgRows.length === 0"
          @click="handleExport"
        >
          {{ exporting ? t('analytics.employeeRanking.page.exporting') : t('analytics.employeeRanking.page.export') }}
        </el-button>
        <el-button :icon="Refresh" :loading="loading" @click="loadRanking">
          {{ t('analytics.employeeRanking.page.refresh') }}
        </el-button>
      </div>
    </div>

    <el-card shadow="never" class="filter-card">
      <el-form :inline="true" @submit.prevent>
        <el-form-item :label="t('analytics.employeeRanking.filter.dateRange')">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            unlink-panels
            value-format="YYYY-MM-DD"
            range-separator="~"
            :start-placeholder="t('analytics.employeeRanking.filter.dateRange')"
            :end-placeholder="t('analytics.employeeRanking.filter.dateRange')"
            :clearable="false"
            style="width: 260px"
            @change="loadRanking"
          />
        </el-form-item>
        <el-form-item :label="t('analytics.employeeRanking.filter.dimension')">
          <el-radio-group v-model="query.dimension" @change="handleDimensionChange">
            <el-radio-button value="workshop">
              {{ t('analytics.employeeRanking.filter.dimensionWorkshop') }}
            </el-radio-button>
            <el-radio-button value="team">
              {{ t('analytics.employeeRanking.filter.dimensionTeam') }}
            </el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="canFilterDept" :label="t('analytics.employeeRanking.filter.dept')">
          <el-tree-select
            v-model="query.deptId"
            :data="deptTree"
            :props="treeProps"
            node-key="id"
            check-strictly
            clearable
            filterable
            :placeholder="t('analytics.employeeRanking.filter.deptPlaceholder')"
            style="width: 200px"
            @change="handleDeptChange"
          />
        </el-form-item>
        <el-form-item :label="t('analytics.employeeRanking.filter.minSample')">
          <el-input-number
            v-model="query.minSample"
            :min="MIN_SAMPLE_MIN"
            :max="MIN_SAMPLE_MAX"
            :step="1"
            style="width: 120px"
            @change="loadRanking"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" :loading="loading" @click="loadRanking">
            {{ t('analytics.employeeRanking.filter.search') }}
          </el-button>
          <el-button @click="handleReset">{{ t('analytics.employeeRanking.filter.reset') }}</el-button>
        </el-form-item>
      </el-form>
      <div class="filter-hint">{{ t('analytics.employeeRanking.filter.minSampleHint') }}</div>
    </el-card>

    <el-tabs v-model="activeTab" class="benchmark-tabs">
      <el-tab-pane :label="t('analytics.employeeRanking.tabs.ranking')" name="ranking">
        <div v-if="drillParentName" class="drill-bar">
          <span>{{ t('analytics.employeeRanking.table.drillScope', { name: drillParentName }) }}</span>
          <el-button link type="primary" @click="clearDrill">
            {{ t('analytics.employeeRanking.table.drillBack') }}
          </el-button>
        </div>

        <el-alert
          v-if="notEnoughCount > 0"
          type="warning"
          :closable="false"
          show-icon
          :title="t('analytics.employeeRanking.sample.alertTitle')"
          :description="
            t('analytics.employeeRanking.sample.alertBody', {
              count: notEnoughCount,
              minSample: summary?.minSample ?? query.minSample,
            })
          "
        />

        <el-card v-if="empty" shadow="never">
          <el-empty :description="t('analytics.employeeRanking.page.empty')" />
        </el-card>

        <template v-else>
          <div class="kpi-grid">
            <div v-for="card in kpiCards" :key="card.key" class="kpi-card">
              <div class="kpi-card__label">{{ card.label }}</div>
              <div class="kpi-card__value">{{ card.value }}</div>
              <div v-if="card.hint" class="kpi-card__hint">{{ card.hint }}</div>
            </div>
          </div>

          <el-card shadow="never">
            <template #header>
              <div class="chart-head">
                <span>{{ t('analytics.employeeRanking.chart.title') }}</span>
                <small>{{ t('analytics.employeeRanking.chart.subtitle') }}</small>
              </div>
            </template>
            <BaseChart :option="rankChartOption" :height="chartHeight" :loading="loading" />
          </el-card>

          <el-card shadow="never">
            <template #header>
              <div class="chart-head">
                <span>{{ t('analytics.employeeRanking.table.title') }}</span>
                <small>{{ t('analytics.employeeRanking.table.subtitle') }}</small>
              </div>
            </template>
            <el-table
              :data="orgRows"
              size="small"
              border
              row-key="id"
              :empty-text="t('analytics.employeeRanking.table.empty')"
            >
              <el-table-column :label="t('analytics.employeeRanking.table.rank')" width="72" align="center">
                <template #default="{ row }">
                  <span v-if="row.rank !== null" class="rank-badge" :class="rankClass(row.rank)">
                    {{ row.rank }}
                  </span>
                  <el-tag v-else type="info" size="small" effect="plain">
                    {{ t('analytics.employeeRanking.table.notEnoughSample') }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column :label="t('analytics.employeeRanking.table.org')" min-width="180">
                <template #default="{ row }">
                  <div class="org-cell">
                    <span class="org-cell__name">{{ orgLabel(row) }}</span>
                    <small v-if="row.parentNameZh" class="org-cell__parent">{{ row.parentNameZh }}</small>
                  </div>
                </template>
              </el-table-column>
              <el-table-column
                prop="sampleCount"
                :label="t('analytics.employeeRanking.table.sample')"
                width="100"
                align="right"
                sortable
              />
              <el-table-column
                prop="employeeCount"
                :label="t('analytics.employeeRanking.table.employee')"
                width="100"
                align="right"
                sortable
              />
              <el-table-column
                prop="scoreRate"
                :label="t('analytics.employeeRanking.table.scoreRate')"
                width="114"
                align="right"
                sortable
              >
                <template #default="{ row }">
                  <strong>{{ row.sampleCount > 0 ? `${num(row.scoreRate)}%` : '—' }}</strong>
                </template>
              </el-table-column>
              <el-table-column
                prop="avgScore"
                :label="t('analytics.employeeRanking.table.avgScore')"
                width="110"
                align="right"
                sortable
              >
                <template #default="{ row }">{{ row.sampleCount > 0 ? num(row.avgScore) : '—' }}</template>
              </el-table-column>
              <el-table-column
                prop="passRate"
                :label="t('analytics.employeeRanking.table.passRate')"
                width="110"
                align="right"
                sortable
              >
                <template #default="{ row }">{{ row.sampleCount > 0 ? `${num(row.passRate)}%` : '—' }}</template>
              </el-table-column>
              <el-table-column
                prop="participationRate"
                :label="t('analytics.employeeRanking.table.participationRate')"
                width="110"
                align="right"
                sortable
              >
                <template #default="{ row }">{{ `${num(row.participationRate)}%` }}</template>
              </el-table-column>
              <el-table-column
                prop="appraisalAvgScore"
                :label="t('analytics.employeeRanking.table.appraisal')"
                width="120"
                align="right"
                sortable
              >
                <template #default="{ row }">
                  {{ row.appraisalAvgScore === null ? '—' : num(row.appraisalAvgScore) }}
                </template>
              </el-table-column>
              <el-table-column :label="t('analytics.employeeRanking.table.action')" width="120" align="center">
                <template #default="{ row }">
                  <el-button
                    v-if="query.dimension === 'workshop'"
                    link
                    type="primary"
                    :disabled="row.sampleCount === 0"
                    @click="drillInto(row)"
                  >
                    {{ t('analytics.employeeRanking.table.drill') }}
                  </el-button>
                  <span v-else class="muted">—</span>
                </template>
              </el-table-column>
            </el-table>
          </el-card>

          <el-card shadow="never">
            <template #header>
              <div class="chart-head">
                <span>{{ t('analytics.employeeRanking.personal.title') }}</span>
                <small>
                  {{ t('analytics.employeeRanking.personal.subtitle', { count: personalRows.length }) }}
                </small>
              </div>
            </template>
            <el-table
              :data="personalRows"
              size="small"
              border
              row-key="employeeId"
              :empty-text="t('analytics.employeeRanking.personal.empty')"
            >
              <el-table-column :label="t('analytics.employeeRanking.personal.rank')" width="72" align="center">
                <template #default="{ row }">
                  <span class="rank-badge" :class="rankClass(row.rank)">{{ row.rank }}</span>
                </template>
              </el-table-column>
              <el-table-column
                prop="employeeNo"
                :label="t('analytics.employeeRanking.personal.employeeNo')"
                width="120"
              />
              <el-table-column
                prop="displayName"
                :label="t('analytics.employeeRanking.personal.name')"
                min-width="140"
              />
              <el-table-column :label="t('analytics.employeeRanking.personal.team')" min-width="160">
                <template #default="{ row }">
                  <span>{{ row.teamNameZh ?? '—' }}</span>
                  <small v-if="row.workshopNameZh" class="muted"> · {{ row.workshopNameZh }}</small>
                </template>
              </el-table-column>
              <el-table-column
                prop="sampleCount"
                :label="t('analytics.employeeRanking.personal.sample')"
                width="100"
                align="right"
                sortable
              />
              <el-table-column
                prop="scoreRate"
                :label="t('analytics.employeeRanking.table.scoreRate')"
                width="110"
                align="right"
                sortable
              >
                <template #default="{ row }"><strong>{{ num(row.scoreRate) }}%</strong></template>
              </el-table-column>
              <el-table-column
                prop="avgScore"
                :label="t('analytics.employeeRanking.table.avgScore')"
                width="110"
                align="right"
                sortable
              >
                <template #default="{ row }">{{ num(row.avgScore) }}</template>
              </el-table-column>
              <el-table-column
                prop="passRate"
                :label="t('analytics.employeeRanking.table.passRate')"
                width="110"
                align="right"
                sortable
              >
                <template #default="{ row }">{{ num(row.passRate) }}%</template>
              </el-table-column>
              <el-table-column
                :label="t('analytics.employeeRanking.personal.latest')"
                width="120"
                align="center"
              >
                <template #default="{ row }">{{ dateOnly(row.latestPublishedAt) }}</template>
              </el-table-column>
              <el-table-column :label="t('analytics.employeeRanking.personal.growth')" width="120" align="center">
                <template #default="{ row }">
                  <el-button link type="primary" @click="openGrowth(row.employeeId)">
                    {{ t('analytics.employeeRanking.personal.growthAction') }}
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </template>
      </el-tab-pane>

      <el-tab-pane :label="t('analytics.employeeRanking.tabs.growth')" name="growth">
        <el-card shadow="never" class="filter-card">
          <el-form :inline="true" @submit.prevent>
            <el-form-item :label="t('analytics.employeeRanking.growth.employee')">
              <el-select
                v-model="selectedEmployeeId"
                filterable
                clearable
                :loading="loading"
                :placeholder="t('analytics.employeeRanking.growth.employeePlaceholder')"
                style="width: 260px"
                @change="loadGrowth"
              >
                <el-option
                  v-for="item in employeeOptions"
                  :key="item.employeeId"
                  :label="`${item.employeeNo} ${item.displayName}`"
                  :value="item.employeeId"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :icon="Search" :loading="growthLoading" :disabled="!selectedEmployeeId" @click="loadGrowth">
                {{ t('analytics.employeeRanking.filter.search') }}
              </el-button>
            </el-form-item>
          </el-form>
          <div class="filter-hint">{{ t('analytics.employeeRanking.growth.scopeHint') }}</div>
        </el-card>

        <el-card v-if="!selectedEmployeeId" shadow="never">
          <el-empty :description="t('analytics.employeeRanking.growth.empty')" />
        </el-card>

        <template v-else-if="growth">
          <div class="growth-head">
            <div>
              <span class="growth-head__name">
                {{ growth.employee.employeeNo }} {{ growth.employee.displayName }}
              </span>
              <small class="muted">
                {{ growth.employee.teamNameZh ?? '—' }}
                <template v-if="growth.employee.workshopNameZh"> · {{ growth.employee.workshopNameZh }}</template>
                · {{ growth.range.from }} ~ {{ growth.range.to }}
              </small>
            </div>
            <el-button link type="primary" @click="showGrowthTasks = !showGrowthTasks">
              {{ showGrowthTasks ? t('analytics.employeeRanking.growth.hideTasks') : t('analytics.employeeRanking.growth.showTasks') }}
            </el-button>
          </div>

          <el-alert
            v-if="growth.insufficient"
            type="warning"
            :closable="false"
            show-icon
            :title="t('analytics.employeeRanking.growth.insufficient')"
          />

          <el-card shadow="never">
            <template #header>
              <div class="chart-head">
                <span>{{ t('analytics.employeeRanking.growth.chartTitle') }}</span>
                <small>{{ t('analytics.employeeRanking.growth.chartSubtitle') }}</small>
              </div>
            </template>
            <BaseChart :option="growthChartOption" :height="340" :loading="growthLoading" />
          </el-card>

          <div class="kpi-grid">
            <div v-for="card in trendCards" :key="card.key" class="kpi-card">
              <div class="kpi-card__label">{{ card.label }}</div>
              <div class="kpi-card__value" :class="card.valueClass">{{ card.value }}</div>
              <div v-if="card.hint" class="kpi-card__hint">{{ card.hint }}</div>
            </div>
          </div>

          <el-card v-if="showGrowthTasks" shadow="never">
            <template #header>
              <div class="chart-head">
                <span>{{ t('analytics.employeeRanking.growth.taskTable') }}</span>
                <small>{{ t('analytics.employeeRanking.growth.taskTableHint') }}</small>
              </div>
            </template>
            <el-table :data="growth.points" size="small" border row-key="taskId">
              <el-table-column :label="t('analytics.employeeRanking.growth.task')" min-width="200">
                <template #default="{ row }">
                  <div class="org-cell">
                    <span class="org-cell__name">{{ row.taskCode }}</span>
                    <small class="org-cell__parent">{{ taskLabel(row) }}</small>
                  </div>
                </template>
              </el-table-column>
              <el-table-column :label="t('analytics.employeeRanking.growth.endedAt')" width="110" align="center">
                <template #default="{ row }">{{ dateOnly(row.endedAt) }}</template>
              </el-table-column>
              <el-table-column :label="t('analytics.employeeRanking.growth.score')" width="120" align="right">
                <template #default="{ row }">{{ `${num(row.score)} / ${num(row.maxScore)}` }}</template>
              </el-table-column>
              <el-table-column
                prop="scoreRate"
                :label="t('analytics.employeeRanking.table.scoreRate')"
                width="110"
                align="right"
                sortable
              >
                <template #default="{ row }">{{ `${num(row.scoreRate)}%` }}</template>
              </el-table-column>
              <el-table-column :label="t('analytics.employeeRanking.growth.passed')" width="100" align="center">
                <template #default="{ row }">
                  <el-tag v-if="row.passed === true" type="success" size="small">
                    {{ t('analytics.employeeRanking.growth.passedYes') }}
                  </el-tag>
                  <el-tag v-else-if="row.passed === false" type="danger" size="small">
                    {{ t('analytics.employeeRanking.growth.passedNo') }}
                  </el-tag>
                  <span v-else class="muted">—</span>
                </template>
              </el-table-column>
              <el-table-column :label="t('analytics.employeeRanking.growth.rankInTeam')" width="150" align="center">
                <template #default="{ row }">
                  <span v-if="row.rankInTeam !== null">
                    {{ t('analytics.employeeRanking.growth.rankInTeamValue', { rank: row.rankInTeam, count: row.teamSampleCount }) }}
                  </span>
                  <span v-else class="muted">—</span>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </template>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Download, Refresh, Search } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import {
  EMPLOYEE_ANALYTICS_DEFAULT_DAYS,
  EMPLOYEE_ANALYTICS_MIN_SAMPLE,
  EMPLOYEE_ANALYTICS_MIN_SAMPLE_MAX,
  EMPLOYEE_ANALYTICS_MIN_SAMPLE_MIN,
  type DeptNode,
  type EmployeeAnalyticsDimension,
  type EmployeeGrowthCurve,
  type EmployeeGrowthPoint,
  type EmployeeRankingPersonRow,
  type EmployeeRankingRow,
  type EmployeeRankingSummary,
} from '@em/shared';
import type { EChartsCoreOption } from 'echarts/core';
import BaseChart from '@/components/BaseChart.vue';
import { deptApi } from '@/api/dept';
import { employeeAnalyticsApi } from '@/api/employeeAnalytics';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { readBlobError, saveBlob } from '@/utils/download';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const MIN_SAMPLE_MIN = EMPLOYEE_ANALYTICS_MIN_SAMPLE_MIN;
const MIN_SAMPLE_MAX = EMPLOYEE_ANALYTICS_MIN_SAMPLE_MAX;

/** 默认统计区间：近 90 天（含今天），与 M4-01 / M4-02 一致 */
function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function defaultRange(): [string, string] {
  const today = new Date();
  const start = new Date(today.getTime() - (EMPLOYEE_ANALYTICS_DEFAULT_DAYS - 1) * 24 * 60 * 60 * 1000);
  return [toDateKey(start), toDateKey(today)];
}

const activeTab = ref<'ranking' | 'growth'>('ranking');
const loading = ref(false);
const exporting = ref(false);
const growthLoading = ref(false);
const summary = ref<EmployeeRankingSummary | null>(null);
const growth = ref<EmployeeGrowthCurve | null>(null);
const dateRange = ref<[string, string]>(defaultRange());
const selectedEmployeeId = ref('');
const showGrowthTasks = ref(false);
const deptTree = ref<DeptNode[]>([]);
/** 钻取上下文：进入某车间的班组排名时记录车间名 */
const drillParent = ref<{ id: string; nameZh: string } | null>(null);

const query = reactive<{
  dimension: EmployeeAnalyticsDimension;
  deptId: string;
  parentId: string;
  minSample: number;
}>({
  dimension: 'workshop',
  deptId: '',
  parentId: '',
  minSample: EMPLOYEE_ANALYTICS_MIN_SAMPLE,
});

const canExport = computed(() => authStore.hasPermission('analytics:export'));
/** 无 system:dept:read 的角色（如班组长）不显示部门筛选，避免无意义下拉与 403 */
const canFilterDept = computed(() => authStore.hasPermission('system:dept:read'));

const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const empty = computed(() => !loading.value && (summary.value?.kpi.orgCount ?? 0) === 0);

/** 组织行：后端已按「有名次在前、名次升序、样本不足在后」排好，这里保持原序 */
const orgRows = computed<EmployeeRankingRow[]>(() => summary.value?.rows ?? []);
const personalRows = computed<EmployeeRankingPersonRow[]>(() => summary.value?.employees ?? []);
/** 员工选择器：取当前筛选范围内的个人榜（个人榜不设门槛，最多 50 人） */
const employeeOptions = computed<EmployeeRankingPersonRow[]>(() => personalRows.value);

const notEnoughCount = computed(() => orgRows.value.filter((row) => row.notEnoughSample).length);
const drillParentName = computed(() => drillParent.value?.nameZh ?? '');

function num(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return String(Math.round(value * 100) / 100);
}

function signed(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

function dateOnly(value: string | null | undefined): string {
  if (!value) return '—';
  return value.slice(0, 10);
}

/** 组织名称：随界面语言，英语缺失回落中文（与 M4-01 / M4-02 一致） */
function orgLabel(row: EmployeeRankingRow): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return row.nameVi || row.nameZh;
  if (locale.startsWith('en')) return row.nameEn || row.nameZh;
  return row.nameZh;
}

function taskLabel(point: EmployeeGrowthPoint): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return point.titleVi || point.titleZh;
  if (locale.startsWith('en')) return point.titleEn || point.titleZh;
  return point.titleZh;
}

function rankClass(rank: number): string {
  if (rank === 1) return 'is-top1';
  if (rank === 2) return 'is-top2';
  if (rank === 3) return 'is-top3';
  return '';
}

const kpiCards = computed(() => {
  const kpi = summary.value?.kpi;
  if (!kpi) return [];
  return [
    {
      key: 'org',
      label: t('analytics.employeeRanking.kpi.org'),
      value: `${kpi.rankedOrgCount} / ${kpi.orgCount}`,
      hint: t('analytics.employeeRanking.kpi.orgHint', { minSample: summary.value?.minSample ?? query.minSample }),
    },
    {
      key: 'employee',
      label: t('analytics.employeeRanking.kpi.employee'),
      value: String(kpi.employeeCount),
      hint: t('analytics.employeeRanking.kpi.employeeHint'),
    },
    {
      key: 'sample',
      label: t('analytics.employeeRanking.kpi.sample'),
      value: String(kpi.sampleCount),
      hint: t('analytics.employeeRanking.kpi.sampleHint'),
    },
    {
      key: 'avgScoreRate',
      label: t('analytics.employeeRanking.kpi.avgScoreRate'),
      value: `${num(kpi.avgScoreRate)}%`,
      hint: t('analytics.employeeRanking.kpi.avgScoreRateHint'),
    },
  ];
});

const chartHeight = computed(() => Math.max(240, orgRows.value.length * 36 + 80));

/** 排名条形图：只画有名次的组织（样本不足不上图，避免误导） */
const rankChartOption = computed<EChartsCoreOption>(() => {
  const ranked = orgRows.value.filter((row) => row.rank !== null);
  return {
    grid: { left: 8, right: 40, top: 24, bottom: 24, containLabel: true },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (value: number) => `${num(value)}%`,
    },
    xAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { formatter: '{value}%' },
      splitLine: { lineStyle: { type: 'dashed' } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: ranked.map((row) => orgLabel(row)),
      axisLabel: { width: 140, overflow: 'truncate' },
    },
    series: [
      {
        name: t('analytics.employeeRanking.chart.series'),
        type: 'bar',
        barMaxWidth: 22,
        itemStyle: { borderRadius: [0, 4, 4, 0], color: '#409eff' },
        data: ranked.map((row) => ({
          value: Math.round(row.scoreRate * 100) / 100,
          itemStyle:
            summary.value?.kpi.topOrgId && row.id === summary.value.kpi.topOrgId
              ? { color: '#67c23a' }
              : undefined,
        })),
        label: {
          show: true,
          position: 'right',
          formatter: (params: any) => `${num(params?.value)}%`,
        },
      },
    ],
  };
});

/** 成长曲线：本人 + 班组基准 + 全厂基准（X 轴按任务序列，基准按 taskId 对齐） */
const growthChartOption = computed<EChartsCoreOption>(() => {
  const curve = growth.value;
  if (!curve) return {};
  const teamMap = new Map(curve.teamBaseline.map((item) => [item.taskId, item.scoreRate]));
  const factoryMap = new Map(curve.factoryBaseline.map((item) => [item.taskId, item.scoreRate]));
  const categories = curve.points.map((point) => `${point.taskCode}\n${dateOnly(point.endedAt)}`);
  return {
    grid: { left: 8, right: 24, top: 40, bottom: 16, containLabel: true },
    legend: {
      top: 0,
      data: [
        t('analytics.employeeRanking.growth.self'),
        t('analytics.employeeRanking.growth.teamBaseline'),
        t('analytics.employeeRanking.growth.factoryBaseline'),
      ],
    },
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value: number) => (value === null || value === undefined ? '—' : `${num(value)}%`),
    },
    xAxis: {
      type: 'category',
      data: categories,
      axisLabel: { interval: 0, fontSize: 11, lineHeight: 16 },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { formatter: '{value}%' },
      splitLine: { lineStyle: { type: 'dashed' } },
    },
    series: [
      {
        name: t('analytics.employeeRanking.growth.self'),
        type: 'line',
        smooth: true,
        symbolSize: 8,
        lineStyle: { width: 3 },
        itemStyle: { color: '#409eff' },
        data: curve.points.map((point) => Math.round(point.scoreRate * 100) / 100),
      },
      {
        name: t('analytics.employeeRanking.growth.teamBaseline'),
        type: 'line',
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 1.5, type: 'dashed', color: '#e6a23c' },
        itemStyle: { color: '#e6a23c' },
        data: curve.points.map((point) => {
          const value = teamMap.get(point.taskId);
          return value === undefined ? null : Math.round(value * 100) / 100;
        }),
      },
      {
        name: t('analytics.employeeRanking.growth.factoryBaseline'),
        type: 'line',
        smooth: true,
        symbol: 'none',
        lineStyle: { width: 1.5, type: 'dotted', color: '#909399' },
        itemStyle: { color: '#909399' },
        data: curve.points.map((point) => {
          const value = factoryMap.get(point.taskId);
          return value === undefined ? null : Math.round(value * 100) / 100;
        }),
      },
    ],
  };
});

const trendCards = computed(() => {
  const curve = growth.value;
  if (!curve) return [];
  const trend = curve.trend;
  const streak = trend.upStreak > 0 ? 'up' : trend.downStreak > 0 ? 'down' : 'none';
  return [
    {
      key: 'delta',
      label: t('analytics.employeeRanking.growth.trendDelta'),
      value: curve.insufficient ? '—' : `${signed(trend.delta)} pp`,
      valueClass: curve.insufficient ? '' : trend.delta >= 0 ? 'is-up' : 'is-down',
      hint: t('analytics.employeeRanking.growth.trendDeltaHint'),
    },
    {
      key: 'max',
      label: t('analytics.employeeRanking.growth.trendMax'),
      value: `${num(trend.max)}%`,
      valueClass: '',
      hint: '',
    },
    {
      key: 'min',
      label: t('analytics.employeeRanking.growth.trendMin'),
      value: `${num(trend.min)}%`,
      valueClass: '',
      hint: '',
    },
    {
      key: 'streak',
      label: t('analytics.employeeRanking.growth.trendStreak'),
      value:
        streak === 'up'
          ? t('analytics.employeeRanking.growth.trendUp', { count: trend.upStreak })
          : streak === 'down'
            ? t('analytics.employeeRanking.growth.trendDown', { count: trend.downStreak })
            : t('analytics.employeeRanking.growth.trendNone'),
      valueClass: streak === 'up' ? 'is-up' : streak === 'down' ? 'is-down' : '',
      hint: '',
    },
    {
      key: 'vsTeam',
      label: t('analytics.employeeRanking.growth.trendVsTeam'),
      value: trend.vsTeam === null ? '—' : `${signed(trend.vsTeam)} pp`,
      valueClass: trend.vsTeam === null ? '' : trend.vsTeam >= 0 ? 'is-up' : 'is-down',
      hint: t('analytics.employeeRanking.growth.trendVsTeamHint'),
    },
  ];
});

function buildParams() {
  return {
    from: dateRange.value[0],
    to: dateRange.value[1],
    dimension: query.dimension,
    deptId: canFilterDept.value && query.deptId ? query.deptId : undefined,
    parentId: query.dimension === 'team' && query.parentId ? query.parentId : undefined,
    minSample: query.minSample,
  };
}

async function loadRanking(): Promise<void> {
  loading.value = true;
  try {
    summary.value = await employeeAnalyticsApi.ranking(buildParams());
    // 选中员工已不在当前范围内时清空成长曲线，避免展示越权/过期数据
    if (
      selectedEmployeeId.value &&
      !employeeOptions.value.some((item) => item.employeeId === selectedEmployeeId.value)
    ) {
      selectedEmployeeId.value = '';
      growth.value = null;
    }
  } catch (error) {
    summary.value = null;
    ElMessage.error((error as Error).message || t('analytics.employeeRanking.page.loadFailed'));
  } finally {
    loading.value = false;
    if (selectedEmployeeId.value) void loadGrowth();
  }
}

async function loadGrowth(): Promise<void> {
  if (!selectedEmployeeId.value) {
    growth.value = null;
    return;
  }
  growthLoading.value = true;
  try {
    growth.value = await employeeAnalyticsApi.growth({
      from: dateRange.value[0],
      to: dateRange.value[1],
      employeeId: selectedEmployeeId.value,
    });
  } catch (error) {
    growth.value = null;
    ElMessage.error((error as Error).message || t('analytics.employeeRanking.growth.loadFailed'));
  } finally {
    growthLoading.value = false;
  }
}

function handleDimensionChange(): void {
  // 维度切换后钻取上下文失效（parentId 只对班组维度有意义）
  query.parentId = '';
  drillParent.value = null;
  void loadRanking();
}

function handleDeptChange(): void {
  query.parentId = '';
  drillParent.value = null;
  void loadRanking();
}

function drillInto(row: EmployeeRankingRow): void {
  query.dimension = 'team';
  query.parentId = row.id;
  query.deptId = '';
  drillParent.value = { id: row.id, nameZh: row.nameZh };
  void loadRanking();
}

function clearDrill(): void {
  query.parentId = '';
  drillParent.value = null;
  void loadRanking();
}

function openGrowth(employeeId: string): void {
  selectedEmployeeId.value = employeeId;
  activeTab.value = 'growth';
  void loadGrowth();
}

function handleReset(): void {
  dateRange.value = defaultRange();
  query.dimension = 'workshop';
  query.deptId = '';
  query.parentId = '';
  query.minSample = EMPLOYEE_ANALYTICS_MIN_SAMPLE;
  drillParent.value = null;
  void loadRanking();
}

async function handleExport(): Promise<void> {
  exporting.value = true;
  try {
    const blob = await employeeAnalyticsApi.exportCsv(buildParams());
    // 下载接口失败时 body 是 JSON 流，先按错误处理
    if (blob.type.includes('json')) {
      ElMessage.error((await readBlobError(blob)) || t('analytics.employeeRanking.page.exportFailed'));
      return;
    }
    saveBlob(blob, `employee-ranking-${dateRange.value[0]}_${dateRange.value[1]}.csv`);
    ElMessage.success(
      t('analytics.employeeRanking.page.exportDone', { count: orgRows.value.length + personalRows.value.length }),
    );
  } catch (error) {
    ElMessage.error((error as Error).message || t('analytics.employeeRanking.page.exportFailed'));
  } finally {
    exporting.value = false;
  }
}

async function loadDepts(): Promise<void> {
  if (!canFilterDept.value) return;
  try {
    deptTree.value = await deptApi.tree({ __silent: true });
  } catch {
    deptTree.value = [];
  }
}

onMounted(() => {
  void loadDepts();
  void loadRanking();
});
</script>

<style scoped>
.benchmark-page {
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
  color: #6b7280;
  font-size: 13px;
}

.page-head__actions {
  display: flex;
  gap: 8px;
}

.filter-card :deep(.el-form-item) {
  margin-bottom: 8px;
}

.filter-hint {
  color: #909399;
  font-size: 12px;
}

.drill-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 4px;
  background: #f5f7fa;
  color: #606266;
  font-size: 13px;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
}

.kpi-card {
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--fk-surface);
}

.kpi-card__label {
  color: #909399;
  font-size: 12px;
}

.kpi-card__value {
  margin-top: 6px;
  font-size: 22px;
  font-weight: 600;
  color: #1f2328;
}

.kpi-card__value.is-up {
  color: #67c23a;
}

.kpi-card__value.is-down {
  color: #f56c6c;
}

.kpi-card__hint {
  margin-top: 4px;
  color: #b1b3b8;
  font-size: 12px;
}

.chart-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.chart-head small {
  color: #909399;
}

.org-cell {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.org-cell__name {
  font-weight: 500;
}

.org-cell__parent {
  color: #909399;
}

.rank-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 12px;
  background: #f0f2f5;
  color: #606266;
  font-weight: 600;
  font-size: 12px;
}

.rank-badge.is-top1 {
  background: #fdf6ec;
  color: #e6a23c;
}

.rank-badge.is-top2 {
  background: #f4f4f5;
  color: #909399;
}

.rank-badge.is-top3 {
  background: #fcf2e8;
  color: #b88230;
}

.muted {
  color: #b1b3b8;
}

.growth-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.growth-head__name {
  font-size: 16px;
  font-weight: 600;
  margin-right: 8px;
}
</style>