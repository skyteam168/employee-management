<!--
  班组长评选 · 结果与任期（M4-05）
  - 口径：五维加权后按班组各取第 1 名（名额模式可配），连任满 2 届者跳过；
    发布公示生成 12 个月任期，任期可提前终止，公示期内员工可提异议；
  - 数据范围：结果榜按 DataScopeService 裁剪，越权候选人直接不出现；
  - 权限：501 开放/结算/终止任期、507 查看结果、508 导出、509 处理异议。
-->
<template>
  <div class="election-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('elections.result.title') }}</h2>
        <p class="page-head__desc">{{ t('elections.result.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="reload">{{ t('elections.page.refresh') }}</el-button>
        <el-button v-if="canExport" :icon="Download" :disabled="!result?.rows.length" @click="handleExport">
          {{ t('elections.result.export') }}
        </el-button>
      </div>
    </div>

    <el-card shadow="never" class="filter-card">
      <el-form :inline="true" @submit.prevent>
        <el-form-item :label="t('elections.result.batch')">
          <el-select v-model="batchId" style="width: 320px" :placeholder="t('elections.result.batch')" @change="loadResult">
            <el-option v-for="item in batches" :key="item.id" :label="`${item.code} · ${item.nameZh}`" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="result" :label="t('elections.result.statusLabel')">
          <el-tag :type="statusTagType(result.status)" size="small">{{ t(`elections.status.${result.status}`) }}</el-tag>
          <span class="muted" style="margin-left: 8px">{{ formatRange(result.publishStartAt, result.publishEndAt) }}</span>
        </el-form-item>
        <el-form-item v-if="canManage && result">
          <el-button
            type="primary"
            :disabled="result.status !== 'CLOSED' || !result.scoredAt"
            :loading="publishing"
            @click="handlePublish"
          >
            {{ t('elections.result.publish') }}
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-alert v-if="result && result.status === 'OPEN'" type="info" :closable="false" :title="t('elections.result.notClosed')" />

    <el-card v-if="result" shadow="never" class="table-card">
      <template #header>
        <div class="card-head">
          <span>{{ result.code }} · {{ result.name }}</span>
          <span class="muted">
            {{ t('elections.scoring.voterCount') }} {{ result.voterCount }} ·
            {{ t('elections.scoring.votedCount') }} {{ result.votedCount }} ·
            {{ t('elections.scoring.voteCount') }} {{ result.voteCount }}
          </span>
        </div>
      </template>
      <el-table :data="result.rows" size="small" border :empty-text="resultEmptyText">
        <el-table-column prop="rank" :label="t('elections.result.rank')" width="70" />
        <el-table-column prop="employeeNo" :label="t('elections.page.candidate.employeeNo')" width="110" />
        <el-table-column prop="name" :label="t('elections.result.employee')" min-width="110" />
        <el-table-column prop="teamName" :label="t('elections.result.team')" min-width="110" />
        <el-table-column :label="t('elections.result.dims')" min-width="230">
          <template #default="{ row }">
            <span class="dim">
              {{ t('elections.scoring.appraisal') }} {{ row.dimensionScores.appraisal }} ·
              {{ t('elections.scoring.exam') }} {{ row.dimensionScores.exam }} ·
              {{ t('elections.scoring.skill') }} {{ row.dimensionScores.skill }} ·
              {{ t('elections.scoring.seniority') }} {{ row.dimensionScores.seniority }} ·
              {{ t('elections.scoring.voteDim') }} {{ row.dimensionScores.vote }}
            </span>
          </template>
        </el-table-column>
        <el-table-column prop="objectiveScore" :label="t('elections.result.objective')" width="100" />
        <el-table-column :label="t('elections.result.votes')" width="130">
          <template #default="{ row }">{{ row.voteApprove }} / {{ row.voteReject }} / {{ row.voteAbstain }}</template>
        </el-table-column>
        <el-table-column :label="t('elections.result.final')" width="100">
          <template #default="{ row }"><strong>{{ row.finalScore }}</strong></template>
        </el-table-column>
        <el-table-column :label="t('elections.result.elected')" width="120" fixed="right">
          <template #default="{ row }">
            <el-tag v-if="row.elected" type="success" size="small">{{ t('elections.result.elected') }}</el-tag>
            <el-tag v-else-if="row.termLimitSkipped" type="warning" size="small">
              {{ t('elections.result.termLimited') }}
            </el-tag>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card v-if="result" shadow="never">
      <el-tabs v-model="activeTab">
        <el-tab-pane :label="t('elections.result.terms')" name="terms">
          <el-table :data="terms" size="small" border :empty-text="termsEmptyText">
            <el-table-column prop="employeeNo" :label="t('elections.page.candidate.employeeNo')" width="110" />
            <el-table-column prop="name" :label="t('elections.result.employee')" min-width="110" />
            <el-table-column prop="electionName" :label="t('elections.result.batch')" min-width="180" />
            <el-table-column prop="termNo" :label="t('elections.scoring.maxTerms')" width="100" />
            <el-table-column :label="t('elections.result.startDate')" width="120">
              <template #default="{ row }">{{ dateOnly(row.startDate) }}</template>
            </el-table-column>
            <el-table-column :label="t('elections.result.endDate')" width="120">
              <template #default="{ row }">{{ dateOnly(row.endDate) }}</template>
            </el-table-column>
            <el-table-column :label="t('elections.result.terms')" width="110">
              <template #default="{ row }">
                <el-tag :type="termTagType(row.status)" size="small">
                  {{ t(`elections.result.termStatus.${row.status}`) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="t('elections.result.terminate')" width="120" fixed="right">
              <template #default="{ row }">
                <el-button
                  v-if="canManage && row.status === 'ACTIVE'"
                  link
                  type="danger"
                  size="small"
                  @click="openTerminate(row)"
                >
                  {{ t('elections.result.terminate') }}
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane :label="t('elections.result.objections')" name="objections">
          <el-table :data="objections" size="small" border :empty-text="objectionsEmptyText">
            <el-table-column prop="employeeNo" :label="t('elections.page.candidate.employeeNo')" width="110" />
            <el-table-column prop="candidateName" :label="t('elections.result.employee')" min-width="120" />
            <el-table-column prop="reason" :label="t('elections.result.objectionReason')" min-width="240" />
            <el-table-column :label="t('elections.result.handle')" width="110">
              <template #default="{ row }">
                <el-tag :type="objectionTagType(row.status)" size="small">
                  {{ t(`elections.result.status.${row.status}`) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="handleNote" :label="t('elections.result.handleNote')" min-width="160" />
            <el-table-column :label="t('elections.result.handle')" width="120" fixed="right">
              <template #default="{ row }">
                <el-button
                  v-if="canHandleObjection && row.status === 'PENDING'"
                  link
                  type="primary"
                  size="small"
                  @click="openHandle(row)"
                >
                  {{ t('elections.result.handle') }}
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-dialog v-model="terminateVisible" :title="t('elections.result.terminate')" width="420px">
      <el-input v-model="terminateReason" type="textarea" :rows="3" :placeholder="t('elections.result.terminateReason')" />
      <template #footer>
        <el-button @click="terminateVisible = false">{{ t('elections.page.cancel') }}</el-button>
        <el-button type="danger" :loading="terminating" @click="submitTerminate">
          {{ t('elections.result.terminate') }}
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="handleVisible" :title="t('elections.result.handle')" width="420px">
      <el-form label-position="top">
        <el-form-item :label="t('elections.result.handle')">
          <el-radio-group v-model="handleStatus">
            <el-radio value="ACCEPTED">{{ t('elections.result.accept') }}</el-radio>
            <el-radio value="REJECTED">{{ t('elections.result.reject') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('elections.result.handleNote')">
          <el-input v-model="handleNote" type="textarea" :rows="3" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="handleVisible = false">{{ t('elections.page.cancel') }}</el-button>
        <el-button type="primary" :loading="handling" @click="submitHandle">
          {{ t('elections.result.handle') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Download, Refresh } from '@element-plus/icons-vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type {
  ElectionListItem,
  ElectionObjectionRow,
  ElectionResult,
  ElectionTermRow,
} from '@em/shared';
import { electionApi } from '@/api/election';
import { saveBlob } from '@/utils/download';
import { useAuthStore } from '@/stores/auth';

const { t } = useI18n();
const authStore = useAuthStore();

const canManage = computed(() => authStore.hasPermission('election:plan:manage'));
const canExport = computed(() => authStore.hasPermission('election:result:export'));
const canHandleObjection = computed(() => authStore.hasPermission('election:objection:manage'));

const loading = ref(false);
const publishing = ref(false);
const batches = ref<ElectionListItem[]>([]);
const batchId = ref('');
const result = ref<ElectionResult | null>(null);
const terms = ref<ElectionTermRow[]>([]);
const objections = ref<ElectionObjectionRow[]>([]);
const activeTab = ref<'terms' | 'objections'>('terms');

/** 三张表空态：未结算（scoredAt 为空）统一提示「该批次尚未结算」，结算后按表区分 */
const settled = computed(() => !!result.value?.scoredAt);
const resultEmptyText = computed(() =>
  settled.value ? t('elections.result.noCandidates') : t('elections.result.noResult'),
);
const termsEmptyText = computed(() =>
  settled.value ? t('elections.result.noTerms') : t('elections.result.noResult'),
);
const objectionsEmptyText = computed(() =>
  settled.value ? t('elections.result.noObjection') : t('elections.result.noResult'),
);

const terminateVisible = ref(false);
const terminateReason = ref('');
const terminating = ref(false);
const terminateTarget = ref<ElectionTermRow | null>(null);

const handleVisible = ref(false);
const handleStatus = ref<'ACCEPTED' | 'REJECTED'>('ACCEPTED');
const handleNote = ref('');
const handling = ref(false);
const handleTarget = ref<ElectionObjectionRow | null>(null);

function statusTagType(status: string): 'success' | 'warning' | 'info' | 'primary' {
  if (status === 'PUBLISHED') return 'success';
  if (status === 'CLOSED') return 'primary';
  if (status === 'OPEN') return 'warning';
  return 'info';
}

function termTagType(status: string): 'success' | 'info' | 'danger' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'TERMINATED') return 'danger';
  return 'info';
}

function objectionTagType(status: string): 'warning' | 'success' | 'info' {
  if (status === 'PENDING') return 'warning';
  if (status === 'ACCEPTED') return 'success';
  return 'info';
}

function dateOnly(value: string | null): string {
  return value ? value.slice(0, 10) : '-';
}

function formatRange(start: string | null, end: string | null): string {
  if (!start && !end) return '—';
  const fmt = (v: string | null) => (v ? v.slice(0, 10) : '-');
  return `${fmt(start)} ~ ${fmt(end)}`;
}

async function loadBatches(): Promise<void> {
  const page = await electionApi.list({ page: 1, pageSize: 50 });
  batches.value = page.rows;
  if (!batchId.value && batches.value.length) {
    const closed = batches.value.find((b) => b.status === 'CLOSED' || b.status === 'PUBLISHED');
    batchId.value = (closed ?? batches.value[0]).id;
  }
}

async function loadResult(): Promise<void> {
  if (!batchId.value) {
    result.value = null;
    return;
  }
  loading.value = true;
  try {
    const data = await electionApi.result(batchId.value);
    result.value = data;
    terms.value = data.terms;
    objections.value = data.objections;
  } finally {
    loading.value = false;
  }
}

async function reload(): Promise<void> {
  loading.value = true;
  try {
    await loadBatches();
    await loadResult();
  } finally {
    loading.value = false;
  }
}

async function handlePublish(): Promise<void> {
  if (!result.value) return;
  const days = result.value.config.publishDays ?? 5;
  try {
    await ElMessageBox.confirm(
      t('elections.result.publishConfirm', { days }),
      t('elections.result.publish'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  publishing.value = true;
  try {
    const data = await electionApi.publish(result.value.electionId, { publishDays: days });
    result.value = data;
    terms.value = data.terms;
    objections.value = data.objections;
    ElMessage.success(t('elections.result.published', { date: formatRange(null, data.publishEndAt) }));
  } finally {
    publishing.value = false;
  }
}

async function handleExport(): Promise<void> {
  if (!result.value) return;
  const blob = await electionApi.exportResult(result.value.electionId);
  saveBlob(blob, `${result.value.code}-result-${Date.now()}.csv`);
  ElMessage.success(t('elections.result.exportDone', { count: result.value.rows.length }));
}

function openTerminate(row: ElectionTermRow): void {
  terminateTarget.value = row;
  terminateReason.value = '';
  terminateVisible.value = true;
}

async function submitTerminate(): Promise<void> {
  const row = terminateTarget.value;
  if (!row) return;
  if (terminateReason.value.trim().length < 2) return;
  terminating.value = true;
  try {
    await electionApi.terminateTerm(row.id, { reason: terminateReason.value.trim() });
    terminateVisible.value = false;
    ElMessage.success(t('elections.result.terminated'));
    await loadResult();
  } finally {
    terminating.value = false;
  }
}

function openHandle(row: ElectionObjectionRow): void {
  handleTarget.value = row;
  handleStatus.value = 'ACCEPTED';
  handleNote.value = '';
  handleVisible.value = true;
}

async function submitHandle(): Promise<void> {
  const row = handleTarget.value;
  if (!row) return;
  handling.value = true;
  try {
    await electionApi.handleObjection(row.id, {
      status: handleStatus.value,
      handleNote: handleNote.value.trim() || undefined,
    });
    handleVisible.value = false;
    ElMessage.success(t('elections.result.handled'));
    await loadResult();
  } finally {
    handling.value = false;
  }
}

onMounted(async () => {
  await reload();
});
</script>

<style scoped>
.election-page {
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
  margin: 0 0 4px;
  font-size: 18px;
}
.page-head__desc {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.muted {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.dim {
  font-size: 12px;
  color: var(--el-text-color-regular);
}
</style>