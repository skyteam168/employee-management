<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { menuLabel, resolveMenuIcon } from '@/utils/menu';

const { t } = useI18n();
const auth = useAuthStore();
const router = useRouter();

const scopeLabel = computed(() => {
  if (auth.dataScope === 'ALL') return t('layout.allData');
  if (auth.dataScope === 'DEPT') return t('layout.deptScope');
  return t('layout.selfScope');
});

const stats = computed(() => [
  { key: 'menu', label: t('dashboard.menuCount'), value: auth.menus.length },
  { key: 'perm', label: t('dashboard.permCount'), value: auth.permissions.size },
  { key: 'role', label: t('dashboard.roleCount'), value: auth.roles.length },
  { key: 'scope', label: t('dashboard.dataScope'), value: scopeLabel.value },
]);

const apiDocsUrl = computed(() => {
  const origin = window.location.origin.replace(/:\d+$/, ':3200');
  return `${origin}/docs`;
});
</script>

<template>
  <div class="dashboard">
    <section class="hero page-card">
      <div>
        <h2>{{ t('dashboard.greeting', { name: auth.displayName }) }}</h2>
        <p>{{ t('dashboard.subtitle', { username: auth.user?.username }) }}</p>
      </div>
      <el-tag type="success" effect="plain" size="large">
        {{ t('common.buildTag') }}
      </el-tag>
    </section>

    <section class="stats">
      <div v-for="item in stats" :key="item.key" class="stat page-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </div>
    </section>

    <el-alert :title="t('dashboard.m0Title')" type="info" :closable="false" show-icon class="m0-alert">
      <p>{{ t('dashboard.m0Desc') }}</p>
      <a :href="apiDocsUrl" target="_blank" rel="noopener">{{ t('dashboard.apiDoc') }}</a>
    </el-alert>

    <section class="page-card quick">
      <div class="section-head">
        <h3>{{ t('dashboard.quickNav') }}</h3>
        <span>{{ t('dashboard.overview') }}</span>
      </div>
      <div v-if="auth.menus.length" class="quick-grid">
        <button
          v-for="menu in auth.menus"
          :key="menu.code"
          type="button"
          class="quick-item"
          @click="router.push(menu.routePath ?? '/')"
        >
          <el-icon :size="18"><component :is="resolveMenuIcon(menu.icon)" /></el-icon>
          <span>{{ menuLabel(menu) }}</span>
        </button>
      </div>
      <el-empty v-else :description="t('dashboard.noMenu')" />
    </section>
  </div>
</template>

<style scoped>
.dashboard {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 26px;
  background: linear-gradient(96deg, #ffffff 0%, #f3f6ff 100%);
}

.hero h2 {
  margin: 0 0 6px;
  font-size: 20px;
  font-weight: 700;
  color: var(--fk-text);
}

.hero p {
  margin: 0;
  font-size: 12px;
  color: var(--fk-text-muted);
}

.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 18px 20px;
}

.stat-label {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.stat-value {
  font-size: 26px;
  font-weight: 700;
  color: var(--fk-blue);
}

.m0-alert p {
  margin: 4px 0 6px;
  font-size: 12px;
  line-height: 1.7;
}

.quick {
  padding: 20px 24px 24px;
}

.section-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 16px;
}

.section-head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.section-head span {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 12px;
}

.quick-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border: 1px solid var(--fk-border);
  border-radius: 10px;
  background: #fff;
  color: var(--fk-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
}

.quick-item:hover {
  border-color: var(--fk-blue);
  box-shadow: var(--fk-shadow-sm);
  transform: translateY(-1px);
  color: var(--fk-blue);
}
</style>