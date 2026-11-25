<!-- 倒计时：seconds 由作答页按服务端 remainingSeconds 校准后逐秒递减 -->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ seconds: number }>();
const { t } = useI18n();

const shown = computed(() => Math.max(0, props.seconds));
const text = computed(() => {
  const total = shown.value;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
});
const tone = computed(() => {
  if (shown.value <= 60) return 'danger';
  if (shown.value <= 300) return 'warning';
  return 'normal';
});
</script>

<template>
  <div class="countdown" :class="`countdown--${tone}`">
    <span class="countdown__label">{{ t('examAttempt.session.remaining') }}</span>
    <span class="countdown__value">{{ text }}</span>
  </div>
</template>

<style scoped>
.countdown {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 8px;
  background: #f0f2f5;
  color: #303133;
  font-variant-numeric: tabular-nums;
}

.countdown__label {
  font-size: 12px;
  color: #909399;
}

.countdown__value {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.5px;
}

.countdown--warning {
  background: #fdf6ec;
  color: #e6a23c;
}

.countdown--danger {
  background: #fef0f0;
  color: #f56c6c;
  animation: countdown-blink 1s steps(2, start) infinite;
}

@keyframes countdown-blink {
  50% {
    opacity: 0.55;
  }
}
</style>