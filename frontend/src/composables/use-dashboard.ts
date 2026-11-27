import { ref } from 'vue';
import { api } from '@/api';

export interface KpiData {
  messagesToday: number;
  messagesUnreplied: number;
  messagesUnread: number;
  appointmentsToday: number;
  newContactsThisWeek: number;
  totalContacts: number;
}

export interface MessageVolumeItem {
  date: string;
  sent: number;
  received: number;
}

export interface PipelineItem {
  status: string | null;
  _count: { _all: number } | number;
}

export interface SourceItem {
  source: string;
  _count: { _all: number } | number;
}

export interface AppointmentStatusItem {
  status: string;
  _count: { _all: number } | number;
}

export function useDashboard() {
  const kpi = ref<KpiData | null>(null);
  const messageVolume = ref<MessageVolumeItem[]>([]);
  const pipeline = ref<PipelineItem[]>([]);
  const sources = ref<SourceItem[]>([]);
  const appointments = ref<AppointmentStatusItem[]>([]);
  const loading = ref(false);

  async function fetchAll() {
    loading.value = true;
    try {
      const [kpiRes, volRes, pipRes, srcRes, aptRes] = await Promise.all([
        api.get('/dashboard/kpi'),
        api.get('/dashboard/message-volume'),
        api.get('/dashboard/pipeline'),
        api.get('/dashboard/sources'),
        api.get('/dashboard/appointments'),
      ]);
      kpi.value = kpiRes.data;
      messageVolume.value = volRes.data.data || volRes.data;
      pipeline.value = pipRes.data;
      sources.value = srcRes.data;
      appointments.value = aptRes.data;
    } catch (err) {
      console.error('Dashboard fetch error:', err);
    } finally {
      loading.value = false;
    }
  }

  return {
    kpi, messageVolume, pipeline, sources, appointments,
    loading, fetchAll,
  };
}

/* ── Trang chủ bản mới: 1 lần gọi /dashboard/overview ── */
export interface DashboardOverview {
  generatedAt: string;
  kpi: {
    messagesIn: number; messagesInYesterday: number;
    messagesOut: number; messagesOutYesterday: number;
    aiReplies: number;
    activeConversations: number; activeConversationsYesterday: number;
    waitingReply: number; waitingReplyAll: number; appointmentsToday: number;
    newContactsThisWeek: number; totalContacts: number;
  };
  daily: { date: string; received: number; sent: number; ai: number }[];
  hourly: { hour: number; today: number; yesterday: number }[];
  topGroups: { id: string; name: string; members: number | null; messages: number }[];
  waiting: { conversationId: string; name: string; preview: string | null; unread: number; minutes: number; account: string | null }[];
  accounts: { connected: number; total: number };
  ai: { sent: number; skipped: number; errors: number; lastAt: string | null };
  alerts: { level: 'critical' | 'warning' | 'info'; title: string; detail: string; to?: string }[];
}

export function useDashboardOverview() {
  const overview = ref<DashboardOverview | null>(null);
  const loading = ref(false);
  const error = ref('');

  async function fetchOverview() {
    loading.value = true;
    error.value = '';
    try {
      const res = await api.get('/dashboard/overview');
      overview.value = res.data;
    } catch (err) {
      console.error('Dashboard overview error:', err);
      error.value = 'Không tải được số liệu trang chủ';
    } finally {
      loading.value = false;
    }
  }

  return { overview, loading, error, fetchOverview };
}
