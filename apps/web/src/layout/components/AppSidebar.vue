<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { HomeFilled } from '@element-plus/icons-vue';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { groupMenus, menuLabel, resolveMenuIcon } from '@/utils/menu';
import { APP_RELEASE_LABEL } from '@/constants/release';

const app = useAppStore();
const auth = useAuthStore();
const route = useRoute();
const { t } = useI18n();

const collapsed = computed(() => app.sidebarCollapsed);
const groups = computed(() => groupMenus(auth.menus));
const activeIndex = computed(() => route.path);
</script>

<template>
  <aside class="app-sidebar" :class="{ 'is-collapsed': collapsed }">
    <div class="brand">
      <div class="brand-mark">FK</div>
      <div v-show="!collapsed" class="brand-text">
        <strong>{{ t('login.brand') }}</strong>
        <span>{{ t('common.appShort') }}</span>
      </div>
    </div>

    <el-scrollbar class="menu-scroll">
      <el-menu
        :default-active="activeIndex"
        :collapse="collapsed"
        :collapse-transition="false"
        router
        class="app-menu"
      >
        <el-menu-item index="/dashboard">
          <el-icon><HomeFilled /></el-icon>
          <template #title>{{ t('menu.home') }}</template>
        </el-menu-item>

        <el-menu-item-group
          v-for="group in groups"
          :key="group.module"
          :title="collapsed ? '' : group.label"
        >
          <el-menu-item
            v-for="item in group.items"
            :key="item.code"
            :index="item.routePath ?? '/'"
          >
            <el-icon><component :is="resolveMenuIcon(item.icon)" /></el-icon>
            <template #title>{{ menuLabel(item) }}</template>
          </el-menu-item>
        </el-menu-item-group>
      </el-menu>

      <div v-if="!auth.menus.length && !collapsed" class="empty-menu">
        {{ t('dashboard.noMenu') }}
      </div>
    </el-scrollbar>

    <div v-show="!collapsed" class="sidebar-foot">{{ APP_RELEASE_LABEL }}</div>
  </aside>
</template>