/** 界面状态：语言、侧边栏（与业务数据无关，业务数据不进 store，rule.md §3） */
import type { AppLocale } from '@em/shared';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { LOCALE_STORAGE_KEY, detectLocale, i18n } from '@/locales';

const SIDEBAR_KEY = 'em.sidebarCollapsed';

export const useAppStore = defineStore('app', () => {
  const locale = ref<AppLocale>(detectLocale());
  const sidebarCollapsed = ref(localStorage.getItem(SIDEBAR_KEY) === '1');

  function setLocale(next: AppLocale): void {
    locale.value = next;
    i18n.global.locale.value = next;
    localStorage.setItem(LOCALE_STORAGE_KEY, next);
    document.documentElement.lang = next;
  }

  function toggleSidebar(): void {
    sidebarCollapsed.value = !sidebarCollapsed.value;
    localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed.value ? '1' : '0');
  }

  return { locale, sidebarCollapsed, setLocale, toggleSidebar };
});