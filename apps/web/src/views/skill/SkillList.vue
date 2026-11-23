<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('skill.title') }}</h2>
            <p class="page__subtitle">{{ t('skill.subtitle') }}</p>
          </div>
          <span class="page__meta">{{ t('skill.countHint', { total: skills.length }) }}</span>
        </div>
      </template>

      <el-tabs v-model="activeTab">
        <el-tab-pane :label="t('skill.tabs.library')" name="library">
          <div class="toolbar">
            <el-input
              v-model="filters.keyword"
              :placeholder="t('skill.search.keywordPlaceholder')"
              clearable
              style="width: 240px"
              @keyup.enter="loadSkills"
              @clear="loadSkills"
            />
            <el-select
              v-model="filters.category"
              :placeholder="t('skill.search.allCategory')"
              clearable
              style="width: 160px"
              @change="loadSkills"
            >
              <el-option v-for="cat in categories" :key="cat" :label="cat" :value="cat" />
            </el-select>
            <el-select
              v-model="filters.status"
              :placeholder="t('skill.search.allStatus')"
              clearable
              style="width: 140px"
              @change="loadSkills"
            >
              <el-option :label="t('skill.status.on')" :value="1" />
              <el-option :label="t('skill.status.off')" :value="0" />
            </el-select>
            <el-button type="primary" @click="loadSkills">{{ t('skill.action.search') }}</el-button>
            <el-button @click="resetFilters">{{ t('skill.action.reset') }}</el-button>
            <div class="toolbar__spacer" />
            <el-button v-if="canWrite" type="primary" @click="openCreate">
              {{ t('skill.action.create') }}
            </el-button>
          </div>

          <el-table :data="skills" v-loading="loading" border size="default">
            <el-table-column :label="t('skill.column.code')" prop="code" width="140" />
            <el-table-column :label="t('skill.column.nameZh')" prop="nameZh" min-width="150" />
            <el-table-column :label="t('skill.column.nameVi')" prop="nameVi" min-width="170" />
            <el-table-column :label="t('skill.column.category')" width="110">
              <template #default="{ row }">{{ row.category || '-' }}</template>
            </el-table-column>
            <el-table-column :label="t('skill.column.levelCount')" width="90" align="center">
              <template #default="{ row }">
                <el-tag :type="row.levelCount === 5 ? 'success' : 'warning'" effect="plain">
                  {{ row.levelCount }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column
              :label="t('skill.column.employeeCount')"
              prop="employeeCount"
              width="110"
              align="center"
            />
            <el-table-column
              :label="t('skill.column.requirementCount')"
              prop="requirementCount"
              width="100"
              align="center"
            />
            <el-table-column :label="t('skill.column.status')" width="90" align="center">
              <template #default="{ row }">
                <el-tag :type="row.status === 1 ? 'success' : 'info'" effect="plain">
                  {{ row.status === 1 ? t('skill.status.on') : t('skill.status.off') }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="t('skill.column.actions')" width="230" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openLevels(row)">
                  {{ t('skill.action.levels') }}
                </el-button>
                <el-button v-if="canWrite" link type="primary" @click="openEdit(row)">
                  {{ t('skill.action.edit') }}
                </el-button>
                <el-button v-if="canWrite" link type="danger" @click="remove(row)">
                  {{ t('skill.action.delete') }}
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane :label="t('skill.tabs.matrix')" name="matrix" lazy>
          <SkillMatrixPanel :skills="skills" :can-write="canWrite" @saved="loadSkills" />
        </el-tab-pane>

        <el-tab-pane :label="t('skill.tabs.board')" name="board" lazy>
          <SkillBoardPanel />
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <SkillFormDialog v-model="formVisible" :skill="editing" @saved="refreshAll" />
    <SkillLevelDialog v-model="levelVisible" :skill="levelTarget" @saved="refreshAll" />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus';
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SkillItem } from '@em/shared';
import { skillApi } from '@/api/skill';
import { useAuthStore } from '@/stores';
import SkillBoardPanel from './SkillBoardPanel.vue';
import SkillFormDialog from './SkillFormDialog.vue';
import SkillLevelDialog from './SkillLevelDialog.vue';
import SkillMatrixPanel from './SkillMatrixPanel.vue';

const { t } = useI18n();
const authStore = useAuthStore();
const canWrite = computed(() => authStore.hasPermission('employee:skill:update'));

const activeTab = ref<'library' | 'matrix' | 'board'>('library');
const loading = ref(false);
const skills = ref<SkillItem[]>([]);
const categories = ref<string[]>([]);
const filters = reactive<{ keyword: string; category: string | undefined; status: number | undefined }>({
  keyword: '',
  category: undefined,
  status: undefined,
});

const formVisible = ref(false);
const levelVisible = ref(false);
const editing = ref<SkillItem | null>(null);
const levelTarget = ref<SkillItem | null>(null);

async function loadSkills() {
  loading.value = true;
  try {
    skills.value = await skillApi.list({
      keyword: filters.keyword.trim() || undefined,
      category: filters.category || undefined,
      status: filters.status,
    });
  } finally {
    loading.value = false;
  }
}

async function loadCategories() {
  categories.value = await skillApi.categories();
}

async function refreshAll() {
  await Promise.all([loadSkills(), loadCategories()]);
}

function resetFilters() {
  filters.keyword = '';
  filters.category = undefined;
  filters.status = undefined;
  loadSkills();
}

function openCreate() {
  editing.value = null;
  formVisible.value = true;
}

function openEdit(row: SkillItem) {
  editing.value = row;
  formVisible.value = true;
}

function openLevels(row: SkillItem) {
  levelTarget.value = row;
  levelVisible.value = true;
}

async function remove(row: SkillItem) {
  await ElMessageBox.confirm(
    t('skill.confirm.deleteText', { name: row.nameZh }),
    t('skill.confirm.deleteTitle'),
    { type: 'warning', confirmButtonText: t('skill.action.delete'), cancelButtonText: t('skill.form.cancel') },
  );
  await skillApi.remove(row.id);
  ElMessage.success(t('skill.message.deleted'));
  await refreshAll();
}

onMounted(async () => {
  await Promise.all([loadSkills(), loadCategories()]);
});
</script>

<style scoped>
.page__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.page__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.page__subtitle {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.page__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.toolbar__spacer {
  flex: 1;
}
</style>