<template>
  <el-drawer
    v-model="visible"
    :title="t('appraisal.record.detail.title')"
    size="760px"
    destroy-on-close
    @closed="record = null"
  >
    <div v-loading="loading" class="detail">
      <template v-if="record">
        <div class="detail__head">
          <div>
            <span class="detail__code">{{ record.code }}</span>
            <el-tag :type="statusType(record.status)" size="small" class="detail__status">
              {{ t(`appraisal.record.status.${record.status}`) }}
            </el-tag>
          </div>
          <div class="detail__score">
            <span class="detail__score-label">{{ t('appraisal.record.detail.totalScore') }}</span>
            <b class="detail__score-value">{{ record.totalScore }}</b>
            <span class="detail__score-max">/ {{ record.maxScore }}</span>
            <el-tag v-if="record.gradeNameZh" type="success" effect="plain" class="detail__grade">
              {{ record.gradeLevel }} {{ pickName(record, 'gradeNameZh', 'gradeNameVi', 'gradeNameEn') }}
            </el-tag>
          </div>
        </div>

        <el-descriptions :column="2" border size="small" class="detail__desc">
          <el-descriptions-item :label="t('appraisal.record.column.employee')">
            <span>{{ record.employeeNo }} {{ record.employeeName }}</span>
            <el-button
              v-if="canView360"
              link
              type="primary"
              size="small"
              class="detail__link"
              @click="emit('open360', record.employeeId)"
            >
              {{ t('appraisal.record.detail.view360') }}
            </el-button>
          </el-descriptions-item>
          <el-descriptions-item :label="t('appraisal.record.column.dept')">
            {{ pickName(record, 'deptNameZh', 'deptNameVi', 'deptNameEn') || '—' }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('appraisal.record.column.template')">
            {{ record.templateCode }} {{ pickName(record, 'templateNameZh', 'templateNameVi', 'templateNameEn') }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('appraisal.record.column.period')">
            {{ record.periodStart }} ~ {{ record.periodEnd }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('appraisal.record.column.appraiser')">
            {{ record.appraiserName || '—' }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('appraisal.record.column.updatedAt')">
            {{ formatDateTime(record.updatedAt) }}
          </el-descriptions-item>
          <el-descriptions-item v-if="record.reviewComment" :label="t('appraisal.record.detail.reviewComment')" :span="2">
            {{ record.reviewComment }}
          </el-descriptions-item>
          <el-descriptions-item v-if="record.remark" :label="t('appraisal.record.detail.remark')" :span="2">
            {{ record.remark }}
          </el-descriptions-item>
        </el-descriptions>

        <h4 class="detail__title">{{ t('appraisal.record.detail.scores') }}</h4>
        <el-table :data="record.scores" size="small" border>
          <el-table-column :label="t('appraisal.record.form.indicator')" min-width="150">
            <template #default="{ row }">{{ pickName(row, 'nameZh', 'nameVi', 'nameEn') }}</template>
          </el-table-column>
          <el-table-column :label="t('appraisal.record.form.weight')" width="80" align="center">
            <template #default="{ row }">{{ row.weight }}%</template>
          </el-table-column>
          <el-table-column :label="t('appraisal.record.form.maxScore')" width="80" align="center">
            <template #default="{ row }">{{ row.maxScore }}</template>
          </el-table-column>
          <el-table-column :label="t('appraisal.record.form.score')" width="80" align="center">
            <template #default="{ row }"><b>{{ row.score }}</b></template>
          </el-table-column>
          <el-table-column :label="t('appraisal.record.form.scoreRemark')" min-width="140">
            <template #default="{ row }">{{ row.remark || '—' }}</template>
          </el-table-column>
        </el-table>

        <template v-if="record.appealReason">
          <h4 class="detail__title">{{ t('appraisal.record.detail.appealInfo') }}</h4>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="t('appraisal.record.detail.appealReason')">
              {{ record.appealReason }}
            </el-descriptions-item>
            <el-descriptions-item v-if="record.appealResult" :label="t('appraisal.record.detail.appealResult')">
              {{ t(`appraisal.record.event.APPEAL_${record.appealResult}`) }}
            </el-descriptions-item>
            <el-descriptions-item v-if="record.appealComment" :label="t('appraisal.record.detail.appealComment')">
              {{ record.appealComment }}
            </el-descriptions-item>
            <el-descriptions-item v-if="record.appealResolvedAt" :label="t('appraisal.record.detail.appealResolvedAt')">
              {{ formatDateTime(record.appealResolvedAt) }} {{ record.appealResolvedBy || '' }}
            </el-descriptions-item>
          </el-descriptions>
        </template>

        <h4 class="detail__title">{{ t('appraisal.record.detail.timeline') }}</h4>
        <el-timeline>
          <el-timeline-item
            v-for="event in record.events"
            :key="event.id"
            :timestamp="formatDateTime(event.createdAt)"
            placement="top"
          >
            <div class="timeline__row">
              <el-tag size="small" effect="plain">{{ t(`appraisal.record.event.${event.type}`) }}</el-tag>
              <span class="timeline__actor">{{ event.actorName || '—' }}</span>
              <span v-if="event.scoreBefore !== null && event.scoreAfter !== null" class="timeline__score">
                {{ t('appraisal.record.detail.eventScore', { before: event.scoreBefore, after: event.scoreAfter }) }}
              </span>
            </div>
            <p v-if="event.comment" class="timeline__comment">{{ event.comment }}</p>
          </el-timeline-item>
        </el-timeline>
      </template>
    </div>

    <template #footer>
      <el-button @click="visible = false">{{ t('appraisal.record.action.cancel') }}</el-button>
      <el-button
        v-if="canUpdate && record && isEditable"
        @click="emit('edit', record.id)"
      >
        {{ t('appraisal.record.action.edit') }}
      </el-button>
      <el-button
        v-if="canUpdate && record && isEditable"
        type="primary"
        :loading="acting"
        @click="submitRecord"
      >
        {{ t('appraisal.record.action.submit') }}
      </el-button>
      <el-button v-if="canDelete && record && isEditable" type="danger" plain :loading="acting" @click="removeRecord">
        {{ t('appraisal.record.action.delete') }}
      </el-button>
      <el-button
        v-if="canAppeal && record && record.status === 'APPROVED'"
        type="warning"
        plain
        @click="openDialog('appeal')"
      >
        {{ t('appraisal.record.action.appeal') }}
      </el-button>
      <el-button
        v-if="canAppeal && record && record.status === 'APPEALING'"
        :loading="acting"
        @click="withdraw"
      >
        {{ t('appraisal.record.action.withdraw') }}
      </el-button>
      <el-button
        v-if="canReview && record && record.status === 'SUBMITTED'"
        type="primary"
        @click="openDialog('review')"
      >
        {{ t('appraisal.record.action.review') }}
      </el-button>
      <el-button
        v-if="canReview && record && record.status === 'APPEALING'"
        type="primary"
        @click="openDialog('resolve')"
      >
        {{ t('appraisal.record.action.resolve') }}
      </el-button>
    </template>

    <el-dialog v-model="dialog.visible" :title="dialogTitle" width="480px" append-to-body @closed="resetDialog">
      <!-- 复核 -->
      <el-form v-if="dialog.mode === 'review'" label-width="90px" @submit.prevent>
        <el-form-item :label="t('appraisal.record.review.comment')">
          <el-input
            v-model="dialog.comment"
            type="textarea"
            :rows="3"
            maxlength="300"
            :placeholder="t('appraisal.record.review.commentPlaceholder')"
          />
        </el-form-item>
      </el-form>

      <!-- 申诉 -->
      <el-form v-else-if="dialog.mode === 'appeal'" label-width="90px" @submit.prevent>
        <el-form-item :label="t('appraisal.record.appeal.reason')">
          <el-input
            v-model="dialog.reason"
            type="textarea"
            :rows="4"
            maxlength="500"
            show-word-limit
            :placeholder="t('appraisal.record.appeal.reasonPlaceholder')"
          />
        </el-form-item>
        <p class="dialog__hint">{{ t('appraisal.record.appeal.reasonHint') }}</p>
      </el-form>

      <!-- 申诉处理 -->
      <el-form v-else label-width="110px" @submit.prevent>
        <el-form-item :label="t('appraisal.record.resolve.adjust')">
          <el-radio-group v-model="dialog.decision">
            <el-radio value="MAINTAIN">{{ t('appraisal.record.resolve.maintain') }}</el-radio>
            <el-radio value="ADJUST">{{ t('appraisal.record.resolve.adjust') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="dialog.decision === 'ADJUST'" :label="t('appraisal.record.resolve.adjustedScore')">
          <el-input-number v-model="dialog.adjustedScore" :min="0" :max="Number(record?.maxScore ?? 100)" :step="0.5" :precision="2" />
        </el-form-item>
        <el-form-item :label="t('appraisal.record.resolve.comment')">
          <el-input
            v-model="dialog.comment"
            type="textarea"
            :rows="3"
            maxlength="300"
            :placeholder="t('appraisal.record.resolve.commentPlaceholder')"
          />
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="dialog.visible = false">{{ t('appraisal.record.action.cancel') }}</el-button>
        <template v-if="dialog.mode === 'review'">
          <el-button type="danger" plain :loading="acting" @click="review('REJECT')">
            {{ t('appraisal.record.review.reject') }}
          </el-button>
          <el-button type="primary" :loading="acting" @click="review('APPROVE')">
            {{ t('appraisal.record.review.approve') }}
          </el-button>
        </template>
        <el-button v-else-if="dialog.mode === 'appeal'" type="primary" :loading="acting" @click="submitAppeal">
          {{ t('appraisal.record.action.appeal') }}
        </el-button>
        <el-button v-else type="primary" :loading="acting" @click="resolve">
          {{ t('appraisal.record.resolve.title') }}
        </el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 考核记录详情抽屉（M2-04）。
 * 展示指标得分快照与完整流程轨迹，并按当前状态 + 权限给出可执行动作：
 * 编辑/提交（草稿、已驳回）、复核（待复核）、申诉/撤回（已通过、申诉中）、处理申诉（申诉中）、删除（草稿、已驳回）。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { AppraisalAppealResult, AppraisalRecordDetail } from '@em/shared';
import { appraisalRecordApi } from '@/api/appraisal';
import { useAuthStore } from '@/stores/auth';
import { formatDateTime } from '@/utils/datetime';

const props = defineProps<{ modelValue: boolean; recordId: string | null }>();
const emit = defineEmits<{
  'update:modelValue': [boolean];
  changed: [];
  edit: [string];
  /** 跳员工 360（M2-05）：只传员工 id，由父级取档案后开抽屉 */
  open360: [string];
}>();

const { t, locale } = useI18n();
const authStore = useAuthStore();
/** 360 视图需要员工档案查看权限；无权限时不显示入口，避免点了 403 */
const canView360 = computed(() => authStore.hasPermission('employee:profile:read'));
const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const record = ref<AppraisalRecordDetail | null>(null);
const loading = ref(false);
const acting = ref(false);

const canUpdate = computed(() => authStore.hasPermission('appraisal:record:update'));
const canReview = computed(() => authStore.hasPermission('appraisal:record:review'));
const canAppeal = computed(() => authStore.hasPermission('appraisal:record:appeal'));
const canDelete = computed(() => authStore.hasPermission('appraisal:record:delete'));
const isEditable = computed(() => record.value?.status === 'DRAFT' || record.value?.status === 'REJECTED');

const dialog = reactive<{
  visible: boolean;
  mode: 'review' | 'appeal' | 'resolve';
  comment: string;
  reason: string;
  decision: AppraisalAppealResult;
  adjustedScore: number;
}>({ visible: false, mode: 'review', comment: '', reason: '', decision: 'MAINTAIN', adjustedScore: 0 });

const dialogTitle = computed(() => {
  if (dialog.mode === 'review') return t('appraisal.record.review.title');
  if (dialog.mode === 'appeal') return t('appraisal.record.appeal.title');
  return t('appraisal.record.resolve.title');
});

function pickName(item: Record<string, any>, zhKey: string, viKey: string, enKey: string) {
  const zh = item[zhKey] as string | null | undefined;
  const vi = item[viKey] as string | null | undefined;
  const en = item[enKey] as string | null | undefined;
  if (locale.value.startsWith('vi')) return vi ?? zh ?? en ?? '';
  if (locale.value.startsWith('en')) return en ?? zh ?? vi ?? '';
  return zh ?? vi ?? en ?? '';
}

function statusType(status: string) {
  if (status === 'APPROVED') return 'success';
  if (status === 'REJECTED') return 'danger';
  if (status === 'SUBMITTED') return 'warning';
  if (status === 'APPEALING') return 'info';
  return '';
}

async function load() {
  if (!props.recordId) return;
  loading.value = true;
  try {
    record.value = await appraisalRecordApi.detail(props.recordId);
  } finally {
    loading.value = false;
  }
}

async function refresh() {
  await load();
  emit('changed');
}

async function submitRecord() {
  if (!record.value) return;
  await ElMessageBox.confirm(
    t('appraisal.record.message.submitConfirm', { code: record.value.code }),
    t('appraisal.record.action.submit'),
    { type: 'warning' },
  );
  acting.value = true;
  try {
    await appraisalRecordApi.submit(record.value.id, record.value.version);
    ElMessage.success(t('appraisal.record.message.submitSuccess'));
    await refresh();
  } finally {
    acting.value = false;
  }
}

async function removeRecord() {
  if (!record.value) return;
  await ElMessageBox.confirm(
    t('appraisal.record.message.deleteConfirm', { code: record.value.code }),
    t('appraisal.record.action.delete'),
    { type: 'warning' },
  );
  acting.value = true;
  try {
    await appraisalRecordApi.remove(record.value.id, record.value.version);
    ElMessage.success(t('appraisal.record.message.deleteSuccess'));
    emit('changed');
    visible.value = false;
  } finally {
    acting.value = false;
  }
}

function openDialog(mode: 'review' | 'appeal' | 'resolve') {
  dialog.mode = mode;
  dialog.comment = '';
  dialog.reason = '';
  dialog.decision = 'MAINTAIN';
  dialog.adjustedScore = Number(record.value?.totalScore ?? 0);
  dialog.visible = true;
}

function resetDialog() {
  dialog.comment = '';
  dialog.reason = '';
}

async function review(decision: 'APPROVE' | 'REJECT') {
  if (!record.value) return;
  acting.value = true;
  try {
    await appraisalRecordApi.review(record.value.id, {
      decision,
      comment: dialog.comment || undefined,
      version: record.value.version,
    });
    ElMessage.success(t('appraisal.record.message.reviewSuccess'));
    dialog.visible = false;
    await refresh();
  } finally {
    acting.value = false;
  }
}

async function submitAppeal() {
  if (!record.value) return;
  if (dialog.reason.trim().length < 5) {
    ElMessage.warning(t('appraisal.record.message.reasonRequired'));
    return;
  }
  acting.value = true;
  try {
    await appraisalRecordApi.appeal(record.value.id, dialog.reason.trim(), record.value.version);
    ElMessage.success(t('appraisal.record.message.appealSuccess'));
    dialog.visible = false;
    await refresh();
  } finally {
    acting.value = false;
  }
}

async function withdraw() {
  if (!record.value) return;
  await ElMessageBox.confirm(t('appraisal.record.message.withdrawConfirm'), t('appraisal.record.action.withdraw'), {
    type: 'warning',
  });
  acting.value = true;
  try {
    await appraisalRecordApi.withdrawAppeal(record.value.id, record.value.version);
    ElMessage.success(t('appraisal.record.message.withdrawSuccess'));
    await refresh();
  } finally {
    acting.value = false;
  }
}

async function resolve() {
  if (!record.value) return;
  acting.value = true;
  try {
    await appraisalRecordApi.resolveAppeal(record.value.id, {
      decision: dialog.decision,
      adjustedScore: dialog.decision === 'ADJUST' ? dialog.adjustedScore : undefined,
      comment: dialog.comment || undefined,
      version: record.value.version,
    });
    ElMessage.success(t('appraisal.record.message.resolveSuccess'));
    dialog.visible = false;
    await refresh();
  } finally {
    acting.value = false;
  }
}

watch(
  () => [props.modelValue, props.recordId],
  ([open]) => {
    if (open) load();
  },
);
</script>

<style scoped>
.detail__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.detail__code {
  font-weight: 600;
  font-size: 15px;
  margin-right: 8px;
}
.detail__score {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.detail__score-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.detail__score-value {
  font-size: 24px;
  color: var(--el-color-primary);
}
.detail__score-max {
  color: var(--el-text-color-secondary);
}
.detail__grade {
  margin-left: 6px;
}
.detail__desc {
  margin-bottom: 8px;
}

.detail__link {
  margin-left: 8px;
}
.detail__title {
  margin: 18px 0 8px;
  font-size: 14px;
  font-weight: 600;
}
.timeline__row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.timeline__actor {
  color: var(--el-text-color-regular);
}
.timeline__score {
  color: var(--el-color-warning);
  font-size: 12px;
}
.timeline__comment {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.dialog__hint {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>