import { createApp } from 'vue';
import ElementPlus, { ElMessage } from 'element-plus';
import * as ElementPlusIconsVue from '@element-plus/icons-vue';
import 'element-plus/dist/index.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import App from './App.vue';
import router, { resetMenuRoutes } from './router';
import pinia from './stores';
import i18n, { translate } from './locales';
import { setUnauthorizedHandler } from './api/http';
import permissionDirective from './directives/permission';
import { useAuthStore } from './stores/auth';
import { initTheme } from './stores/theme';
import './styles/index.css';

// 主题（明/暗 + 主色）必须先于挂载落地，否则首屏会闪一下浅色
initTheme();

const app = createApp(App);

for (const [name, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(name, component);
}

app.use(pinia);
app.use(i18n);
app.use(ElementPlus);
app.use(router);
app.directive('permission', permissionDirective);

// 令牌失效统一出口：清登录态 + 回登录页（rule.md §7.6）
setUnauthorizedHandler(() => {
  const current = router.currentRoute.value;
  if (current.name === 'Login') return;
  useAuthStore().reset();
  resetMenuRoutes();
  ElMessage.warning(translate('common.sessionExpired'));
  void router.replace({
    path: '/login',
    query: current.fullPath && current.fullPath !== '/' ? { redirect: current.fullPath } : {},
  });
});

app.mount('#app');