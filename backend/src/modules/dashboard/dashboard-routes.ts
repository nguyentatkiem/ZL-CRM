/**
 * dashboard-routes.ts — KPI, message volume, pipeline, sources, and appointment stats.
 * All routes require JWT auth, scoped to user's orgId.
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { prisma } from '../../shared/database/prisma-client.js';
import { authMiddleware } from '../auth/auth-middleware.js';
import { logger } from '../../shared/utils/logger.js';
import { resolveAccessibleAccounts } from '../ai/daily-brief-service.js';

type QueryParams = Record<string, string>;

// ── Helpers ──────────────────────────────────────────────────────────────────

// Compute today's boundaries in UTC based on VN timezone (UTC+7)
function todayRange() {
  const now = new Date();
  const vnOffset = 7 * 60 * 60 * 1000;
  const vnNow = new Date(now.getTime() + vnOffset);
  const todayVN = new Date(vnNow.getFullYear(), vnNow.getMonth(), vnNow.getDate());
  const today = new Date(todayVN.getTime() - vnOffset);
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  return { today, tomorrow };
}

function weekAgoDate(from: Date) {
  const d = new Date(from);
  d.setDate(d.getDate() - 7);
  return d;
}

function fmtWait(min: number) {
  if (min < 60) return `${min} phút`;
  if (min < 1440) return `${Math.floor(min / 60)} giờ ${min % 60} phút`;
  return `${Math.floor(min / 1440)} ngày`;
}

// ── Routes ────────────────────────────────────────────────────────────────────

export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authMiddleware);

  // GET /api/v1/dashboard/overview — toàn bộ số liệu trang chủ trong 1 lần gọi:
  // KPI có so sánh hôm qua, xu hướng 30 ngày, phân bố theo giờ, top nhóm, khách chờ, cảnh báo.
  // Phạm vi theo resolveAccessibleAccounts: nick 'main' của người khác không lộ ra.
  app.get('/api/v1/dashboard/overview', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.user! as { id: string; orgId: string; role: string };
      const { orgId } = user;
      const { today, tomorrow } = todayRange();
      const yesterday = new Date(today.getTime() - 86400000);
      const nowMs = Date.now();
      const sameTimeYesterday = new Date(nowMs - 86400000);
      const { accountIds } = await resolveAccessibleAccounts(user);
      const ids = accountIds.length ? accountIds : ['__none__'];
      const from30 = new Date(today.getTime() - 29 * 86400000);
      const recentFrom = new Date(nowMs - 3 * 86400000);

      const [kpiRows, dailyRows, hourlyRows, topGroupRows, waitingRows, waitingCount, recentWaitingCount, accounts,
        overdueApts, aptsToday, newContacts, totalContacts, noSourceContacts, aiRows] = await Promise.all([
        prisma.$queryRaw<Array<Record<string, bigint>>>`
          SELECT
            COUNT(*) FILTER (WHERE m.sent_at >= ${today} AND m.sender_type = 'contact') AS in_today,
            COUNT(*) FILTER (WHERE m.sent_at >= ${today} AND m.sender_type = 'self') AS out_today,
            COUNT(*) FILTER (WHERE m.sent_at >= ${today} AND m.sent_via = 'automation') AS ai_today,
            COUNT(*) FILTER (WHERE m.sent_at < ${sameTimeYesterday} AND m.sender_type = 'contact') AS in_yday,
            COUNT(*) FILTER (WHERE m.sent_at < ${sameTimeYesterday} AND m.sender_type = 'self') AS out_yday,
            COUNT(DISTINCT m.conversation_id) FILTER (WHERE m.sent_at >= ${today}) AS active_today,
            COUNT(DISTINCT m.conversation_id) FILTER (WHERE m.sent_at < ${sameTimeYesterday}) AS active_yday
          FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE c.org_id = ${orgId} AND c.zalo_account_id = ANY(${ids}::text[])
            AND m.sent_at >= ${yesterday} AND m.sent_at < ${tomorrow}`,
        prisma.$queryRaw<Array<{ d: string; received: bigint; sent: bigint; ai: bigint }>>`
          SELECT to_char(m.sent_at + interval '7 hour', 'YYYY-MM-DD') AS d,
            COUNT(*) FILTER (WHERE m.sender_type = 'contact') AS received,
            COUNT(*) FILTER (WHERE m.sender_type = 'self' AND m.sent_via IS DISTINCT FROM 'automation') AS sent,
            COUNT(*) FILTER (WHERE m.sent_via = 'automation') AS ai
          FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE c.org_id = ${orgId} AND c.zalo_account_id = ANY(${ids}::text[])
            AND m.sent_at >= ${from30} AND m.sent_at < ${tomorrow}
          GROUP BY 1 ORDER BY 1`,
        prisma.$queryRaw<Array<{ h: number; day: string; n: bigint }>>`
          SELECT EXTRACT(HOUR FROM m.sent_at + interval '7 hour')::int AS h,
            CASE WHEN m.sent_at >= ${today} THEN 'today' ELSE 'yday' END AS day,
            COUNT(*) AS n
          FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE c.org_id = ${orgId} AND c.zalo_account_id = ANY(${ids}::text[])
            AND m.sender_type = 'contact' AND m.sent_at >= ${yesterday} AND m.sent_at < ${tomorrow}
          GROUP BY 1, 2`,
        prisma.$queryRaw<Array<{ id: string; name: string; members: number | null; n: bigint }>>`
          SELECT c.id, COALESCE(c.group_name, 'Nhóm') AS name, c.group_members_count AS members, COUNT(*) AS n
          FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE c.org_id = ${orgId} AND c.zalo_account_id = ANY(${ids}::text[])
            AND c."threadType" = 'group' AND m.sent_at >= ${today}
          GROUP BY 1, 2, 3 ORDER BY n DESC LIMIT 6`,
        prisma.conversation.findMany({
          // Chỉ khách chờ trong 3 ngày: tồn đọng cả tháng không còn là việc gấp, đếm riêng ở cảnh báo
          where: { orgId, zaloAccountId: { in: ids }, threadType: 'user', isReplied: false, unreadCount: { gt: 0 }, lastMessageAt: { gte: recentFrom } },
          orderBy: { lastMessageAt: 'asc' },
          take: 6,
          select: {
            id: true, lastMessageAt: true, unreadCount: true,
            zaloAccount: { select: { displayName: true } },
            contact: { select: { fullName: true, crmName: true, lastInboundPreview: true } },
          },
        }),
        prisma.conversation.count({
          where: { orgId, zaloAccountId: { in: ids }, threadType: 'user', isReplied: false, unreadCount: { gt: 0 } },
        }),
        prisma.conversation.count({
          where: { orgId, zaloAccountId: { in: ids }, threadType: 'user', isReplied: false, unreadCount: { gt: 0 }, lastMessageAt: { gte: recentFrom } },
        }),
        prisma.zaloAccount.findMany({
          where: { orgId, id: { in: ids } },
          select: { id: true, displayName: true, status: true, lastConnectedAt: true },
        }),
        prisma.appointment.count({ where: { orgId, appointmentDate: { lt: today }, status: { in: ['scheduled', 'overdue'] } } }),
        prisma.appointment.count({ where: { orgId, appointmentDate: { gte: today, lt: tomorrow }, status: 'scheduled' } }),
        prisma.contact.count({ where: { orgId, createdAt: { gte: weekAgoDate(today) } } }),
        prisma.contact.count({ where: { orgId } }),
        prisma.contact.count({ where: { orgId, OR: [{ source: null }, { source: '' }] } }),
        prisma.$queryRaw<Array<{ decision: string; n: bigint; last_at: Date | null }>>`
          SELECT decision, COUNT(*) AS n, MAX(created_at) AS last_at FROM group_auto_reply_logs
          WHERE org_id = ${orgId} AND created_at >= ${new Date(nowMs - 86400000)}
          GROUP BY 1`,
      ]);

      const k = kpiRows[0] ?? {};
      const num = (v: unknown) => Number(v ?? 0);

      // Xu hướng 30 ngày: điền đủ ngày trống = 0 để đường biểu đồ không bị gãy
      const byDay = new Map(dailyRows.map((r) => [r.d, r]));
      const daily = Array.from({ length: 30 }, (_, i) => {
        const d = new Date(from30.getTime() + i * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
        const r = byDay.get(d);
        return { date: d, received: num(r?.received), sent: num(r?.sent), ai: num(r?.ai) };
      });

      const hourly = Array.from({ length: 24 }, (_, h) => ({
        hour: h,
        today: num(hourlyRows.find((r) => r.h === h && r.day === 'today')?.n),
        yesterday: num(hourlyRows.find((r) => r.h === h && r.day === 'yday')?.n),
      }));

      const minutesWaiting = (d: Date | null) => (d ? Math.max(0, Math.round((nowMs - d.getTime()) / 60000)) : 0);
      const waiting = waitingRows.map((c) => ({
        conversationId: c.id,
        name: c.contact?.crmName || c.contact?.fullName || 'Khách',
        preview: c.contact?.lastInboundPreview ?? null,
        unread: c.unreadCount,
        minutes: minutesWaiting(c.lastMessageAt),
        account: c.zaloAccount?.displayName ?? null,
      }));

      const ai = {
        sent: num(aiRows.find((r) => r.decision === 'sent')?.n),
        skipped: aiRows.filter((r) => !['sent', 'dry_run', 'error', 'failed'].includes(r.decision)).reduce((a, r) => a + num(r.n), 0),
        errors: aiRows.filter((r) => ['error', 'failed'].includes(r.decision)).reduce((a, r) => a + num(r.n), 0),
        lastAt: aiRows.reduce<Date | null>((m, r) => (r.last_at && (!m || r.last_at > m) ? r.last_at : m), null),
      };

      // ── Cảnh báo, xếp theo mức độ ──
      type Alert = { level: 'critical' | 'warning' | 'info'; title: string; detail: string; to?: string };
      const alerts: Alert[] = [];
      const offline = accounts.filter((a) => a.status !== 'connected');
      if (offline.length) {
        alerts.push({
          level: accounts.length === offline.length ? 'critical' : 'warning',
          title: `${offline.length}/${accounts.length} nick Zalo mất kết nối`,
          detail: offline.map((a) => a.displayName || 'Không tên').join(', '),
          to: '/zalo-accounts',
        });
      }
      const longWait = waiting.filter((w) => w.minutes >= 120).length;
      if (recentWaitingCount > 0) {
        alerts.push({
          level: longWait > 0 ? 'critical' : 'warning',
          title: `${recentWaitingCount} khách nhắn riêng chờ trả lời (3 ngày qua)`,
          detail: waiting.length ? `Lâu nhất: ${waiting[0].name}, chờ ${fmtWait(waiting[0].minutes)}` : '',
          to: '/chat',
        });
      }
      if (waitingCount - recentWaitingCount > 0) {
        alerts.push({
          level: 'info',
          title: `${waitingCount - recentWaitingCount} hội thoại riêng tồn quá 3 ngày chưa trả lời`,
          detail: 'Trả lời hoặc đánh dấu đã xử lý để danh sách sạch',
          to: '/chat',
        });
      }
      if (overdueApts > 0) {
        alerts.push({ level: 'warning', title: `${overdueApts} lịch hẹn quá hạn chưa đóng`, detail: 'Cập nhật hoàn thành hoặc huỷ để số liệu đúng', to: '/appointments' });
      }
      if (ai.errors > 0) {
        alerts.push({ level: 'warning', title: `AI trả lời nhóm lỗi ${ai.errors} lần trong 24 giờ`, detail: 'Kiểm tra cầu nối AI và cài đặt trả lời nhóm', to: '/settings/crm/group-auto-reply' });
      }
      if (totalContacts > 0 && noSourceContacts / totalContacts >= 0.5) {
        alerts.push({ level: 'info', title: `${noSourceContacts.toLocaleString('vi-VN')} khách chưa gắn nguồn`, detail: 'Chưa đo được kênh nào mang khách về', to: '/contacts' });
      }

      return {
        generatedAt: new Date().toISOString(),
        kpi: {
          messagesIn: num(k.in_today), messagesInYesterday: num(k.in_yday),
          messagesOut: num(k.out_today), messagesOutYesterday: num(k.out_yday),
          aiReplies: num(k.ai_today),
          activeConversations: num(k.active_today), activeConversationsYesterday: num(k.active_yday),
          waitingReply: recentWaitingCount,
          waitingReplyAll: waitingCount,
          appointmentsToday: aptsToday,
          newContactsThisWeek: newContacts,
          totalContacts,
        },
        daily, hourly,
        topGroups: topGroupRows.map((g) => ({ id: g.id, name: g.name, members: g.members, messages: num(g.n) })),
        waiting,
        accounts: { connected: accounts.length - offline.length, total: accounts.length },
        ai,
        alerts,
      };
    } catch (err) {
      logger.error('[dashboard] Overview error:', err);
      return reply.status(500).send({ error: 'Failed to fetch dashboard overview' });
    }
  });

  // GET /api/v1/dashboard/kpi
  app.get('/api/v1/dashboard/kpi', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { orgId } = request.user!;
      const { today, tomorrow } = todayRange();
      const weekAgo = weekAgoDate(today);

      const [messagesToday, unreplied, unread, aptsToday, newContacts, totalContacts] =
        await Promise.all([
          prisma.message.count({
            where: { conversation: { orgId }, sentAt: { gte: today, lt: tomorrow } },
          }),
          prisma.conversation.count({ where: { orgId, isReplied: false, unreadCount: { gt: 0 } } }),
          prisma.conversation.count({ where: { orgId, unreadCount: { gt: 0 } } }),
          prisma.appointment.count({
            where: { orgId, appointmentDate: { gte: today, lt: tomorrow }, status: 'scheduled' },
          }),
          prisma.contact.count({ where: { orgId, createdAt: { gte: weekAgo } } }),
          prisma.contact.count({ where: { orgId } }),
        ]);

      return {
        messagesToday,
        messagesUnreplied: unreplied,
        messagesUnread: unread,
        appointmentsToday: aptsToday,
        newContactsThisWeek: newContacts,
        totalContacts,
      };
    } catch (err) {
      logger.error('[dashboard] KPI error:', err);
      return reply.status(500).send({ error: 'Failed to fetch KPI data' });
    }
  });

  // GET /api/v1/dashboard/message-volume?from=&to=
  app.get('/api/v1/dashboard/message-volume', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { orgId } = request.user!;
      const query = request.query as QueryParams;
      const from =
        query.from || new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];
      const to = query.to || new Date().toISOString().split('T')[0];

      const rows = await prisma.$queryRaw<
        Array<{ date: Date; sent: bigint; received: bigint }>
      >`
        SELECT
          DATE(m.sent_at) AS date,
          COUNT(*) FILTER (WHERE m.sender_type = 'self') AS sent,
          COUNT(*) FILTER (WHERE m.sender_type = 'contact') AS received
        FROM messages m
        JOIN conversations c ON c.id = m.conversation_id
        WHERE c.org_id = ${orgId}
          AND m.sent_at >= ${from}::date
          AND m.sent_at < (${to}::date + interval '1 day')
        GROUP BY DATE(m.sent_at)
        ORDER BY date ASC
      `;

      const data = rows.map((r) => ({
        date: r.date instanceof Date ? r.date.toISOString().split('T')[0] : String(r.date),
        sent: Number(r.sent),
        received: Number(r.received),
      }));

      return { data };
    } catch (err) {
      logger.error('[dashboard] Message volume error:', err);
      return reply.status(500).send({ error: 'Failed to fetch message volume' });
    }
  });

  // GET /api/v1/dashboard/pipeline — grouped by generic contact status
  app.get('/api/v1/dashboard/pipeline', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { orgId } = request.user!;
      const pipeline = await prisma.contact.groupBy({
        by: ['status'],
        where: { orgId, status: { not: null } },
        _count: true,
      });
      return { data: pipeline.map((p) => ({ status: p.status, count: p._count })) };
    } catch (err) {
      logger.error('[dashboard] Pipeline error:', err);
      return reply.status(500).send({ error: 'Failed to fetch pipeline data' });
    }
  });

  // GET /api/v1/dashboard/sources
  app.get('/api/v1/dashboard/sources', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { orgId } = request.user!;
      const sources = await prisma.contact.groupBy({
        by: ['source'],
        where: { orgId, source: { not: null } },
        _count: true,
      });
      return { data: sources.map((s) => ({ source: s.source, count: s._count })) };
    } catch (err) {
      logger.error('[dashboard] Sources error:', err);
      return reply.status(500).send({ error: 'Failed to fetch source data' });
    }
  });

  // GET /api/v1/dashboard/appointments?from=&to=
  app.get('/api/v1/dashboard/appointments', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { orgId } = request.user!;
      const query = request.query as QueryParams;
      const where: Record<string, any> = { orgId };
      if (query.from || query.to) {
        where.appointmentDate = {};
        if (query.from) where.appointmentDate.gte = new Date(query.from);
        if (query.to) where.appointmentDate.lte = new Date(query.to);
      }

      const stats = await prisma.appointment.groupBy({
        by: ['status'],
        where,
        _count: true,
      });

      return { data: stats.map((s) => ({ status: s.status, count: s._count })) };
    } catch (err) {
      logger.error('[dashboard] Appointments error:', err);
      return reply.status(500).send({ error: 'Failed to fetch appointment stats' });
    }
  });
}
