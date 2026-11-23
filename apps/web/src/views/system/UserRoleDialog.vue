<template>
  <el-dialog v-model="visible" :title="t('user.assign.title')" width="560px" destroy-on-close>
    <p class="dialog-hint">{{ t('user.assign.target', { name: displayName }) }}</p>
    <RoleCheckboxGroup v-model="selected" :roles="roles" />

    <template #footer>
      <el-button @click="visible = false">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">{{ t('common.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
/** 分配角色弹窗（M0-20）：覆盖式提交，后端会同步清理权限缓存，立即生效。 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import userApi, { type UserItem } from '@/api/user';
import { type RoleItem } from '@/api/role';
import RoleCheckboxGroup from '@/components/RoleCheckboxGroup.vue';

const props = defineProps<{
  modelValue: boolean;
  user: UserItem | null;
  roles: RoleItem[];
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [] }>();

const { t } = useI18n();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const selected = ref<string[]>([]);
const saving = ref(false);

const displayName = computed(() => props.user?.displayName || props.user?.username || '');

watch(
  () => [props.modelValue, props.user?.id] as const,
  async ([open, id]) => {
    if (!open || !id) return;
    selected.value = (props.user?.roles ?? []).map((role) => role.id);
    try {
      const detail = await userApi.detail(id);
      selected.value = detail.roleIds ?? [];
    } catch {
      // 拦截器已提示，保留列表里的角色
    }
  },
  { immediate: true },
);

async function handleSubmit(): Promise<void> {
  if (!props.user) return;
  saving.value = true;
  try {
    await userApi.assignRoles(props.user.id, selected.value);
    ElMessage.success(t('user.rolesSaved', { name: displayName.value }));
    visible.value = false;
    emit('saved');
  } catch {
    // 拦截器已提示
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.dialog-hint {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--fk-text-muted, #606266);
}
</style>