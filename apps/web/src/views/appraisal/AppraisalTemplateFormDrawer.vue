<template>
  <el-drawer
    v-model="visible"
    :title="isEdit ? t('appraisal.template.form.editTitle') : t('appraisal.template.form.createTitle')"
    size="1100px"
    :close-on-click-modal="false"
    destroy-on-close
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      v-loading="loading"
      :model="form"
      :rules="rules"
      label-width="150px"
      @submit.prevent
    >
      <el-divider content-position="left">{{ t('appraisal.template.form.basic') }}</el-divider>
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item :label="t('appraisal.template.form.code')" prop="code">
            <el-input
              v-model="form.code"
              :placeholder="t('appraisal.template.form.codePlaceholder')"
              maxlength="32"
              :disabled="isEdit && currentStatus === 'ACTIVE'"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('appraisal.template.form.maxScore')" prop="maxScore">
            <el-input-number v-model="form.maxScore" :min="1" :max="1000" :precision="2" :step="1" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('appraisal.template.form.nameZh')" prop="nameZh">
            <el-input v-model="form.nameZh" maxlength="120" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('appraisal.template.form.nameVi')" prop="nameVi">
            <el-input v-model="form.nameVi" maxlength="120" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('appraisal.template.form.nameEn')">
            <el-input v-model="form.nameEn" maxlength="120" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('appraisal.template.form.remark')">
            <el-input v-model="form.remark" maxlength="500" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item :label="t('appraisal.template.form.descZh')">
            <el-input v-model="form.descZh" type="textarea" :rows="2" maxlength="500" show-word-limit />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('appraisal.template.form.descVi')">
            <el-input v-model="form.descVi" type="textarea" :rows="2" maxlength="500" show-word-limit />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('appraisal.template.form.descEn')">
            <el-input v-model="form.descEn" type="textarea" :rows="2" maxlength="500" show-word-limit />
          </el-form-item>
        </el-col>
      </el-row>

      <el-divider content-position="left">{{ t('appraisal.template.form.indicators') }}</el-divider>
      <p class="hint">{{ t('appraisal.template.form.indicatorHint') }}</p>
      <el-table :data="form.indicators" border size="small">
        <el-table-column :label="t('appraisal.template.form.indicatorNameZh')" min-width="160">
          <template #default="{ row }">
            <el-input v-model="row.nameZh" maxlength="120" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.indicatorNameVi')" min-width="160">
          <template #default="{ row }">
            <el-input v-model="row.nameVi" maxlength="120" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.indicatorNameEn')" min-width="140">
          <template #default="{ row }">
            <el-input v-model="row.nameEn" maxlength="120" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.weight')" width="120">
          <template #default="{ row }">
            <el-input-number v-model="row.weight" :min="0" :max="100" :precision="2" :step="5" controls-position="right" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.indicatorMaxScore')" width="120">
          <template #default="{ row }">
            <el-input-number v-model="row.maxScore" :min="0.01" :max="1000" :precision="2" controls-position="right" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.sortOrder')" width="90">
          <template #default="{ row }">
            <el-input-number v-model="row.sortOrder" :min="0" :max="9999" :step="1" controls-position="right" />
          </template>
        </el-table-column>
        <el-table-column width="70" fixed="right">
          <template #default="{ $index }">
            <el-button link type="danger" @click="removeIndicator($index)">✕</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="indicator-footer">
        <el-button size="small" :icon="Plus" @click="addIndicator">
          {{ t('appraisal.template.action.addIndicator') }}
        </el-button>
        <span class="weight-total" :class="weightOk ? 'weight-total--ok' : 'weight-total--warn'">
          {{
            weightOk
              ? t('appraisal.template.form.weightOk')
              : t('appraisal.template.form.weightWarn', { sum: weightSumText })
          }}
        </span>
      </div>

      <el-divider content-position="left">{{ t('appraisal.template.form.grades') }}</el-divider>
      <p class="hint">{{ t('appraisal.template.form.gradeHint') }}</p>
      <el-table :data="form.grades" border size="small">
        <el-table-column :label="t('appraisal.template.form.level')" width="110">
          <template #default="{ row }">
            <el-input v-model="row.level" maxlength="16" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.gradeNameZh')" min-width="130">
          <template #default="{ row }">
            <el-input v-model="row.nameZh" maxlength="64" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.gradeNameVi')" min-width="130">
          <template #default="{ row }">
            <el-input v-model="row.nameVi" maxlength="64" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.gradeNameEn')" min-width="130">
          <template #default="{ row }">
            <el-input v-model="row.nameEn" maxlength="64" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.minScore')" width="120">
          <template #default="{ row }">
            <el-input-number v-model="row.minScore" :min="0" :max="1000" :precision="2" controls-position="right" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.maxScoreRange')" width="120">
          <template #default="{ row }">
            <el-input-number v-model="row.maxScore" :min="0" :max="1000" :precision="2" controls-position="right" />
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.form.sortOrder')" width="90">
          <template #default="{ row }">
            <el-input-number v-model="row.sortOrder" :min="0" :max="9999" :step="1" controls-position="right" />
          </template>
        </el-table-column>
        <el-table-column width="70" fixed="right">
          <template #default="{ $index }">
            <el-button link type="danger" @click="removeGrade($index)">✕</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="indicator-footer">
        <el-button size="small" :icon="Plus" @click="addGrade">
          {{ t('appraisal.template.action.addGrade') }}
        </el-button>
        <el-tag v-if="structureIssues.length" type="danger" size="small">
          {{ t('appraisal.template.form.structureIssues', { issues: structureIssues.join('；') }) }}
        </el-tag>
        <el-tag v-else-if="isEdit" type="success" size="small">
          {{ t('appraisal.template.form.structureOk') }}
        </el-tag>
      </div>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">{{ t('appraisal.template.action.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="handleSave">
        {{ t('appraisal.template.action.save') }}
      </el-button>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 考核模板编辑抽屉（M2-03）。
 * - 新建与编辑共用；指标与评分区间用行内编辑，权重合计只做前端提示，最终以服务端校验为准；
 * - 结构问题（structureIssues）由服务端计算，前端原样展示，避免前后端口径不一致。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import type { FormInstance, FormRules } from 'element-plus';
import { Plus } from '@element-plus/icons-vue';
import type { AppraisalTemplateStatus, AppraisalTemplateDetail } from '@em/shared';
import {
  appraisalTemplateApi,
  type AppraisalGradePayload,
  type AppraisalIndicatorPayload,
} from '@/api/appraisal';

const props = defineProps<{ modelValue: boolean; templateId: string | null }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; changed: [] }>();

const { t } = useI18n();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const isEdit = computed(() => Boolean(props.templateId));

interface FormState {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  descZh: string;
  descVi: string;
  descEn: string;
  maxScore: number;
  remark: string;
  status: AppraisalTemplateStatus;
  version: number;
  indicators: AppraisalIndicatorPayload[];
  grades: AppraisalGradePayload[];
}

const emptyForm = (): FormState => ({
  code: '',
  nameZh: '',
  nameVi: '',
  nameEn: '',
  descZh: '',
  descVi: '',
  descEn: '',
  maxScore: 100,
  remark: '',
  status: 'DRAFT',
  version: 1,
  indicators: [],
  grades: [],
});

const form = reactive<FormState>(emptyForm());
const formRef = ref<FormInstance>();
const loading = ref(false);
const saving = ref(false);
const currentStatus = ref<AppraisalTemplateStatus>('DRAFT');
const structureIssues = ref<string[]>([]);

const rules: FormRules = {
  code: [
    { required: true, message: t('appraisal.template.form.code'), trigger: 'blur' },
    {
      pattern: /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/,
      message: t('appraisal.template.form.codePlaceholder'),
      trigger: 'blur',
    },
  ],
  nameZh: [{ required: true, message: t('appraisal.template.form.nameZh'), trigger: 'blur' }],
  nameVi: [{ required: true, message: t('appraisal.template.form.nameVi'), trigger: 'blur' }],
  maxScore: [{ required: true, message: t('appraisal.template.form.maxScore'), trigger: 'blur' }],
};

const weightSum = computed(() =>
  Number(form.indicators.reduce((sum, item) => sum + (Number(item.weight) || 0), 0).toFixed(2)),
);
const weightSumText = computed(() =>
  Number.isInteger(weightSum.value) ? String(weightSum.value) : weightSum.value.toFixed(2),
);
const weightOk = computed(() => Math.abs(weightSum.value - 100) <= 0.01);

function defaultGrade(level: string, nameZh: string, nameVi: string, nameEn: string) {
  return { level, nameZh, nameVi, nameEn, minScore: 0, maxScore: 100, sortOrder: 1 };
}

function addIndicator(): void {
  form.indicators.push({ nameZh: '', nameVi: '', nameEn: '', weight: 0, maxScore: 0, sortOrder: form.indicators.length + 1 });
}

function removeIndicator(index: number): void {
  form.indicators.splice(index, 1);
}

function addGrade(): void {
  form.grades.push({ level: '', nameZh: '', nameVi: '', nameEn: '', minScore: 0, maxScore: 100, sortOrder: form.grades.length + 1 });
}

function removeGrade(index: number): void {
  form.grades.splice(index, 1);
}

function applyDetail(detail: AppraisalTemplateDetail): void {
  form.code = detail.code;
  form.nameZh = detail.nameZh;
  form.nameVi = detail.nameVi;
  form.nameEn = detail.nameEn ?? '';
  form.descZh = detail.descZh ?? '';
  form.descVi = detail.descVi ?? '';
  form.descEn = detail.descEn ?? '';
  form.maxScore = detail.maxScore;
  form.remark = detail.remark ?? '';
  form.status = detail.status;
  form.version = detail.version;
  currentStatus.value = detail.status;
  structureIssues.value = detail.structureIssues;
  form.indicators = detail.indicators.map((item) => ({
    nameZh: item.nameZh,
    nameVi: item.nameVi,
    nameEn: item.nameEn ?? '',
    weight: item.weight,
    maxScore: item.maxScore,
    sortOrder: item.sortOrder,
    remark: item.remark ?? '',
  }));
  form.grades = detail.grades.map((item) => ({
    level: item.level,
    nameZh: item.nameZh,
    nameVi: item.nameVi,
    nameEn: item.nameEn ?? '',
    minScore: item.minScore,
    maxScore: item.maxScore,
    sortOrder: item.sortOrder,
  }));
}

async function loadDetail(): Promise<void> {
  if (!props.templateId) return;
  loading.value = true;
  try {
    const detail = await appraisalTemplateApi.detail(props.templateId);
    applyDetail(detail);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  } finally {
    loading.value = false;
  }
}

function resetForm(): void {
  Object.assign(form, emptyForm());
  structureIssues.value = [];
  currentStatus.value = 'DRAFT';
  formRef.value?.clearValidate();
  // 新建时给一套常用起手数据，省得每次从空表开始
  if (!props.templateId) {
    form.indicators = [
      { nameZh: '', nameVi: '', nameEn: '', weight: 100, maxScore: 100, sortOrder: 1 },
    ];
    form.grades = [
      defaultGrade('A', '优秀', 'Xuất sắc', 'Excellent'),
      { level: 'D', nameZh: '待改进', nameVi: 'Cần cải thiện', nameEn: 'Needs improvement', minScore: 0, maxScore: 59.99, sortOrder: 2 },
    ];
    form.grades[0].minScore = 60;
    form.grades[0].sortOrder = 1;
  }
}

async function handleSave(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  if (form.indicators.length === 0) {
    ElMessage.warning(t('appraisal.template.form.indicatorHint'));
    return;
  }
  if (form.grades.length === 0) {
    ElMessage.warning(t('appraisal.template.form.gradeHint'));
    return;
  }
  saving.value = true;
  const payload = {
    code: form.code.trim(),
    nameZh: form.nameZh.trim(),
    nameVi: form.nameVi.trim(),
    nameEn: form.nameEn.trim() || undefined,
    descZh: form.descZh.trim() || undefined,
    descVi: form.descVi.trim() || undefined,
    descEn: form.descEn.trim() || undefined,
    maxScore: form.maxScore,
    status: form.status,
    remark: form.remark.trim() || undefined,
    indicators: form.indicators.map((item, index) => ({
      ...item,
      sortOrder: item.sortOrder ?? index + 1,
    })),
    grades: form.grades.map((item, index) => ({
      ...item,
      sortOrder: item.sortOrder ?? index + 1,
    })),
  };
  try {
    if (props.templateId) {
      const detail = await appraisalTemplateApi.update(props.templateId, {
        ...payload,
        version: form.version,
      });
      applyDetail(detail);
    } else {
      await appraisalTemplateApi.create(payload);
    }
    ElMessage.success(t('appraisal.template.message.saved'));
    emit('changed');
    visible.value = false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  } finally {
    saving.value = false;
  }
}

watch(
  () => [props.modelValue, props.templateId] as const,
  ([open]) => {
    if (!open) return;
    if (props.templateId) {
      void loadDetail();
    } else {
      resetForm();
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.indicator-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 8px 0 16px;
}

.weight-total {
  font-size: 13px;
  font-weight: 600;
}

.weight-total--ok {
  color: var(--el-color-success);
}

.weight-total--warn {
  color: var(--el-color-danger);
}
</style>