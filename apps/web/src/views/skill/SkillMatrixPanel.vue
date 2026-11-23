<template>
  <div class="matrix">
    <div class="matrix__bar">
      <span class="matrix__label">{{ t('skill.matrix.position') }}</span>
      <el-select
        v-model="positionId"
        :placeholder="t('skill.matrix.positionPlaceholder')"
        style="width: 260px"
        filterable
        @change="loadMatrix"
      >
        <el-option
          v-for="pos in positions"
          :key="pos.id"
          :label="`${pos.nameZh} / ${pos.nameVi}（${pos.code}）`"
          :value="pos.id"
        />
      </el-select>
      <span class="matrix__hint">{{ t('skill.matrix.hint') }}</span>
      <div class="matrix__spacer" />
      <el-button :disabled="!positionId" :loading="loading" @click="loadMatrix">
        {{ t('skill.action.refresh') }}
      </el-button>
      <el-button v-if="canWrite" type="primary" :disabled="!positionId" :loading="saving" @click="submit">
        {{ t('skill.matrix.save') }}
      </el-button>
    </div>

    <el-table :data="rows" border size="small" v-loading="loading" :empty-text="t('skill.matrix.empty')">
      <el-table-column :label="t('skill.column.code')" prop="code" width="140" />
      <el-table-column :label="t('skill.column.nameZh')" prop="nameZh" min-width="160" />
      <el-table-column :label="t('skill.column.nameVi')" prop="nameVi" min-width="180" />
      <el-table-column :label="t('skill.matrix.category')" width="120">
        <template #default="{ row }">{{ row.category || '-' }}</template>
      </el-table-column>
      <el-table-column :label="t('skill.matrix.requiredLevel')" width="180" align="center">
        <template #default="{ row }">
          <el-select v-model="row.requiredLevel" size="small" :disabled="!canWrite">
            <el-option :label="t('skill.matrix.notRequired')" :value="0" />
            <el-option
              v-for="level in 5"
              :key="level"
              :label="t('skill.matrix.levelUnit', { level })"
              :value="level"
            />
          </el-select>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus';
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PositionOption, SkillItem } from '@em/shared';
import { skillApi } from '@/api/skill';

interface MatrixRow {
  skillId: string;
  code: string;
  nameZh: string;
  nameVi: string;
  category?: string | null;
  requiredLevel: number;
}

const props = defineProps<{ skills: SkillItem[]; canWrite: boolean }>();
const emit = defineEmits<{ (e: 'saved'): void }>();
const { t } = useI18n();

const positions = ref<PositionOption[]>([]);
const positionId = ref('');
const rows = ref<MatrixRow[]>([]);
const loading = ref(false);
const saving = ref(false);
const levels = ref<Record<string, number>>({});

function buildRows() {
  rows.value = props.skills.map((skill) => ({
    skillId: skill.id,
    code: skill.code,
    nameZh: skill.nameZh,
    nameVi: skill.nameVi,
    category: skill.category,
    requiredLevel: levels.value[skill.id] ?? 0,
  }));
}

async function loadMatrix() {
  if (!positionId.value) return;
  loading.value = true;
  try {
    const matrix = await skillApi.matrix(positionId.value);
    levels.value = Object.fromEntries(matrix.items.map((item) => [item.skillId, item.requiredLevel]));
    buildRows();
  } finally {
    loading.value = false;
  }
}

async function submit() {
  if (!positionId.value) return;
  saving.value = true;
  try {
    const items = rows.value
      .filter((row) => row.requiredLevel > 0)
      .map((row) => ({ skillId: row.skillId, requiredLevel: row.requiredLevel }));
    const matrix = await skillApi.saveMatrix(positionId.value, items);
    levels.value = Object.fromEntries(matrix.items.map((item) => [item.skillId, item.requiredLevel]));
    buildRows();
    ElMessage.success(t('skill.message.matrixSaved'));
    emit('saved');
  } finally {
    saving.value = false;
  }
}

watch(
  () => props.skills,
  () => buildRows(),
);

onMounted(async () => {
  positions.value = await skillApi.positions();
  if (positions.value.length > 0) {
    positionId.value = positions.value[0].id;
    await loadMatrix();
  }
});
</script>

<style scoped>
.matrix__bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.matrix__label {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.matrix__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.matrix__spacer {
  flex: 1;
}
</style>