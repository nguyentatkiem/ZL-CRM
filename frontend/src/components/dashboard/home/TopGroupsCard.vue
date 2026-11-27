<template>
  <div class="dash-card">
    <div class="dash-card-head">
      <div>
        <div class="dash-card-title">Nhóm sôi nổi hôm nay</div>
        <div class="dash-card-sub">Theo số tin nhắn trong ngày</div>
      </div>
    </div>

    <div v-if="!groups.length" class="chart-empty small">Hôm nay các nhóm chưa có tin mới</div>

    <div v-for="(g, i) in groups" :key="g.id" class="group-row">
      <span class="rank" :class="{ top: i === 0 }">{{ i + 1 }}</span>
      <span class="group-body">
        <span class="group-line">
          <span class="group-name" :title="g.name">{{ g.name }}</span>
          <span class="group-count">{{ g.messages.toLocaleString('vi-VN') }}</span>
        </span>
        <span class="bar-track"><span class="bar-fill" :style="{ width: `${(g.messages / max) * 100}%` }" /></span>
        <span v-if="g.members" class="group-members">{{ g.members.toLocaleString('vi-VN') }} thành viên</span>
      </span>
    </div>

    <div class="ai-strip">
      <span class="ai-dot" :class="ai.errors ? 'err' : ai.sent ? 'on' : 'idle'" />
      <span class="ai-text">
        AI trả lời nhóm 24 giờ qua: <b>{{ ai.sent }}</b> tin
        <template v-if="ai.errors"> · <b class="err-text">{{ ai.errors }} lỗi</b></template>
        <template v-if="ai.lastAt"> · gần nhất {{ timeAgo(ai.lastAt) }}</template>
      </span>
      <v-btn to="/settings/crm/group-auto-reply" size="x-small" variant="text" icon="mdi-cog-outline" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DashboardOverview } from '@/composables/use-dashboard';

const props = defineProps<{ groups: DashboardOverview['topGroups']; ai: DashboardOverview['ai'] }>();
const max = computed(() => Math.max(1, ...props.groups.map((g) => g.messages)));

function timeAgo(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'vừa xong';
  if (min < 60) return `${min} phút trước`;
  if (min < 1440) return `${Math.floor(min / 60)} giờ trước`;
  return `${Math.floor(min / 1440)} ngày trước`;
}
</script>

<style scoped>
.group-row { display: flex; gap: 12px; padding: 7px 0; align-items: flex-start; }
.rank {
  width: 24px; height: 24px; border-radius: 7px; flex-shrink: 0; margin-top: 1px;
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 12px; font-weight: 700; background: rgba(var(--v-theme-on-surface), 0.06);
}
.rank.top { background: linear-gradient(135deg, #ffb300, #ff6d00); color: #fff; }
.group-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.group-line { display: flex; justify-content: space-between; gap: 8px; }
.group-name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.group-count { font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
.bar-track { height: 6px; border-radius: 3px; background: rgba(var(--v-theme-on-surface), 0.06); overflow: hidden; }
.bar-fill { display: block; height: 100%; border-radius: 3px; background: linear-gradient(90deg, rgb(var(--v-theme-primary)), #7c4dff); }
.group-members { font-size: 11px; opacity: 0.5; }

.ai-strip {
  display: flex; align-items: center; gap: 8px; margin-top: 10px; padding: 8px 10px;
  border-radius: 10px; background: rgba(255, 145, 0, 0.08); font-size: 12px;
}
.ai-text { flex: 1; }
.ai-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.ai-dot.on { background: #00c853; box-shadow: 0 0 0 3px rgba(0, 200, 83, 0.2); }
.ai-dot.idle { background: #9e9e9e; }
.ai-dot.err { background: #e53935; box-shadow: 0 0 0 3px rgba(229, 57, 53, 0.2); }
.err-text { color: #e53935; }
</style>
