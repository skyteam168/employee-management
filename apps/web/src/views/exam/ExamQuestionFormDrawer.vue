<!--
  题目表单抽屉（M3-01）
  - 按题型动态呈现录入区：选择类（选项 + 正确答案）、判断（固定两项）、填空（按空答案）、
    简答（中越参考答案）、实操（评分表，分项合计必须等于题目分值）；
  - 选项键由顺序自动生成 A/B/C…，避免人工维护出现重复键；
  - 编辑为整体覆盖式提交，携带 version 做乐观锁（他人先改会提示冲突）。
-->
<template>
  <el-drawer
    :model-value="modelValue"
    :title="isEdit ? t('exam.question.form.editTitle') : t('exam.question.form.createTitle')"
    size="720px"
    destroy-on-close
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
  >
    <div v-loading="loading" class="question-form">
      <el-form ref="formRef" :model="form" label-width="140px" label-position="top">
        <el-row :gutter="12">
          <el-col :span="12">
            <el-form-item
              :label="t('exam.question.form.code')"
              :rules="[{ required: true, message: t('exam.question.form.code'), trigger: 'blur' }]"
              prop="code"
            >
              <el-input
                v-model="form.code"
                maxlength="32"
                :disabled="isEdit"
                placeholder="Q-2026-0001"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item
              :label="t('exam.question.form.type')"
              :rules="[{ required: true, message: t('exam.question.form.type'), trigger: 'change' }]"
              prop="type"
            >
              <el-select v-model="form.type" style="width: 100%" @change="handleTypeChange">
                <el-option
                  v-for="type in questionTypes"
                  :key="type"
                  :label="typeLabel(type)"
                  :value="type"
                />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item
          :label="t('exam.question.form.contentZh')"
          :rules="[{ required: true, message: t('exam.question.form.contentZh'), trigger: 'blur' }]"
          prop="contentZh"
        >
          <el-input v-model="form.contentZh" type="textarea" :rows="2" maxlength="4000" show-word-limit />
        </el-form-item>

        <!-- 题干配图（M3-10）：选图即上传，题目里只存 objectKey -->
        <el-form-item :label="t('exam.question.form.image.stem')">
          <div class="image-field">
            <input
              ref="imageInput"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              class="image-field__input"
              @change="onImagePicked"
            />
            <ExamImage v-if="form.imageKey" :image-key="form.imageKey" :max-height="140" />
            <div class="image-field__actions">
              <el-button
                plain
                :icon="Picture"
                :loading="uploadingKey === 'stem'"
                @click="pickImage(null)"
              >
                {{ form.imageKey ? t('exam.question.form.image.replace') : t('exam.question.form.image.pick') }}
              </el-button>
              <el-button v-if="form.imageKey" link type="danger" @click="form.imageKey = ''">
                {{ t('exam.question.form.image.clear') }}
              </el-button>
            </div>
            <div class="field-hint">{{ t('exam.question.form.image.hint') }}</div>
          </div>
        </el-form-item>

        <el-form-item
          :label="t('exam.question.form.contentVi')"
          :rules="[{ required: true, message: t('exam.question.form.contentVi'), trigger: 'blur' }]"
          prop="contentVi"
        >
          <el-input v-model="form.contentVi" type="textarea" :rows="2" maxlength="4000" show-word-limit />
        </el-form-item>

        <el-form-item :label="t('exam.question.form.contentEn')">
          <el-input v-model="form.contentEn" type="textarea" :rows="2" maxlength="4000" />
        </el-form-item>

        <el-row :gutter="12">
          <el-col :span="8">
            <el-form-item :label="t('exam.question.form.score')">
              <el-input-number v-model="form.score" :min="0.01" :max="1000" :step="1" :precision="2" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('exam.question.form.difficulty')">
              <el-select v-model="form.difficulty" style="width: 100%">
                <el-option
                  v-for="level in difficulties"
                  :key="level"
                  :label="t(`exam.question.difficulty.${level}`)"
                  :value="level"
                />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('exam.question.form.remark')">
              <el-input v-model="form.remark" maxlength="500" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="t('exam.question.form.knowledgePoints')">
          <el-select
            v-model="form.knowledgePointIds"
            multiple
            filterable
            clearable
            collapse-tags
            collapse-tags-tooltip
            :placeholder="t('exam.question.knowledgePointsPlaceholder')"
            style="width: 100%"
          >
            <el-option
              v-for="point in knowledgePoints"
              :key="point.id"
              :label="pointLabel(point)"
              :value="point.id"
              :disabled="!point.enabled && !form.knowledgePointIds.includes(point.id)"
            />
          </el-select>
        </el-form-item>

        <!-- 选择题 / 判断题：选项与正确答案 -->
        <template v-if="isChoiceLike">
          <el-divider content-position="left">{{ t('exam.question.form.option.title') }}</el-divider>
          <el-alert
            :title="choiceHint"
            type="info"
            :closable="false"
            show-icon
            class="form-alert"
          />
          <div v-for="(option, index) in form.options" :key="index" class="option-row">
            <div class="option-row__key">{{ optionKey(index) }}</div>
            <div class="option-row__body">
              <el-input v-model="option.textZh" :placeholder="t('exam.question.form.option.textZh')" />
              <el-input v-model="option.textVi" :placeholder="t('exam.question.form.option.textVi')" />
              <el-input v-model="option.textEn" :placeholder="t('exam.question.form.option.textEn')" />
              <div class="option-row__image">
                <ExamImage v-if="option.imageKey" :image-key="option.imageKey" :max-height="90" />
                <div class="image-field__actions">
                  <el-button
                    link
                    type="primary"
                    size="small"
                    :icon="Picture"
                    :loading="uploadingKey === `option-${index}`"
                    @click="pickImage(index)"
                  >
                    {{ option.imageKey ? t('exam.question.form.image.replace') : t('exam.question.form.image.option') }}
                  </el-button>
                  <el-button
                    v-if="option.imageKey"
                    link
                    type="danger"
                    size="small"
                    @click="option.imageKey = ''"
                  >
                    {{ t('exam.question.form.image.clear') }}
                  </el-button>
                </div>
              </div>
            </div>
            <div class="option-row__correct">
              <el-radio
                v-if="form.type !== 'MULTIPLE_CHOICE'"
                :model-value="singleCorrectKey"
                :value="optionKey(index)"
                @change="singleCorrectKey = optionKey(index)"
              >
                {{ t('exam.question.form.option.correct') }}
              </el-radio>
              <el-checkbox v-else v-model="option.isCorrect">
                {{ t('exam.question.form.option.correct') }}
              </el-checkbox>
              <el-button
                v-if="form.type !== 'TRUE_FALSE'"
                link
                type="danger"
                @click="removeOption(index)"
              >
                {{ t('exam.question.form.option.remove') }}
              </el-button>
            </div>
          </div>
          <el-button
            v-if="form.type !== 'TRUE_FALSE'"
            plain
            :icon="Plus"
            @click="addOption"
          >
            {{ t('exam.question.form.option.add') }}
          </el-button>
        </template>

        <!-- 填空题：按空顺序的标准答案 -->
        <template v-else-if="form.type === 'FILL_BLANK'">
          <el-divider content-position="left">{{ t('exam.question.form.fill.title') }}</el-divider>
          <div v-for="(_, index) in form.fillAnswers" :key="index" class="fill-row">
            <span class="fill-row__label">
              {{ t('exam.question.form.fill.label', { index: index + 1 }) }}
            </span>
            <el-input
              v-model="form.fillAnswers[index]"
              :placeholder="t('exam.question.form.fill.placeholder')"
              maxlength="200"
            />
            <el-button link type="danger" @click="removeFill(index)">
              {{ t('exam.question.form.fill.remove') }}
            </el-button>
          </div>
          <el-button plain :icon="Plus" @click="form.fillAnswers.push('')">
            {{ t('exam.question.form.fill.add') }}
          </el-button>
        </template>

        <!-- 简答题 / 分析题：中越参考答案（分析题即评分要点） -->
        <template v-else-if="form.type === 'SHORT_ANSWER' || form.type === 'ANALYSIS'">
          <el-divider content-position="left">{{ t('exam.question.form.answer.title') }}</el-divider>
          <el-form-item :label="t('exam.question.form.answer.zh')">
            <el-input v-model="form.answerZh" type="textarea" :rows="3" maxlength="4000" />
          </el-form-item>
          <el-form-item :label="t('exam.question.form.answer.vi')">
            <el-input v-model="form.answerVi" type="textarea" :rows="3" maxlength="4000" />
          </el-form-item>
        </template>

        <!-- 实操题：评分表 -->
        <template v-else-if="form.type === 'PRACTICAL'">
          <el-divider content-position="left">{{ t('exam.question.form.rubric.title') }}</el-divider>
          <el-alert
            :title="
              t('exam.question.form.rubric.total', {
                total: rubricTotal,
                score: form.score,
              })
            "
            :type="rubricMatched ? 'success' : 'warning'"
            :closable="false"
            show-icon
            class="form-alert"
          >
            <template v-if="!rubricMatched" #default>
              {{ t('exam.question.form.rubric.mismatch') }}
            </template>
          </el-alert>
          <div v-for="(rubric, index) in form.rubrics" :key="index" class="rubric-row">
            <div class="rubric-row__head">
              <span class="rubric-row__index">#{{ index + 1 }}</span>
              <el-input-number
                v-model="rubric.maxScore"
                :min="0.01"
                :max="1000"
                :precision="2"
                :step="1"
                size="small"
                :placeholder="t('exam.question.form.rubric.maxScore')"
              />
              <el-button link type="danger" @click="removeRubric(index)">
                {{ t('exam.question.form.rubric.remove') }}
              </el-button>
            </div>
            <el-input v-model="rubric.itemZh" :placeholder="t('exam.question.form.rubric.itemZh')" />
            <el-input v-model="rubric.itemVi" :placeholder="t('exam.question.form.rubric.itemVi')" />
            <el-input v-model="rubric.itemEn" :placeholder="t('exam.question.form.rubric.itemEn')" />
            <el-input
              v-model="rubric.criteriaZh"
              type="textarea"
              :rows="2"
              :placeholder="t('exam.question.form.rubric.criteriaZh')"
            />
            <el-input
              v-model="rubric.criteriaVi"
              type="textarea"
              :rows="2"
              :placeholder="t('exam.question.form.rubric.criteriaVi')"
            />
          </div>
          <el-button plain :icon="Plus" @click="addRubric">
            {{ t('exam.question.form.rubric.add') }}
          </el-button>
        </template>

        <el-divider content-position="left">{{ t('exam.question.form.analysis.title') }}</el-divider>
        <el-form-item :label="t('exam.question.form.analysis.zh')">
          <el-input v-model="form.analysisZh" type="textarea" :rows="2" maxlength="4000" />
        </el-form-item>
        <el-form-item :label="t('exam.question.form.analysis.vi')">
          <el-input v-model="form.analysisVi" type="textarea" :rows="2" maxlength="4000" />
        </el-form-item>
      </el-form>
    </div>

    <template #footer>
      <div class="drawer-footer">
        <el-button @click="emit('update:modelValue', false)">
          {{ t('exam.question.form.cancel') }}
        </el-button>
        <el-button type="primary" :loading="submitting" @click="submit">
          {{ t('exam.question.form.save') }}
        </el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 题目新增/编辑抽屉（M3-01）。
 * - 选项键按顺序生成（A/B/C…），后端再校验唯一与正确答案个数；
 * - 判断题固定两项（正确 / 错误），只能改文案不能增删；
 * - 实操评分表实时显示合计，保存前也会拦一道，避免提交必失败的请求。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import { Picture, Plus } from '@element-plus/icons-vue';
import ExamImage from './components/ExamImage.vue';
import type {
  ExamKnowledgePointItem,
  ExamQuestionDetail,
  ExamQuestionDifficulty,
  ExamQuestionType,
} from '@em/shared';
import {
  examKnowledgePointApi,
  examQuestionApi,
  type ExamQuestionOptionPayload,
  type ExamQuestionPayload,
  type ExamQuestionRubricPayload,
} from '@/api/exam';

const props = defineProps<{
  modelValue: boolean;
  /** 为空表示新增，否则为编辑的题目 id */
  questionId: string | null;
}>();

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void;
  (event: 'saved'): void;
}>();

const { t, locale } = useI18n();

/** 难度三档（M3-02） */
const difficulties: ExamQuestionDifficulty[] = ['EASY', 'MEDIUM', 'HARD'];

/** 知识点下拉：含停用的（编辑者题已引用时需要回显），停用项在选项里置灰 */
const knowledgePoints = ref<ExamKnowledgePointItem[]>([]);

/** 知识点标签按当前界面语言取名称 */
function pointLabel(point: { nameZh: string; nameVi: string; nameEn?: string | null }): string {
  const current = locale.value;
  if (current === 'vi-VN' && point.nameVi) return point.nameVi;
  if (current === 'en-US' && point.nameEn) return point.nameEn;
  return point.nameZh;
}

async function loadKnowledgePoints(): Promise<void> {
  try {
    knowledgePoints.value = await examKnowledgePointApi.list();
  } catch {
    knowledgePoints.value = [];
  }
}

const questionTypes: ExamQuestionType[] = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_BLANK',
  'SHORT_ANSWER',
  'ANALYSIS',
  'PRACTICAL',
];

interface OptionForm {
  textZh: string;
  textVi: string;
  textEn: string;
  /** M3-10：选项配图 objectKey（空串=无图） */
  imageKey: string;
  isCorrect: boolean;
}

interface RubricForm {
  itemZh: string;
  itemVi: string;
  itemEn: string;
  maxScore: number;
  criteriaZh: string;
  criteriaVi: string;
}

interface QuestionForm {
  code: string;
  type: ExamQuestionType;
  contentZh: string;
  contentVi: string;
  contentEn: string;
  /** M3-10：题干配图 objectKey（空串=无图） */
  imageKey: string;
  score: number;
  remark: string;
  /** M3-02：难度与知识点标签 */
  difficulty: ExamQuestionDifficulty;
  knowledgePointIds: string[];
  options: OptionForm[];
  fillAnswers: string[];
  answerZh: string;
  answerVi: string;
  rubrics: RubricForm[];
  analysisZh: string;
  analysisVi: string;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const formRef = ref();
const loading = ref(false);
const submitting = ref(false);
/** M3-10：正在上传的图片位（stem / option-<index>） */
const uploadingKey = ref('');
const imageInput = ref<HTMLInputElement>();
/** null=题干图，否则为选项下标 */
const imageTarget = ref<number | null>(null);
const version = ref(1);
/** 单选 / 判断题的正确选项键 */
const singleCorrectKey = ref('A');

const isEdit = computed(() => Boolean(props.questionId));
const isChoiceLike = computed(
  () =>
    form.type === 'SINGLE_CHOICE' ||
    form.type === 'MULTIPLE_CHOICE' ||
    form.type === 'TRUE_FALSE',
);

const form = reactive<QuestionForm>(emptyForm());

function emptyForm(): QuestionForm {
  return {
    code: '',
    type: 'SINGLE_CHOICE',
    contentZh: '',
    contentVi: '',
    contentEn: '',
    imageKey: '',
    score: 5,
    remark: '',
    difficulty: 'MEDIUM',
    knowledgePointIds: [],
    options: [blankOption(), blankOption(), blankOption(), blankOption()],
    fillAnswers: [''],
    answerZh: '',
    answerVi: '',
    rubrics: [blankRubric()],
    analysisZh: '',
    analysisVi: '',
  };
}

function blankOption(): OptionForm {
  return { textZh: '', textVi: '', textEn: '', imageKey: '', isCorrect: false };
}

function blankRubric(): RubricForm {
  return { itemZh: '', itemVi: '', itemEn: '', maxScore: 5, criteriaZh: '', criteriaVi: '' };
}

function optionKey(index: number): string {
  return LETTERS[index] ?? String(index + 1);
}

function typeLabel(type: ExamQuestionType): string {
  return t(`exam.question.type.${type}`);
}

/** M3-10：选图即上传，成功后只记 objectKey */
function pickImage(index: number | null): void {
  imageTarget.value = index;
  imageInput.value?.click();
}

async function onImagePicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    ElMessage.warning(t('exam.question.form.image.tooLarge'));
    return;
  }
  const index = imageTarget.value;
  uploadingKey.value = index === null ? 'stem' : `option-${index}`;
  try {
    const result = await examQuestionApi.uploadImage(file);
    if (index === null) form.imageKey = result.objectKey;
    else if (form.options[index]) form.options[index].imageKey = result.objectKey;
    ElMessage.success(t('exam.question.form.image.uploaded'));
  } finally {
    uploadingKey.value = '';
    imageTarget.value = null;
  }
}

const choiceHint = computed(() => {
  if (form.type === 'SINGLE_CHOICE') return t('exam.question.form.option.singleHint');
  if (form.type === 'MULTIPLE_CHOICE') return t('exam.question.form.option.multipleHint');
  return t('exam.question.form.option.trueFalseHint');
});

const rubricTotal = computed(() =>
  Number(form.rubrics.reduce((acc, item) => acc + (Number(item.maxScore) || 0), 0).toFixed(2)),
);

const rubricMatched = computed(() => Math.abs(rubricTotal.value - form.score) <= 0.011);

function resetForm(): void {
  Object.assign(form, emptyForm());
  singleCorrectKey.value = 'A';
  version.value = 1;
}

function fillForm(detail: ExamQuestionDetail): void {
  Object.assign(form, {
    code: detail.code,
    type: detail.type,
    contentZh: detail.contentZh,
    contentVi: detail.contentVi,
    contentEn: detail.contentEn ?? '',
    imageKey: detail.imageKey ?? '',
    score: detail.score,
    remark: detail.remark ?? '',
    difficulty: detail.difficulty,
    knowledgePointIds: detail.knowledgePoints.map((point) => point.id),
    options:
      detail.options.length > 0
        ? detail.options.map((item) => ({
            textZh: item.textZh,
            textVi: item.textVi,
            textEn: item.textEn ?? '',
            imageKey: item.imageKey ?? '',
            isCorrect: item.isCorrect,
          }))
        : [blankOption(), blankOption()],
    fillAnswers: detail.fillAnswers.length > 0 ? [...detail.fillAnswers] : [''],
    answerZh: detail.answerZh ?? '',
    answerVi: detail.answerVi ?? '',
    rubrics:
      detail.rubrics.length > 0
        ? detail.rubrics.map((item) => ({
            itemZh: item.itemZh,
            itemVi: item.itemVi,
            itemEn: item.itemEn ?? '',
            maxScore: item.maxScore,
            criteriaZh: item.criteriaZh ?? '',
            criteriaVi: item.criteriaVi ?? '',
          }))
        : [blankRubric()],
    analysisZh: detail.analysisZh ?? '',
    analysisVi: detail.analysisVi ?? '',
  });
  const correctIndex = detail.options.findIndex((item) => item.isCorrect);
  singleCorrectKey.value = optionKey(correctIndex >= 0 ? correctIndex : 0);
  version.value = detail.version;
}

async function load(): Promise<void> {
  resetForm();
  void loadKnowledgePoints();
  if (!props.questionId) return;
  loading.value = true;
  try {
    const detail = await examQuestionApi.detail(props.questionId);
    fillForm(detail);
  } catch {
    ElMessage.error(t('exam.question.message.detailFailed'));
    emit('update:modelValue', false);
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) void load();
  },
);

/** 换题型时重建该题型的录入结构，避免上一题型的选项/评分表带过来 */
function handleTypeChange(next: ExamQuestionType): void {
  if (next === 'TRUE_FALSE') {
    form.options = [
      { textZh: '正确', textVi: 'Đúng', textEn: 'Correct', imageKey: '', isCorrect: true },
      { textZh: '错误', textVi: 'Sai', textEn: 'Incorrect', imageKey: '', isCorrect: false },
    ];
    singleCorrectKey.value = 'A';
  } else if (next === 'SINGLE_CHOICE' || next === 'MULTIPLE_CHOICE') {
    if (form.options.length < 3) {
      form.options = [blankOption(), blankOption(), blankOption(), blankOption()];
    }
    singleCorrectKey.value = 'A';
  }
  if (next === 'PRACTICAL' && form.rubrics.length === 0) {
    form.rubrics = [blankRubric()];
  }
  if (next === 'FILL_BLANK' && form.fillAnswers.length === 0) {
    form.fillAnswers = [''];
  }
}

function addOption(): void {
  if (form.options.length >= 26) return;
  form.options.push(blankOption());
}

function removeOption(index: number): void {
  if (form.options.length <= 2) return;
  form.options.splice(index, 1);
  if (singleCorrectKey.value === optionKey(index)) singleCorrectKey.value = 'A';
}

function removeFill(index: number): void {
  if (form.fillAnswers.length <= 1) {
    form.fillAnswers = [''];
    return;
  }
  form.fillAnswers.splice(index, 1);
}

function addRubric(): void {
  if (form.rubrics.length >= 50) return;
  form.rubrics.push(blankRubric());
}

function removeRubric(index: number): void {
  if (form.rubrics.length <= 1) {
    form.rubrics = [blankRubric()];
    return;
  }
  form.rubrics.splice(index, 1);
}

/** 提交前的业务校验：与后端规则一致，避免打一次必失败的请求 */
function validate(): string | null {
  if (!form.code.trim() || !form.contentZh.trim() || !form.contentVi.trim()) {
    return t('exam.question.message.required');
  }
  if (isChoiceLike.value) {
    if (form.type === 'TRUE_FALSE' && form.options.length !== 2) {
      return t('exam.question.form.option.trueFalseHint');
    }
    if (form.type !== 'TRUE_FALSE' && form.options.length < 2) {
      return t('exam.question.form.option.singleHint');
    }
    if (form.type === 'MULTIPLE_CHOICE') {
      const correct = form.options.filter((item) => item.isCorrect).length;
      if (form.options.length < 3 || correct < 2) {
        return t('exam.question.form.option.multipleHint');
      }
    }
    const empty = form.options.some((item) => !item.textZh.trim() || !item.textVi.trim());
    if (empty) return t('exam.question.form.option.title');
  }
  if (form.type === 'FILL_BLANK') {
    const filled = form.fillAnswers.filter((item) => item.trim() !== '');
    if (filled.length === 0) return t('exam.question.form.fill.title');
  }
  if (
    (form.type === 'SHORT_ANSWER' || form.type === 'ANALYSIS') &&
    (!form.answerZh.trim() || !form.answerVi.trim())
  ) {
    return t('exam.question.form.answer.title');
  }
  if (form.type === 'PRACTICAL') {
    if (form.rubrics.length === 0) return t('exam.question.form.rubric.title');
    const emptyItem = form.rubrics.some((item) => !item.itemZh.trim() || !item.itemVi.trim());
    if (emptyItem) return t('exam.question.form.rubric.title');
    if (!rubricMatched.value) return t('exam.question.form.rubric.mismatch');
  }
  return null;
}

function buildPayload(): ExamQuestionPayload {
  const payload: ExamQuestionPayload = {
    code: form.code.trim(),
    type: form.type,
    contentZh: form.contentZh.trim(),
    contentVi: form.contentVi.trim(),
    contentEn: form.contentEn.trim() || undefined,
    imageKey: form.imageKey || null,
    score: form.score,
    remark: form.remark.trim() || undefined,
    difficulty: form.difficulty,
    knowledgePointIds: form.knowledgePointIds,
    analysisZh: form.analysisZh.trim() || undefined,
    analysisVi: form.analysisVi.trim() || undefined,
  };
  if (isChoiceLike.value) {
    const options: ExamQuestionOptionPayload[] = form.options.map((item, index) => ({
      key: optionKey(index),
      textZh: item.textZh.trim(),
      textVi: item.textVi.trim(),
      textEn: item.textEn.trim() || undefined,
      imageKey: item.imageKey || null,
      isCorrect:
        form.type === 'MULTIPLE_CHOICE' ? item.isCorrect : optionKey(index) === singleCorrectKey.value,
      sortOrder: index + 1,
    }));
    payload.options = options;
  }
  if (form.type === 'FILL_BLANK') {
    payload.fillAnswers = form.fillAnswers.map((item) => item.trim()).filter((item) => item !== '');
  }
  if (form.type === 'SHORT_ANSWER' || form.type === 'ANALYSIS') {
    payload.answerZh = form.answerZh.trim();
    payload.answerVi = form.answerVi.trim();
  }
  if (form.type === 'PRACTICAL') {
    const rubrics: ExamQuestionRubricPayload[] = form.rubrics.map((item, index) => ({
      itemZh: item.itemZh.trim(),
      itemVi: item.itemVi.trim(),
      itemEn: item.itemEn.trim() || undefined,
      maxScore: Number(item.maxScore),
      criteriaZh: item.criteriaZh.trim() || undefined,
      criteriaVi: item.criteriaVi.trim() || undefined,
      sortOrder: index + 1,
    }));
    payload.rubrics = rubrics;
  }
  return payload;
}

async function submit(): Promise<void> {
  const error = validate();
  if (error) {
    ElMessage.warning(error);
    return;
  }
  submitting.value = true;
  try {
    const payload = buildPayload();
    if (props.questionId) {
      await examQuestionApi.update(props.questionId, { ...payload, version: version.value });
      ElMessage.success(t('exam.question.message.updated'));
    } else {
      await examQuestionApi.create(payload);
      ElMessage.success(t('exam.question.message.created'));
    }
    emit('saved');
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.question-form {
  padding-right: 6px;
}

.form-alert {
  margin-bottom: 10px;
}

.option-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  margin-bottom: 8px;
}

.option-row__key {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}

.option-row__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* M3-10：题干 / 选项配图 */
.image-field {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.image-field__input {
  display: none;
}

.image-field__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.option-row__image {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.option-row__correct {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  flex: none;
}

.fill-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.fill-row__label {
  width: 96px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.rubric-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  margin-bottom: 10px;
}

.rubric-row__head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.rubric-row__index {
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>