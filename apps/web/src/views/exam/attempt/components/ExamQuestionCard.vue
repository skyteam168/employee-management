<!--
  单题作答卡片（M3-05）：按题型渲染控件，只吃答题端白名单字段（无 isCorrect / 解析 / 参考答案）。
  - 单选 / 判断：点选即答，不允许取消（服务端 keys 必须非空）；
  - 多选：至少保留 1 项；
  - 填空：按空数渲染输入框；
  - 简答：多行文本；
  - 实操：只提示由考官现场评分，不产生答案。
-->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { Flag, Star } from '@element-plus/icons-vue';
import type { ExamAnswerQuestionItem } from '@em/shared';
import { optionText, padFills, stemText, type AnswerValue } from '../answer-utils';

const props = defineProps<{
  question: ExamAnswerQuestionItem;
  index: number;
  value: AnswerValue;
  flagged: boolean;
  readonly?: boolean;
}>();

const emit = defineEmits<{
  (event: 'update:value', value: AnswerValue): void;
  (event: 'toggle-flag'): void;
}>();

const { t, locale } = useI18n();

const typeLabel = computed(() => t(`exam.question.type.${props.question.type}`));
const stem = computed(() => stemText(props.question, locale.value));

/** 单选 / 判断：radio 绑定单个键；多选：checkbox 绑定数组 */
const singleKey = computed<string>({
  get: () => props.value.keys?.[0] ?? '',
  set: (key) => emit('update:value', { keys: key ? [key] : [] }),
});
const multiKeys = computed<string[]>({
  get: () => props.value.keys ?? [],
  set: (keys) => {
    // 取消最后一项时不生效，避免服务端「keys 必须非空」
    if (!keys.length) return;
    emit('update:value', { keys });
  },
});
const fills = computed<string[]>(() => padFills(props.value.fills ?? [], props.question.fillCount));
const shortText = computed<string>({
  get: () => props.value.text ?? '',
  set: (text) => emit('update:value', { text }),
});

function setFill(index: number, text: string): void {
  const next = [...fills.value];
  next[index] = text;
  emit('update:value', { fills: next });
}
</script>

<template>
  <section :id="`q-${question.paperQuestionId}`" class="q-card" :class="{ 'is-flagged': flagged }">
    <header class="q-card__head">
      <div class="q-card__no">{{ index }}</div>
      <div class="q-card__meta">
        <el-tag size="small" effect="plain">{{ typeLabel }}</el-tag>
        <span class="q-card__score">{{ t('examAttempt.session.score', { score: question.score }) }}</span>
      </div>
      <el-button
        v-if="!readonly"
        link
        :type="flagged ? 'warning' : 'info'"
        :icon="Flag"
        @click="emit('toggle-flag')"
      >
        {{ flagged ? t('examAttempt.session.unflag') : t('examAttempt.session.flag') }}
      </el-button>
    </header>

    <p class="q-card__stem">{{ stem }}</p>

    <!-- 单选 / 判断 -->
    <el-radio-group
      v-if="question.type === 'SINGLE_CHOICE' || question.type === 'TRUE_FALSE'"
      v-model="singleKey"
      class="q-card__options"
      :disabled="readonly"
    >
      <el-radio v-for="option in question.options" :key="option.key" :value="option.key" border>
        <span class="q-card__key">{{ option.key }}</span>
        <span>{{ optionText(option, locale) }}</span>
      </el-radio>
    </el-radio-group>

    <!-- 多选 -->
    <el-checkbox-group
      v-else-if="question.type === 'MULTIPLE_CHOICE'"
      v-model="multiKeys"
      class="q-card__options"
      :disabled="readonly"
    >
      <el-checkbox v-for="option in question.options" :key="option.key" :value="option.key" border>
        <span class="q-card__key">{{ option.key }}</span>
        <span>{{ optionText(option, locale) }}</span>
      </el-checkbox>
    </el-checkbox-group>

    <!-- 填空 -->
    <div v-else-if="question.type === 'FILL_BLANK'" class="q-card__fills">
      <div v-for="(_, index2) in fills" :key="index2" class="q-card__fill">
        <span class="q-card__fill-no">{{ t('examAttempt.session.blankNo', { no: index2 + 1 }) }}</span>
        <el-input
          :model-value="fills[index2]"
          :disabled="readonly"
          clearable
          :placeholder="t('examAttempt.session.fillPlaceholder')"
          @update:model-value="(text: string) => setFill(index2, text)"
        />
      </div>
    </div>

    <!-- 简答 -->
    <el-input
      v-else-if="question.type === 'SHORT_ANSWER'"
      v-model="shortText"
      type="textarea"
      :rows="4"
      :maxlength="2000"
      show-word-limit
      :disabled="readonly"
      :placeholder="t('examAttempt.session.shortPlaceholder')"
    />

    <!-- 实操 -->
    <el-alert
      v-else
      type="info"
      :closable="false"
      show-icon
      :icon="Star"
      :title="t('examAttempt.session.practicalNotice')"
    />
  </section>
</template>

<style scoped>
.q-card {
  background: #fff;
  border: 1px solid #e4e7ed;
  border-radius: 10px;
  padding: 14px 16px 16px;
  scroll-margin-top: 96px;
}

.q-card.is-flagged {
  border-color: var(--el-color-warning-light-5);
  box-shadow: inset 3px 0 0 var(--el-color-warning);
}

.q-card__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.q-card__no {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-weight: 700;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}

.q-card__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
}

.q-card__score {
  font-size: 12px;
  color: #909399;
}

.q-card__stem {
  margin: 0 0 12px;
  font-size: 15px;
  line-height: 1.7;
  color: #303133;
  white-space: pre-wrap;
}

.q-card__options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.q-card__options :deep(.el-radio),
.q-card__options :deep(.el-checkbox) {
  margin: 0;
  height: auto;
  min-height: 42px;
  padding: 8px 12px;
  white-space: normal;
  align-items: flex-start;
}

.q-card__options :deep(.el-radio__label),
.q-card__options :deep(.el-checkbox__label) {
  white-space: normal;
  line-height: 1.6;
  display: inline-flex;
  gap: 6px;
}

.q-card__key {
  font-weight: 700;
  color: var(--el-color-primary);
}

.q-card__fills {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.q-card__fill {
  display: flex;
  align-items: center;
  gap: 8px;
}

.q-card__fill-no {
  flex: none;
  width: 60px;
  font-size: 13px;
  color: #909399;
}
</style>