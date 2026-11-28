<!-- 答题卡（M3-05）：已答 / 未答 / 疑题三态，点题号滚到对应题目；桌面右侧常驻，平板收进抽屉 -->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

export interface AnswerSheetItem {
  paperQuestionId: string;
  index: number;
  answered: boolean;
  flagged: boolean;
}

const props = defineProps<{ items: AnswerSheetItem[]; currentId?: string }>();
const emit = defineEmits<{ (event: 'select', paperQuestionId: string): void }>();

const { t } = useI18n();

const answeredCount = computed(() => props.items.filter((item) => item.answered).length);
const flaggedCount = computed(() => props.items.filter((item) => item.flagged).length);

function cellClass(item: AnswerSheetItem): string[] {
  return [
    item.answered ? 'is-answered' : 'is-empty',
    item.flagged ? 'is-flagged' : '',
    item.paperQuestionId === props.currentId ? 'is-current' : '',
  ];
}
</script>

<template>
  <div class="sheet">
    <div class="sheet__stat">
      <span>{{ t('examAttempt.sheet.answered', { answered: answeredCount, total: items.length }) }}</span>
      <span class="sheet__flagged">{{ t('examAttempt.sheet.flagged', { count: flaggedCount }) }}</span>
    </div>
    <div class="sheet__grid">
      <button
        v-for="item in items"
        :key="item.paperQuestionId"
        type="button"
        class="sheet__cell"
        :class="cellClass(item)"
        @click="emit('select', item.paperQuestionId)"
      >
        {{ item.index }}
      </button>
    </div>
    <div class="sheet__legend">
      <span><i class="legend legend--answered" />{{ t('examAttempt.sheet.answeredShort') }}</span>
      <span><i class="legend legend--empty" />{{ t('examAttempt.sheet.emptyShort') }}</span>
      <span><i class="legend legend--flagged" />{{ t('examAttempt.sheet.flaggedShort') }}</span>
    </div>
  </div>
</template>

<style scoped>
.sheet__stat {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--el-text-color-regular);
  margin-bottom: 8px;
}

.sheet__flagged {
  color: var(--el-color-warning);
}

.sheet__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(38px, 1fr));
  gap: 6px;
}

.sheet__cell {
  height: 36px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  background: var(--fk-surface);
  color: var(--el-text-color-regular);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.sheet__cell:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}

.sheet__cell.is-answered {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-5);
  color: var(--el-color-primary);
  font-weight: 600;
}

.sheet__cell.is-flagged {
  box-shadow: inset 0 -3px 0 var(--el-color-warning);
}

.sheet__cell.is-current {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}

.sheet__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 10px;
  font-size: 12px;
  color: #909399;
}

.sheet__legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.legend {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  display: inline-block;
  border: 1px solid var(--el-border-color);
  background: var(--fk-surface);
}

.legend--answered {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-5);
}

.legend--flagged {
  box-shadow: inset 0 -3px 0 var(--el-color-warning);
}
</style>