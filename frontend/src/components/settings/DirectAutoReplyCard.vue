<!--
  DirectAutoReplyCard.vue — AI TỰ GỬI trả lời chat riêng (1-1).
  Khác phần nháp: ở đây AI gửi thẳng cho khách. Mặc định tắt, có trần số tin,
  có nhật ký, và tin nhạy cảm / thiếu căn cứ sẽ bị GIỮ LẠI cho người thật duyệt.
-->
<template>
  <v-card variant="outlined" class="dar-card mb-5">
    <v-card-text>
      <div class="dar-head">
        <div>
          <div class="dar-title"><v-icon size="20" color="primary" class="mr-1">mdi-robot-happy-outline</v-icon>AI tự gửi cho chat riêng</div>
          <div class="dar-sub">AI trả lời thẳng khách nhắn riêng, giống nhân viên trực. Tin nhạy cảm (khiếu nại, hoàn tiền, OTP, giá không có trong kịch bản) được giữ lại thành nháp cho người thật.</div>
        </div>
        <v-switch :model-value="cfg.directEnabled" color="success" inset hide-details :loading="busy"
          :label="cfg.directEnabled ? 'ĐANG BẬT' : 'Đang tắt'" @update:model-value="onToggle" />
      </div>

      <v-alert v-if="!cfg.enabled" type="warning" variant="tonal" density="compact" class="mt-3">
        Cần bật công tắc "Đang bật — AI soạn nháp" ở khối bên dưới thì AI tự gửi mới chạy.
      </v-alert>

      <div v-if="overview" class="dar-stats">
        <div class="dar-stat ok"><b>{{ overview.today.sent }}</b><span>đã gửi hôm nay</span></div>
        <div class="dar-stat warn"><b>{{ overview.today.held }}</b><span>giữ lại cho người</span></div>
        <div class="dar-stat bad"><b>{{ overview.today.failed }}</b><span>lỗi</span></div>
        <div class="dar-stat"><b>{{ overview.sentLastHour }}</b><span>gửi trong 1 giờ qua</span></div>
      </div>

      <v-divider class="my-4" />
      <div class="dar-label">Áp dụng cho ai</div>
      <v-radio-group v-model="form.directMode" density="compact" hide-details class="mb-2">
        <v-radio value="selected" label="Chỉ những khách tôi chọn bên dưới (an toàn, nên dùng lúc đầu)" />
        <v-radio value="all" label="Tất cả chat riêng, trừ khách tôi tắt riêng" />
      </v-radio-group>
      <v-alert v-if="form.directMode === 'all'" type="warning" variant="tonal" density="compact" class="mb-3">
        Chế độ tất cả: AI nhắn thay bạn với mọi khách. Zalo cá nhân dùng API không chính thức, gửi nhiều có thể bị Zalo hạn chế nick. Giữ trần số tin thấp.
      </v-alert>

      <div class="dar-grid">
        <v-text-field v-model.number="form.directMaxPerConvPerDay" type="number" min="1" max="50" label="Tối đa tin AI gửi mỗi khách mỗi ngày" />
        <v-text-field v-model.number="form.directMaxPerHour" type="number" min="1" max="300" label="Tối đa tin AI gửi mỗi giờ (cả tổ chức)" />
        <v-text-field v-model.number="form.directMaxPerDay" type="number" min="1" max="2000" label="Tối đa tin AI gửi mỗi ngày (cả tổ chức)" />
        <v-text-field v-model.number="form.directStaffPauseMin" type="number" min="0" max="1440" label="AI nghỉ khi nhân viên gõ tay (phút)" hint="Người thật vừa nhắn thì AI không chen vào" persistent-hint />
        <v-text-field v-model.number="form.directDelayMinSec" type="number" min="5" label="Chờ tối thiểu trước khi gửi (giây)" hint="Chờ ngẫu nhiên cho giống người nhắn" persistent-hint />
        <v-text-field v-model.number="form.directDelayMaxSec" type="number" min="5" label="Chờ tối đa trước khi gửi (giây)" />
      </div>
      <v-btn color="primary" class="mt-2" :loading="saving" @click="saveSettings">Lưu thiết lập tự gửi</v-btn>

      <v-divider class="my-4" />
      <div class="dar-label">Chọn khách <span class="dar-muted">({{ form.directMode === 'all' ? 'tắt riêng những khách không muốn AI nhắn' : 'bật riêng những khách cho AI nhắn' }})</span></div>
      <div class="dar-search">
        <v-text-field v-model="q" density="compact" prepend-inner-icon="mdi-magnify" label="Tìm theo tên hoặc số điện thoại" hide-details clearable @update:model-value="debouncedLoad" />
        <v-checkbox v-model="onlyRules" density="compact" hide-details label="Chỉ khách đã chọn" @update:model-value="loadList" />
      </div>
      <div class="dar-list">
        <div v-for="c in items" :key="c.conversationId" class="dar-row">
          <div class="dar-who">
            <b>{{ c.name }}</b>
            <span class="dar-muted">{{ c.account }}</span>
          </div>
          <span class="dar-pill" :class="c.effective ? 'on' : 'off'">{{ c.effective ? 'AI tự gửi' : 'Người thật' }}</span>
          <v-btn-toggle :model-value="c.rule === null ? 'auto' : (c.rule ? 'on' : 'off')" density="compact" mandatory divided @update:model-value="(v: string) => setRule(c, v)">
            <v-btn value="on" size="small">Bật</v-btn>
            <v-btn value="auto" size="small">Chung</v-btn>
            <v-btn value="off" size="small">Tắt</v-btn>
          </v-btn-toggle>
        </div>
        <div v-if="!items.length" class="dar-empty">Không có khách nào khớp.</div>
      </div>

      <v-divider class="my-4" />
      <div class="dar-label">Nhật ký gần đây <v-btn size="x-small" variant="text" @click="loadOverview">Làm mới</v-btn></div>
      <div class="dar-log">
        <div v-for="r in overview?.recent ?? []" :key="r.id" class="dar-log-row">
          <span class="dar-badge" :class="r.decision">{{ labels[r.decision] || r.decision }}</span>
          <div class="dar-log-main">
            <div><b>{{ r.contactName }}</b> <span class="dar-muted">{{ fmtTime(r.createdAt) }}</span></div>
            <div v-if="r.content" class="dar-log-text">{{ r.content }}</div>
            <div v-if="r.decision !== 'sent'" class="dar-muted">{{ r.reason }}</div>
          </div>
        </div>
        <div v-if="!overview?.recent?.length" class="dar-empty">Chưa có tin nào AI xử lý.</div>
      </div>
    </v-card-text>

    <v-dialog v-model="confirmDialog" max-width="520">
      <v-card>
        <v-card-title>Bật AI tự gửi tin cho khách?</v-card-title>
        <v-card-text>
          AI sẽ <b>gửi tin thật</b> từ nick Zalo của bạn tới khách đã chọn
          ({{ form.directMode === 'all' ? 'TẤT CẢ chat riêng' : 'chỉ khách bạn bật riêng' }}).
          Bạn có thể tắt ngay bằng công tắc này hoặc nút "Dừng tất cả" trên Telegram.
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="confirmDialog = false">Huỷ</v-btn>
          <v-btn color="primary" :loading="busy" @click="applyToggle(true)">Bật</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-card>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { api } from '@/api';
import { useToast } from '@/composables/use-toast';

interface Item { conversationId: string; name: string; account: string; rule: boolean | null; effective: boolean }
interface Overview {
  today: { sent: number; held: number; failed: number; skipped: number };
  sentLastHour: number;
  recent: Array<{ id: string; decision: string; reason: string | null; content: string | null; createdAt: string; contactName: string }>;
}

const toast = useToast();
const cfg = reactive({ enabled: false, directEnabled: false });
const form = reactive({
  directMode: 'selected' as 'selected' | 'all',
  directMaxPerConvPerDay: 6, directMaxPerHour: 30, directMaxPerDay: 150,
  directStaffPauseMin: 120, directDelayMinSec: 20, directDelayMaxSec: 60,
});
const overview = ref<Overview | null>(null);
const items = ref<Item[]>([]);
const q = ref('');
const onlyRules = ref(false);
const busy = ref(false);
const saving = ref(false);
const confirmDialog = ref(false);
const labels: Record<string, string> = { sent: 'Đã gửi', held: 'Giữ lại', failed: 'Lỗi' };

const errText = (e: unknown, d: string) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || d;
const fmtTime = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

async function loadConfig() {
  const r = await api.get('/auto-reply/config');
  cfg.enabled = !!r.data.enabled;
  cfg.directEnabled = !!r.data.directEnabled;
  for (const k of Object.keys(form) as Array<keyof typeof form>) if (r.data[k] !== undefined) (form as Record<string, unknown>)[k] = r.data[k];
}
async function loadOverview() { try { overview.value = (await api.get('/auto-reply/direct/overview')).data; } catch { /* im lặng */ } }
async function loadList() {
  try {
    const r = await api.get('/auto-reply/direct/conversations', { params: { q: q.value || '', onlyRules: onlyRules.value ? '1' : '' } });
    items.value = r.data.items;
  } catch { items.value = []; }
}
let t: ReturnType<typeof setTimeout> | null = null;
function debouncedLoad() { if (t) clearTimeout(t); t = setTimeout(loadList, 350); }

function onToggle(v: boolean | null) { if (v) confirmDialog.value = true; else void applyToggle(false); }
async function applyToggle(on: boolean) {
  busy.value = true;
  try {
    const r = await api.put('/auto-reply/config', { directEnabled: on });
    cfg.directEnabled = !!r.data.directEnabled;
    confirmDialog.value = false;
    toast.push(on ? 'Đã BẬT AI tự gửi chat riêng' : 'Đã TẮT AI tự gửi chat riêng', 'success');
    await Promise.all([loadList(), loadOverview()]);
  } catch (e) { toast.push(errText(e, 'Không đổi được công tắc'), 'error'); }
  finally { busy.value = false; }
}
async function saveSettings() {
  saving.value = true;
  try {
    await api.put('/auto-reply/config', { ...form });
    toast.push('Đã lưu thiết lập tự gửi', 'success');
    await loadList();
  } catch (e) { toast.push(errText(e, 'Không lưu được'), 'error'); }
  finally { saving.value = false; }
}
async function setRule(c: Item, v: string) {
  const enabled = v === 'on' ? true : v === 'off' ? false : null;
  try {
    await api.put(`/auto-reply/direct/conversations/${c.conversationId}`, { enabled });
    await loadList();
  } catch (e) { toast.push(errText(e, 'Không lưu được'), 'error'); }
}

onMounted(async () => {
  try { await loadConfig(); } catch (e) { toast.push(errText(e, 'Không tải được cấu hình'), 'error'); }
  void loadOverview();
  void loadList();
});
</script>

<style scoped>
.dar-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.dar-title { font-size: 17px; font-weight: 700; display: flex; align-items: center; }
.dar-sub { font-size: 13px; opacity: .72; max-width: 640px; margin-top: 4px; line-height: 1.55; }
.dar-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-top: 14px; }
.dar-stat { border: 1px solid rgba(15,23,42,.08); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; background: rgba(255,255,255,.7); }
.dar-stat b { font-size: 24px; letter-spacing: -.02em; }
.dar-stat span { font-size: 12px; opacity: .65; }
.dar-stat.ok b { color: #00a152; } .dar-stat.warn b { color: #e65100; } .dar-stat.bad b { color: #d32f2f; }
.dar-label { font-weight: 700; font-size: 14px; margin-bottom: 8px; }
.dar-muted { font-size: 12px; opacity: .6; font-weight: 400; }
.dar-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 4px 20px; }
.dar-search { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
.dar-search .v-text-field { max-width: 360px; }
.dar-list { max-height: 360px; overflow: auto; border: 1px solid rgba(15,23,42,.08); border-radius: 12px; }
.dar-row { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-bottom: 1px solid rgba(15,23,42,.05); }
.dar-row:last-child { border-bottom: none; }
.dar-who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.dar-who b { font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dar-pill { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; }
.dar-pill.on { background: rgba(0,200,83,.14); color: #00873f; } .dar-pill.off { background: rgba(90,100,120,.12); color: #5a6478; }
.dar-empty { padding: 18px; text-align: center; font-size: 13px; opacity: .55; }
.dar-log { max-height: 320px; overflow: auto; }
.dar-log-row { display: flex; gap: 10px; padding: 8px 0; border-bottom: 1px solid rgba(15,23,42,.05); }
.dar-badge { height: 22px; font-size: 11px; font-weight: 700; padding: 2px 9px; border-radius: 999px; flex-shrink: 0; }
.dar-badge.sent { background: rgba(0,200,83,.14); color: #00873f; } .dar-badge.held { background: rgba(255,145,0,.16); color: #b85c00; } .dar-badge.failed { background: rgba(255,61,0,.14); color: #c62828; }
.dar-log-main { min-width: 0; font-size: 13px; }
.dar-log-text { white-space: pre-wrap; opacity: .85; margin-top: 2px; }
</style>
