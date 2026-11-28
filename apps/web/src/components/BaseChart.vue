<!--
  统一图表封装（rule.md §7.8：图表一律走该组件，ECharts 5.x 按需注册）
  - 只接收 ECharts option，不做业务计算；
  - 容器尺寸变化自动 resize（侧边栏收起 / 窗口缩放）；
  - loading 由外部控制，空数据请由页面给出提示，不传 option 即可。
-->
<template>
  <div
    ref="chartRef"
    v-loading="loading"
    class="base-chart"
    :style="{ height: typeof height === 'number' ? `${height}px` : height }"
  />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { BarChart, HeatmapChart, LineChart, PieChart } from 'echarts/charts';
import {
  DatasetComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import type { EChartsCoreOption, EChartsType } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useThemeStore } from '@/stores/theme';

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  DatasetComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

const props = withDefaults(
  defineProps<{
    option: EChartsCoreOption;
    /** 数字按 px 处理，也可直接给 '40vh' 这类 CSS 值 */
    height?: number | string;
    loading?: boolean;
  }>(),
  { height: 300, loading: false },
);

/* 暗色图表主题（M6-25）：随主题切换重建实例，避免轴标签/图例在暗底上看不清 */
const DARK_THEME = 'fk-dark';

echarts.registerTheme(DARK_THEME, {
  color: ['#4c8dff', '#2fd1a5', '#f5a524', '#e65246', '#a78bfa', '#38bdf8', '#f472b6', '#84cc16'],
  backgroundColor: 'transparent',
  textStyle: { color: '#c7d2e3' },
  title: { textStyle: { color: '#e6ebf5' } },
  legend: { textStyle: { color: '#c7d2e3' } },
  tooltip: {
    backgroundColor: 'rgba(20, 28, 42, 0.95)',
    borderColor: '#2a3446',
    textStyle: { color: '#e6ebf5' },
  },
  categoryAxis: {
    axisLine: { lineStyle: { color: '#3a4761' } },
    axisTick: { lineStyle: { color: '#3a4761' } },
    axisLabel: { color: '#93a1b7' },
    splitLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.06)' } },
  },
  valueAxis: {
    axisLine: { lineStyle: { color: '#3a4761' } },
    axisTick: { lineStyle: { color: '#3a4761' } },
    axisLabel: { color: '#93a1b7' },
    splitLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.06)' } },
  },
});

const theme = useThemeStore();

const chartRef = ref<HTMLDivElement | null>(null);
let chart: EChartsType | null = null;
let observer: ResizeObserver | null = null;

function render(): void {
  if (!chart) return;
  // 图表容器背景透明，底色由页面卡片决定
  chart.setOption({ backgroundColor: 'transparent', ...props.option }, true);
}

function createChart(): void {
  if (!chartRef.value) return;
  chart?.dispose();
  chart = echarts.init(chartRef.value, theme.isDark ? DARK_THEME : undefined);
  render();
}

onMounted(() => {
  if (!chartRef.value) return;
  createChart();
  observer = new ResizeObserver(() => chart?.resize());
  observer.observe(chartRef.value);
});

watch(() => props.option, render, { deep: true });
watch(() => theme.isDark, () => createChart());

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
  chart?.dispose();
  chart = null;
});
</script>

<style scoped>
.base-chart {
  width: 100%;
  min-height: 120px;
}
</style>