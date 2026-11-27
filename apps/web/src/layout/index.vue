<script setup lang="ts">
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import AppNavbar from './components/AppNavbar.vue';
import AppSidebar from './components/AppSidebar.vue';
import TagsView from './components/TagsView.vue';

const route = useRoute();
/** 「刷新当前页」计数：变化即重建当前路由组件（由页签栏触发，M6-09） */
const refreshKey = ref(0);

function refreshView(): void {
  refreshKey.value += 1;
}
</script>

<template>
  <div class="app-shell">
    <AppSidebar />
    <div class="app-body">
      <AppNavbar />
      <TagsView @refresh="refreshView" />
      <main class="app-main">
        <router-view v-slot="{ Component }">
          <transition name="fade" mode="out-in">
            <component :is="Component" :key="`${route.path}#${refreshKey}`" />
          </transition>
        </router-view>
      </main>
    </div>
  </div>
</template>