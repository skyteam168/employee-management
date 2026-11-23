<template>
  <el-drawer
    v-model="visible"
    :title="isEdit ? t('appraisal.record.form.titleEdit') : t('appraisal.record.form.titleCreate')"
    size="720px"
    destroy-on-close
    @closed="handleClosed"
  >
    <el-form
      ref="formRef"
      v-loading="loading"
      :model="form"
      :rules="rules"
      label-width="110px"
      @submit.prevent
    >
      <el-form-item :label="t('appraisal.record.form.employee')" prop="employeeId">
        <el-select
          v-model="form.employeeId"
          filterable
          remote
          clearable
          :remote-method="searchEmployees"
          :loading="employeeLoading"
          :placeholder="t('appraisal.record.form.employeePlaceholder')"
          style="width: 100%"
          @change="handleEmployeeChange"
        >
          <el-option
            v-for="item in employees"
            :key="item.id"
            :label="`${item.employeeNo} ${item.displayName}`"
            :value="item.id"
          />
        </el-select>
      </el-form-item>

      <el-form-item :label="t('appraisal.record.form.template')" prop="templateId">
        <el-select
          v-model="form.templateId"
          :placeholder="t('appraisal.record.form.templatePlaceholder')"
          style="width: 100%"
          @change="handleTemplateChange"
        >
          <el-option
            v-for="item in templates"
            :key="item.id"
            :label="`${item.code} ${pickName(item, 'nameZh', 'nameVi', 'nameEn')}`"
            :value="item.id"
          />
        </el-select>
        <div class="form__hint">{{ t('appraisal.record.form.templateHint') }}</div>
      </el-form-item>

      <el-form-item :label="t('appraisal.record.form.period')" prop="period">
        <el-date-picker
          v-model="form.period"
          type="daterange"
          value-format="YYYY-MM-DD"
          :start-placeholder="t('appraisal.record.form.periodStart')"
          :end-placeholder="t('appraisal.record.form.periodEnd')"
          style="width: 100%"
        />
      </el-form-item>

      <el-divider content-position="left">{{ t('appraisal.record.form.scoresTitle') }}</el-divider>

      <el-table v-if="indicators.length > 0" :data="indicators" size="small" border>
        <el-table-column :label="t('appraisal.record.form.indicator')" min-width="160">
          <template #default="{ row }">{{ pickName(row, 'nameZh', 'nameVi', 'nameEn') }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.form.weight')" width="80" align="center">
          <template #default="{ row }">{{ row.weight }}%</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.form.maxScore')" width="80" align="center">
          <template #default="{ row }">{{ row.maxScore }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.form.score')" width="130" align="center">
          <template #default="{ row, $index }">
            <el-input-number
              v-model="scoreValues[$index]"
              :min="0"
              :max="Number(row.maxScore)"
              :step="0.5"
              :precision="2"
              controls-position="right"
              size="small"
              style="width: 110px"
            />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.form.scoreRemark')" min-width="150">
          <template #default="{ $index }">
            <el-input v-model="remarkValues[$index]" size="small" maxlength="100" />
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else :description="t('appraisal.record.form.templateHint')" :image-size="60" />

      <div class="preview">
        <span>{{ t('appraisal.record.form.totalPreview') }}：</span>
        <b class="preview__score">{{ previewTotal }}</b>
        <span class="preview__grade">{{ t('appraisal.record.form.gradePreview') }}：{{ previewGrade }}</span>
      </div>

      <el-form-item :label="t('appraisal.record.form.remark')" class="form__remark">
        <el-input
          v-model="form.remark"
          type="textarea"
          :rows="3"
          maxlength="500"
          show-word-limit
          :placeholder="t('appraisal.record.form.remarkPlaceholder')"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">{{ t('appraisal.record.action.cancel') }}</el-button>
      <el-button :loading="saving" @click="save(false)">{{ t('appraisal.record.form.saveDraft') }}</el-button>
      <el-button type="primary" :loading="saving" @click="save(true)">
        {{ t('appraisal.record.form.saveAndSubmit') }}
      </el-button>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 考核录入 / 编辑抽屉（M2-04）。
 * - 选模板带出指标，逐项打分，前端实时预览加权总分与等级（与后端公式一致：Σ(得分/满分×权重)×满分/100）；
 * - 编辑仅草稿/已驳回记录，带 version 做乐观锁；
 * - 保存与「保存并提交」共用同一表单，提交由后端状态机校验。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import type { AppraisalTemplateDetail, AppraisalTemplateListItem, EmployeeDetail } from '@em/shared';
import { appraisalRecordApi, appraisalTemplateApi, type AppraisalRecordPayload } from '@/api/appraisal';
import { employeeApi } from '@/api/employee';

const props = defineProps<{ modelValue: boolean; recordId: string | null }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; changed: [] }>();

const { t, locale } = useI18n();
const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const isEdit = computed(() => Boolean(props.recordId));
const formRef = ref();
const loading = ref(false);
const saving = ref(false);
const employeeLoading = ref(false);
const employees = ref<EmployeeDetail[]>([]);
const templates = ref<AppraisalTemplateListItem[]>([]);
const template = ref<AppraisalTemplateDetail | null>(null);
const scoreValues = ref<number[]>([]);
const remarkValues = ref<string[]>([]);
const version = ref(0);

const form = reactive<{
  employeeId: string;
  templateId: string;
  period: string[];
  remark: string;
}>({ employeeId: '', templateId: '', period: [], remark: '' });

const rules = {
  employeeId: [{ required: true, message: t('appraisal.record.form.employee'), trigger: 'change' }],
  templateId: [{ required: true, message: t('appraisal.record.form.template'), trigger: 'change' }],
  period: [{ required: true, message: t('appraisal.record.form.period'), trigger: 'change' }],
};

const indicators = computed(() => template.value?.indicators ?? []);

/** 按当前界面语言取名称（名称字段三语齐全，缺失时回退中文） */
function pickName(
  item: { nameZh?: string | null; nameVi?: string | null; nameEn?: string | null },
  ..._keys: string[]
) {
  const lang = locale.value;
  const map: Record<string, string | null | undefined> = {
    nameZh: item.nameZh,
    nameVi: item.nameVi,
    nameEn: item.nameEn,
  };
  if (lang.startsWith('vi')) return map.nameVi ?? map.nameZh ?? map.nameEn ?? '';
  if (lang.startsWith('en')) return map.nameEn ?? map.nameZh ?? map.nameVi ?? '';
  return map.nameZh ?? map.nameVi ?? map.nameEn ?? '';
}

const previewTotal = computed(() => {
  const items = indicators.value;
  if (items.length === 0) return 0;
  const maxScore = Number(template.value?.maxScore ?? 100);
  const weighted = items.reduce((sum, item, index) => {
    const max = Number(item.maxScore);
    if (max <= 0) return sum;
    return sum + ((scoreValues.value[index] ?? 0) / max) * Number(item.weight);
  }, 0);
  return Number(((weighted * maxScore) / 100).toFixed(2));
});

const previewGrade = computed(() => {
  const grades = template.value?.grades ?? [];
  const hit = grades.find(
    (grade) => previewTotal.value >= Number(grade.minScore) && previewTotal.value <= Number(grade.maxScore),
  );
  return hit ? pickName(hit, 'nameZh', 'nameVi', 'nameEn') : '—';
});

async function searchEmployees(keyword: string) {
  employeeLoading.value = true;
  try {
    const res = await employeeApi.list({ keyword: keyword || undefined, pageSize: 30 });
    employees.value = res.items;
  } finally {
    employeeLoading.value = false;
  }
}

function handleEmployeeChange() {
  // 员工选择后无需额外处理，仅为保持触发点（部门由后端按员工带出）
}

async function loadTemplates() {
  const res = await appraisalTemplateApi.list({ status: 'ACTIVE', pageSize: 100 });
  templates.value = res.items;
}

async function loadTemplate(templateId: string, keepScores = false) {
  if (!templateId) {
    template.value = null;
    scoreValues.value = [];
    remarkValues.value = [];
    return;
  }
  template.value = await appraisalTemplateApi.detail(templateId);
  if (!keepScores) {
    scoreValues.value = template.value.indicators.map(() => 0);
    remarkValues.value = template.value.indicators.map(() => '');
  }
}

async function handleTemplateChange(value: string) {
  await loadTemplate(value, false);
}

async function loadRecord(id: string) {
  loading.value = true;
  try {
    const record = await appraisalRecordApi.detail(id);
    form.employeeId = record.employeeId;
    form.templateId = record.templateId;
    form.period = [record.periodStart, record.periodEnd];
    form.remark = record.remark ?? '';
    version.value = record.version;
    await loadTemplate(record.templateId, true);
    scoreValues.value = record.scores.map((item) => Number(item.score));
    remarkValues.value = record.scores.map((item) => item.remark ?? '');
    await searchEmployees(record.employeeNo);
  } finally {
    loading.value = false;
  }
}

function buildPayload(submit: boolean): AppraisalRecordPayload {
  return {
    employeeId: form.employeeId,
    templateId: form.templateId,
    periodStart: form.period[0],
    periodEnd: form.period[1],
    remark: form.remark || undefined,
    submit,
    scores: indicators.value.map((item, index) => ({
      indicatorId: item.id,
      score: Number(scoreValues.value[index] ?? 0),
      remark: remarkValues.value[index] || undefined,
    })),
  };
}

async function save(submit: boolean) {
  if (!formRef.value) return;
  const valid = await formRef.value.validate().catch(() => false);
  if (!valid) return;
  if (indicators.value.length === 0) {
    ElMessage.warning(t('appraisal.record.form.templateHint'));
    return;
  }
  saving.value = true;
  try {
    if (isEdit.value && props.recordId) {
      await appraisalRecordApi.update(props.recordId, { ...buildPayload(submit), version: version.value });
      ElMessage.success(submit ? t('appraisal.record.message.submitSuccess') : t('appraisal.record.message.updateSuccess'));
    } else {
      await appraisalRecordApi.create(buildPayload(submit));
      ElMessage.success(submit ? t('appraisal.record.message.submitSuccess') : t('appraisal.record.message.createSuccess'));
    }
    emit('changed');
    visible.value = false;
  } finally {
    saving.value = false;
  }
}

function handleClosed() {
  formRef.value?.resetFields();
  form.employeeId = '';
  form.templateId = '';
  form.period = [];
  form.remark = '';
  template.value = null;
  scoreValues.value = [];
  remarkValues.value = [];
  version.value = 0;
}

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    await Promise.all([loadTemplates(), searchEmployees('')]);
    if (props.recordId) {
      await loadRecord(props.recordId);
    } else {
      template.value = null;
      scoreValues.value = [];
      remarkValues.value = [];
    }
  },
);
</script>

<style scoped>
.form__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top: 4px;
}
.preview {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 0 4px;
  padding: 10px 14px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  font-size: 13px;
}
.preview__score {
  font-size: 20px;
  color: var(--el-color-primary);
}
.preview__grade {
  margin-left: auto;
  color: var(--el-text-color-regular);
}
.form__remark {
  margin-top: 12px;
}
</style>