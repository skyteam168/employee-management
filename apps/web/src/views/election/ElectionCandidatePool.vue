<!--
  班组长评选 · 资格门槛（M4-04）
  - 口径：四类门槛（工龄 / 考核等级 / 考试成绩 / 技能等级）统一以批次「资格基准日」为截止；
    筛查结果整体落库为快照（`sel_election_candidate`），M4-05 多维加权评分直接复用；
  - 数据范围：候选人按 `DataScopeService` 三层裁剪（班组长只看本班组），越权一律「查不到」不报 403；
  - 权限：500 查看 / 501 维护规则 / 502 执行筛查 / 505 导出，按钮按权限显隐。
-->
<template>
  <div class="election-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('elections.page.title') }}</h2>
        <p class="page-head__desc">{{ t('elections.page.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button v-if="canManage" :icon="Plus" @click="openCreate">
          {{ t('elections.page.newBatch') }}
        </el-button>
        <el-button
          v-if="canManage && detail"
          :icon="Edit"
          :disabled="!mutableCurrent"
          @click="openEdit"
        >
          {{ t('elections.page.editBatch') }}
        </el-button>
        <el-tooltip
          v-if="canManage && detail"
          :disabled="openVotingReady"
          :content="t('elections.page.openVotingLocked')"
          placement="bottom"
        >
          <span>
            <el-button
              type="warning"
              :icon="Finished"
              :loading="openingVoting"
              :disabled="!openVotingReady"
              @click="handleOpenVoting"
            >
              {{ t('elections.page.openVoting') }}
            </el-button>
          </span>
        </el-tooltip>
        <el-tooltip
          v-if="canManage && detail"
          :disabled="detail.status === 'OPEN'"
          :content="t('elections.page.closeVotingLocked')"
          placement="bottom"
        >
          <span>
            <el-button
              type="danger"
              plain
              :loading="closingVoting"
              :disabled="detail.status !== 'OPEN'"
              @click="handleCloseVoting"
            >
              {{ t('elections.page.closeVoting') }}
            </el-button>
          </span>
        </el-tooltip>
        <el-button
          v-if="canExport"
          type="primary"
          :icon="Download"
          :loading="exporting"
          :disabled="!batchId || !screened"
          @click="handleExport"
        >
          {{ exporting ? t('elections.page.exporting') : t('elections.page.export') }}
        </el-button>
        <el-tooltip
          v-if="canScreen"
          :disabled="!batchId || screenable"
          :content="t('elections.page.screenDisabledTip')"
          placement="bottom"
        >
          <span class="screen-btn">
            <el-button
              type="success"
              :icon="Finished"
              :loading="screening"
              :disabled="!batchId || !screenable"
              @click="handleScreen"
            >
              {{ screening ? t('elections.page.screening') : t('elections.page.screen') }}
            </el-button>
          </span>
        </el-tooltip>
        <el-button :icon="Refresh" :loading="loading" @click="reloadAll">
          {{ t('elections.page.refresh') }}
        </el-button>
      </div>
    </div>

    <el-card shadow="never" class="filter-card">
      <el-form :inline="true" @submit.prevent>
        <el-form-item :label="t('elections.page.batch')">
          <el-select
            v-model="batchId"
            :placeholder="t('elections.page.batch')"
            style="width: 260px"
            @change="handleBatchChange"
          >
            <el-option v-for="item in batches" :key="item.id" :label="batchLabel(item)" :value="item.id">
              <span>{{ batchLabel(item) }}</span>
              <span class="batch-option__status">{{ t(`elections.status.${item.status}`) }}</span>
            </el-option>
          </el-select>
        </el-form-item>
        <template v-if="detail">
          <el-form-item :label="t('elections.page.baseDate')">
            <span class="meta-text">{{ detail.baseDate }}</span>
          </el-form-item>
          <el-form-item :label="t('elections.page.scope')">
            <span class="meta-text">{{ detail.scopeDeptNameZh || t('elections.page.scopeAll') }}</span>
          </el-form-item>
          <el-form-item :label="t('elections.page.positions')">
            <span class="meta-text">
              {{ detail.positionNamesZh.length ? detail.positionNamesZh.join('、') : t('elections.page.positionsAll') }}
            </span>
          </el-form-item>
          <el-form-item :label="t('elections.page.screenedAt')">
            <span class="meta-text">{{ detail.screenedAt ? detail.screenedAt.slice(0, 16).replace('T', ' ') : '—' }}</span>
          </el-form-item>
        </template>
      </el-form>
    </el-card>

    <el-empty v-if="!loading && !batches.length" :description="t('elections.page.empty')" />

    <template v-else>
      <el-row :gutter="12" class="stat-row">
        <el-col :xs="12" :sm="6">
          <el-card shadow="never" class="stat-card">
            <div class="stat-card__label">{{ t('elections.summary.count') }}</div>
            <div class="stat-card__value">{{ summary?.count ?? 0 }}</div>
          </el-card>
        </el-col>
        <el-col :xs="12" :sm="6">
          <el-card shadow="never" class="stat-card stat-card--ok">
            <div class="stat-card__label">{{ t('elections.summary.eligible') }}</div>
            <div class="stat-card__value">{{ summary?.eligibleCount ?? 0 }}</div>
          </el-card>
        </el-col>
        <el-col :xs="12" :sm="6">
          <el-card shadow="never" class="stat-card stat-card--fail">
            <div class="stat-card__label">{{ t('elections.summary.ineligible') }}</div>
            <div class="stat-card__value">{{ summary?.ineligibleCount ?? 0 }}</div>
          </el-card>
        </el-col>
        <el-col :xs="12" :sm="6">
          <el-card shadow="never" class="stat-card">
            <div class="stat-card__label">{{ t('elections.summary.rate') }}</div>
            <div class="stat-card__value">{{ (summary?.eligibleRate ?? 0).toFixed(2) }}%</div>
          </el-card>
        </el-col>
      </el-row>

      <el-alert
        v-if="!screened && batchId"
        class="not-screened"
        type="warning"
        :closable="false"
        show-icon
        :title="t('elections.page.notScreened')"
      />

      <el-row :gutter="12">
        <el-col :xs="24" :lg="9">
          <el-card shadow="never" class="rules-card">
            <template #header>
              <div class="card-head">
                <span>{{ t('elections.rules.title') }}</span>
                <div v-if="canManage" class="card-head__actions">
                  <el-button size="small" :loading="savingRules" :disabled="!rulesDirty || !rulesEditable" type="primary" @click="handleSaveRules">
                    {{ savingRules ? t('elections.page.saving') : t('elections.page.saveRules') }}
                  </el-button>
                </div>
              </div>
            </template>
            <div v-for="rule in rulesDraft" :key="rule.type" class="rule-block">
              <div class="rule-block__head">
                <span class="rule-block__name">{{ t(`elections.rules.${rule.type}`) }}</span>
                <el-switch v-model="rule.enabled" :disabled="!rulesEditable" size="small" />
              </div>

              <div v-if="rule.type === 'SENIORITY'" class="rule-block__body">
                <span class="field-label">{{ t('elections.rules.seniority.minMonths') }}</span>
                <el-input-number
                  v-model="rule.params.minMonths"
                  :min="0"
                  :max="600"
                  :disabled="!rulesEditable"
                  size="small"
                  controls-position="right"
                 
                />
                <p class="rule-block__hint">{{ t('elections.rules.seniority.hint') }}</p>
              </div>

              <div v-else-if="rule.type === 'APPRAISAL'" class="rule-block__body">
                <span class="field-label">{{ t('elections.rules.appraisal.periodCount') }}</span>
                <el-input-number
                  v-model="rule.params.periodCount"
                  :min="1"
                  :max="6"
                  :disabled="!rulesEditable"
                  size="small"
                  controls-position="right"
                 
                />
                <span class="field-label">{{ t('elections.rules.appraisal.acceptedGrades') }}</span>
                <el-select
                  v-model="rule.params.acceptedGrades"
                  multiple
                  allow-create
                  filterable
                  default-first-option
                  :disabled="!rulesEditable"
                  size="small"
                  style="width: 150px"
                 
                >
                  <el-option v-for="grade in gradeOptions" :key="grade" :label="grade" :value="grade" />
                </el-select>
                <p class="rule-block__hint">{{ t('elections.rules.appraisal.hint') }}</p>
              </div>

              <div v-else-if="rule.type === 'EXAM'" class="rule-block__body">
                <span class="field-label">{{ t('elections.rules.exam.windowDays') }}</span>
                <el-input-number
                  v-model="rule.params.windowDays"
                  :min="1"
                  :max="3660"
                  :disabled="!rulesEditable"
                  size="small"
                  controls-position="right"
                 
                />
                <span class="field-label">{{ t('elections.rules.exam.minSample') }}</span>
                <el-input-number
                  v-model="rule.params.minSample"
                  :min="1"
                  :max="100"
                  :disabled="!rulesEditable"
                  size="small"
                  controls-position="right"
                 
                />
                <span class="field-label">{{ t('elections.rules.exam.minScoreRate') }}</span>
                <el-input-number
                  v-model="rule.params.minScoreRate"
                  :min="0"
                  :max="100"
                  :disabled="!rulesEditable"
                  size="small"
                  controls-position="right"
                 
                />
                <span class="field-label">{{ t('elections.rules.exam.minPassRate') }}</span>
                <el-input-number
                  v-model="rule.params.minPassRate"
                  :min="0"
                  :max="100"
                  :disabled="!rulesEditable"
                  size="small"
                  controls-position="right"
                 
                />
                <p class="rule-block__hint">{{ t('elections.rules.exam.hint') }}</p>
              </div>

              <div v-else class="rule-block__body">
                <span class="field-label">{{ t('elections.rules.skill.mode') }}</span>
                <el-select
                  v-model="rule.params.mode"
                  :disabled="!rulesEditable"
                  size="small"
                  style="width: 170px"
                 
                >
                  <el-option :label="t('elections.rules.skill.modePosition')" value="POSITION" />
                  <el-option :label="t('elections.rules.skill.modeSkill')" value="SKILL" />
                </el-select>
                <template v-if="rule.params.mode === 'SKILL'">
                  <span class="field-label">{{ t('elections.rules.skill.minLevel') }}</span>
                  <el-input-number
                    v-model="rule.params.minLevel"
                    :min="1"
                    :max="10"
                    :disabled="!rulesEditable"
                    size="small"
                    controls-position="right"
                   
                  />
                </template>
                <p class="rule-block__hint">{{ t('elections.rules.skill.hint') }}</p>
              </div>
            </div>
            <p v-if="!rulesEditable" class="rules-locked">
              {{ t('elections.page.rulesLocked') }}
            </p>
            <p v-if="rulesDirty" class="rules-dirty">{{ t('elections.page.unsavedRules') }}</p>
          </el-card>
        </el-col>

        <el-col :xs="24" :lg="15">
          <el-card shadow="never" class="candidate-card">
            <template #header>
              <div class="card-head">
                <span>{{ t('elections.candidate.title') }}</span>
                <div class="card-head__actions">
                  <el-radio-group v-model="candidateFilter" size="small" @change="handleFilterChange">
                    <el-radio-button value="all">{{ t('elections.candidate.tabAll') }}</el-radio-button>
                    <el-radio-button value="true">{{ t('elections.candidate.tabEligible') }}</el-radio-button>
                    <el-radio-button value="false">{{ t('elections.candidate.tabIneligible') }}</el-radio-button>
                  </el-radio-group>
                  <el-input
                    v-model="candidateKeyword"
                    :placeholder="t('elections.candidate.keyword')"
                    :prefix-icon="Search"
                    clearable
                    size="small"
                    style="width: 180px"
                    @change="handleFilterChange"
                  />
                </div>
              </div>
            </template>

            <div v-if="reasons.length" class="reason-bar">
              <span class="reason-bar__label">{{ t('elections.candidate.failReasons') }}</span>
              <el-tag v-for="item in reasons" :key="item.reason" type="danger" effect="plain" size="small">
                {{ t(`elections.failReason.${item.reason}`) }} · {{ item.count }}
              </el-tag>
            </div>

            <el-table v-loading="candidateLoading" :data="candidates" size="small" border :empty-text="t('elections.candidate.empty')">
              <el-table-column :label="t('elections.candidate.employeeNo')" prop="employeeNo" width="92" />
              <el-table-column :label="t('elections.candidate.name')" min-width="110">
                <template #default="{ row }">{{ displayName(row) }}</template>
              </el-table-column>
              <el-table-column :label="t('elections.candidate.dept')" min-width="130">
                <template #default="{ row }">{{ deptLabel(row) }}</template>
              </el-table-column>
              <el-table-column :label="t('elections.candidate.position')" min-width="90">
                <template #default="{ row }">{{ orgName(row.positionNameZh, row.positionNameVi, row.positionNameEn) }}</template>
              </el-table-column>
              <el-table-column :label="t('elections.candidate.result')" width="86">
                <template #default="{ row }">
                  <el-tag :type="row.eligible ? 'success' : 'danger'" size="small">
                    {{ row.eligible ? t('elections.candidate.pass') : t('elections.candidate.fail') }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column :label="t('elections.candidate.seniority')" width="96" align="right">
                <template #default="{ row }">{{ row.seniorityMonths ?? '—' }}</template>
              </el-table-column>
              <el-table-column :label="t('elections.candidate.appraisal')" min-width="110">
                <template #default="{ row }">{{ row.appraisalGrades.length ? row.appraisalGrades.join('/') : '—' }}</template>
              </el-table-column>
              <el-table-column :label="t('elections.candidate.exam')" min-width="150">
                <template #default="{ row }">
                  {{
                    row.examSampleCount
                      ? t('elections.candidate.examValue', {
                          score: (row.examScoreRate ?? 0).toFixed(2),
                          pass: (row.examPassRate ?? 0).toFixed(2),
                          count: row.examSampleCount,
                        })
                      : '—'
                  }}
                </template>
              </el-table-column>
              <el-table-column :label="t('elections.candidate.skill')" width="86" align="center">
                <template #default="{ row }">
                  {{ row.skillLevel === null ? '—' : `${row.skillLevel}/${row.requiredSkillLevel ?? '—'}` }}
                </template>
              </el-table-column>
              <el-table-column :label="t('elections.candidate.failReasons')" min-width="190">
                <template #default="{ row }">
                  <template v-if="row.failReasons.length">
                    <el-tag v-for="reason in row.failReasons" :key="reason" type="danger" effect="plain" size="small" class="reason-tag">
                      {{ t(`elections.failReason.${reason}`) }}
                    </el-tag>
                  </template>
                  <span v-else>—</span>
                </template>
              </el-table-column>
            </el-table>

            <el-pagination
              class="pager"
              :current-page="query.page"
              :page-size="query.pageSize"
              :total="candidateTotal"
              :page-sizes="[10, 20, 50, 100]"
              layout="total, sizes, prev, pager, next"
              @current-change="handlePageChange"
              @size-change="handleSizeChange"
            />
          </el-card>
        </el-col>
      </el-row>
    </template>

    <el-dialog v-model="dialogVisible" :title="dialogTitle" width="560px" destroy-on-close>
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="140px">
        <el-form-item :label="t('elections.dialog.nameZh')" prop="nameZh">
          <el-input v-model="form.nameZh" maxlength="120" />
        </el-form-item>
        <el-form-item :label="t('elections.dialog.nameVi')" prop="nameVi">
          <el-input v-model="form.nameVi" maxlength="120" />
        </el-form-item>
        <el-form-item :label="t('elections.dialog.nameEn')">
          <el-input v-model="form.nameEn" maxlength="120" />
        </el-form-item>
        <el-form-item :label="t('elections.dialog.year')" prop="year">
          <el-input-number v-model="form.year" :min="2000" :max="2100" controls-position="right" />
        </el-form-item>
        <el-form-item :label="t('elections.dialog.baseDate')" prop="baseDate">
          <el-date-picker v-model="form.baseDate" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
        <el-form-item :label="t('elections.dialog.scopeDept')">
          <el-tree-select
            v-model="form.scopeDeptId"
            :data="deptTree"
            :props="treeProps"
            node-key="id"
            check-strictly
            clearable
            filterable
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item :label="t('elections.dialog.positionIds')">
          <el-select v-model="form.positionIds" multiple clearable filterable style="width: 100%">
            <el-option v-for="item in positionOptions" :key="item.id" :label="item.nameZh" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('elections.dialog.remark')">
          <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="500" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">{{ t('elections.dialog.cancel') }}</el-button>
        <el-button type="primary" :loading="submitting" @click="submitDialog">{{ t('elections.dialog.submit') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Download, Edit, Finished, Plus, Refresh, Search } from '@element-plus/icons-vue';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus';
import {
  ELECTION_APPRAISAL_DEFAULT_COUNT,
  ELECTION_APPRAISAL_DEFAULT_GRADES,
  ELECTION_EXAM_DEFAULT_PASS_RATE,
  ELECTION_EXAM_DEFAULT_MIN_SAMPLE,
  ELECTION_EXAM_DEFAULT_SCORE_RATE,
  ELECTION_EXAM_DEFAULT_WINDOW_DAYS,
  ELECTION_SENIORITY_DEFAULT_MONTHS,
  type DeptNode,
  type ElectionCandidateRow,
  type ElectionDetail,
  type ElectionFailReason,
  type ElectionListItem,
  type ElectionRule,
  type ElectionStatus,
  type PositionOption,
} from '@em/shared';
import { deptApi } from '@/api/dept';
import { electionApi, type ElectionCreateBody } from '@/api/election';
import { skillApi } from '@/api/skill';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { readBlobError, saveBlob } from '@/utils/download';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const canManage = computed(() => authStore.hasPermission('election:plan:manage'));
const canScreen = computed(() => authStore.hasPermission('election:candidate:manage'));
const canExport = computed(() => authStore.hasPermission('election:candidate:export'));

/** 可修改批次（基本信息 / 门槛规则 / 筛查）的状态，与后端 election.service.ts 的 requireMutable() 保持一致。 */
const MUTABLE_STATUSES: ElectionStatus[] = ['DRAFT', 'SCREENING', 'OPEN'];

/**
 * 筛查只在「草稿 / 筛查中 / 投票中」批次可执行：其余状态（已结束、已公示）直接禁用按钮，
 * 并用 tooltip 说明原因，避免用户点了才收到后端 400（ELECT_STATUS_INVALID）。
 */
const screenable = computed(() => {
  const status = detail.value?.status;
  return Boolean(status && MUTABLE_STATUSES.includes(status));
});

const batches = ref<ElectionListItem[]>([]);
const batchId = ref('');
const detail = ref<ElectionDetail | null>(null);
const summary = ref<{ count: number; eligibleCount: number; ineligibleCount: number; eligibleRate: number } | null>(null);
const reasons = ref<Array<{ reason: ElectionFailReason; count: number }>>([]);
const candidates = ref<ElectionCandidateRow[]>([]);
const candidateTotal = ref(0);
const candidateLoading = ref(false);
const loading = ref(false);
const screening = ref(false);
const exporting = ref(false);
const savingRules = ref(false);
const candidateFilter = ref<'all' | 'true' | 'false'>('all');
const candidateKeyword = ref('');
const gradeOptions = ref<string[]>(['A', 'B', 'C', 'D']);
const deptTree = ref<DeptNode[]>([]);
const positionOptions = ref<PositionOption[]>([]);

const query = reactive({ page: 1, pageSize: 20 });

const rulesDraft = ref<ElectionRule[]>([]);
const rulesSnapshot = ref('');
const rulesDirty = computed(() => JSON.stringify(rulesDraft.value) !== rulesSnapshot.value);
const screened = computed(() => Boolean(detail.value?.screenedAt));
/** 当前批次是否处于可修改状态（DRAFT / SCREENING / OPEN）；CLOSED / PUBLISHED 后端一律拒绝修改。 */
const mutableCurrent = computed(
  () => Boolean(detail.value?.status && MUTABLE_STATUSES.includes(detail.value.status)),
);
/** 开放投票可用 = 批次可修改 + 已筛查 + 有候选（与后端 election-vote.service.ts 的 open() 一致）。 */
const openVotingReady = computed(
  () =>
    canManage.value &&
    mutableCurrent.value &&
    Boolean(detail.value?.screenedAt) &&
    (summary.value?.eligibleCount ?? 0) > 0,
);
const openingVoting = ref(false);
const closingVoting = ref(false);
/** 门槛规则可编辑 = 有管理权限且批次可修改（后端 saveRules 走 requireMutable()）。 */
const rulesEditable = computed(() => canManage.value && mutableCurrent.value);

const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const dialogVisible = ref(false);
const submitting = ref(false);
const editingId = ref('');
const formRef = ref<FormInstance>();
const form = reactive<{
  nameZh: string;
  nameVi: string;
  nameEn: string;
  year: number;
  baseDate: string;
  scopeDeptId: string | null;
  positionIds: string[];
  remark: string;
}>({
  nameZh: '',
  nameVi: '',
  nameEn: '',
  year: new Date().getFullYear(),
  baseDate: '',
  scopeDeptId: null,
  positionIds: [],
  remark: '',
});

const dialogTitle = computed(() =>
  editingId.value ? t('elections.dialog.editTitle') : t('elections.dialog.createTitle'),
);

const formRules = computed<FormRules>(() => ({
  nameZh: [{ required: true, message: t('elections.dialog.required'), trigger: 'blur' }],
  nameVi: [{ required: true, message: t('elections.dialog.required'), trigger: 'blur' }],
  year: [{ required: true, message: t('elections.dialog.required'), trigger: 'change' }],
  baseDate: [{ required: true, message: t('elections.dialog.required'), trigger: 'change' }],
}));

function batchLabel(item: ElectionListItem): string {
  const locale = appStore.locale.toLowerCase();
  const name = locale.startsWith('vi') ? item.nameVi : locale.startsWith('en') ? item.nameEn || item.nameZh : item.nameZh;
  return `${item.code} · ${name}`;
}

function displayName(row: ElectionCandidateRow): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return row.nameVi || row.displayName;
  if (locale.startsWith('en')) return row.nameEn || row.nameZh || row.displayName;
  return row.nameZh || row.displayName;
}

/** 部门 / 班组 / 岗位按当前语言取，缺该语言时退回中文 */
function orgName(zh: string | null, vi: string | null, en: string | null): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return vi || zh || '—';
  if (locale.startsWith('en')) return en || zh || '—';
  return zh || '—';
}

function deptLabel(row: ElectionCandidateRow): string {
  return orgName(row.teamNameZh, row.teamNameVi, row.teamNameEn) !== '—'
    ? orgName(row.teamNameZh, row.teamNameVi, row.teamNameEn)
    : orgName(row.deptNameZh, row.deptNameVi, row.deptNameEn);
}

/** 默认规则：与后端 `defaultRules()` 同口径，仅用于新建前预览 */
function defaultRules(): ElectionRule[] {
  return [
    { type: 'SENIORITY', enabled: true, params: { minMonths: ELECTION_SENIORITY_DEFAULT_MONTHS } },
    {
      type: 'APPRAISAL',
      enabled: true,
      params: { periodCount: ELECTION_APPRAISAL_DEFAULT_COUNT, acceptedGrades: [...ELECTION_APPRAISAL_DEFAULT_GRADES] },
    },
    {
      type: 'EXAM',
      enabled: true,
      params: {
        windowDays: ELECTION_EXAM_DEFAULT_WINDOW_DAYS,
        minSample: ELECTION_EXAM_DEFAULT_MIN_SAMPLE,
        minScoreRate: ELECTION_EXAM_DEFAULT_SCORE_RATE,
        minPassRate: ELECTION_EXAM_DEFAULT_PASS_RATE,
      },
    },
    { type: 'SKILL', enabled: true, params: { mode: 'POSITION', skillId: null, minLevel: null } },
  ];
}

function syncRules(source: ElectionRule[]): void {
  rulesDraft.value = JSON.parse(JSON.stringify(source)) as ElectionRule[];
  rulesSnapshot.value = JSON.stringify(rulesDraft.value);
}

async function loadBatches(): Promise<void> {
  loading.value = true;
  try {
    const page = await electionApi.list({ page: 1, pageSize: 100 });
    batches.value = page.rows;
    if (!batchId.value && page.rows.length) {
      batchId.value = page.rows[0].id;
    }
  } catch (error) {
    ElMessage.error((error as Error).message || t('elections.page.loadFailed'));
  } finally {
    loading.value = false;
  }
}

async function loadDetail(): Promise<void> {
  if (!batchId.value) return;
  detail.value = await electionApi.detail(batchId.value);
  syncRules(detail.value.rules);
}

async function loadSummary(): Promise<void> {
  if (!batchId.value) {
    summary.value = null;
    reasons.value = [];
    return;
  }
  const data = await electionApi.summary(batchId.value);
  summary.value = data;
  reasons.value = data.reasons;
}

async function loadCandidates(): Promise<void> {
  if (!batchId.value) {
    candidates.value = [];
    candidateTotal.value = 0;
    return;
  }
  candidateLoading.value = true;
  try {
    const page = await electionApi.candidates(batchId.value, {
      page: query.page,
      pageSize: query.pageSize,
      eligible: candidateFilter.value,
      keyword: candidateKeyword.value || undefined,
    });
    candidates.value = page.rows;
    candidateTotal.value = page.total;
  } catch (error) {
    ElMessage.error((error as Error).message);
  } finally {
    candidateLoading.value = false;
  }
}

async function reloadAll(): Promise<void> {
  try {
    await loadBatches();
    await loadDetail();
  } catch (error) {
    ElMessage.error((error as Error).message || t('elections.page.loadFailed'));
  }
  await Promise.all([loadSummary(), loadCandidates()]);
}

async function handleBatchChange(): Promise<void> {
  query.page = 1;
  candidateFilter.value = 'all';
  candidateKeyword.value = '';
  await reloadAll();
}

function handleFilterChange(): void {
  query.page = 1;
  void loadCandidates();
}

function handlePageChange(page: number): void {
  query.page = page;
  void loadCandidates();
}

function handleSizeChange(size: number): void {
  query.pageSize = size;
  query.page = 1;
  void loadCandidates();
}

async function handleOpenVoting(): Promise<void> {
  if (!batchId.value || !openVotingReady.value) return;
  try {
    await ElMessageBox.confirm(t('elections.page.openVotingConfirm'), t('elections.page.openVoting'), {
      type: 'warning',
      confirmButtonText: t('elections.page.openVoting'),
      cancelButtonText: t('elections.page.cancel'),
    });
  } catch {
    return;
  }
  openingVoting.value = true;
  try {
    await electionApi.openVoting(batchId.value);
    ElMessage.success(t('elections.page.openVotingDone'));
    await reloadAll();
  } catch (error) {
    ElMessage.error((error as Error).message || t('elections.page.openVotingFailed'));
  } finally {
    openingVoting.value = false;
  }
}

async function handleCloseVoting(): Promise<void> {
  if (!batchId.value || detail.value?.status !== 'OPEN') return;
  try {
    await ElMessageBox.confirm(t('elections.page.closeVotingConfirm'), t('elections.page.closeVoting'), {
      type: 'warning',
      confirmButtonText: t('elections.page.closeVoting'),
      cancelButtonText: t('elections.page.cancel'),
    });
  } catch {
    return;
  }
  closingVoting.value = true;
  try {
    await electionApi.closeVoting(batchId.value);
    ElMessage.success(t('elections.page.closeVotingDone'));
    await reloadAll();
  } catch (error) {
    ElMessage.error((error as Error).message || t('elections.page.closeVotingFailed'));
  } finally {
    closingVoting.value = false;
  }
}

async function handleScreen(): Promise<void> {
  if (!batchId.value || !screenable.value) return;
  screening.value = true;
  try {
    const result = await electionApi.screen(batchId.value);
    ElMessage.success(
      t('elections.page.screenDone', {
        count: result.count,
        eligible: result.eligibleCount,
        rate: result.eligibleRate.toFixed(2),
      }),
    );
    await loadDetail();
    await Promise.all([loadSummary(), loadCandidates()]);
  } catch (error) {
    ElMessage.error((error as Error).message);
  } finally {
    screening.value = false;
  }
}

async function handleSaveRules(): Promise<void> {
  if (!batchId.value) return;
  savingRules.value = true;
  try {
    const saved = await electionApi.saveRules(batchId.value, rulesDraft.value);
    detail.value = saved;
    syncRules(saved.rules);
    ElMessage.success(t('elections.page.rulesSaved'));
  } catch (error) {
    ElMessage.error((error as Error).message || t('elections.page.rulesFailed'));
  } finally {
    savingRules.value = false;
  }
}

async function handleExport(): Promise<void> {
  if (!batchId.value) return;
  exporting.value = true;
  try {
    const blob = await electionApi.exportCsv(batchId.value, {
      eligible: candidateFilter.value,
      keyword: candidateKeyword.value || undefined,
    });
    if (blob.type.includes('json')) {
      ElMessage.error((await readBlobError(blob)) || t('elections.page.exportFailed'));
      return;
    }
    saveBlob(blob, `election-candidates-${detail.value?.code ?? batchId.value}.csv`);
    ElMessage.success(t('elections.page.exportDone', { count: candidateTotal.value }));
  } catch (error) {
    ElMessage.error((error as Error).message || t('elections.page.exportFailed'));
  } finally {
    exporting.value = false;
  }
}

function openCreate(): void {
  editingId.value = '';
  form.nameZh = '';
  form.nameVi = '';
  form.nameEn = '';
  form.year = new Date().getFullYear();
  form.baseDate = '';
  form.scopeDeptId = null;
  form.positionIds = [];
  form.remark = '';
  dialogVisible.value = true;
}

function openEdit(): void {
  if (!detail.value) return;
  editingId.value = detail.value.id;
  form.nameZh = detail.value.nameZh;
  form.nameVi = detail.value.nameVi;
  form.nameEn = detail.value.nameEn ?? '';
  form.year = detail.value.year;
  form.baseDate = detail.value.baseDate;
  form.scopeDeptId = detail.value.scopeDeptId;
  form.positionIds = [...detail.value.positionIds];
  form.remark = detail.value.remark ?? '';
  dialogVisible.value = true;
}

async function submitDialog(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  submitting.value = true;
  const body: ElectionCreateBody = {
    nameZh: form.nameZh,
    nameVi: form.nameVi,
    nameEn: form.nameEn || null,
    year: form.year,
    baseDate: form.baseDate,
    scopeDeptId: form.scopeDeptId || null,
    positionIds: form.positionIds,
    remark: form.remark || null,
  };
  try {
    if (editingId.value) {
      const saved = await electionApi.update(editingId.value, body);
      batchId.value = saved.id;
    } else {
      const saved = await electionApi.create({ ...body, rules: defaultRules() });
      batchId.value = saved.id;
    }
    ElMessage.success(t('elections.dialog.saved'));
    dialogVisible.value = false;
    await reloadAll();
  } catch (error) {
    ElMessage.error((error as Error).message || t('elections.dialog.failed'));
  } finally {
    submitting.value = false;
  }
}

async function loadOptions(): Promise<void> {
  if (authStore.hasPermission('system:dept:read')) {
    try {
      deptTree.value = await deptApi.tree({ __silent: true });
    } catch {
      deptTree.value = [];
    }
  }
  try {
    positionOptions.value = await skillApi.positions();
  } catch {
    positionOptions.value = [];
  }
}

onMounted(async () => {
  await loadOptions();
  await reloadAll();
});
</script>

<style scoped>
.election-page {
  padding: 16px;
}
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}
.page-head__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.page-head__desc {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  max-width: 760px;
}
.page-head__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.screen-btn {
  display: inline-flex;
}
.screen-btn :deep(.el-button) {
  margin-left: 0;
}
.filter-card {
  margin-bottom: 12px;
}
.meta-text {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.batch-option__status {
  float: right;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.stat-row {
  margin-bottom: 12px;
}
.stat-card__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.stat-card__value {
  margin-top: 4px;
  font-size: 22px;
  font-weight: 600;
}
.stat-card--ok .stat-card__value {
  color: var(--el-color-success);
}
.stat-card--fail .stat-card__value {
  color: var(--el-color-danger);
}
.not-screened {
  margin-bottom: 12px;
}
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.card-head__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.rule-block {
  padding: 10px 0;
  border-bottom: 1px dashed var(--el-border-color-lighter);
}
.rule-block:last-child {
  border-bottom: none;
}
.rule-block__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.rule-block__name {
  font-weight: 600;
  font-size: 13px;
}
.rule-block__body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
}
.field-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.rule-block__hint {
  width: 100%;
  margin: 2px 0 0;
  font-size: 11px;
  color: var(--el-text-color-placeholder);
}
.rules-dirty {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--el-color-warning);
}
.rules-locked {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.reason-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}
.reason-bar__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.reason-tag {
  margin: 0 4px 2px 0;
}
.pager {
  margin-top: 10px;
  justify-content: flex-end;
}
</style>
