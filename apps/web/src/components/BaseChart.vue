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

const chartRef = ref<HTMLDivElement | null>(null);
let chart: EChartsType | null = null;
let observer: ResizeObserver | null = null;

function render(): void {
  if (!chart) return;
  chart.setOption(props.option, true);
}

onMounted(() => {
  if (!chartRef.value) return;
  chart = echarts.init(chartRef.value);
  render();
  observer = new ResizeObserver(() => chart?.resize());
  observer.observe(chartRef.value);
});

watch(() => props.option, render, { deep: true });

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