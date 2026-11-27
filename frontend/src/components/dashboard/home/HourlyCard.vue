<template>
  <div class="dash-card">
    <div class="dash-card-head">
      <div>
        <div class="dash-card-title">Khách nhắn theo giờ</div>
        <div class="dash-card-sub">
          <template v-if="peak">Cao điểm hôm nay: {{ peak.hour }}h ({{ peak.today.toLocaleString('vi-VN') }} tin)</template>
          <template v-else>Hôm nay chưa có tin đến</template>
        </div>
      </div>
    </div>
    <div class="chart-box">
      <Bar v-if="chartData" :data="chartData" :options="options" />
      <div v-else class="chart-empty">Chưa có dữ liệu</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Bar } from 'vue-chartjs';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip, Legend } from 'chart.js';
import type { DashboardOverview } from '@/composables/use-dashboard';
import { useChartTheme, withAlpha } from './chart-theme';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const props = defineProps<{ data: DashboardOverview['hourly'] }>();
const t = useChartTheme();
const currentHour = new Date().getHours();

const peak = computed(() => {
  const rows = props.data ?? [];
  const top = rows.reduce<DashboardOverview['hourly'][number] | null>((m, r) => (!m || r.today > m.today ? r : m), null);
  return top && top.today > 0 ? top : null;
});

const chartData = computed(() => {
  const rows = props.data ?? [];
  if (!rows.some((r) => r.today || r.yesterday)) return null;
  const c = t.value;
  return {
    labels: rows.map((r) => `${r.hour}h`),
    datasets: [
      {
        label: 'Hôm nay',
        data: rows.map((r) => r.today),
        backgroundColor: rows.map((r) => (r.hour === currentHour ? c.received : withAlpha(c.received, 0.75))),
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 18,
      },
      {
        label: 'Hôm qua',
        data: rows.map((r) => r.yesterday),
        backgroundColor: c.muted,
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 18,
      },
    ],
  };
});

const options = computed(() => {
  const c = t.value;
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index' as const, intersect: false },
    plugins: {
      legend: {
        position: 'top' as const, align: 'end' as const,
        labels: { color: c.text, usePointStyle: true, pointStyle: 'rectRounded', boxWidth: 10, boxHeight: 10, padding: 14, font: { size: 12 } },
      },
      tooltip: { backgroundColor: c.tooltipBg, padding: 10, cornerRadius: 8, boxPadding: 4, usePointStyle: true },
    },
    scales: {
      x: { grid: { display: false }, border: { display: false }, ticks: { color: c.text, maxTicksLimit: 12, font: { size: 11 } } },
      y: { beginAtZero: true, border: { display: false }, grid: { color: c.grid }, ticks: { color: c.text, maxTicksLimit: 5, precision: 0, font: { size: 11 } } },
    },
  };
});
</script>

<style scoped>
.chart-box { height: 280px; position: relative; }
</style>
