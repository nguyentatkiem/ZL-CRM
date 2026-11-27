<template>
  <div class="kpi-grid">
    <div v-for="card in cards" :key="card.key" class="kpi-card" :class="{ 'kpi-card--alert': card.alert }" :style="{ '--c': card.color }">
      <div class="kpi-head">
        <span class="kpi-icon" :style="{ background: card.tint, color: card.color }">
          <v-icon :icon="card.icon" size="20" />
        </span>
        <span class="kpi-title">{{ card.title }}</span>
      </div>
      <div class="kpi-value">{{ fmt(card.value) }}</div>
      <div class="kpi-foot">
        <template v-if="card.delta !== null">
          <span class="kpi-delta" :class="card.delta >= 0 ? 'up' : 'down'">
            <v-icon :icon="card.delta >= 0 ? 'mdi-arrow-up' : 'mdi-arrow-down'" size="14" />
            {{ Math.abs(card.delta) }}%
          </span>
          <span class="kpi-note">so với cùng giờ hôm qua</span>
        </template>
        <span v-else class="kpi-note">{{ card.note }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DashboardOverview } from '@/composables/use-dashboard';

const props = defineProps<{ kpi: DashboardOverview['kpi'] | null; accounts: DashboardOverview['accounts'] | null }>();

function pct(now: number, before: number): number | null {
  if (!before) return now ? null : 0;
  return Math.round(((now - before) / before) * 100);
}

const fmt = (v: number | undefined) => (v === undefined ? '—' : v.toLocaleString('vi-VN'));

const cards = computed(() => {
  const k = props.kpi;
  return [
    {
      key: 'in', title: 'Tin khách gửi đến', value: k?.messagesIn, icon: 'mdi-message-arrow-left-outline',
      color: '#2962ff', tint: 'rgba(41,98,255,0.12)',
      delta: k ? pct(k.messagesIn, k.messagesInYesterday) : null, note: 'hôm nay',
    },
    {
      key: 'out', title: 'Tin đã gửi đi', value: k?.messagesOut, icon: 'mdi-message-arrow-right-outline',
      color: '#00a896', tint: 'rgba(0,168,150,0.12)',
      delta: k ? pct(k.messagesOut, k.messagesOutYesterday) : null, note: 'hôm nay',
    },
    {
      key: 'wait', title: 'Khách đang chờ', value: k?.waitingReply, icon: 'mdi-timer-sand',
      color: '#ff3d00', tint: 'rgba(255,61,0,0.12)', alert: (k?.waitingReply ?? 0) > 0,
      delta: null, note: k && k.waitingReplyAll > k.waitingReply ? `3 ngày qua · tồn cũ ${(k.waitingReplyAll - k.waitingReply).toLocaleString('vi-VN')}` : 'nhắn riêng, 3 ngày qua',
    },
    {
      key: 'active', title: 'Hội thoại hoạt động', value: k?.activeConversations, icon: 'mdi-forum-outline',
      color: '#7c4dff', tint: 'rgba(124,77,255,0.12)',
      delta: k ? pct(k.activeConversations, k.activeConversationsYesterday) : null, note: 'hôm nay',
    },
    {
      key: 'ai', title: 'AI đã trả lời', value: k?.aiReplies, icon: 'mdi-robot-happy-outline',
      color: '#ff9100', tint: 'rgba(255,145,0,0.14)', delta: null, note: 'tin trong nhóm hôm nay',
    },
    {
      key: 'contacts', title: 'Tổng khách hàng', value: k?.totalContacts, icon: 'mdi-account-group-outline',
      color: '#00897b', tint: 'rgba(0,137,123,0.12)', delta: null,
      note: k ? `+${k.newContactsThisWeek.toLocaleString('vi-VN')} trong 7 ngày` : '',
    },
  ];
});
</script>

<style scoped>
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 14px;
}
@media (max-width: 1280px) { .kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 600px) { .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

.kpi-card {
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.08);
  border-radius: 14px;
  padding: 14px 16px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.kpi-card:hover { transform: translateY(-2px); box-shadow: 0 6px 18px rgba(16, 24, 40, 0.08); }
.kpi-card--alert { border-color: rgba(255, 61, 0, 0.35); }

.kpi-head { display: flex; align-items: center; gap: 10px; }
.kpi-icon {
  width: 34px; height: 34px; border-radius: 10px;
  display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.kpi-title { font-size: 13px; opacity: 0.7; line-height: 1.2; }
.kpi-value { font-size: 28px; font-weight: 700; margin: 10px 0 4px; letter-spacing: -0.5px; font-variant-numeric: tabular-nums; }
.kpi-foot { display: flex; align-items: center; gap: 6px; font-size: 12px; min-height: 18px; flex-wrap: wrap; }
.kpi-note { opacity: 0.55; }
.kpi-delta { display: inline-flex; align-items: center; font-weight: 600; border-radius: 6px; padding: 0 5px; }
.kpi-delta.up { color: #00a152; background: rgba(0, 200, 83, 0.12); }
.kpi-delta.down { color: #d84315; background: rgba(255, 61, 0, 0.1); }
</style>
