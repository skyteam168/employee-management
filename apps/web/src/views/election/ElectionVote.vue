<!--
  班组长评选 · 评议投票（M4-05）
  - 口径：投票主体 = 评选范围内有登录账号的在职员工，一人对一名候选人一票，禁止投自己，弃权计入参与率；
  - 选票不按数据范围裁剪：批次内通过筛查的候选人全员可见（否则 SELF 范围员工看不到候选人）；
  - 权限：506 查看投票看板 / vote:cast 投票，按钮按权限显隐。
-->
<template>
  <div class="election-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('elections.vote.title') }}</h2>
        <p class="page-head__desc">{{ t('elections.vote.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="reload">{{ t('elections.page.refresh') }}</el-button>
      </div>
    </div>

    <el-card shadow="never" class="filter-card">
      <el-form :inline="true" @submit.prevent>
        <el-form-item :label="t('elections.vote.batch')">
          <el-select
            v-model="batchId"
            style="width: 320px"
            :placeholder="t('elections.vote.noBatch')"
            @change="loadBoard"
          >
            <el-option
              v-for="item in batches"
              :key="item.electionId"
              :label="`${item.code} · ${item.name}`"
              :value="item.electionId"
            >
              <span>{{ item.code }} · {{ item.name }}</span>
              <el-tag size="small" type="info" style="margin-left: 8px">{{ item.status }}</el-tag>
            </el-option>
          </el-select>
        </el-form-item>
        <el-form-item v-if="board" :label="t('elections.vote.window')">
          <span>{{ formatWindow(board.voteStartAt, board.voteEndAt) }}</span>
          <el-tag v-if="board.votingOpen" type="success" size="small" style="margin-left: 8px">
            {{ t('elections.vote.progress') }} {{ board.participationRate }}%
          </el-tag>
          <el-tag v-else type="info" size="small" style="margin-left: 8px">
            {{ t('elections.vote.notOpen') }}
          </el-tag>
        </el-form-item>
      </el-form>
    </el-card>

    <el-empty v-if="!batches.length && !loading" :description="t('elections.vote.noBatchHint')" />

    <el-card v-if="board" shadow="never" class="table-card">
      <template #header>
        <div class="card-head">
          <span>{{ board.code }} · {{ board.name }}</span>
          <span class="card-head__meta">
            {{ t('elections.vote.myVoted', { count: board.myVotedCount, total: board.candidateCount }) }}
            <el-progress
              :percentage="progressPercent"
              :stroke-width="8"
              style="width: 160px; display: inline-block; margin-left: 12px"
            />
          </span>
        </div>
      </template>

      <el-table :data="board.candidates" size="small" border :empty-text="t('elections.page.candidate.empty')">
        <el-table-column prop="employeeNo" :label="t('elections.page.candidate.employeeNo')" width="110" />
        <el-table-column prop="name" :label="t('elections.vote.candidate')" min-width="110" />
        <!-- 班组名称按当前语言取（接口回传 teamNameZh/Vi/En；班组为空时后端已回退部门名） -->
        <el-table-column :label="t('elections.result.team')" min-width="140">
          <template #default="{ row }">{{ teamLabel(row) }}</template>
        </el-table-column>
        <el-table-column prop="positionName" :label="t('elections.page.candidate.position')" min-width="120" />
        <el-table-column :label="t('elections.page.candidate.seniority')" width="120">
          <template #default="{ row }">
            {{ row.seniorityMonths === null ? '-' : t('elections.vote.seniority', { months: row.seniorityMonths }) }}
          </template>
        </el-table-column>
        <el-table-column :label="t('elections.vote.appraisal')" width="100">
          <template #default="{ row }">{{ percent(row.appraisalScoreRate) }}</template>
        </el-table-column>
        <el-table-column :label="t('elections.vote.exam')" width="100">
          <template #default="{ row }">{{ percent(row.examScoreRate) }}</template>
        </el-table-column>
        <el-table-column :label="t('elections.vote.skill')" width="90">
          <template #default="{ row }">
            {{ row.skillMet === null ? '-' : `${row.skillMet}/${row.skillRequired}` }}
          </template>
        </el-table-column>
        <el-table-column :label="t('elections.vote.submit')" min-width="240" fixed="right">
          <template #default="{ row }">
            <span v-if="!row.canVote" class="muted">{{ t('elections.vote.notOpen') }}</span>
            <el-radio-group
              v-else
              v-model="choices[row.employeeId]"
              size="small"
              @change="(val: ElectionVoteChoice) => handleVote(row, val)"
            >
              <el-radio-button value="APPROVE">{{ t('elections.vote.approve') }}</el-radio-button>
              <el-radio-button value="REJECT">{{ t('elections.vote.reject') }}</el-radio-button>
              <el-radio-button value="ABSTAIN">{{ t('elections.vote.abstain') }}</el-radio-button>
            </el-radio-group>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Refresh } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import type {
  ElectionVoteBoard,
  ElectionVoteBoardCandidate,
  ElectionVoteBoardSummary,
  ElectionVoteChoice,
} from '@em/shared';
import { electionApi } from '@/api/election';
import { useAppStore } from '@/stores/app';

const { t } = useI18n();
const appStore = useAppStore();

const loading = ref(false);
const batches = ref<ElectionVoteBoardSummary[]>([]);
const batchId = ref('');
const board = ref<ElectionVoteBoard | null>(null);
const choices = reactive<Record<string, ElectionVoteChoice>>({});

const progressPercent = computed(() => {
  if (!board.value || !board.value.candidateCount) return 0;
  return Math.round((board.value.myVotedCount / board.value.candidateCount) * 100);
});

/** 接口返回的考核/考试得分率已是 0–100 百分数（如 88.8），按 1 位小数直接展示，不能再 ×100 */
function percent(value: number | null): string {
  return value === null ? '-' : `${Number(value.toFixed(1))}%`;
}

/** 班组名称按当前语言取，缺该语言时退回中文（与候选池 orgName 口径一致） */
function teamLabel(row: ElectionVoteBoardCandidate): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return row.teamNameVi || row.teamNameZh || '-';
  if (locale.startsWith('en')) return row.teamNameEn || row.teamNameZh || '-';
  return row.teamNameZh || '-';
}

function formatWindow(start: string | null, end: string | null): string {
  const fmt = (v: string | null) => (v ? v.slice(0, 16).replace('T', ' ') : '-');
  return `${fmt(start)} ~ ${fmt(end)}`;
}

async function loadBatches(): Promise<void> {
  batches.value = await electionApi.voteBoards();
  if (!batchId.value && batches.value.length) {
    const open = batches.value.find((b) => b.votingOpen) ?? batches.value[0];
    batchId.value = open.electionId;
  }
}

async function loadBoard(): Promise<void> {
  if (!batchId.value) {
    board.value = null;
    return;
  }
  loading.value = true;
  try {
    board.value = await electionApi.voteBoard(batchId.value);
    for (const key of Object.keys(choices)) delete choices[key];
    for (const c of board.value.candidates) {
      if (c.myChoice) choices[c.employeeId] = c.myChoice;
    }
  } finally {
    loading.value = false;
  }
}

async function reload(): Promise<void> {
  loading.value = true;
  try {
    await loadBatches();
    await loadBoard();
  } finally {
    loading.value = false;
  }
}

async function handleVote(row: ElectionVoteBoardCandidate, choice: ElectionVoteChoice): Promise<void> {
  if (!board.value) return;
  try {
    await electionApi.submitVote(board.value.electionId, {
      candidateEmployeeId: row.employeeId,
      choice,
    });
    ElMessage.success(
      t('elections.vote.submitted', {
        name: row.name,
        choice: t(`elections.vote.${choice === 'APPROVE' ? 'approve' : choice === 'REJECT' ? 'reject' : 'abstain'}`),
      }),
    );
    await nextTick();
    await loadBoard();
  } catch {
    // 失败时回退到服务端状态，避免界面显示未生效的选择
    await loadBoard();
  }
}

onMounted(async () => {
  await reload();
});
</script>

<style scoped>
.election-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.page-head__title {
  margin: 0 0 4px;
  font-size: 18px;
}
.page-head__desc {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.card-head__meta {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.muted {
  color: var(--el-text-color-placeholder);
  font-size: 13px;
}
</style>