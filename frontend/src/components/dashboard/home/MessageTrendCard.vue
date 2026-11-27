<template>
  <div class="dash-card">
    <div class="dash-card-head">
      <div>
        <div class="dash-card-title">Tin nhắn 30 ngày</div>
        <div class="dash-card-sub">
          {{ totals.received.toLocaleString('vi-VN') }} tin đến · {{ totals.sent.toLocaleString('vi-VN') }} tin gửi
          <template v-if="totals.ai"> · {{ totals.ai.toLocaleString('vi-VN') }} tin AI</template>
        </div>
      </div>
      <v-btn-toggle v-model="range" density="compact" variant="outlined" divided mandatory class="range-toggle">
        <v-btn :value="7" size="small">7 ngày</v-btn>
        <v-btn :value="30" size="small">30 ngày</v-btn>
      </v-btn-toggle>
    </div>
    <div class="chart-box">
      <Line v-if="chartData" :data="chartData" :options="options" />
      <div v-else class="chart-empty">Chưa có tin nhắn trong khoảng này</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Line } from 'vue-chartjs';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend,
  type ScriptableContext,
} from 'chart.js';
import type { DashboardOverview } from '@/composables/use-dashboard';
import { useChartTheme, withAlpha } from './chart-theme';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend);

const props = defineProps<{ data: DashboardOverview['daily'] }>();
const range = ref(30);
const t = useChartTheme();

const rows = computed(() => (props.data ?? []).slice(-range.value));
const totals = computed(() => rows.value.reduce(
  (a, r) => ({ received: a.received + r.received, sent: a.sent + r.sent, ai: a.ai + r.ai }),
  { received: 0, sent: 0, ai: 0 },
));

function gradient(color: string) {
  return (ctx: ScriptableContext<'line'>) => {
    const { chart } = ctx;
    const area = chart.chartArea;
    if (!area) return withAlpha(color, 0.15);
    const g = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    g.addColorStop(0, withAlpha(color, 0.32));
    g.addColorStop(1, withAlpha(color, 0));
    return g;
  };
}

const chartData = computed(() => {
  if (!rows.value.some((r) => r.received || r.sent || r.ai)) return null;
  const c = t.value;
  const line = (label: string, key: 'received' | 'sent' | 'ai', color: string, fill: boolean) => ({
    label,
    data: rows.value.map((r) => r[key]),
    borderColor: color,
    backgroundColor: fill ? gradient(color) : color,
    fill,
    tension: 0.35,
    cubicInterpolationMode: 'monotone' as const,
    borderWidth: 2.5,
    pointRadius: 0,
    pointHoverRadius: 5,
    pointHoverBackgroundColor: color,
    pointHoverBorderColor: '#fff',
    pointHoverBorderWidth: 2,
  });
  return {
    labels: rows.value.map((r) => `${r.date.slice(8, 10)}/${r.date.slice(5, 7)}`),
    datasets: [
      line('Khách gửi đến', 'received', c.received, true),
      line('Mình gửi đi', 'sent', c.sent, true),
      { ...line('AI trả lời', 'ai', c.ai, false), borderDash: [5, 4], borderWidth: 2 },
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
        labels: { color: c.text, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, padding: 14, font: { size: 12 } },
      },
      tooltip: {
        backgroundColor: c.tooltipBg, padding: 10, cornerRadius: 8, boxPadding: 4, usePointStyle: true,
        titleFont: { weight: 'bold' as const }, bodySpacing: 4,
      },
    },
    scales: {
      x: { grid: { display: false }, border: { display: false }, ticks: { color: c.text, maxTicksLimit: 10, font: { size: 11 } } },
      y: {
        beginAtZero: true, border: { display: false }, grid: { color: c.grid },
        ticks: { color: c.text, maxTicksLimit: 5, font: { size: 11 }, precision: 0 },
      },
    },
  };
});
</script>

<style scoped>
.chart-box { height: 280px; position: relative; }
.range-toggle { height: 30px; }
</style>
