<script setup lang="ts">
/**
 * 员工 360 视图抽屉（M1-04 A 段 + M1-09 B 段）。
 *
 * 数据来自单个聚合接口 GET /employees/:id/360（每块最多 5 条 + 全量 total）：
 * - 档案 / 技能 / 证书 / 考核为真实数据（服务端已做数据范围与脱敏），考核只含已通过 / 申诉中；
 * - 谈话块（M1-09）与 `/talks` 页同口径：正文不进 360，机密记录无敏感权限时标「正文受限」；
 * - 考试块（M1-09）只含已发布成绩；未发布条数由 `pendingCount` 单独给出（不给分数）；
 * - 区块级 FORBIDDEN 表示当前账号无该区块权限，只影响该区块。
 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type {
  CertificateItem,
  Employee360View,
  EmployeeDetail,
  EmployeeExamItem,
  EmployeeTalkItem,
} from '@em/shared';
import { employee360Api } from '@/api/employee360';
import { useDictOptions } from '@/composables/useDictOptions';
import { useAppStore } from '@/stores';

const props = defineProps<{ modelValue: boolean; employee: EmployeeDetail | null }>();
const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const { t } = useI18n();
const appStore = useAppStore();
// M6-28：班次落库存 code（A~E），展示按界面语言本地化，历史值（如「白班」）原样显示
const { labelOf: shiftLabel } = useDictOptions('shift');

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const loading = ref(false);
const view = ref<Employee360View | null>(null);

const pickName = (zh?: string | null, vi?: string | null, en?: string | null): string => {
  if (appStore.locale === 'vi-VN') return vi || zh || en || '';
  if (appStore.locale === 'en-US') return en || zh || vi || '';
  return zh || vi || en || '';
};

/** 档案中文名优先按当前语言取；姓名列本身没有英文名时回落中文 */
const profileName = computed(() => {
  const p = view.value?.profile;
  return p ? pickName(p.nameZh, p.nameVi, p.nameEn) : '';
});

const employeeTitle = computed(() => {
  const p = view.value?.profile;
  if (!p) return '';
  return `${p.employeeNo} ${profileName.value}`;
});

const isMasked = (field: string): boolean => !!view.value?.profile.maskedFields?.includes(field);

/** 部门一栏同时展示车间/部门与班组（两者相同时去重） */
const deptLabel = computed(() => {
  const p = view.value?.profile;
  if (!p) return '—';
  const parts = [p.departmentName, p.deptName].filter(
    (item): item is string => typeof item === 'string' && item.length > 0,
  );
  return parts.length > 0 ? Array.from(new Set(parts)).join(' / ') : '—';
});

const statusTagType = (status: CertificateItem['status']): 'danger' | 'warning' | 'success' | 'info' => {
  if (status === 'EXPIRED') return 'danger';
  if (status === 'EXPIRING') return 'warning';
  if (status === 'VALID') return 'success';
  return 'info';
};

const daysLeftLabel = (row: { status: CertificateItem['status']; daysLeft?: number | null }): string => {
  if (row.status === 'PERMANENT' || row.daysLeft === null || row.daysLeft === undefined) {
    return t('emp360.noExpire');
  }
  return row.daysLeft < 0
    ? t('emp360.days.expired', { days: Math.abs(row.daysLeft) })
    : t('emp360.days.left', { days: row.daysLeft });
};

/**
 * 顶部「平均得分率」（M1-09，口径已确认）：
 * 已发布成绩中最近 5 条的 score / maxScore 均值，百分比一位小数。
 * 用得分率而非原始分，不同满分的试卷才可比；无已发布成绩时显示 —。
 */
const examAvgRate = computed(() => {
  const section = view.value?.exams;
  if (!section || section.status !== 'READY') return '—';
  const rates = section.items
    .filter(
      (item): item is EmployeeExamItem & { score: number; maxScore: number } =>
        typeof item.score === 'number' && typeof item.maxScore === 'number' && item.maxScore > 0,
    )
    .map((item) => item.score / item.maxScore);
  if (rates.length === 0) return '—';
  return `${((rates.reduce((sum, rate) => sum + rate, 0) / rates.length) * 100).toFixed(1)}%`;
});

/** 谈话类型标签：按当前语言取，缺英/越文时回落中文，再回落编码 */
function talkTypeLabel(row: EmployeeTalkItem): string {
  return pickName(row.typeLabelZh, row.typeLabelVi, row.typeLabelEn) || row.type || '—';
}

/** 保密级别标签色：机密红、内部橙、普通灰 */
function secrecyTagType(secrecy?: string | null): 'danger' | 'warning' | 'info' {
  if (secrecy === 'CONFIDENTIAL') return 'danger';
  if (secrecy === 'INTERNAL') return 'warning';
  return 'info';
}

/** 考试任务名：三语回落，再回落任务编号 */
function examTaskLabel(row: EmployeeExamItem): string {
  return pickName(row.taskTitleZh, row.taskTitleVi, row.taskTitleEn) || row.taskCode || '—';
}

/** 试卷名：三语回落，再回落兼容字段 paperName */
function paperLabel(row: EmployeeExamItem): string {
  return pickName(row.paperNameZh, row.paperNameVi, row.paperNameEn) || row.paperName || '—';
}

/** 关键指标：技能 / 证书取真实统计，考试取平均得分率（M1-09） */
const stats = computed(() => {
  const v = view.value;
  if (!v) return [];
  const skills = v.skills;
  const certs = v.certificates;
  const skillsReady = skills.status === 'READY';
  const certsReady = certs.status === 'READY';
  return [
    { key: 'skillTotal', label: t('emp360.stat.skillTotal'), value: skillsReady ? String(skills.total) : '—', tone: '' },
    {
      key: 'gap',
      label: t('emp360.stat.gap'),
      value: skillsReady ? String(skills.gapCount) : '—',
      tone: skillsReady && skills.gapCount > 0 ? 'warn' : '',
    },
    { key: 'certTotal', label: t('emp360.stat.certTotal'), value: certsReady ? String(certs.total) : '—', tone: '' },
    {
      key: 'expiring',
      label: t('emp360.stat.expiring'),
      value: certsReady ? String(certs.summary.within30) : '—',
      tone: certsReady && certs.summary.within30 > 0 ? 'warn' : '',
    },
    {
      key: 'expired',
      label: t('emp360.stat.expired'),
      value: certsReady ? String(certs.summary.expired) : '—',
      tone: certsReady && certs.summary.expired > 0 ? 'danger' : '',
    },
    { key: 'examAvg', label: t('emp360.stat.examAvg'), value: examAvgRate.value, tone: '' },
  ];
});

/** 考核块：等级与模板名按当前语言取，缺英/越文时回落中文 */
function gradeLabel(item: { grade?: string | null; gradeNameZh?: string | null; gradeNameVi?: string | null; gradeNameEn?: string | null }): string {
  return pickName(item.gradeNameZh, item.gradeNameVi, item.gradeNameEn) || item.grade || '—';
}

function templateLabel(item: { templateNameZh?: string | null; templateNameVi?: string | null; templateNameEn?: string | null }): string {
  return pickName(item.templateNameZh, item.templateNameVi, item.templateNameEn) || '—';
}

/** 复核时间只展示到日（rule.md §8） */
function dateLabel(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : iso.slice(0, 10);
}

const generatedAtLabel = computed(() => {
  const iso = view.value?.generatedAt;
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
});

async function load(): Promise<void> {
  if (!props.employee) return;
  loading.value = true;
  try {
    view.value = await employee360Api.overview(props.employee.id);
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.modelValue, props.employee?.id] as const,
  ([open]) => {
    if (!open) return;
    view.value = null;
    void load();
  },
  { immediate: true },
);
</script>

<template>
  <el-drawer v-model="visible" size="86%" destroy-on-close>
    <template #header>
      <div class="emp360-header">
        <span class="emp360-title">{{ t('emp360.title') }}</span>
        <span v-if="employeeTitle" class="emp360-subtitle">{{ employeeTitle }}</span>
        <span v-if="generatedAtLabel" class="emp360-meta">
          {{ t('emp360.generatedAt') }}：{{ generatedAtLabel }}
        </span>
        <el-button class="emp360-refresh" link type="primary" :loading="loading" @click="load">
          {{ t('emp360.refresh') }}
        </el-button>
      </div>
    </template>

    <div v-loading="loading" class="emp360">
      <template v-if="view">
        <el-card shadow="never" class="block">
          <template #header>
            <span class="block-title">{{ t('emp360.section.profile') }}</span>
          </template>
          <el-descriptions :column="3" border size="small">
            <el-descriptions-item :label="t('emp360.profile.dept')">
              {{ deptLabel }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.position')">
              {{ view.profile.positionName || '—' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.employeeType')">
              {{ t(`employee.type.${view.profile.employeeType}`) }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.status')">
              <el-tag size="small" :type="view.profile.employmentStatus === 'ACTIVE' ? 'success' : 'info'">
                {{ t(`employee.status.${view.profile.employmentStatus}`) }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.hireDate')">
              {{ view.profile.hireDate || '—' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.mobile')">
              <span :class="{ 'masked-text': isMasked('mobile') }">{{ view.profile.mobile || '—' }}</span>
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.phone')">
              <span :class="{ 'masked-text': isMasked('phone') }">{{ view.profile.phone || '—' }}</span>
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.email')">
              <span :class="{ 'masked-text': isMasked('email') }">{{ view.profile.email || '—' }}</span>
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.currentTask')">
              {{ view.profile.currentTask || '—' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.currentStation')">
              {{ view.profile.currentStation || '—' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('emp360.profile.currentShift')">
              {{ shiftLabel(view.profile.currentShift) || '—' }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>

        <el-row :gutter="12" class="stats">
          <el-col v-for="item in stats" :key="item.key" :span="4">
            <el-card shadow="never" class="stat-card">
              <div class="stat-label">{{ item.label }}</div>
              <div class="stat-value" :class="item.tone">{{ item.value }}</div>
            </el-card>
          </el-col>
        </el-row>

        <el-row :gutter="12">
          <el-col :span="14">
            <el-card shadow="never" class="block">
              <template #header>
                <span class="block-title">{{ t('emp360.section.skills') }}</span>
                <el-tag v-if="view.skills.status === 'READY' && view.skills.gapCount > 0" size="small" type="danger">
                  {{ t('emp360.stat.gap') }} {{ view.skills.gapCount }}
                </el-tag>
              </template>
              <el-empty
                v-if="view.skills.status === 'FORBIDDEN'"
                :description="t('emp360.forbidden')"
                :image-size="60"
              />
              <el-empty
                v-else-if="view.skills.items.length === 0"
                :description="t('emp360.empty.skills')"
                :image-size="60"
              />
              <el-table v-else :data="view.skills.items" size="small" border max-height="320">
                <el-table-column prop="skillCode" :label="t('emp360.column.code')" width="90" />
                <el-table-column :label="t('emp360.column.name')" min-width="120">
                  <template #default="{ row }">{{ pickName(row.skillNameZh, row.skillNameVi) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.column.level')" width="70" align="center">
                  <template #default="{ row }">L{{ row.level }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.column.required')" width="90" align="center">
                  <template #default="{ row }">
                    {{ row.requiredLevel === null || row.requiredLevel === undefined ? '—' : `L${row.requiredLevel}` }}
                  </template>
                </el-table-column>
                <el-table-column width="80" align="center">
                  <template #default="{ row }">
                    <el-tag v-if="row.gap" type="danger" size="small">{{ t('emp360.gap') }}</el-tag>
                    <span v-else>—</span>
                  </template>
                </el-table-column>
              </el-table>
            </el-card>
          </el-col>

          <el-col :span="10">
            <el-card shadow="never" class="block">
              <template #header>
                <span class="block-title">{{ t('emp360.section.certificates') }}</span>
                <el-tag
                  v-if="view.certificates.status === 'READY' && view.certificates.summary.expired > 0"
                  size="small"
                  type="danger"
                >
                  {{ t('emp360.stat.expired') }} {{ view.certificates.summary.expired }}
                </el-tag>
              </template>
              <el-empty
                v-if="view.certificates.status === 'FORBIDDEN'"
                :description="t('emp360.forbidden')"
                :image-size="60"
              />
              <el-empty
                v-else-if="view.certificates.items.length === 0"
                :description="t('emp360.empty.certificates')"
                :image-size="60"
              />
              <el-table v-else :data="view.certificates.items" size="small" border max-height="320">
                <el-table-column :label="t('emp360.column.certName')" min-width="120">
                  <template #default="{ row }">{{ row.certName }}</template>
                </el-table-column>
                <el-table-column prop="certNo" :label="t('emp360.column.certNo')" width="120" />
                <el-table-column :label="t('emp360.column.expireDate')" width="105">
                  <template #default="{ row }">{{ row.expireDate || '—' }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.column.daysLeft')" width="120">
                  <template #default="{ row }">{{ daysLeftLabel(row) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.column.status')" width="95" align="center">
                  <template #default="{ row }">
                    <el-tag :type="statusTagType(row.status)" size="small">
                      {{ t(`emp360.certStatus.${row.status}`) }}
                    </el-tag>
                  </template>
                </el-table-column>
              </el-table>
            </el-card>
          </el-col>
        </el-row>

        <el-row :gutter="12">
          <el-col :span="24">
            <el-card shadow="never" class="block">
              <template #header>
                <span class="block-title">{{ t('emp360.section.appraisals') }}</span>
                <el-tag v-if="view.appraisals.status === 'READY'" size="small" type="info">
                  {{ t('emp360.appraisal.total', { total: view.appraisals.total }) }}
                </el-tag>
              </template>
              <el-empty
                v-if="view.appraisals.status === 'FORBIDDEN'"
                :description="t('emp360.forbidden')"
                :image-size="56"
              />
              <el-empty
                v-else-if="view.appraisals.items.length === 0"
                :description="t('emp360.empty.appraisals')"
                :image-size="56"
              />
              <el-table v-else :data="view.appraisals.items" size="small" border max-height="300">
                <el-table-column :label="t('emp360.appraisal.period')" width="130">
                  <template #default="{ row }">{{ row.period }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.appraisal.template')" min-width="180">
                  <template #default="{ row }">{{ templateLabel(row) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.appraisal.score')" width="110" align="center">
                  <template #default="{ row }">{{ row.score }} / {{ row.maxScore ?? '—' }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.appraisal.grade')" width="100" align="center">
                  <template #default="{ row }">{{ gradeLabel(row) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.appraisal.resultStatus')" width="110" align="center">
                  <template #default="{ row }">
                    <el-tag :type="row.status === 'APPEALING' ? 'warning' : 'success'" size="small">
                      {{ t(`emp360.appraisal.result.${row.status}`) }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column :label="t('emp360.appraisal.reviewer')" width="120">
                  <template #default="{ row }">{{ row.reviewerName || row.assessorName || '—' }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.appraisal.reviewedAt')" width="120">
                  <template #default="{ row }">{{ dateLabel(row.assessedAt) }}</template>
                </el-table-column>
              </el-table>
            </el-card>
          </el-col>
        </el-row>

        <el-row :gutter="12">
          <el-col :span="24">
            <el-card shadow="never" class="block">
              <template #header>
                <span class="block-title">{{ t('emp360.section.talks') }}</span>
                <el-tag v-if="view.talks.status === 'READY'" size="small" type="info">
                  {{ t('emp360.total', { total: view.talks.total }) }}
                </el-tag>
              </template>
              <el-empty
                v-if="view.talks.status === 'FORBIDDEN'"
                :description="t('emp360.forbidden')"
                :image-size="56"
              />
              <el-empty
                v-else-if="view.talks.items.length === 0"
                :description="t('emp360.empty.talks')"
                :image-size="56"
              />
              <el-table v-else :data="view.talks.items" size="small" border max-height="300">
                <el-table-column :label="t('emp360.talk.talkAt')" width="120">
                  <template #default="{ row }">{{ dateLabel(row.talkAt) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.talk.type')" width="130">
                  <template #default="{ row }">{{ talkTypeLabel(row) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.talk.topic')" min-width="220" show-overflow-tooltip>
                  <template #default="{ row }">
                    <span>{{ row.topic }}</span>
                    <el-tag v-if="row.contentRestricted" size="small" type="warning" class="inline-tag">
                      {{ t('emp360.talk.restricted') }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column :label="t('emp360.talk.talker')" width="120">
                  <template #default="{ row }">{{ row.talkerName || '—' }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.talk.secrecy')" width="110" align="center">
                  <template #default="{ row }">
                    <el-tag size="small" :type="secrecyTagType(row.secrecy)">
                      {{ t(`emp360.secrecy.${row.secrecy}`) }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column :label="t('emp360.talk.participants')" width="110" align="center">
                  <template #default="{ row }">{{ row.participantCount ?? 0 }}</template>
                </el-table-column>
              </el-table>
            </el-card>
          </el-col>
        </el-row>

        <el-row :gutter="12">
          <el-col :span="24">
            <el-card shadow="never" class="block">
              <template #header>
                <span class="block-title">{{ t('emp360.section.exams') }}</span>
                <el-tag v-if="view.exams.status === 'READY'" size="small" type="info">
                  {{ t('emp360.total', { total: view.exams.total }) }}
                </el-tag>
                <el-tag
                  v-if="view.exams.status === 'READY' && (view.exams.pendingCount ?? 0) > 0"
                  size="small"
                  type="warning"
                >
                  {{ t('emp360.exam.pending', { count: view.exams.pendingCount }) }}
                </el-tag>
              </template>
              <el-empty
                v-if="view.exams.status === 'FORBIDDEN'"
                :description="t('emp360.forbidden')"
                :image-size="56"
              />
              <el-empty
                v-else-if="view.exams.items.length === 0"
                :description="t('emp360.empty.exams')"
                :image-size="56"
              />
              <el-table v-else :data="view.exams.items" size="small" border max-height="300">
                <el-table-column :label="t('emp360.exam.task')" min-width="200" show-overflow-tooltip>
                  <template #default="{ row }">{{ examTaskLabel(row) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.exam.paper')" min-width="170" show-overflow-tooltip>
                  <template #default="{ row }">{{ paperLabel(row) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.exam.attemptNo')" width="100" align="center">
                  <template #default="{ row }">
                    {{ t('emp360.exam.attemptTimes', { no: row.attemptNo ?? 1 }) }}
                  </template>
                </el-table-column>
                <el-table-column :label="t('emp360.exam.examAt')" width="120">
                  <template #default="{ row }">{{ dateLabel(row.examAt) }}</template>
                </el-table-column>
                <el-table-column :label="t('emp360.score')" width="140" align="center">
                  <template #default="{ row }">
                    <el-tooltip
                      :disabled="row.passScore === null || row.passScore === undefined"
                      :content="t('emp360.exam.passLine', { score: row.passScore })"
                      placement="top"
                    >
                      <span>{{ row.score ?? '—' }} / {{ row.maxScore ?? '—' }}</span>
                    </el-tooltip>
                  </template>
                </el-table-column>
                <el-table-column :label="t('emp360.exam.result')" width="100" align="center">
                  <template #default="{ row }">
                    <el-tag v-if="row.passed === true" size="small" type="success">
                      {{ t('emp360.passed') }}
                    </el-tag>
                    <el-tag v-else-if="row.passed === false" size="small" type="danger">
                      {{ t('emp360.failed') }}
                    </el-tag>
                    <span v-else>—</span>
                  </template>
                </el-table-column>
              </el-table>
            </el-card>
          </el-col>
        </el-row>
      </template>
    </div>
  </el-drawer>
</template>

<style scoped>
.emp360-header {
  display: flex;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
}

.emp360-title {
  font-size: 16px;
  font-weight: 600;
}

.emp360-subtitle {
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.emp360-meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.emp360-refresh {
  margin-left: auto;
}

.emp360 {
  min-height: 200px;
}

.block {
  margin-bottom: 12px;
}

.block-title {
  font-weight: 600;
  margin-right: 8px;
}

.stats {
  margin-bottom: 12px;
}

.stat-card {
  text-align: center;
}

.stat-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-bottom: 4px;
}

.stat-value {
  font-size: 22px;
  font-weight: 600;
  color: var(--el-color-primary);
}

.stat-value.warn {
  color: var(--el-color-warning);
}

.stat-value.danger {
  color: var(--el-color-danger);
}

.inline-tag {
  margin-left: 6px;
}

.masked-text {
  color: var(--el-text-color-placeholder);
  letter-spacing: 1px;
}
</style>