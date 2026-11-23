<template>
  <!--
    角色多选（M0-23）。
    用原生 checkbox + label 组合，保证每个角色项在无障碍树里有独立节点：
    - 原生 input[type=checkbox]：可定位、可 Tab 聚焦、可空格切换；
    - aria-label 带「角色名 + 角色编码」，同名角色也能区分；
    - data-role-code 给自动化脚本一个稳定锚点，不依赖角色 id。
  -->
  <div class="role-picker" role="group" :aria-label="groupLabel">
    <label v-for="role in roles" :key="role.id" class="role-picker__item">
      <input
        class="role-picker__box"
        type="checkbox"
        :value="role.id"
        :checked="isChecked(role.id)"
        :aria-label="`${roleLabel(role)} ${role.code}`"
        :data-role-code="role.code"
        @change="handleChange(role.id, $event)"
      />
      <span class="role-picker__name">{{ roleLabel(role) }}</span>
      <span class="role-picker__code">{{ role.code }}</span>
    </label>
    <p v-if="!roles.length" class="role-picker__empty">{{ t('role.empty') }}</p>
  </div>
</template>

<script setup lang="ts">
/** 角色多选组件（M0-23）：受控，v-model 绑定角色 id 数组。 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { type RoleItem } from '@/api/role';
import { useAppStore } from '@/stores';

const props = defineProps<{
  modelValue: string[];
  roles: RoleItem[];
}>();

const emit = defineEmits<{ 'update:modelValue': [string[]] }>();

const { t } = useI18n();
const appStore = useAppStore();

const groupLabel = computed(() => t('user.form.roles'));

function roleLabel(role: RoleItem): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return role.nameVi || role.nameZh;
  if (locale.startsWith('en')) return role.nameEn || role.nameZh;
  return role.nameZh || role.nameVi;
}

function isChecked(id: string): boolean {
  return props.modelValue.includes(id);
}

function handleChange(id: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  const next = checked
    ? [...new Set([...props.modelValue, id])]
    : props.modelValue.filter((item) => item !== id);
  emit('update:modelValue', next);
}
</script>

<style scoped>
.role-picker {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  max-height: 220px;
  padding: 4px 0;
  overflow-y: auto;
}

.role-picker__item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 0 6px;
  border-radius: 6px;
  cursor: pointer;
}

.role-picker__item:hover {
  background: var(--fk-bg-soft, #f7f8fc);
}

.role-picker__box {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--fk-blue, #063f8e);
  cursor: pointer;
}

.role-picker__box:focus-visible {
  outline: 2px solid var(--fk-blue, #063f8e);
  outline-offset: 2px;
}

.role-picker__name {
  font-size: 14px;
  color: var(--fk-text, #333);
}

.role-picker__code {
  font-family: var(--fk-font-mono, Consolas, monospace);
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.role-picker__empty {
  margin: 4px 0;
  font-size: 13px;
  color: var(--fk-text-muted, #909399);
}
</style>