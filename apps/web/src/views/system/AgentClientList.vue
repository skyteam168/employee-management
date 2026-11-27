<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('agent.title') }}</h2>
            <p class="page__subtitle">{{ t('agent.subtitle') }}</p>
          </div>
          <el-tag type="info" effect="plain">
            {{ t('agent.countHint', { total: rows.length, enabled: enabledCount }) }}
          </el-tag>
        </div>
      </template>

      <div class="action-bar">
        <el-input
          v-model="keyword"
          clearable
          :prefix-icon="Search"
          :placeholder="t('agent.searchPlaceholder')"
          class="action-bar__search"
          @keyup.enter="reload()"
          @clear="reload()"
        />
        <el-button type="primary" :icon="Search" @click="reload()">{{ t('common.search') }}</el-button>
        <el-button v-if="canManage" type="primary" :icon="Plus" @click="openForm()">
          {{ t('agent.action.create') }}
        </el-button>
        <el-button :icon="Refresh" :loading="loading" @click="loadClients()">{{ t('agent.action.refresh') }}</el-button>
      </div>

      <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" class="page__alert" />

      <el-table v-loading="loading" :data="rows" size="small" row-key="id" class="grid-table">
        <el-table-column prop="clientId" :label="t('agent.column.clientId')" min-width="160">
          <template #default="{ row }">
            <code class="mono">{{ row.clientId }}</code>
          </template>
        </el-table-column>
        <el-table-column prop="name" :label="t('agent.column.name')" min-width="140" />
        <el-table-column prop="ownerName" :label="t('agent.column.owner')" min-width="100" />
        <el-table-column :label="t('agent.column.grantCount')" width="96" align="center">
          <template #default="{ row }">{{ row.grantCount }}</template>
        </el-table-column>
        <el-table-column :label="t('agent.column.logCount')" width="90" align="center">
          <template #default="{ row }">{{ row.logCount }}</template>
        </el-table-column>
        <el-table-column :label="t('agent.column.scope')" min-width="200">
          <template #default="{ row }">
            <el-tag size="small" :type="row.scopeMode === 'INHERIT' ? 'info' : 'warning'" effect="plain">
              {{ t(`agent.scopeMode.${row.scopeMode}`) }}
            </el-tag>
            <span v-if="row.scopeMode === 'DEPT'" class="scope-depts">{{ deptText(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.column.status')" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small" effect="plain">
              {{ row.status === 1 ? t('agent.status.on') : t('agent.status.off') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.column.lastUsedAt')" width="150">
          <template #default="{ row }">{{ formatDateTime(row.lastUsedAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('agent.column.actions')" width="300" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openGrants(row)">{{ t('agent.action.grants') }}</el-button>
            <el-button link type="primary" @click="openLogs(row)">{{ t('agent.action.logs') }}</el-button>
            <el-button v-if="canManage" link type="primary" @click="openForm(row)">{{ t('agent.action.edit') }}</el-button>
            <el-button v-if="canManage" link type="warning" @click="handleRotate(row)">
              {{ t('agent.action.rotate') }}
            </el-button>
            <el-button v-if="canManage" link type="danger" @click="handleDelete(row)">
              {{ t('agent.action.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="pager">
        <el-pagination
          v-model:current-page="page"
          :page-size="pageSize"
          :total="total"
          layout="total, prev, pager, next"
          background
          @current-change="loadClients()"
        />
      </div>
    </el-card>

    <!-- 新增 / 编辑 -->
    <el-dialog
      v-model="formVisible"
      :title="formEditingId ? t('agent.form.editTitle') : t('agent.form.createTitle')"
      width="640px"
    >
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="120px">
        <el-form-item :label="t('agent.form.name')" prop="name">
          <el-input v-model="form.name" maxlength="120" />
        </el-form-item>
        <el-form-item :label="t('agent.form.description')" prop="description">
          <el-input v-model="form.description" type="textarea" :rows="2" maxlength="255" show-word-limit />
        </el-form-item>
        <el-form-item :label="t('agent.form.scope')" prop="scopeMode">
          <el-radio-group v-model="form.scopeMode" @change="onScopeModeChange">
            <el-radio-button value="INHERIT">{{ t('agent.scopeMode.INHERIT') }}</el-radio-button>
            <el-radio-button value="DEPT">{{ t('agent.scopeMode.DEPT') }}</el-radio-button>
            <el-radio-button value="SELF">{{ t('agent.scopeMode.SELF') }}</el-radio-button>
          </el-radio-group>
          <p class="scope-tip">{{ t(`agent.scopeTip.${form.scopeMode}`) }}</p>
        </el-form-item>
        <el-form-item
          v-if="form.scopeMode === 'DEPT'"
          :label="t('agent.form.scopeDept')"
          prop="scopeDeptIds"
        >
          <el-select
            v-model="form.scopeDeptIds"
            multiple
            filterable
            clearable
            :placeholder="t('agent.form.scopeDeptPlaceholder')"
            style="width: 100%"
          >
            <el-option v-for="dept in deptOptions" :key="dept.id" :label="deptLabel(dept)" :value="dept.id" />
          </el-select>
          <p class="scope-tip">{{ t('agent.form.scopeDeptTip') }}</p>
        </el-form-item>
        <el-form-item v-if="formEditingId" :label="t('agent.form.status')" prop="status">
          <el-switch v-model="form.status" :active-value="1" :inactive-value="0" />
        </el-form-item>
        <el-form-item v-else :label="t('agent.form.tools')" prop="toolNames">
          <div class="tool-picker">
            <p class="tool-picker__tip">{{ t('agent.form.toolsTip') }}</p>
            <el-checkbox-group v-model="form.toolNames">
              <div v-for="tool in toolList" :key="tool.name" class="tool-picker__row">
                <el-checkbox :value="tool.name" :label="tool.name">
                  <span class="tool-picker__name">{{ toolName(tool) }}</span>
                  <code class="mono tool-picker__code">{{ tool.name }}</code>
                </el-checkbox>
              </div>
            </el-checkbox-group>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="formVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="submitForm">{{ t('common.confirm') }}</el-button>
      </template>
    </el-dialog>

    <!-- 一次性密钥 -->
    <el-dialog v-model="secretVisible" :title="t('agent.secret.title')" width="600px">
      <el-alert :title="t('agent.secret.tip')" type="warning" show-icon :closable="false" class="secret__alert" />
      <el-form label-width="110px" class="secret__form">
        <el-form-item :label="t('agent.secret.clientId')">
          <span class="mono">{{ secretData.clientId }}</span>
        </el-form-item>
        <el-form-item :label="t('agent.secret.clientSecret')">
          <div class="secret__row">
            <span class="mono secret__value">{{ secretData.clientSecret }}</span>
            <el-button size="small" @click="copySecret">{{ t('agent.action.copy') }}</el-button>
          </div>
        </el-form-item>
      </el-form>
      <p class="secret__warning">{{ t('agent.secret.warning') }}</p>
      <template #footer>
        <el-button type="primary" @click="secretVisible = false">{{ t('agent.action.close') }}</el-button>
      </template>
    </el-dialog>

    <!-- 工具授权 -->
    <el-dialog v-model="grantsVisible" :title="`${t('agent.grants.title')} · ${grantsClient?.name ?? ''}`" width="820px">
      <el-alert :title="t('agent.grants.tip')" type="info" show-icon :closable="false" class="secret__alert" />
      <el-table :data="toolList" size="small" row-key="name" class="grid-table" max-height="440">
        <el-table-column :label="t('agent.grants.tool')" min-width="260">
          <template #default="{ row }">
            <div class="tool-cell">
              <span class="tool-cell__name">{{ toolName(row) }}</span>
              <code class="mono tool-cell__code">{{ row.name }}</code>
              <span class="tool-cell__desc">{{ toolDesc(row) }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.column.mode')" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.mode === 'WRITE' ? 'warning' : 'info'" size="small" effect="plain">
              {{ t(`agent.modeLabel.${row.mode}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.grants.authorized')" width="100" align="center">
          <template #default="{ row }">
            <el-switch v-model="grantState[row.name].granted" :disabled="!canManage" />
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.grants.sensitive')" width="140" align="center">
          <template #default="{ row }">
            <el-switch
              v-model="grantState[row.name].allowSensitive"
              :disabled="!canManage || !grantState[row.name].granted"
            />
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.grants.confirm')" width="150" align="center">
          <template #default="{ row }">
            <!-- M5-05 口径③：WRITE 强制两步确认，前端不提供关闭入口 -->
            <el-tooltip v-if="row.mode === 'WRITE'" :content="t('agent.grants.confirmForced')" placement="top">
              <el-switch :model-value="true" disabled />
            </el-tooltip>
            <el-switch
              v-else
              v-model="grantState[row.name].requiresConfirmation"
              :disabled="!canManage || !grantState[row.name].granted"
            />
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button @click="grantsVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button v-if="canManage" type="primary" :loading="grantsSaving" @click="saveGrants">
          {{ t('agent.action.saveGrants') }}
        </el-button>
      </template>
    </el-dialog>

    <!-- 调用日志 -->
    <el-drawer v-model="logsVisible" :title="`${t('agent.logs.title')} · ${logsClient?.name ?? ''}`" size="860px">
      <p class="logs__tip">{{ t('agent.logs.tip') }}</p>
      <el-table v-loading="logsLoading" :data="logs" size="small" row-key="id">
        <el-table-column :label="t('agent.logs.time')" width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt, true) }}</template>
        </el-table-column>
        <el-table-column :label="t('agent.column.tool')" min-width="180">
          <template #default="{ row }">
            <code class="mono">{{ row.toolName }}</code>
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.column.result')" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.success ? 'success' : 'danger'" size="small" effect="plain">
              {{ row.success ? 'OK' : `${t('agent.column.errorCode')} ${row.errorCode ?? '-'}` }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.logs.confirm')" width="110" align="center">
          <template #default="{ row }">
            <el-tooltip v-if="row.confirm" :content="row.confirm.tip" placement="top">
              <el-tag :type="row.confirm.type" size="small" effect="plain">{{ row.confirm.text }}</el-tag>
            </el-tooltip>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('agent.column.resultCount')" width="90" align="center">
          <template #default="{ row }">{{ row.resultCount ?? '-' }}</template>
        </el-table-column>
        <el-table-column :label="t('agent.column.latency')" width="90" align="center">
          <template #default="{ row }">{{ row.latencyMs ?? '-' }} ms</template>
        </el-table-column>
        <el-table-column :label="t('agent.column.masked')" min-width="140">
          <template #default="{ row }">{{ row.maskedFields || '-' }}</template>
        </el-table-column>
        <el-table-column :label="t('agent.logs.params')" min-width="200">
          <template #default="{ row }">
            <span class="mono logs__params">{{ stringify(row.requestSummary) }}</span>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-if="!logsLoading && logs.length === 0" :description="t('agent.logs.empty')" :image-size="60" />
      <div class="pager">
        <el-pagination
          v-model:current-page="logsPage"
          :page-size="logsPageSize"
          :total="logsTotal"
          layout="total, prev, pager, next"
          background
          @current-change="loadLogs()"
        />
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
/**
 * Agent 接入管理（M5-00）。
 * - 客户端注册：创建时返回一次 clientSecret（服务端只存 bcrypt 哈希），列表不返回哈希
 * - 工具授权：全量保存，未勾选即撤销；敏感字段与写操作确认按工具单独开关
 * - 调用日志：读 mcp_call_log，按时间倒序，展示结果数 / 耗时 / 脱敏字段 / 错误码
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { FormInstance, FormRules } from 'element-plus';
import { Plus, Refresh, Search } from '@element-plus/icons-vue';
import { MCP_TOOLS, mcpToolDesc, mcpToolName, type McpToolDef } from '@em/shared';
import agentApi from '@/api/agent';
import type { AgentCallLogRow, AgentClientRow, AgentGrantPayload } from '@/api/agent';
import deptApi, { type DeptItem } from '@/api/dept';
import { useAppStore, useAuthStore } from '@/stores';
import { formatDateTime } from '@/utils/datetime';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const canManage = computed(() => authStore.hasPermission('system:agent:manage'));
const toolList: McpToolDef[] = MCP_TOOLS;

const rows = ref<AgentClientRow[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(10);
const keyword = ref('');
const loading = ref(false);
const loadError = ref('');
const enabledCount = computed(() => rows.value.filter((row) => row.status === 1).length);

function toolName(tool: McpToolDef): string {
  return mcpToolName(tool, appStore.locale);
}

function toolDesc(tool: McpToolDef): string {
  return mcpToolDesc(tool, appStore.locale);
}

function stringify(value: unknown): string {
  if (value === null || value === undefined) return '-';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

async function loadClients(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await agentApi.list({
      keyword: keyword.value.trim() || undefined,
      page: page.value,
      pageSize: pageSize.value,
    });
    rows.value = result.items;
    total.value = result.total;
  } catch (error) {
    rows.value = [];
    total.value = 0;
    loadError.value = (error as Error).message || t('common.unknownError');
  } finally {
    loading.value = false;
  }
}

function reload(): void {
  page.value = 1;
  void loadClients();
}

/* ------------------------------ 新增 / 编辑 ------------------------------ */

const formVisible = ref(false);
const formEditingId = ref<string | null>(null);
const saving = ref(false);
const formRef = ref<FormInstance>();
const form = reactive({
  name: '',
  description: '',
  status: 1,
  toolNames: [] as string[],
  /** M5-03：数据范围档位与选中的部门（DEPT 模式） */
  scopeMode: 'INHERIT' as 'INHERIT' | 'DEPT' | 'SELF',
  scopeDeptIds: [] as string[],
});

const deptOptions = ref<DeptItem[]>([]);

/** 部门名按当前语言取（与部门树、员工列表口径一致） */
function deptLabel(dept: DeptItem): string {
  const lang = String(appStore.locale ?? 'zh-CN');
  if (lang.startsWith('vi')) return dept.nameVi || dept.nameZh;
  if (lang.startsWith('en')) return dept.nameEn || dept.nameZh;
  return dept.nameZh || dept.nameVi;
}

/** 列表列里的部门摘要（最多 3 个，其余折叠为 +N） */
function deptText(row: AgentClientRow): string {
  const labels = (row.scopeDeptLabels ?? []).map((item) => {
    const lang = String(appStore.locale ?? 'zh-CN');
    return lang.startsWith('vi') ? item.nameVi || item.nameZh : item.nameZh || item.nameVi;
  });
  if (labels.length === 0) return '-';
  const head = labels.slice(0, 3).join('、');
  return labels.length > 3 ? `${head} +${labels.length - 3}` : head;
}

async function loadDepts(): Promise<void> {
  try {
    deptOptions.value = await deptApi.flat();
  } catch {
    deptOptions.value = [];
  }
}

/** 切到非 DEPT 时清空已选部门，避免提交无关 id */
function onScopeModeChange(): void {
  if (form.scopeMode !== 'DEPT') form.scopeDeptIds = [];
}

const formRules = computed<FormRules>(() => ({
  name: [{ required: true, message: t('agent.validation.nameRequired'), trigger: 'blur' }],
  scopeDeptIds:
    form.scopeMode === 'DEPT'
      ? [
          {
            required: true,
            type: 'array' as const,
            min: 1,
            message: t('agent.validation.scopeDeptRequired'),
            trigger: 'change',
          },
        ]
      : [],
}));

function openForm(row?: AgentClientRow): void {
  formEditingId.value = row?.id ?? null;
  form.name = row?.name ?? '';
  form.description = row?.description ?? '';
  form.status = row?.status ?? 1;
  form.toolNames = [];
  form.scopeMode = row?.scopeMode ?? 'INHERIT';
  form.scopeDeptIds = [...(row?.scopeDeptIds ?? [])];
  formVisible.value = true;
}

async function submitForm(): Promise<void> {
  const instance = formRef.value;
  if (!instance) return;
  const valid = await instance.validate().catch(() => false);
  if (!valid) return;
  saving.value = true;
  try {
    if (formEditingId.value) {
      await agentApi.update(formEditingId.value, {
        name: form.name,
        description: form.description || undefined,
        status: form.status,
        scopeMode: form.scopeMode,
        scopeDeptIds: form.scopeMode === 'DEPT' ? form.scopeDeptIds : [],
      });
      ElMessage.success(t('agent.updated', { name: form.name }));
      formVisible.value = false;
      await loadClients();
    } else {
      const created = await agentApi.create({
        name: form.name,
        description: form.description || undefined,
        toolNames: form.toolNames,
        scopeMode: form.scopeMode,
        scopeDeptIds: form.scopeMode === 'DEPT' ? form.scopeDeptIds : [],
      });
      formVisible.value = false;
      ElMessage.success(t('agent.created', { name: form.name }));
      showSecret(created.clientId, created.clientSecret);
      await loadClients();
    }
  } catch {
    // 拦截器已提示
  } finally {
    saving.value = false;
  }
}

/* ------------------------------ 一次性密钥 ------------------------------ */

const secretVisible = ref(false);
const secretData = reactive({ clientId: '', clientSecret: '' });

function showSecret(clientId: string, clientSecret: string): void {
  secretData.clientId = clientId;
  secretData.clientSecret = clientSecret;
  secretVisible.value = true;
}

async function copySecret(): Promise<void> {
  try {
    await navigator.clipboard.writeText(secretData.clientSecret);
    ElMessage.success(t('agent.copied'));
  } catch {
    ElMessage.warning(secretData.clientSecret);
  }
}

async function handleRotate(row: AgentClientRow): Promise<void> {
  try {
    await ElMessageBox.confirm(t('agent.rotateConfirm', { name: row.name }), t('agent.rotateTitle'), {
      type: 'warning',
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel'),
    });
  } catch {
    return;
  }
  try {
    const result = await agentApi.rotateSecret(row.id);
    ElMessage.success(t('agent.rotated'));
    showSecret(result.clientId, result.clientSecret);
  } catch {
    // 拦截器已提示
  }
}

async function handleDelete(row: AgentClientRow): Promise<void> {
  try {
    await ElMessageBox.confirm(t('agent.deleteConfirm', { name: row.name }), t('agent.deleteTitle'), {
      type: 'warning',
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel'),
    });
  } catch {
    return;
  }
  try {
    await agentApi.remove(row.id);
    ElMessage.success(t('agent.deleted', { name: row.name }));
    await loadClients();
  } catch {
    // 拦截器已提示
  }
}

/* ------------------------------ 工具授权 ------------------------------ */

interface GrantStateItem {
  granted: boolean;
  allowSensitive: boolean;
  requiresConfirmation: boolean;
}

const grantsVisible = ref(false);
const grantsSaving = ref(false);
const grantsClient = ref<AgentClientRow | null>(null);
const grantState = reactive<Record<string, GrantStateItem>>({});

function resetGrantState(): void {
  for (const tool of toolList) {
    grantState[tool.name] = {
      granted: false,
      allowSensitive: false,
      // M5-05 口径③：WRITE 一律强制两步确认，读取工具的开关保持后端建议值
      requiresConfirmation: tool.mode === 'WRITE' ? true : tool.requiresConfirmation,
    };
  }
}

async function openGrants(row: AgentClientRow): Promise<void> {
  grantsClient.value = row;
  resetGrantState();
  grantsVisible.value = true;
  try {
    const result = await agentApi.grants(row.id);
    for (const grant of result.grants) {
      const state = grantState[grant.toolName];
      if (!state) continue;
      state.granted = true;
      state.allowSensitive = grant.allowSensitive;
      state.requiresConfirmation = grant.requiresConfirmation;
    }
    // 历史数据里可能存在 WRITE=false 的旧授权，前端统一拉回强制确认
    for (const tool of toolList) {
      if (tool.mode === 'WRITE' && grantState[tool.name]) grantState[tool.name].requiresConfirmation = true;
    }
  } catch {
    // 拦截器已提示
  }
}

async function saveGrants(): Promise<void> {
  if (!grantsClient.value) return;
  const payload: AgentGrantPayload[] = toolList
    .filter((tool) => grantState[tool.name]?.granted)
    .map((tool) => {
      const state = grantState[tool.name];
      return {
        toolName: tool.name,
        mode: tool.mode,
        allowSensitive: state.allowSensitive,
        requiresConfirmation: tool.mode === 'WRITE' ? true : state.requiresConfirmation,
      };
    });
  grantsSaving.value = true;
  try {
    await agentApi.updateGrants(grantsClient.value.id, payload);
    ElMessage.success(t('agent.grants.saved', { count: payload.length }));
    grantsVisible.value = false;
    await loadClients();
  } catch {
    // 拦截器已提示
  } finally {
    grantsSaving.value = false;
  }
}

/* ------------------------------ 调用日志 ------------------------------ */

const logsVisible = ref(false);
const logsLoading = ref(false);
const logsClient = ref<AgentClientRow | null>(null);

/** M5-05：写操作两步确认的留痕展示 */
interface ConfirmLogView {
  text: string;
  type: 'success' | 'warning' | 'danger';
  tip: string;
}

interface AgentCallRow extends AgentCallLogRow {
  confirm: ConfirmLogView | null;
}

/**
 * 从调用日志里还原确认链路（M5-05）：
 * - 首调签发令牌 → errorCode 9103 + requestSummary.confirmTokenId
 * - 二次调用校验通过 → requestSummary.confirmResult = 'consumed'
 * - 校验失败（过期/重放/参数变更/跨客户端）→ requestSummary.confirmFailReason
 */
function confirmInfo(row: AgentCallLogRow): ConfirmLogView | null {
  const summary = (row.requestSummary ?? {}) as Record<string, unknown>;
  const tokenId =
    typeof row.confirmTokenId === 'string' && row.confirmTokenId
      ? row.confirmTokenId
      : typeof summary.confirmTokenId === 'string'
        ? summary.confirmTokenId
        : '';
  const failReason = typeof summary.confirmFailReason === 'string' ? summary.confirmFailReason : '';
  const token = tokenId ? tokenId.slice(0, 8) : '-';
  if (failReason) {
    return { text: t('agent.logs.confirmInvalid'), type: 'danger', tip: t('agent.logs.confirmInvalidTip', { reason: failReason, token }) };
  }
  if (!tokenId) return null;
  if (summary.confirmResult === 'consumed') {
    return { text: t('agent.logs.confirmConsumed'), type: 'success', tip: t('agent.logs.confirmConsumedTip', { token }) };
  }
  return { text: t('agent.logs.confirmIssued'), type: 'warning', tip: t('agent.logs.confirmIssuedTip', { token }) };
}

const logs = ref<AgentCallRow[]>([]);
const logsTotal = ref(0);
const logsPage = ref(1);
const logsPageSize = ref(10);

async function loadLogs(): Promise<void> {
  if (!logsClient.value) return;
  logsLoading.value = true;
  try {
    const result = await agentApi.logs(logsClient.value.id, {
      page: logsPage.value,
      pageSize: logsPageSize.value,
    });
    logs.value = result.items.map((item) => ({ ...item, confirm: confirmInfo(item) }));
    logsTotal.value = result.total;
  } catch (error) {
    logs.value = [];
    logsTotal.value = 0;
    ElMessage.error((error as Error).message || t('common.unknownError'));
  } finally {
    logsLoading.value = false;
  }
}

async function openLogs(row: AgentClientRow): Promise<void> {
  logsClient.value = row;
  logsPage.value = 1;
  logsVisible.value = true;
  await loadLogs();
}

onMounted(() => {
  void loadClients();
  void loadDepts();
});
</script>

<style scoped>
.scope-depts {
  margin-left: 8px;
  color: var(--fk-text-muted, #6b7685);
  font-size: 12px;
}

.scope-tip {
  margin: 4px 0 0;
  color: var(--fk-text-muted, #6b7685);
  font-size: 12px;
  line-height: 1.5;
}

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
  width: 260px;
}

.grid-table {
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
}

.mono {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  color: #475669;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.tool-picker {
  width: 100%;
}

.tool-picker__tip {
  margin: 0 0 6px;
  font-size: 12px;
  color: var(--fk-text-muted, #8492a6);
}

.tool-picker__row {
  line-height: 26px;
}

.tool-picker__name {
  margin-right: 8px;
}

.tool-picker__code {
  color: #909399;
}

.tool-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tool-cell__name {
  font-weight: 600;
  color: #1f2d3d;
}

.tool-cell__code {
  color: #909399;
}

.tool-cell__desc {
  font-size: 12px;
  color: #8492a6;
}

.secret__alert {
  margin-bottom: 12px;
}

.secret__form {
  margin-top: 4px;
}

.secret__row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.secret__value {
  padding: 4px 8px;
  background: #f5f7fa;
  border-radius: 4px;
  word-break: break-all;
}

.secret__warning {
  margin: 0;
  font-size: 12px;
  color: #e6a23c;
}

.logs__tip {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--fk-text-muted, #8492a6);
}

.logs__params {
  word-break: break-all;
}
</style>