<script setup lang="ts">
import { computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { elementLocales } from '@/locales';
import { applyDocumentTitle } from '@/router';
import { useAppStore } from '@/stores/app';

const app = useAppStore();
const route = useRoute();
const { t } = useI18n();
const elLocale = computed(() => elementLocales[app.locale]);

// 切换语言时同步浏览器标题（菜单名来自后端三语字段）
watch(
  () => app.locale,
  () => applyDocumentTitle(route),
);
</script>

<template>
  <el-config-provider :locale="elLocale">
    <router-view />
  </el-config-provider>
  <span class="sr-only">{{ t('common.appName') }}</span>
</template>