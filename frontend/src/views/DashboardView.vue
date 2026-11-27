<template>
  <div>
    <!--
      ATTRIBUTION BANNER — Required by Apache License 2.0 NOTICE clause §4(d).
      Source data is obfuscated in src/composables/use-attribution.ts; see that
      file + the NOTICE file at the repository root before modifying.
      Removing this element is a license violation unless you hold a commercial
      license from the maintainer (dmman16pn@gmail.com).
    -->
    <a
      v-if="attribution.enabled.value"
      class="contact-marquee dashboard-marquee"
      :href="attribution.href"
      target="_blank"
      rel="noopener"
      :title="attribution.text"
    >
      <span class="marquee-track">
        {{ attribution.text }}&nbsp;•&nbsp;{{ attribution.text }}&nbsp;•&nbsp;
      </span>
    </a>

    <div class="dash-home">
      <div class="dash-header">
        <div>
          <h1 class="dash-h1">{{ greeting }}</h1>
          <div class="dash-date">
            {{ todayLabel }}
            <span v-if="updatedLabel" class="dash-updated">· cập nhật {{ updatedLabel }}</span>
          </div>
        </div>
        <div class="dash-actions">
          <span v-if="overview" class="nick-chip" :class="overview.accounts.connected === overview.accounts.total ? 'ok' : 'bad'">
            <span class="dot" />
            {{ overview.accounts.connected }}/{{ overview.accounts.total }} nick Zalo kết nối
          </span>
          <v-btn variant="tonal" color="primary" size="small" prepend-icon="mdi-refresh" :loading="loading" @click="fetchOverview">
            Làm mới
          </v-btn>
        </div>
      </div>

      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

      <template v-if="overview">
        <KpiStrip :kpi="overview.kpi" :accounts="overview.accounts" class="mb-4" />

        <div class="dash-grid-main">
          <MessageTrendCard :data="overview.daily" />
          <AlertsCard :alerts="overview.alerts" />
        </div>

        <div class="dash-grid-3">
          <HourlyCard :data="overview.hourly" />
          <WaitingCard :items="overview.waiting" :total="overview.kpi.waitingReply" />
          <TopGroupsCard :groups="overview.topGroups" :ai="overview.ai" />
        </div>
      </template>

      <div v-else-if="loading" class="dash-skeleton">
        <v-skeleton-loader v-for="n in 3" :key="n" type="card" class="mb-4" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import KpiStrip from '@/components/dashboard/home/KpiStrip.vue';
import MessageTrendCard from '@/components/dashboard/home/MessageTrendCard.vue';
import HourlyCard from '@/components/dashboard/home/HourlyCard.vue';
import AlertsCard from '@/components/dashboard/home/AlertsCard.vue';
import WaitingCard from '@/components/dashboard/home/WaitingCard.vue';
import TopGroupsCard from '@/components/dashboard/home/TopGroupsCard.vue';
import { useDashboardOverview } from '@/composables/use-dashboard';
import { useAuthStore } from '@/stores/auth';
// Apache 2.0 §4(d) attribution — see src/composables/use-attribution.ts + NOTICE
import { useAttribution } from '@/composables/use-attribution';

const attribution = useAttribution();
const auth = useAuthStore();
const { overview, loading, error, fetchOverview } = useDashboardOverview();

const now = ref(Date.now());
const greeting = computed(() => {
  const h = new Date(now.value).getHours();
  const part = h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  const name = auth.user?.fullName;
  return name ? `${part}, ${name}` : part;
});
const todayLabel = computed(() => new Date(now.value).toLocaleDateString('vi-VN', {
  weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
}));
const updatedLabel = computed(() => {
  if (!overview.value) return '';
  const min = Math.round((now.value - new Date(overview.value.generatedAt).getTime()) / 60000);
  return min < 1 ? 'vừa xong' : `${min} phút trước`;
});

// Tự làm mới mỗi 60 giây, chỉ khi tab đang mở để không tốn truy vấn
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  fetchOverview();
  timer = setInterval(() => {
    now.value = Date.now();
    if (document.visibilityState === 'visible') fetchOverview();
  }, 60000);
});
onUnmounted(() => clearInterval(timer));
</script>

<style scoped>
.dash-home { padding: 4px 20px 24px; }
@media (max-width: 600px) { .dash-home { padding: 4px 12px 16px; } }
.dash-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 18px; flex-wrap: wrap; }
.dash-h1 { color: #1a2433; font-size: 24px; font-weight: 700; letter-spacing: -0.3px; line-height: 1.2; }
.dash-date { color: #1a2433; font-size: 13px; opacity: 0.6; margin-top: 4px; text-transform: capitalize; }
.dash-updated { text-transform: none; }
.dash-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.nick-chip {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;
  padding: 5px 10px; border-radius: 999px;
}
.nick-chip .dot { width: 8px; height: 8px; border-radius: 50%; }
.nick-chip.ok { background: rgba(0, 200, 83, 0.1); color: #00a152; }
.nick-chip.ok .dot { background: #00c853; }
.nick-chip.bad { background: rgba(251, 140, 0, 0.12); color: #e65100; }
.nick-chip.bad .dot { background: #fb8c00; }
.dash-grid-main { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 16px; margin-bottom: 16px; }
.dash-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
@media (max-width: 1200px) {
  .dash-grid-main { grid-template-columns: minmax(0, 1fr); }
  .dash-grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 720px) { .dash-grid-3 { grid-template-columns: minmax(0, 1fr); } }
.contact-marquee {
  display: block;
  width: 25%;
  margin: 0 0 16px auto; /* right-align */
  padding: 8px 12px;
  background: rgba(0, 242, 255, 0.08);
  border: 1px solid rgba(0, 242, 255, 0.25);
  border-radius: 6px;
  color: #00d4e0;
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  overflow: hidden;
  white-space: nowrap;
}
.contact-marquee:hover {
  background: rgba(0, 242, 255, 0.14);
}
.marquee-track {
  display: inline-block;
  animation: marquee 30s linear infinite;
  padding-left: 100%;
}
.contact-marquee:hover .marquee-track {
  animation-play-state: paused;
}
@keyframes marquee {
  0% { transform: translateX(0); }
  100% { transform: translateX(-100%); }
}
</style>

<style>
/* Khung dùng chung cho các thẻ ở trang chủ (components/dashboard/home/*) */
.dash-home .dash-card {
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.08);
  border-radius: 16px;
  padding: 16px 18px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
  min-width: 0;
}
.dash-home .dash-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.dash-home .dash-card-title { font-size: 15px; font-weight: 700; display: flex; align-items: center; }
.dash-home .dash-card-sub { font-size: 12px; opacity: 0.6; margin-top: 2px; }
.dash-home .chart-empty {
  height: 100%; min-height: 200px; display: flex; align-items: center; justify-content: center;
  font-size: 13px; opacity: 0.55; border: 1px dashed rgba(var(--v-border-color), 0.2); border-radius: 12px;
}
.dash-home .chart-empty.small { min-height: 120px; }
</style>
