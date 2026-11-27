<!--
  试卷表单抽屉（M3-03）
  - 两种组卷方式共用一张表单：MANUAL 手动挑题并逐题定本卷分值；RANDOM 按规则（题型/难度/知识点 + 数量 + 每题分值）抽题；
  - 总分不由人工填写：手动卷 = 各题分值合计，随机卷 = Σ(规则数量 × 每题分值)，保存时后端再算一遍；
  - 及格线、时长在客户端先校验，服务端仍会复核（及格线 ≤ 总分）；
  - 编辑为整体覆盖式提交并携带 version 做乐观锁；已发布卷不可编辑（列表上先撤回）。
-->
<template>
  <el-drawer
    :model-value="modelValue"
    :title="isEdit ? t('exam.paper.form.editTitle') : t('exam.paper.form.createTitle')"
    size="860px"
    destroy-on-close
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
  >
    <div v-loading="loading" class="paper-form">
      <el-form ref="formRef" :model="form" label-width="140px" label-position="top">
        <el-row :gutter="12">
          <el-col :span="10">
            <el-form-item
              :label="t('exam.paper.form.code')"
              prop="code"
              :rules="[{ required: true, message: t('exam.paper.form.code'), trigger: 'blur' }]"
            >
              <el-input v-model="form.code" maxlength="32" placeholder="P-2026-0001" />
              <div class="field-hint">{{ t('exam.paper.form.codeHint') }}</div>
            </el-form-item>
          </el-col>
          <el-col :span="14">
            <el-form-item :label="t('exam.paper.form.mode')">
              <el-radio-group v-model="form.mode" :disabled="isEdit">
                <el-radio-button value="MANUAL">{{ t('exam.paper.mode.MANUAL') }}</el-radio-button>
                <el-radio-button value="RANDOM">{{ t('exam.paper.mode.RANDOM') }}</el-radio-button>
              </el-radio-group>
              <div v-if="isEdit" class="field-hint">{{ t('exam.paper.form.modeLocked') }}</div>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="12">
          <el-col :span="12">
            <el-form-item
              :label="t('exam.paper.form.titleZh')"
              prop="titleZh"
              :rules="[
                { required: true, message: t('exam.paper.form.titleZh'), trigger: 'blur' },
              ]"
            >
              <el-input v-model="form.titleZh" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item
              :label="t('exam.paper.form.titleVi')"
              prop="titleVi"
              :rules="[
                { required: true, message: t('exam.paper.form.titleVi'), trigger: 'blur' },
              ]"
            >
              <el-input v-model="form.titleVi" maxlength="120" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="12">
          <el-col :span="10">
            <el-form-item :label="t('exam.paper.form.titleEn')">
              <el-input v-model="form.titleEn" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="7">
            <el-form-item :label="t('exam.paper.form.passScore')">
              <el-input-number
                v-model="form.passScore"
                :min="0.5"
                :max="totalScore || 100"
                :step="0.5"
                :precision="2"
                controls-position="right"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>
          <el-col :span="7">
            <el-form-item :label="t('exam.paper.form.durationMinutes')">
              <el-input-number
                v-model="form.durationMinutes"
                :min="1"
                :max="600"
                :step="5"
                controls-position="right"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="t('exam.paper.form.remark')">
          <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="255" show-word-limit />
        </el-form-item>
      </el-form>

      <!-- 手动组卷：选题 + 逐题分值 -->
      <template v-if="form.mode === 'MANUAL'">
        <div class="section-head">
          <span class="section-title">{{ t('exam.paper.form.questions') }}</span>
          <div class="section-actions">
            <span class="field-hint">{{ t('exam.paper.form.pickHint') }}</span>
            <el-button size="small" :icon="Plus" @click="openPicker">
              {{ t('exam.paper.form.pickQuestions') }}
            </el-button>
          </div>
        </div>
        <el-table :data="form.questions" size="small" border row-key="questionId">
          <el-table-column type="index" width="52" label="#" />
          <el-table-column prop="code" :label="t('exam.paper.table.code')" width="132" />
          <el-table-column :label="t('exam.paper.table.title')" min-width="220">
            <template #default="{ row }">
              <div class="content-zh">{{ row.contentZh }}</div>
              <div class="content-vi">{{ row.contentVi }}</div>
            </template>
          </el-table-column>
          <el-table-column :label="t('exam.paper.form.score')" width="140">
            <template #default="{ row }">
              <el-input-number
                v-model="row.score"
                :min="0.01"
                :max="100"
                :step="0.5"
                :precision="2"
                size="small"
                controls-position="right"
                style="width: 100%"
              />
            </template>
          </el-table-column>
          <el-table-column :label="t('exam.paper.table.actions')" width="80">
            <template #default="{ $index }">
              <el-button link type="danger" @click="removeQuestion($index)">
                {{ t('exam.paper.form.remove') }}
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </template>

      <!-- 随机组卷：规则表 + 试算 -->
      <template v-else>
        <div class="section-head">
          <span class="section-title">{{ t('exam.paper.form.rules') }}</span>
          <div class="section-actions">
            <span class="field-hint">{{ t('exam.paper.form.rulesHint') }}</span>
            <el-button size="small" :loading="previewing" @click="runPreview">
              {{ t('exam.paper.action.preview') }}
            </el-button>
            <el-button size="small" type="primary" :icon="Plus" @click="addRule">
              {{ t('exam.paper.action.addRule') }}
            </el-button>
          </div>
        </div>
        <el-table :data="form.rules" size="small" border>
          <el-table-column type="index" width="52" label="#" />
          <el-table-column :label="t('exam.paper.form.ruleType')" width="150">
            <template #default="{ row }">
              <el-select v-model="row.type" clearable :placeholder="t('exam.paper.form.anyType')" size="small">
                <el-option
                  v-for="type in questionTypes"
                  :key="type"
                  :label="typeLabel(type)"
                  :value="type"
                />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column :label="t('exam.paper.form.ruleDifficulty')" width="130">
            <template #default="{ row }">
              <el-select
                v-model="row.difficulty"
                clearable
                :placeholder="t('exam.paper.form.anyDifficulty')"
                size="small"
              >
                <el-option
                  v-for="level in difficulties"
                  :key="level"
                  :label="t(`exam.question.difficulty.${level}`)"
                  :value="level"
                />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column :label="t('exam.paper.form.ruleKp')" min-width="170">
            <template #default="{ row }">
              <el-select
                v-model="row.knowledgePointId"
                clearable
                :placeholder="t('exam.paper.form.anyKp')"
                size="small"
              >
                <el-option
                  v-for="kp in knowledgePoints"
                  :key="kp.id"
                  :label="kp.nameZh"
                  :value="kp.id"
                />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column :label="t('exam.paper.form.ruleCount')" width="120">
            <template #default="{ row }">
              <el-input-number
                v-model="row.count"
                :min="1"
                :max="200"
                size="small"
                controls-position="right"
                style="width: 100%"
              />
            </template>
          </el-table-column>
          <el-table-column :label="t('exam.paper.form.ruleScore')" width="120">
            <template #default="{ row }">
              <el-input-number
                v-model="row.score"
                :min="0.01"
                :max="100"
                :step="0.5"
                :precision="2"
                size="small"
                controls-position="right"
                style="width: 100%"
              />
            </template>
          </el-table-column>
          <el-table-column :label="t('exam.paper.table.actions')" width="78">
            <template #default="{ $index }">
              <el-button link type="danger" @click="form.rules.splice($index, 1)">
                {{ t('exam.paper.form.remove') }}
              </el-button>
            </template>
          </el-table-column>
        </el-table>

        <el-alert
          v-if="preview"
          class="preview-alert"
          :type="preview.ok ? 'success' : 'warning'"
          :closable="false"
          show-icon
          :title="
            preview.ok
              ? t('exam.paper.form.previewOk', {
                  count: preview.totalQuestions,
                  score: preview.totalScore,
                })
              : t('exam.paper.form.previewFail', { message: preview.message ?? '' })
          "
        />
      </template>

      <div class="summary-bar">
        <span>{{ t('exam.paper.form.totalScore', { total: totalScore }) }}</span>
        <span>{{ t('exam.paper.form.questionCount', { count: questionCount }) }}</span>
      </div>
    </div>

    <template #footer>
      <div class="drawer-footer">
        <el-button @click="close">{{ t('exam.paper.form.cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="submit">
          {{ t('exam.paper.form.save') }}
        </el-button>
      </div>
    </template>

    <!-- 选题弹窗：只列已发布题目 -->
    <el-dialog v-model="pickerVisible" :title="t('exam.paper.form.pickQuestions')" width="820px" append-to-body>
      <div class="picker-head">
        <el-input
          v-model="pickerKeyword"
          clearable
          :placeholder="t('exam.paper.filter.keywordPlaceholder')"
          style="width: 280px"
        />
        <span class="field-hint">{{ t('exam.paper.form.pickHint') }}</span>
      </div>
      <el-table
        :data="pickerRows"
        size="small"
        border
        height="400px"
        @selection-change="onPickSelection"
      >
        <el-table-column type="selection" width="46" :selectable="pickSelectable" />
        <el-table-column prop="code" :label="t('exam.paper.table.code')" width="132" />
        <el-table-column :label="t('exam.paper.table.title')" min-width="260">
          <template #default="{ row }">
            <div class="content-zh">{{ row.contentZh }}</div>
            <div class="content-vi">{{ row.contentVi }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.paper.table.mode')" width="120">
          <template #default="{ row }">{{ typeLabel(row.type) }}</template>
        </el-table-column>
        <el-table-column prop="score" :label="t('exam.paper.form.score')" width="90" />
      </el-table>
      <template #footer>
        <el-button @click="pickerVisible = false">{{ t('exam.paper.form.cancel') }}</el-button>
        <el-button type="primary" :disabled="!pickSelection.length" @click="confirmPick">
          {{ t('exam.paper.form.pickQuestions') }}
        </el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 试卷表单抽屉：新建 / 编辑共用。
 * - 打开时并行拉取知识点与已发布题目；新建时自动取下一个编号；
 * - 手动卷逐题分值可改（默认取题库分值），随机卷规则可试算后再保存。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Plus } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import type {
  ExamKnowledgePointItem,
  ExamPaperDetail,
  ExamPaperMode,
  ExamPaperPreviewResult,
  ExamQuestionDifficulty,
  ExamQuestionListItem,
  ExamQuestionType,
} from '@em/shared';
import {
  examKnowledgePointApi,
  examPaperApi,
  examQuestionApi,
  type ExamPaperPayload,
  type ExamPaperRulePayload,
} from '@/api/exam';

const props = defineProps<{ modelValue: boolean; paperId?: string | null }>();
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  saved: [];
}>();

const { t } = useI18n();

const formRef = ref();
const loading = ref(false);
const saving = ref(false);
const previewing = ref(false);
const preview = ref<ExamPaperPreviewResult | null>(null);

const knowledgePoints = ref<ExamKnowledgePointItem[]>([]);
const publishedQuestions = ref<ExamQuestionListItem[]>([]);

const pickerVisible = ref(false);
const pickerKeyword = ref('');
const pickSelection = ref<ExamQuestionListItem[]>([]);

const questionTypes: ExamQuestionType[] = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_BLANK',
  'SHORT_ANSWER',
  'ANALYSIS',
  'PRACTICAL',
];
const difficulties: ExamQuestionDifficulty[] = ['EASY', 'MEDIUM', 'HARD'];

interface QuestionRow {
  questionId: string;
  code: string;
  type: ExamQuestionType;
  contentZh: string;
  contentVi: string;
  score: number;
}

interface RuleRow {
  type: string;
  difficulty: string;
  knowledgePointId: string;
  count: number;
  score: number;
}

const form = reactive<{
  code: string;
  titleZh: string;
  titleVi: string;
  titleEn: string;
  mode: ExamPaperMode;
  passScore: number;
  durationMinutes: number;
  remark: string;
  version: number;
  questions: QuestionRow[];
  rules: RuleRow[];
}>({
  code: '',
  titleZh: '',
  titleVi: '',
  titleEn: '',
  mode: 'MANUAL',
  passScore: 6,
  durationMinutes: 60,
  remark: '',
  version: 1,
  questions: [],
  rules: [],
});

const isEdit = computed(() => Boolean(props.paperId));

const totalScore = computed(() => {
  const sum =
    form.mode === 'MANUAL'
      ? form.questions.reduce((acc, row) => acc + (Number(row.score) || 0), 0)
      : form.rules.reduce(
          (acc, row) => acc + (Number(row.count) || 0) * (Number(row.score) || 0),
          0,
        );
  return Number(sum.toFixed(2));
});

const questionCount = computed(() =>
  form.mode === 'MANUAL'
    ? form.questions.length
    : form.rules.reduce((acc, row) => acc + (Number(row.count) || 0), 0),
);

const pickerRows = computed(() => {
  const keyword = pickerKeyword.value.trim().toLowerCase();
  if (!keyword) return publishedQuestions.value;
  return publishedQuestions.value.filter(
    (row) =>
      row.code.toLowerCase().includes(keyword) ||
      row.contentZh.toLowerCase().includes(keyword) ||
      row.contentVi.toLowerCase().includes(keyword),
  );
});

function typeLabel(type: string): string {
  return t(`exam.question.type.${type}`);
}

function resetForm(): void {
  form.code = '';
  form.titleZh = '';
  form.titleVi = '';
  form.titleEn = '';
  form.mode = 'MANUAL';
  form.passScore = 6;
  form.durationMinutes = 60;
  form.remark = '';
  form.version = 1;
  form.questions = [];
  form.rules = [];
  preview.value = null;
}

function fill(detail: ExamPaperDetail): void {
  form.code = detail.code;
  form.titleZh = detail.titleZh;
  form.titleVi = detail.titleVi;
  form.titleEn = detail.titleEn ?? '';
  form.mode = detail.mode;
  form.passScore = detail.passScore;
  form.durationMinutes = detail.durationMinutes;
  form.remark = detail.remark ?? '';
  form.version = detail.version;
  form.questions = detail.questions.map((row) => ({
    questionId: row.questionId,
    code: row.code,
    type: row.type,
    contentZh: row.contentZh,
    contentVi: row.contentVi,
    score: row.score,
  }));
  form.rules = detail.rules.map((row) => ({
    type: row.type ?? '',
    difficulty: row.difficulty ?? '',
    knowledgePointId: row.knowledgePointId ?? '',
    count: row.count,
    score: row.score,
  }));
  preview.value = null;
}

async function loadPublishedQuestions(): Promise<ExamQuestionListItem[]> {
  // 后端 pageSize 上限 100，按页拉取已发布题目（最多 10 页，足够全厂题库使用）
  const all: ExamQuestionListItem[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const result = await examQuestionApi.list({ status: 'PUBLISHED', pageSize: 100, page });
    all.push(...result.items);
    if (all.length >= result.total || !result.items.length) break;
  }
  return all;
}

async function init(): Promise<void> {
  loading.value = true;
  try {
    const [kps, questions] = await Promise.all([
      examKnowledgePointApi.list({ enabled: true }),
      loadPublishedQuestions(),
    ]);
    knowledgePoints.value = kps;
    publishedQuestions.value = questions;

    if (props.paperId) {
      fill(await examPaperApi.detail(props.paperId));
    } else {
      resetForm();
      try {
        form.code = await examPaperApi.nextCode();
      } catch {
        ElMessage.warning(t('exam.paper.message.codeFailed'));
      }
    }
  } catch {
    ElMessage.error(t('exam.paper.message.detailFailed'));
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) void init();
  },
);

function close(): void {
  emit('update:modelValue', false);
}

function openPicker(): void {
  pickerKeyword.value = '';
  pickSelection.value = [];
  pickerVisible.value = true;
}

function pickSelectable(row: ExamQuestionListItem): boolean {
  return !form.questions.some((item) => item.questionId === row.id);
}

function onPickSelection(rows: ExamQuestionListItem[]): void {
  pickSelection.value = rows;
}

function confirmPick(): void {
  for (const row of pickSelection.value) {
    if (form.questions.some((item) => item.questionId === row.id)) continue;
    form.questions.push({
      questionId: row.id,
      code: row.code,
      type: row.type,
      contentZh: row.contentZh,
      contentVi: row.contentVi,
      score: row.score > 0 ? row.score : 5,
    });
  }
  pickerVisible.value = false;
}

function removeQuestion(index: number): void {
  form.questions.splice(index, 1);
}

function addRule(): void {
  form.rules.push({
    type: '',
    difficulty: '',
    knowledgePointId: '',
    count: 1,
    score: 5,
  });
  preview.value = null;
}

function buildRules(): ExamPaperRulePayload[] {
  return form.rules.map((row, index) => ({
    type: (row.type || undefined) as ExamQuestionType | undefined,
    difficulty: (row.difficulty || undefined) as ExamQuestionDifficulty | undefined,
    knowledgePointId: row.knowledgePointId || undefined,
    count: row.count,
    score: row.score,
    sortOrder: index + 1,
  }));
}

async function runPreview(): Promise<void> {
  if (!form.rules.length) {
    ElMessage.warning(t('exam.paper.form.emptyRules'));
    return;
  }
  previewing.value = true;
  try {
    preview.value = await examPaperApi.preview(buildRules());
  } finally {
    previewing.value = false;
  }
}

function buildPayload(): ExamPaperPayload {
  const payload: ExamPaperPayload = {
    code: form.code.trim(),
    titleZh: form.titleZh.trim(),
    titleVi: form.titleVi.trim(),
    titleEn: form.titleEn.trim() || undefined,
    mode: form.mode,
    passScore: form.passScore,
    durationMinutes: form.durationMinutes,
    remark: form.remark.trim() || undefined,
  };
  if (form.mode === 'MANUAL') {
    payload.questions = form.questions.map((row, index) => ({
      questionId: row.questionId,
      score: row.score,
      sortOrder: index + 1,
    }));
  } else {
    payload.rules = buildRules();
  }
  return payload;
}

async function submit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;

  if (form.mode === 'MANUAL' && !form.questions.length) {
    ElMessage.warning(t('exam.paper.form.emptyQuestions'));
    return;
  }
  if (form.mode === 'RANDOM' && !form.rules.length) {
    ElMessage.warning(t('exam.paper.form.emptyRules'));
    return;
  }
  if (totalScore.value <= 0) {
    ElMessage.warning(t('exam.paper.message.required'));
    return;
  }
  if (form.passScore <= 0 || form.passScore > totalScore.value) {
    ElMessage.warning(t('exam.paper.message.passScoreInvalid', { total: totalScore.value }));
    return;
  }

  saving.value = true;
  try {
    const payload = buildPayload();
    if (isEdit.value && props.paperId) {
      await examPaperApi.update(props.paperId, { ...payload, version: form.version });
      ElMessage.success(t('exam.paper.message.updated'));
    } else {
      await examPaperApi.create(payload);
      ElMessage.success(t('exam.paper.message.created'));
    }
    emit('saved');
    emit('update:modelValue', false);
  } catch {
    // http 层已按错误码提示（编号重复 / 题量不足 / 版本冲突等）
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.paper-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 4px 0 8px;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
}

.section-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.content-zh {
  font-size: 13px;
  line-height: 1.4;
}

.content-vi {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
}

.preview-alert {
  margin-top: 8px;
}

.summary-bar {
  display: flex;
  gap: 24px;
  margin-top: 10px;
  padding: 8px 12px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  font-size: 13px;
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.picker-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}
</style>