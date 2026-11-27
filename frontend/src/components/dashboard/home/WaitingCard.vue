<template>
  <div class="dash-card">
    <div class="dash-card-head">
      <div>
        <div class="dash-card-title">Khách chờ lâu nhất</div>
        <div class="dash-card-sub">Tin nhắn riêng chưa trả lời, 3 ngày gần nhất</div>
      </div>
      <v-btn v-if="total > items.length" to="/chat" size="small" variant="text" color="primary">
        Xem cả {{ total.toLocaleString('vi-VN') }}
      </v-btn>
    </div>

    <div v-if="!items.length" class="chart-empty small">Không có khách nào đang chờ</div>

    <router-link v-for="w in items" :key="w.conversationId" :to="`/chat/${w.conversationId}`" class="wait-row">
      <span class="avatar" :style="{ background: colorFor(w.name) }">{{ initials(w.name) }}</span>
      <span class="wait-body">
        <span class="wait-name">
          {{ w.name }}
          <span v-if="w.unread > 1" class="unread">{{ w.unread }}</span>
        </span>
        <span class="wait-preview">{{ cleanPreview(w.preview) }}</span>
      </span>
      <span class="wait-time" :class="level(w.minutes)">{{ fmtWait(w.minutes) }}</span>
    </router-link>
  </div>
</template>

<script setup lang="ts">
import type { DashboardOverview } from '@/composables/use-dashboard';

defineProps<{ items: DashboardOverview['waiting']; total: number }>();

const palette = ['#2962ff', '#00a896', '#7c4dff', '#ff6d00', '#c51162', '#00838f', '#5d4037'];
function colorFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}
function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts.length > 1 ? parts[parts.length - 2][0] : '') + (parts[parts.length - 1][0] ?? '')).toUpperCase();
}
function fmtWait(min: number) {
  if (min < 60) return `${min} phút`;
  if (min < 1440) return `${Math.floor(min / 60)} giờ`;
  return `${Math.floor(min / 1440)} ngày`;
}
// Tin ảnh/link/sticker được lưu dạng JSON thô — đổi sang nhãn dễ đọc
function cleanPreview(text: string | null) {
  if (!text) return 'Tin nhắn mới';
  const t = text.trim();
  if (!t.startsWith('{')) return t;
  try {
    const o = JSON.parse(t) as { title?: string; href?: string };
    if (o.href && /\.(jpe?g|png|gif|webp)(\?|$)/i.test(o.href)) return '[Hình ảnh]';
    if (o.title && !o.title.startsWith('{')) return o.title;
    if (o.href) return '[Liên kết]';
  } catch {
    if (/\.(jpe?g|png|gif|webp)/i.test(t)) return '[Hình ảnh]';
    if (/"href"/.test(t)) return '[Liên kết]';
  }
  return '[Tệp đính kèm]';
}
function level(min: number) {
  if (min >= 120) return 'hot';
  if (min >= 30) return 'warm';
  return 'ok';
}
</script>

<style scoped>
.wait-row {
  display: flex; align-items: center; gap: 12px;
  padding: 9px 8px; border-radius: 10px; text-decoration: none; color: inherit;
}
.wait-row:hover { background: rgba(var(--v-theme-on-surface), 0.04); }
.avatar {
  width: 36px; height: 36px; border-radius: 50%; flex-shrink: 0; color: #fff;
  display: inline-flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700;
}
.wait-body { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.wait-name { font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 6px; }
.wait-preview { font-size: 12px; opacity: 0.6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.unread { background: #e53935; color: #fff; border-radius: 9px; font-size: 11px; padding: 0 6px; line-height: 17px; }
.wait-time { font-size: 12px; font-weight: 600; padding: 2px 8px; border-radius: 8px; white-space: nowrap; }
.wait-time.hot { color: #c62828; background: rgba(229, 57, 53, 0.1); }
.wait-time.warm { color: #e65100; background: rgba(251, 140, 0, 0.12); }
.wait-time.ok { color: #2e7d32; background: rgba(0, 200, 83, 0.1); }
</style>
