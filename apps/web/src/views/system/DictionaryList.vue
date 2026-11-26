<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('dict.title') }}</h2>
            <p class="page__subtitle">{{ t('dict.subtitle') }}</p>
          </div>
          <el-tag type="info" effect="plain">{{ t('dict.countHint', { total: rows.length }) }}</el-tag>
        </div>
      </template>

      <div class="action-bar">
        <el-input
          v-model="keyword"
          clearable
          :prefix-icon="Search"
          :placeholder="t('dict.searchPlaceholder')"
          class="action-bar__search"
        />
        <el-button v-if="canManage" type="primary" :icon="Plus" @click="openDictDialog()">
          {{ t('dict.action.create') }}
        </el-button>
        <el-button :icon="Refresh" :loading="loading" @click="loadDicts()">{{ t('dict.action.refresh') }}</el-button>
      </div>

      <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" class="page__alert" />

      <el-row :gutter="16">
        <el-col :xs="24" :md="9">
          <el-table
            v-loading="loading"
            :data="filteredRows"
            size="small"
            highlight-current-row
            row-key="id"
            class="dict-table"
            @current-change="handleCurrentChange"
          >
            <el-table-column prop="code" :label="t('dict.column.code')" min-width="140" />
            <el-table-column :label="t('dict.column.nameZh')" min-width="110">
              <template #default="{ row }">{{ dictName(row) }}</template>
            </el-table-column>
            <el-table-column :label="t('dict.column.itemCount')" width="80" align="center">
              <template #default="{ row }">{{ row._count.items }}</template>
            </el-table-column>
            <el-table-column :label="t('dict.column.status')" width="90" align="center">
              <template #default="{ row }">
                <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small" effect="plain">
                  {{ row.status === 1 ? t('dict.status.on') : t('dict.status.off') }}
                </el-tag>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-if="!loading && filteredRows.length === 0" :description="t('dict.empty')" :image-size="60" />
        </el-col>

        <el-col :xs="24" :md="15">
          <template v-if="currentDict">
            <div class="detail__header">
              <div>
                <h3 class="detail__title">
                  {{ dictName(currentDict) }}
                  <el-tag size="small" effect="plain">{{ currentDict.code }}</el-tag>
                </h3>
                <p class="detail__meta">
                  {{ [currentDict.nameZh, currentDict.nameVi, currentDict.nameEn].filter(Boolean).join(' · ') }}
                </p>
              </div>
              <div class="detail__actions">
                <el-button v-if="canManage" type="primary" size="small" :icon="Plus" @click="openItemDialog()">
                  {{ t('dict.action.createItem') }}
                </el-button>
                <el-button v-if="canManage" size="small" @click="openDictDialog(currentDict)">
                  {{ t('dict.action.edit') }}
                </el-button>
                <el-button v-if="canManage" size="small" type="danger" plain @click="handleDeleteDict(currentDict)">
                  {{ t('dict.action.delete') }}
                </el-button>
              </div>
            </div>

            <el-table v-loading="itemLoading" :data="items" size="small" class="item-table" row-key="id">
              <el-table-column prop="itemKey" :label="t('dict.column.itemKey')" min-width="130" />
              <el-table-column prop="labelZh" :label="t('dict.column.labelZh')" min-width="100" />
              <el-table-column prop="labelVi" :label="t('dict.column.labelVi')" min-width="120" />
              <el-table-column :label="t('dict.column.labelEn')" min-width="110">
                <template #default="{ row }">{{ row.labelEn || '-' }}</template>
              </el-table-column>
              <el-table-column :label="t('dict.column.value')" min-width="90">
                <template #default="{ row }">{{ row.value || '-' }}</template>
              </el-table-column>
              <el-table-column prop="sortOrder" :label="t('dict.column.sortOrder')" width="70" align="center" />
              <el-table-column :label="t('dict.column.status')" width="86" align="center">
                <template #default="{ row }">
                  <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small" effect="plain">
                    {{ row.status === 1 ? t('dict.status.on') : t('dict.status.off') }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column v-if="canManage" :label="t('dict.column.actions')" width="130" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" @click="openItemDialog(row)">{{ t('dict.action.edit') }}</el-button>
                  <el-button link type="danger" @click="handleDeleteItem(row)">{{ t('dict.action.delete') }}</el-button>
                </template>
              </el-table-column>
            </el-table>
            <el-empty
              v-if="!itemLoading && items.length === 0"
              :description="`${t('dict.emptyItems')} · ${t('dict.emptyItemsTip')}`"
              :image-size="60"
            />
          </template>
          <el-empty v-else :description="t('dict.selectTip')" :image-size="80" />
        </el-col>
      </el-row>
    </el-card>

    <!-- 字典表单 -->
    <el-dialog v-model="dictDialogVisible" :title="dictEditingId ? t('dict.form.editTitle') : t('dict.form.createTitle')" width="520px">
      <el-form ref="dictFormRef" :model="dictForm" :rules="dictRules" label-width="120px">
        <el-form-item :label="t('dict.form.code')" prop="code">
          <el-input v-model="dictForm.code" :disabled="!!dictEditingId" :placeholder="t('dict.form.codeTip')" />
        </el-form-item>
        <el-form-item :label="t('dict.form.nameZh')" prop="nameZh">
          <el-input v-model="dictForm.nameZh" maxlength="100" />
        </el-form-item>
        <el-form-item :label="t('dict.form.nameVi')" prop="nameVi">
          <el-input v-model="dictForm.nameVi" maxlength="140" />
        </el-form-item>
        <el-form-item :label="t('dict.form.nameEn')" prop="nameEn">
          <el-input v-model="dictForm.nameEn" maxlength="100" />
        </el-form-item>
        <el-form-item :label="t('dict.form.remark')" prop="remark">
          <el-input v-model="dictForm.remark" type="textarea" :rows="2" maxlength="255" show-word-limit />
        </el-form-item>
        <el-form-item v-if="dictEditingId" :label="t('dict.form.status')" prop="status">
          <el-switch v-model="dictForm.status" :active-value="1" :inactive-value="0" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dictDialogVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="dictSaving" @click="submitDict">{{ t('common.confirm') }}</el-button>
      </template>
    </el-dialog>

    <!-- 明细表单 -->
    <el-dialog v-model="itemDialogVisible" :title="itemEditingId ? t('dict.itemForm.editTitle') : t('dict.itemForm.createTitle')" width="520px">
      <el-form ref="itemFormRef" :model="itemForm" :rules="itemRules" label-width="140px">
        <el-form-item :label="t('dict.itemForm.itemKey')" prop="itemKey">
          <el-input v-model="itemForm.itemKey" :disabled="!!itemEditingId" maxlength="60" />
        </el-form-item>
        <el-form-item :label="t('dict.itemForm.labelZh')" prop="labelZh">
          <el-input v-model="itemForm.labelZh" maxlength="120" />
        </el-form-item>
        <el-form-item :label="t('dict.itemForm.labelVi')" prop="labelVi">
          <el-input v-model="itemForm.labelVi" maxlength="160" />
        </el-form-item>
        <el-form-item :label="t('dict.itemForm.labelEn')" prop="labelEn">
          <el-input v-model="itemForm.labelEn" maxlength="120" />
        </el-form-item>
        <el-form-item :label="t('dict.itemForm.value')" prop="value">
          <el-input v-model="itemForm.value" maxlength="120" />
        </el-form-item>
        <el-form-item :label="t('dict.itemForm.sortOrder')" prop="sortOrder">
          <el-input-number v-model="itemForm.sortOrder" :min="0" :max="9999" />
        </el-form-item>
        <el-form-item v-if="itemEditingId" :label="t('dict.itemForm.status')" prop="status">
          <el-switch v-model="itemForm.status" :active-value="1" :inactive-value="0" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="itemDialogVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="itemSaving" @click="submitItem">{{ t('common.confirm') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 数据字典管理页（M0-24）。
 * - 左侧字典清单（编码 / 名称 / 明细数 / 状态），右侧当前字典的明细
 * - 明细取自 GET /dict-items?dictId=，管理视角含停用项；表单下拉仍走 /dicts/:code/items（只返启用项）
 * - 删除字典前要求无明细（后端校验并拦截），已被业务引用的取值建议改为停用
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { FormInstance, FormRules } from 'element-plus';
import { Plus, Refresh, Search } from '@element-plus/icons-vue';
import dictApi from '@/api/dict';
import type { DictItemRow, DictRow } from '@/api/dict';
import { useAppStore, useAuthStore } from '@/stores';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const canManage = computed(() => authStore.hasPermission('system:dict:manage'));

const rows = ref<DictRow[]>([]);
const items = ref<DictItemRow[]>([]);
const currentDict = ref<DictRow | null>(null);
const keyword = ref('');
const loading = ref(false);
const itemLoading = ref(false);
const loadError = ref('');

const filteredRows = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return rows.value;
  return rows.value.filter((row) =>
    [row.code, row.nameZh, row.nameVi, row.nameEn ?? ''].some((text) => text.toLowerCase().includes(kw)),
  );
});

/** 字典名称按当前语言取，缺该语言退回中文 */
function dictName(row: DictRow): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return row.nameVi || row.nameZh || row.code;
  if (locale.startsWith('en')) return row.nameEn || row.nameZh || row.code;
  return row.nameZh || row.code;
}

async function loadDicts(selectId?: string): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    rows.value = await dictApi.list();
    const targetId = selectId ?? currentDict.value?.id ?? rows.value[0]?.id;
    const next = rows.value.find((row) => row.id === targetId) ?? rows.value[0] ?? null;
    currentDict.value = next;
    if (next) await loadItems(next.id);
    else items.value = [];
  } catch (error) {
    loadError.value = (error as Error).message || t('common.unknownError');
    rows.value = [];
    items.value = [];
    currentDict.value = null;
  } finally {
    loading.value = false;
  }
}

async function loadItems(dictId: string): Promise<void> {
  itemLoading.value = true;
  try {
    const result = await dictApi.itemsByDict(dictId);
    items.value = result.items;
  } catch (error) {
    items.value = [];
    ElMessage.error((error as Error).message || t('common.unknownError'));
  } finally {
    itemLoading.value = false;
  }
}

function handleCurrentChange(row: DictRow | null): void {
  if (!row || row.id === currentDict.value?.id) return;
  currentDict.value = row;
  void loadItems(row.id);
}

/* ------------------------------ 字典增改删 ------------------------------ */

const dictDialogVisible = ref(false);
const dictSaving = ref(false);
const dictEditingId = ref<string | null>(null);
const dictFormRef = ref<FormInstance>();
const dictForm = reactive({
  code: '',
  nameZh: '',
  nameVi: '',
  nameEn: '',
  remark: '',
  status: 1,
});

const dictRules = computed<FormRules>(() => ({
  code: [
    { required: true, message: t('dict.validation.codeRequired'), trigger: 'blur' },
    { pattern: /^[a-z0-9_]+$/, message: t('dict.validation.codeFormat'), trigger: 'blur' },
  ],
  nameZh: [{ required: true, message: t('dict.validation.nameZhRequired'), trigger: 'blur' }],
  nameVi: [{ required: true, message: t('dict.validation.nameViRequired'), trigger: 'blur' }],
}));

function openDictDialog(row?: DictRow): void {
  dictEditingId.value = row?.id ?? null;
  dictForm.code = row?.code ?? '';
  dictForm.nameZh = row?.nameZh ?? '';
  dictForm.nameVi = row?.nameVi ?? '';
  dictForm.nameEn = row?.nameEn ?? '';
  dictForm.remark = row?.remark ?? '';
  dictForm.status = row?.status ?? 1;
  dictDialogVisible.value = true;
}

async function submitDict(): Promise<void> {
  const form = dictFormRef.value;
  if (!form) return;
  const valid = await form.validate().catch(() => false);
  if (!valid) return;
  dictSaving.value = true;
  try {
    if (dictEditingId.value) {
      await dictApi.updateDict(dictEditingId.value, {
        nameZh: dictForm.nameZh,
        nameVi: dictForm.nameVi,
        nameEn: dictForm.nameEn || undefined,
        remark: dictForm.remark || undefined,
        status: dictForm.status,
      });
      ElMessage.success(t('dict.updated', { name: dictForm.nameZh }));
    } else {
      await dictApi.createDict({
        code: dictForm.code,
        nameZh: dictForm.nameZh,
        nameVi: dictForm.nameVi,
        nameEn: dictForm.nameEn || undefined,
        remark: dictForm.remark || undefined,
      });
      ElMessage.success(t('dict.created', { name: dictForm.nameZh }));
    }
    dictDialogVisible.value = false;
    await loadDicts(dictEditingId.value ?? undefined);
  } catch {
    // 拦截器已提示
  } finally {
    dictSaving.value = false;
  }
}

async function handleDeleteDict(row: DictRow): Promise<void> {
  try {
    await ElMessageBox.confirm(t('dict.deleteDictConfirm', { name: dictName(row) }), t('dict.deleteDictTitle'), {
      type: 'warning',
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel'),
    });
  } catch {
    return;
  }
  try {
    await dictApi.removeDict(row.id);
    ElMessage.success(t('dict.deleted', { name: dictName(row) }));
    currentDict.value = null;
    await loadDicts();
  } catch {
    // 拦截器已提示
  }
}

/* ------------------------------ 明细增改删 ------------------------------ */

const itemDialogVisible = ref(false);
const itemSaving = ref(false);
const itemEditingId = ref<string | null>(null);
const itemFormRef = ref<FormInstance>();
const itemForm = reactive({
  itemKey: '',
  labelZh: '',
  labelVi: '',
  labelEn: '',
  value: '',
  sortOrder: 0,
  status: 1,
});

const itemRules = computed<FormRules>(() => ({
  itemKey: [{ required: true, message: t('dict.validation.itemKeyRequired'), trigger: 'blur' }],
  labelZh: [{ required: true, message: t('dict.validation.labelZhRequired'), trigger: 'blur' }],
  labelVi: [{ required: true, message: t('dict.validation.labelViRequired'), trigger: 'blur' }],
}));

function openItemDialog(row?: DictItemRow): void {
  if (!currentDict.value) return;
  itemEditingId.value = row?.id ?? null;
  itemForm.itemKey = row?.itemKey ?? '';
  itemForm.labelZh = row?.labelZh ?? '';
  itemForm.labelVi = row?.labelVi ?? '';
  itemForm.labelEn = row?.labelEn ?? '';
  itemForm.value = row?.value ?? '';
  itemForm.sortOrder = row?.sortOrder ?? (items.value.length + 1) * 10;
  itemForm.status = row?.status ?? 1;
  itemDialogVisible.value = true;
}

async function submitItem(): Promise<void> {
  const form = itemFormRef.value;
  if (!form || !currentDict.value) return;
  const valid = await form.validate().catch(() => false);
  if (!valid) return;
  itemSaving.value = true;
  try {
    if (itemEditingId.value) {
      await dictApi.updateItem(itemEditingId.value, {
        labelZh: itemForm.labelZh,
        labelVi: itemForm.labelVi,
        labelEn: itemForm.labelEn || undefined,
        value: itemForm.value || undefined,
        sortOrder: itemForm.sortOrder,
        status: itemForm.status,
      });
      ElMessage.success(t('dict.itemUpdated', { name: itemForm.labelZh }));
    } else {
      await dictApi.createItem({
        dictId: currentDict.value.id,
        itemKey: itemForm.itemKey,
        labelZh: itemForm.labelZh,
        labelVi: itemForm.labelVi,
        labelEn: itemForm.labelEn || undefined,
        value: itemForm.value || undefined,
        sortOrder: itemForm.sortOrder,
      });
      ElMessage.success(t('dict.itemCreated', { name: itemForm.labelZh }));
    }
    itemDialogVisible.value = false;
    await loadDicts(currentDict.value.id);
  } catch {
    // 拦截器已提示
  } finally {
    itemSaving.value = false;
  }
}

async function handleDeleteItem(row: DictItemRow): Promise<void> {
  try {
    await ElMessageBox.confirm(t('dict.deleteItemConfirm', { name: row.labelZh }), t('dict.deleteItemTitle'), {
      type: 'warning',
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel'),
    });
  } catch {
    return;
  }
  try {
    await dictApi.removeItem(row.id);
    ElMessage.success(t('dict.itemDeleted', { name: row.labelZh }));
    if (currentDict.value) await loadDicts(currentDict.value.id);
  } catch {
    // 拦截器已提示
  }
}

onMounted(() => loadDicts());
</script>

<style scoped>
.page {
  padding: 4px 0 16px;
}

.page__card {
  border-radius: 10px;
}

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
  color: var(--fk-text-strong, #1f2d3d);
}

.page__subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--fk-text-muted, #8492a6);
}

.page__alert {
  margin-bottom: 12px;
}

.action-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.action-bar__search {
  width: 240px;
}

.dict-table {
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
}

.detail__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}

.detail__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--fk-text-strong, #1f2d3d);
  display: flex;
  align-items: center;
  gap: 8px;
}

.detail__meta {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--fk-text-muted, #8492a6);
}

.detail__actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.item-table {
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
}
</style>