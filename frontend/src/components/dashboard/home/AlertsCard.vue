<template>
  <div class="dash-card alerts-card">
    <div class="dash-card-head">
      <div class="dash-card-title">
        <v-icon icon="mdi-bell-ring-outline" size="18" class="mr-1" />
        Cảnh báo
        <span v-if="alerts.length" class="count-pill" :class="topLevel">{{ alerts.length }}</span>
      </div>
    </div>

    <div v-if="!alerts.length" class="all-good">
      <span class="all-good-icon"><v-icon icon="mdi-check-decagram" size="26" /></span>
      <div>
        <div class="font-weight-bold">Mọi thứ đang ổn</div>
        <div class="text-caption" style="opacity: 0.6;">Không có khách chờ lâu, nick Zalo đều đang kết nối</div>
      </div>
    </div>

    <div v-else class="alert-list">
      <router-link
        v-for="(a, i) in sorted"
        :key="i"
        :to="a.to || '/'"
        class="alert-row"
        :class="`alert-row--${a.level}`"
      >
        <span class="alert-icon"><v-icon :icon="icons[a.level]" size="18" /></span>
        <span class="alert-body">
          <span class="alert-title">{{ a.title }}</span>
          <span v-if="a.detail" class="alert-detail">{{ a.detail }}</span>
        </span>
        <v-icon v-if="a.to" icon="mdi-chevron-right" size="18" class="alert-go" />
      </router-link>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DashboardOverview } from '@/composables/use-dashboard';

const props = defineProps<{ alerts: DashboardOverview['alerts'] }>();
const order = { critical: 0, warning: 1, info: 2 } as const;
const icons = { critical: 'mdi-alert-octagon', warning: 'mdi-alert', info: 'mdi-information' } as const;

const sorted = computed(() => [...(props.alerts ?? [])].sort((a, b) => order[a.level] - order[b.level]));
const topLevel = computed(() => sorted.value[0]?.level ?? 'info');
</script>

<style scoped>
.count-pill {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 20px; height: 20px; padding: 0 6px; margin-left: 6px;
  border-radius: 10px; font-size: 12px; font-weight: 700; color: #fff;
}
.count-pill.critical { background: #e53935; }
.count-pill.warning { background: #fb8c00; }
.count-pill.info { background: #1e88e5; }

.alert-list { display: flex; flex-direction: column; gap: 8px; }
.alert-row {
  display: flex; align-items: center; gap: 12px;
  padding: 10px 12px; border-radius: 12px;
  text-decoration: none; color: inherit;
  border: 1px solid transparent;
  transition: transform 0.12s ease, border-color 0.12s ease;
}
.alert-row:hover { transform: translateX(2px); }
.alert-row--critical { background: rgba(229, 57, 53, 0.08); border-color: rgba(229, 57, 53, 0.25); }
.alert-row--warning { background: rgba(251, 140, 0, 0.08); border-color: rgba(251, 140, 0, 0.22); }
.alert-row--info { background: rgba(30, 136, 229, 0.07); border-color: rgba(30, 136, 229, 0.18); }

.alert-icon {
  width: 32px; height: 32px; border-radius: 9px; flex-shrink: 0;
  display: inline-flex; align-items: center; justify-content: center; color: #fff;
}
.alert-row--critical .alert-icon { background: #e53935; }
.alert-row--warning .alert-icon { background: #fb8c00; }
.alert-row--info .alert-icon { background: #1e88e5; }
.alert-row--critical .alert-icon :deep(.v-icon) { animation: pulse 1.6s ease-in-out infinite; }

.alert-body { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.alert-title { font-size: 14px; font-weight: 600; line-height: 1.3; }
.alert-detail { font-size: 12px; opacity: 0.65; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.alert-go { opacity: 0.4; }

.all-good { display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 12px; background: rgba(0, 200, 83, 0.08); }
.all-good-icon { color: #00a152; }

@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
</style>
