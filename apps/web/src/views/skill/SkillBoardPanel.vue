<template>
  <div class="board">
    <div class="board__bar">
      <span class="board__label">{{ t('skill.board.filterWorkshop') }}</span>
      <el-select
        v-model="workshopId"
        :placeholder="t('skill.board.allWorkshop')"
        clearable
        filterable
        style="width: 220px"
        @change="load"
      >
        <el-option
          v-for="option in workshopOptions"
          :key="option.id"
          :label="option.label"
          :value="option.id"
        />
      </el-select>

      <el-input
        v-model="keyword"
        :placeholder="t('skill.board.keywordPlaceholder')"
        clearable
        style="width: 220px"
        @keyup.enter="load"
        @clear="load"
      />

      <el-select
        v-model="category"
        :placeholder="t('skill.board.allCategory')"
        clearable
        style="width: 160px"
        @change="load"
      >
        <el-option v-for="item in categoryOptions" :key="item" :label="item" :value="item" />
      </el-select>

      <span class="board__label">{{ t('skill.board.metric') }}</span>
      <el-radio-group v-model="metric" size="small">
        <el-radio-button label="HOLDERS">{{ t('skill.board.metricHolders') }}</el-radio-button>
        <el-radio-button label="AVG_LEVEL">{{ t('skill.board.metricAvgLevel') }}</el-radio-button>
      </el-radio-group>

      <div class="board__spacer" />
      <el-button :loading="loading" @click="load">{{ t('skill.action.refresh') }}</el-button>
    </div>

    <p class="board__hint">{{ t('skill.board.hint') }}</p>

    <div class="board__summary">
      <div v-for="card in summaryCards" :key="card.key" class="board__stat">
        <span class="board__stat-label">{{ card.label }}</span>
        <span class="board__stat-value">{{ card.value }}</span>
      </div>
    </div>

    <div class="board__legend">
      <span class="board__legend-scale" aria-hidden="true">
        <i v-for="step in 5" :key="step" :style="legendStyle(step)" />
      </span>
      <span class="board__legend-text">
        {{ metric === 'HOLDERS' ? t('skill.board.legendHolders') : t('skill.board.legendAvgLevel') }}
      </span>
      <span v-if="view" class="board__generated">
        {{ t('skill.board.generatedAt', { date: view.generatedDate }) }}
      </span>
    </div>

    <el-table
      :data="tableRows"
      border
      size="small"
      v-loading="loading"
      :empty-text="t('skill.board.empty')"
      :row-class-name="rowClassName"
      class="board__table"
    >
      <el-table-column
        :label="t('skill.board.column.workshop')"
        fixed
        width="200"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.label }}</template>
      </el-table-column>
      <el-table-column :label="t('skill.board.column.employee')" width="96" align="right">
        <template #default="{ row }">{{ row.employeeCount }}</template>
      </el-table-column>
      <el-table-column :label="t('skill.board.column.assessed')" width="96" align="right">
        <template #default="{ row }">{{ row.assessedEmployeeCount }}</template>
      </el-table-column>
      <el-table-column :label="t('skill.board.column.coverage')" width="100" align="right">
        <template #default="{ row }">{{ row.coverageRate }}%</template>
      </el-table-column>
      <el-table-column :label="t('skill.board.column.gap')" width="100" align="right">
        <template #default="{ row }">
          <span :class="{ 'board__gap--hit': row.gapEmployeeCount > 0 }">{{ row.gapEmployeeCount }}</span>
        </template>
      </el-table-column>
      <el-table-column
        v-for="(skill, index) in skills"
        :key="skill.id"
        width="104"
        align="center"
      >
        <template #header>
          <div class="board__head">
            <span class="board__head-name">{{ skillName(skill) }}</span>
            <span class="board__head-code">{{ skill.code }}</span>
          </div>
        </template>
        <template #default="{ row }">
          <div
            class="board__cell"
            :style="cellStyle(row.cells[index], row.employeeCount)"
            :title="cellTip(row, skill, index)"
          >
            {{ cellText(row.cells[index]) }}
          </div>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type {
  SkillBoardCell,
  SkillBoardMetric,
  SkillBoardSkillColumn,
  SkillBoardView,
  SkillBoardWorkshopRow,
} from '@em/shared';
import { skillBoardApi } from '@/api/skillBoard';
import { useAppStore } from '@/stores';

const { t } = useI18n();
const appStore = useAppStore();

const loading = ref(false);
const view = ref<SkillBoardView | null>(null);
const workshopId = ref<string | undefined>(undefined);
const keyword = ref('');
const category = ref<string | undefined>(undefined);
const metric = ref<SkillBoardMetric>('HOLDERS');

/** 下拉选项取自「未筛选」的那一次返回，避免筛选后选项自己被裁掉 */
const workshopOptions = ref<Array<{ id: string; label: string }>>([]);
const categoryOptions = ref<string[]>([]);

const pickName = (zh?: string | null, vi?: string | null): string => {
  if (appStore.locale === 'vi-VN') return vi || zh || '';
  return zh || vi || '';
};

const skills = computed<SkillBoardSkillColumn[]>(() => view.value?.skills ?? []);

interface BoardTableRow extends SkillBoardWorkshopRow {
  key: string;
  label: string;
  isTotal: boolean;
}

const tableRows = computed<BoardTableRow[]>(() => {
  const current = view.value;
  if (!current) return [];
  const rows: BoardTableRow[] = current.workshops.map((row) => ({
    ...row,
    key: row.workshopId ?? '__none__',
    label: row.workshopId ? pickName(row.workshopNameZh, row.workshopNameVi) : t('skill.board.noWorkshop'),
    isTotal: false,
  }));
  if (rows.length > 1) {
    rows.push({
      key: '__total__',
      workshopId: null,
      workshopCode: null,
      workshopNameZh: '',
      workshopNameVi: '',
      label: t('skill.board.totalRow'),
      employeeCount: current.summary.employeeCount,
      assessedEmployeeCount: current.summary.assessedEmployeeCount,
      coverageRate: current.summary.coverageRate,
      gapEmployeeCount: current.summary.gapEmployeeCount,
      cells: current.skills.map((skill) => {
        const holders = skill.totalHolders;
        const weighted = skill.levelCounts.reduce(
          (sum, value, index) => sum + value * (index + 1),
          0,
        );
        return {
          levelCounts: [...skill.levelCounts],
          holders,
          avgLevel: holders === 0 ? null : Math.round((weighted / holders) * 100) / 100,
        };
      }),
      isTotal: true,
    });
  }
  return rows;
});

const summaryCards = computed(() => {
  const summary = view.value?.summary;
  return [
    { key: 'employee', label: t('skill.board.summary.employee'), value: summary?.employeeCount ?? 0 },
    { key: 'assessed', label: t('skill.board.summary.assessed'), value: summary?.assessedEmployeeCount ?? 0 },
    { key: 'coverage', label: t('skill.board.summary.coverage'), value: `${summary?.coverageRate ?? 0}%` },
    { key: 'skill', label: t('skill.board.summary.skill'), value: summary?.skillCount ?? 0 },
    { key: 'gap', label: t('skill.board.summary.gap'), value: summary?.gapEmployeeCount ?? 0 },
  ];
});

function skillName(skill: SkillBoardSkillColumn): string {
  const name = pickName(skill.nameZh, skill.nameVi);
  return name || skill.code;
}

/** 单元格数值：人数口径显示持有人数，等级口径显示一位小数平均等级 */
function cellText(cell?: SkillBoardCell): string {
  if (!cell) return '–';
  if (metric.value === 'HOLDERS') return cell.holders > 0 ? String(cell.holders) : '–';
  return cell.avgLevel === null ? '–' : cell.avgLevel.toFixed(1);
}

/** 热力色阶：人数口径按「持有人数 / 本车间在职工数」着色，等级口径按「平均等级 / 5」着色 */
function cellStyle(cell?: SkillBoardCell, employeeCount = 0): Record<string, string> {
  if (!cell) return {};
  let ratio = 0;
  if (metric.value === 'HOLDERS') {
    ratio = employeeCount > 0 ? cell.holders / employeeCount : 0;
  } else {
    ratio = cell.avgLevel === null ? 0 : cell.avgLevel / 5;
  }
  if (ratio <= 0) return {};
  const alpha = Math.min(0.18 + ratio * 0.72, 0.9);
  const tint = metric.value === 'HOLDERS' ? '64, 158, 255' : '103, 194, 58';
  return {
    backgroundColor: `rgba(${tint}, ${alpha.toFixed(2)})`,
    color: alpha > 0.55 ? '#fff' : 'inherit',
  };
}

function legendStyle(step: number): Record<string, string> {
  const tint = metric.value === 'HOLDERS' ? '64, 158, 255' : '103, 194, 58';
  const alpha = 0.18 + (step / 5) * 0.72;
  return { backgroundColor: `rgba(${tint}, ${alpha.toFixed(2)})` };
}

function cellTip(row: BoardTableRow, skill: SkillBoardSkillColumn, index: number): string {
  const cell = row.cells[index];
  if (!cell) return '';
  return t('skill.board.cellTip', {
    workshop: row.label,
    skill: `${skill.code} ${skillName(skill)}`,
    holders: cell.holders,
    avg: cell.avgLevel === null ? '-' : cell.avgLevel.toFixed(2),
  });
}

function rowClassName({ row }: { row: BoardTableRow }): string {
  return row.isTotal ? 'board__row--total' : '';
}

async function load() {
  loading.value = true;
  try {
    const result = await skillBoardApi.overview({
      workshopId: workshopId.value || undefined,
      keyword: keyword.value.trim() || undefined,
      category: category.value || undefined,
    });
    view.value = result;
    // 只在「未筛选」时补全下拉选项，避免选项跟随筛选结果变少
    if (!workshopId.value) {
      workshopOptions.value = result.workshops
        .filter((row) => !!row.workshopId)
        .map((row) => ({
          id: row.workshopId as string,
          label: pickName(row.workshopNameZh, row.workshopNameVi),
        }));
    }
    if (!category.value) {
      categoryOptions.value = [
        ...new Set(result.skills.map((skill) => skill.category).filter((item): item is string => !!item)),
      ];
    }
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.board__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.board__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.board__spacer {
  flex: 1;
}
.board__hint {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.board__summary {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}
.board__stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}
.board__stat-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.board__stat-value {
  font-size: 20px;
  font-weight: 600;
}
.board__legend {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.board__legend-scale {
  display: inline-flex;
  gap: 2px;
}
.board__legend-scale i {
  width: 18px;
  height: 12px;
  border-radius: 2px;
  border: 1px solid var(--el-border-color-lighter);
}
.board__generated {
  margin-left: auto;
}
.board__head {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}
.board__head-name {
  font-weight: 600;
}
.board__head-code {
  font-size: 11px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.board__cell {
  min-height: 24px;
  line-height: 24px;
  border-radius: 3px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.board__gap--hit {
  color: var(--el-color-danger);
  font-weight: 600;
}
.board__table :deep(.board__row--total) {
  font-weight: 600;
  background: var(--el-fill-color-light);
}
</style>