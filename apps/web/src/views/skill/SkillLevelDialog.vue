<template>
  <el-dialog
    :model-value="modelValue"
    :title="t('skill.level.title', { name: skillName })"
    width="820px"
    :close-on-click-modal="false"
    @update:model-value="emitClose"
  >
    <div class="level-tip">{{ t('skill.level.hint') }}</div>
    <el-table :data="rows" border size="small" v-loading="loading">
      <el-table-column :label="t('skill.level.columnLevel')" width="80" align="center">
        <template #default="{ row }">
          <el-tag :type="row.level >= 4 ? 'success' : 'info'" effect="plain">{{ row.level }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="t('skill.level.descZh')" min-width="220">
        <template #default="{ row }">
          <el-input v-model="row.descZh" maxlength="255" />
        </template>
      </el-table-column>
      <el-table-column :label="t('skill.level.descVi')" min-width="220">
        <template #default="{ row }">
          <el-input v-model="row.descVi" maxlength="255" />
        </template>
      </el-table-column>
      <el-table-column :label="t('skill.level.descEn')" min-width="200">
        <template #default="{ row }">
          <el-input v-model="row.descEn" maxlength="255" />
        </template>
      </el-table-column>
    </el-table>
    <template #footer>
      <el-button @click="emitClose(false)">{{ t('skill.form.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="submit">{{ t('skill.level.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SkillItem, SkillLevelItem } from '@em/shared';
import { skillApi } from '@/api/skill';

const props = defineProps<{ modelValue: boolean; skill: SkillItem | null }>();
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void; (e: 'saved'): void }>();
const { t } = useI18n();

const loading = ref(false);
const saving = ref(false);
const rows = reactive<SkillLevelItem[]>([]);
const skillName = computed(() => props.skill?.nameZh ?? '');

function fill(levels: SkillLevelItem[]) {
  rows.splice(0, rows.length);
  for (let level = 1; level <= 5; level += 1) {
    const found = levels.find((item) => item.level === level);
    rows.push({
      level,
      descZh: found?.descZh ?? '',
      descVi: found?.descVi ?? '',
      descEn: found?.descEn ?? '',
    });
  }
}

watch(
  () => props.modelValue,
  async (open) => {
    if (!open || !props.skill) return;
    loading.value = true;
    try {
      const detail = await skillApi.detail(props.skill.id);
      fill(detail.levels);
    } finally {
      loading.value = false;
    }
  },
);

function emitClose(value: boolean) {
  emit('update:modelValue', value);
}

async function submit() {
  if (!props.skill) return;
  const incomplete = rows.some((row) => !row.descZh.trim() || !row.descVi.trim());
  if (incomplete) {
    ElMessage.warning(t('skill.validation.levelsRequired'));
    return;
  }
  saving.value = true;
  try {
    await skillApi.saveLevels(props.skill.id, rows.map((row) => ({ ...row })));
    ElMessage.success(t('skill.message.levelsSaved'));
    emit('saved');
    emitClose(false);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.level-tip {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-bottom: 8px;
}
</style>