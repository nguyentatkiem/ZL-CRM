/**
 * direct-service.ts — AI TỰ GỬI trả lời cho chat 1-1 (khách nhắn riêng).
 *
 * KHÁC draft-service: ở đó AI chỉ soạn nháp cho nhân viên bấm gửi. Ở đây AI gửi
 * thẳng cho khách, nên hàng rào chặt hơn và mọi quyết định đều ghi nhật ký.
 * Mặc định TẮT; bật bằng `directEnabled` và cần động cơ nháp (`enabled`) đang bật.
 *
 * Luồng: tin khách đến → hẹn giờ chờ ngẫu nhiên (khách nhắn dồn thì đếm lại) →
 * xét một lượt gồm toàn bộ tin khách chưa được trả lời.
 *
 * Cổng chặn (dừng ở cổng đầu tiên không qua):
 *   1. công tắc tự gửi + động cơ nháp bật; hội thoại đúng diện (selected / all, trừ bị tắt riêng)
 *   2. hội thoại 1-1, nick không Riêng tư, nick nằm trong danh sách áp dụng, tin còn mới (≤ 10 phút)
 *   3. trong khung giờ làm việc
 *   4. không có từ khoá nhạy cảm (khiếu nại, hoàn tiền, pháp lý...) → giữ cho người thật
 *   5. người thật vừa gõ tay trong hội thoại → AI nghỉ
 *   6. trần: số tin mỗi khách mỗi ngày, mỗi giờ, mỗi ngày toàn tổ chức
 *   7. AI đang bật + có khoá, nick đang kết nối, không vướng giới hạn tần suất Zalo
 *   8. AI soạn → soát căn cứ lượt hai (bịa thông tin thì viết lại, soát lỗi thì KHÔNG gửi)
 *   9. lớp chặn cứng: nhận là AI khi bị hỏi, không nhắc OTP/mật khẩu/số tài khoản,
 *      con số tiền không có căn cứ trong kịch bản → giữ lại làm nháp cho người thật duyệt
 *
 * "Giữ lại" = không gửi, để thành nháp chờ nhân viên như cũ. Im còn hơn nói sai.
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import { prisma } from '../../../shared/database/prisma-client.js';
import { logger } from '../../../shared/utils/logger.js';
import { zaloPool } from '../../zalo/zalo-pool.js';
import { zaloRateLimiter } from '../../zalo/zalo-rate-limiter.js';
import { getAiConfig, getProviderApiKey, generateText } from '../ai-service.js';
import { buildAutoReplyPrompt } from '../prompts/auto-reply.js';
import { getAutoReplyConfig, type AutoReplyConfigShape } from './config-service.js';
import { buildAutoReplyContext, renderContextForPrompt, matchesAnyKeyword } from './context-builder.js';
import { cleanStyle, enforceHonesty, verifyGrounding } from './group-service.js';
import { parseAiJson } from './draft-service.js';
import { notifyOwners, esc } from '../telegram/telegram-assistant.js';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MAX_MESSAGE_AGE_MS = 10 * 60_000;
const MAX_BATCH = 5;
const MAX_REPLY_CHARS = 700;

export type DirectDecision = 'sent' | 'held' | 'skipped' | 'failed';
export type DirectResult = { decision: DirectDecision; reason: string; content?: string; retryAfterMs?: number; latencyMs?: number };

/* ── Tiện ích ─────────────────────────────────────────────────────────── */

const vnHour = (now = new Date()) => new Date(now.getTime() + VN_OFFSET_MS).getUTCHours();
function startOfVnDay(now = new Date()) {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_OFFSET_MS);
}
const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/* Việc nhạy cảm: AI không được tự nhắn, kể cả khi nội dung có vẻ ổn. */
const SENSITIVE_OUT = /(\botp\b|ma xac thuc|mat khau|password|so tai khoan|stk\b|chuyen khoan|so the\b|cvv|cmnd|cccd|can cuoc)/;
/* Con số tiền: 500k, 1.200.000đ, 3 triệu, 2tr, $50... */
const MONEY = /(\d[\d.,]*\s?(k\b|tr\b|trieu|nghin|ngan|dong|vnd|d\b|usd|\$)|\b(gia|phi|hoc phi|chi phi)\b[^.\n]{0,20}\d)/;

/* ── Cấu hình có nhớ đệm 20 giây (listener gọi cho MỌI tin đến) ────────── */
const cfgCache = new Map<string, { at: number; cfg: AutoReplyConfigShape }>();
async function cachedConfig(orgId: string): Promise<AutoReplyConfigShape> {
  const hit = cfgCache.get(orgId);
  if (hit && Date.now() - hit.at < 20_000) return hit.cfg;
  const cfg = await getAutoReplyConfig(orgId);
  cfgCache.set(orgId, { at: Date.now(), cfg });
  return cfg;
}
export function invalidateDirectConfigCache(orgId?: string) {
  if (orgId) cfgCache.delete(orgId); else cfgCache.clear();
}

/* ── Hội thoại có thuộc diện tự gửi không ─────────────────────────────── */

export async function isDirectWatched(orgId: string, conversationId: string): Promise<boolean> {
  const cfg = await cachedConfig(orgId);
  if (!cfg.directEnabled || !cfg.enabled) return false;
  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, orgId },
    select: { threadType: true, zaloAccountId: true, zaloAccount: { select: { privacyMode: true } } },
  });
  if (!conv || conv.threadType !== 'user') return false;
  if (conv.zaloAccount?.privacyMode === 'main') return false;
  if (cfg.accountIds.length > 0 && !cfg.accountIds.includes(conv.zaloAccountId)) return false;
  const rule = await prisma.directAutoReplyRule.findUnique({ where: { conversationId }, select: { enabled: true } });
  if (cfg.directMode === 'all') return rule ? rule.enabled : true;
  return rule?.enabled === true;
}

/* ── Nhật ký ──────────────────────────────────────────────────────────── */

async function log(orgId: string, conversationId: string, sourceMessageId: string | null, d: DirectResult & { zaloMsgId?: string | null; latencyMs?: number }) {
  try {
    await prisma.directAutoReplyLog.create({
      data: {
        orgId, conversationId, sourceMessageId,
        decision: d.decision, reason: d.reason?.slice(0, 500) ?? null,
        content: d.content ?? null, zaloMsgId: d.zaloMsgId ?? null, latencyMs: d.latencyMs ?? null,
      },
    });
  } catch (err) {
    logger.warn('[direct-reply] ghi nhật ký lỗi:', err);
  }
}

/* ── Lõi: xét một hội thoại ───────────────────────────────────────────── */

export async function evaluateDirect(input: { orgId: string; conversationId: string; messageId: string }): Promise<DirectResult> {
  const { orgId, conversationId, messageId } = input;
  const done = async (r: DirectResult, extra: { zaloMsgId?: string | null; latencyMs?: number } = {}) => {
    // 'skipped' do chưa tới lượt (không có việc) quá nhiều → chỉ ghi các quyết định có ý nghĩa
    await log(orgId, conversationId, messageId, { ...r, ...extra });
    return r;
  };

  const cfg = await getAutoReplyConfig(orgId);
  if (!cfg.directEnabled || !cfg.enabled) return { decision: 'skipped', reason: 'Tự gửi chat riêng đang tắt' };
  if (!(await isDirectWatched(orgId, conversationId))) return { decision: 'skipped', reason: 'Hội thoại không thuộc diện tự gửi' };

  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, orgId },
    select: {
      id: true, zaloAccountId: true, externalThreadId: true, contactId: true,
      zaloAccount: { select: { privacyMode: true, ownerUserId: true, zaloUid: true, displayName: true } },
      contact: { select: { fullName: true } },
    },
  });
  if (!conversation) return { decision: 'skipped', reason: 'Không tìm thấy hội thoại' };

  /* Tin khách chưa được trả lời: mọi tin chữ của khách sau tin "mình" gần nhất. */
  const lastSelf = await prisma.message.findFirst({
    where: { conversationId, senderType: 'self' },
    orderBy: { sentAt: 'desc' },
    select: { sentAt: true, sentVia: true },
  });
  const unanswered = await prisma.message.findMany({
    where: { conversationId, senderType: 'contact', ...(lastSelf ? { sentAt: { gt: lastSelf.sentAt } } : {}) },
    orderBy: { sentAt: 'desc' },
    take: MAX_BATCH,
    select: { id: true, content: true, contentType: true, sentAt: true },
  });
  if (!unanswered.length) return { decision: 'skipped', reason: 'Không còn tin khách chưa trả lời' };
  const last = unanswered[0];
  if (Date.now() - last.sentAt.getTime() > MAX_MESSAGE_AGE_MS) {
    return done({ decision: 'skipped', reason: 'Tin đã quá 10 phút, không tự trả lời tin cũ' });
  }
  const textMsgs = unanswered.filter((m) => (m.contentType === 'text' || m.contentType === 'rich') && (m.content ?? '').trim()).reverse();
  if (!textMsgs.length) return { decision: 'skipped', reason: 'Tin cuối của khách không phải dạng chữ' };
  const text = textMsgs.map((m) => (m.content ?? '').trim()).join('\n');

  const hour = vnHour();
  if (hour < cfg.hourStart || hour >= cfg.hourEnd) {
    return done({ decision: 'skipped', reason: `Ngoài khung giờ (${hour}h VN)` });
  }

  const blocked = matchesAnyKeyword(text, cfg.blockedKeywords);
  if (blocked) {
    await holdAsDraft({ orgId, conversationId, contactId: conversation.contactId, messageId: last.id, content: null });
    return done({ decision: 'held', reason: `Tin có từ khoá cần người thật xử lý: ${blocked}` });
  }

  if (cfg.directStaffPauseMin > 0) {
    const since = new Date(Date.now() - cfg.directStaffPauseMin * 60_000);
    const staff = await prisma.message.findFirst({
      where: { conversationId, senderType: 'self', sentVia: 'user', sentAt: { gte: since } },
      select: { id: true },
    });
    if (staff) return done({ decision: 'skipped', reason: 'Nhân viên vừa gõ tay, AI nghỉ' });
  }

  const dayStart = startOfVnDay();
  const [convToday, orgToday, orgHour] = await Promise.all([
    prisma.directAutoReplyLog.count({ where: { conversationId, decision: 'sent', createdAt: { gte: dayStart } } }),
    prisma.directAutoReplyLog.count({ where: { orgId, decision: 'sent', createdAt: { gte: dayStart } } }),
    prisma.directAutoReplyLog.count({ where: { orgId, decision: 'sent', createdAt: { gte: new Date(Date.now() - 3_600_000) } } }),
  ]);
  if (convToday >= cfg.directMaxPerConvPerDay) return done({ decision: 'skipped', reason: `Khách này đã nhận ${convToday} tin tự động hôm nay (trần ${cfg.directMaxPerConvPerDay})` });
  if (orgToday >= cfg.directMaxPerDay) return done({ decision: 'skipped', reason: `Chạm trần ${cfg.directMaxPerDay} tin tự động trong ngày` });
  if (orgHour >= cfg.directMaxPerHour) return done({ decision: 'skipped', reason: `Chạm trần ${cfg.directMaxPerHour} tin tự động trong giờ`, retryAfterMs: 10 * 60_000 });

  const aiConfig = await getAiConfig(orgId);
  if (!aiConfig.enabled) return { decision: 'skipped', reason: 'AI đang tắt cho tổ chức' };
  const apiKey = await getProviderApiKey(orgId, aiConfig.provider);
  if (!apiKey) return { decision: 'skipped', reason: 'Chưa có khoá AI' };

  const accountId = conversation.zaloAccountId;
  const instance = zaloPool.getInstance(accountId);
  if (!instance?.api) return done({ decision: 'failed', reason: 'Nick Zalo đang mất kết nối' });

  /* ── Soạn ─────────────────────────────────────────────────────────────── */
  const ctx = await buildAutoReplyContext({ orgId, conversationId, contactId: conversation.contactId, incomingText: text });
  const sources = renderContextForPrompt(ctx);
  const started = Date.now();
  let raw: string;
  try {
    raw = await generateText(aiConfig.provider, apiKey, aiConfig.model, buildAutoReplyPrompt(cfg.extraInstruction), sources, 900);
  } catch (err) {
    return done({ decision: 'failed', reason: `Gọi AI lỗi: ${err instanceof Error ? err.message.slice(0, 200) : 'không rõ'}` });
  }
  const parsed = parseAiJson(raw);
  if (!parsed) return done({ decision: 'failed', reason: 'AI trả về nội dung không đọc được' });

  let reply = cleanStyle(parsed.reply);
  const notes: string[] = [];

  /* Soát căn cứ lượt hai. Soát lỗi → không gửi. */
  const grounded = await verifyGrounding({
    provider: aiConfig.provider, apiKey, model: aiConfig.model,
    reply, sources, self: conversation.zaloAccount?.displayName || null,
  });
  if (!grounded) {
    await holdAsDraft({ orgId, conversationId, contactId: conversation.contactId, messageId: last.id, content: reply, parsed });
    return done({ decision: 'held', reason: 'Không soát được căn cứ, để người thật duyệt', content: reply, latencyMs: Date.now() - started });
  }
  if (!grounded.ok) { reply = cleanStyle(grounded.text); notes.push('đã viết lại phần thiếu căn cứ'); }

  /* Nhận là AI khi bị hỏi thẳng (dùng chung bộ lọc của nhóm). */
  const honest = enforceHonesty(reply, text, conversation.zaloAccount?.displayName || null);
  if (honest.fixed) { reply = honest.text; notes.push('đã sửa câu về danh tính AI'); }

  /* Lớp chặn cứng: những thứ AI không được tự nói với khách. */
  const f = fold(reply);
  let holdReason: string | null = null;
  if (SENSITIVE_OUT.test(f)) holdReason = 'Tin nhắc OTP, mật khẩu, tài khoản hoặc giấy tờ';
  else if (MONEY.test(f) && !(parsed.playbookUsed?.length)) holdReason = 'Tin có con số tiền nhưng không dựa vào kịch bản nào';
  else if (reply.length > MAX_REPLY_CHARS) holdReason = `Tin dài ${reply.length} ký tự, người thật nên xem`;
  if (holdReason) {
    await holdAsDraft({ orgId, conversationId, contactId: conversation.contactId, messageId: last.id, content: reply, parsed });
    return done({ decision: 'held', reason: holdReason, content: reply, latencyMs: Date.now() - started });
  }

  /* Trong lúc AI soạn, có tin mới của khách hoặc người thật vừa nhắn? → bỏ, lượt sau xử lý. */
  const newer = await prisma.message.findFirst({
    where: { conversationId, sentAt: { gt: last.sentAt }, OR: [{ senderType: 'contact' }, { senderType: 'self', sentVia: 'user' }] },
    select: { id: true },
  });
  if (newer) return done({ decision: 'skipped', reason: 'Có tin mới trong lúc soạn, bỏ lượt này' });

  /* ── Gửi ──────────────────────────────────────────────────────────────── */
  const limits = await zaloRateLimiter.checkLimits(accountId);
  if (!limits.allowed) return done({ decision: 'skipped', reason: `Giới hạn tần suất Zalo: ${limits.reason ?? ''}`, content: reply, retryAfterMs: 60_000 });

  let zaloMsgId = '';
  try {
    zaloRateLimiter.recordSend(accountId);
    const result = await instance.api.sendMessage({ msg: reply }, conversation.externalThreadId || '', 0);
    const sr = result as unknown as { message?: { msgId?: number | string } | null; attachment?: Array<{ msgId?: number | string }> };
    zaloMsgId = String(sr?.message?.msgId ?? sr?.attachment?.[0]?.msgId ?? '');
  } catch (err) {
    return done({ decision: 'failed', reason: `Gửi Zalo lỗi: ${err instanceof Error ? err.message.slice(0, 200) : 'không rõ'}`, content: reply });
  }
  const latencyMs = Date.now() - started;

  try {
    const saved = await prisma.message.create({
      data: {
        id: randomUUID(), conversationId,
        zaloMsgId: zaloMsgId || null,
        zaloMsgIdNum: zaloMsgId && /^\d+$/.test(zaloMsgId) ? BigInt(zaloMsgId) : null,
        senderType: 'self', senderUid: conversation.zaloAccount?.zaloUid || '',
        senderName: conversation.zaloAccount?.displayName || 'Trợ lý AI',
        content: reply, contentType: 'text', sentAt: new Date(), sentVia: 'automation',
      },
    });
    await prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: new Date() } });
    (zaloPool.getIO() as Server | null)?.to(`org:${orgId}`).emit('chat:message', {
      accountId, conversationId,
      message: { ...saved, zaloMsgIdNum: saved.zaloMsgIdNum?.toString() ?? null },
      _privacyMeta: { privacyMode: conversation.zaloAccount?.privacyMode, ownerUserId: conversation.zaloAccount?.ownerUserId },
    });
  } catch (err) {
    logger.warn('[direct-reply] đã gửi Zalo nhưng lưu tin lỗi:', err);
  }

  /* Ghi nháp ở trạng thái đã dùng để lịch sử nháp đủ, và để nhân viên thấy AI đã nói gì. */
  await prisma.autoReplyDraft.updateMany({ where: { conversationId, state: 'pending' }, data: { state: 'superseded' } }).catch(() => undefined);
  await prisma.autoReplyDraft.create({
    data: {
      id: randomUUID(), orgId, conversationId, contactId: conversation.contactId, sourceMessageId: last.id,
      content: reply, rationale: parsed.rationale ?? null, playbookUsed: parsed.playbookUsed ?? [],
      provider: aiConfig.provider, model: aiConfig.model, latencyMs, state: 'used', usedAt: new Date(),
    },
  }).catch(() => undefined);

  const res: DirectResult = { decision: 'sent', reason: `${parsed.rationale || 'AI trả lời'}${notes.length ? ` (${notes.join(', ')})` : ''}`, content: reply };
  await log(orgId, conversationId, last.id, { ...res, zaloMsgId, latencyMs });
  logger.info(`[direct-reply] đã trả lời conv=${conversationId} ${latencyMs}ms`);
  return res;
}

/** Không gửi: để thành nháp chờ người thật như luồng cũ, và báo Telegram. */
async function holdAsDraft(a: {
  orgId: string; conversationId: string; contactId: string | null; messageId: string;
  content: string | null; parsed?: { rationale?: string; playbookUsed?: string[] };
}) {
  if (!a.content) {
    void notifyHeld(a.orgId, a.conversationId, 'Tin có từ khoá nhạy cảm, AI không tự trả lời.').catch(() => undefined);
    return;
  }
  try {
    await prisma.autoReplyDraft.updateMany({ where: { conversationId: a.conversationId, state: 'pending' }, data: { state: 'superseded' } });
    const draft = await prisma.autoReplyDraft.create({
      data: {
        id: randomUUID(), orgId: a.orgId, conversationId: a.conversationId, contactId: a.contactId,
        sourceMessageId: a.messageId, content: a.content,
        rationale: a.parsed?.rationale ?? null, playbookUsed: a.parsed?.playbookUsed ?? [],
      },
      select: { id: true, content: true, rationale: true, playbookUsed: true, createdAt: true },
    });
    zaloPool.getIO()?.to(`org:${a.orgId}`).emit('autoreply:draft', {
      draftId: draft.id, conversationId: a.conversationId, content: draft.content,
      rationale: draft.rationale, playbookUsed: draft.playbookUsed, createdAt: draft.createdAt.toISOString(),
    });
  } catch (err) {
    logger.warn('[direct-reply] lưu nháp giữ lại lỗi:', err);
  }
  void notifyHeld(a.orgId, a.conversationId, 'AI soạn xong nhưng giữ lại, cần người thật duyệt.').catch(() => undefined);
}

const lastHeldAlert = new Map<string, number>();
async function notifyHeld(orgId: string, conversationId: string, why: string) {
  if (Date.now() - (lastHeldAlert.get(conversationId) ?? 0) < 30 * 60_000) return;
  lastHeldAlert.set(conversationId, Date.now());
  const c = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { contact: { select: { fullName: true } }, externalThreadId: true } });
  await notifyOwners(orgId, `✋ Chat riêng <b>${esc(c?.contact?.fullName || 'khách')}</b>: ${esc(why)}`);
}

/* ── Hẹn giờ: chờ ngẫu nhiên, khách nhắn dồn thì đếm lại ──────────────── */

const pending = new Map<string, { timer: NodeJS.Timeout; orgId: string; messageId: string; firstAt: number }>();
const inFlight = new Set<string>();
const MAX_TOTAL_WAIT_MS = 3 * 60_000;

export async function scheduleDirectEvaluation(orgId: string, conversationId: string, messageId: string) {
  const cfg = await cachedConfig(orgId);
  const existing = pending.get(conversationId);
  const firstAt = existing?.firstAt ?? Date.now();
  if (existing) clearTimeout(existing.timer);
  const min = cfg.directDelayMinSec * 1000;
  const max = Math.max(cfg.directDelayMaxSec * 1000, min);
  let delay = min + Math.random() * (max - min);
  // đừng để khách nhắn liên tục khiến AI chờ vô tận
  delay = Math.min(delay, Math.max(MAX_TOTAL_WAIT_MS - (Date.now() - firstAt), 1000));

  const timer = setTimeout(async () => {
    const job = pending.get(conversationId);
    pending.delete(conversationId);
    if (!job) return;
    if (inFlight.has(conversationId)) {
      void scheduleDirectEvaluation(job.orgId, conversationId, job.messageId);
      return;
    }
    inFlight.add(conversationId);
    try {
      const r = await evaluateDirect({ orgId: job.orgId, conversationId, messageId: job.messageId });
      if (r.decision === 'failed') logger.warn(`[direct-reply] conv=${conversationId} ${r.reason}`);
      if (r.retryAfterMs && !pending.has(conversationId)) {
        setTimeout(() => void scheduleDirectEvaluation(job.orgId, conversationId, job.messageId), r.retryAfterMs);
      }
    } catch (err) {
      logger.error(`[direct-reply] lỗi xử lý conv=${conversationId}:`, err);
    } finally {
      inFlight.delete(conversationId);
    }
  }, delay);
  pending.set(conversationId, { timer, orgId, messageId, firstAt });
}

/** Công tắc tắt: huỷ mọi hẹn giờ đang chờ để AI không gửi thêm tin nào. */
export function cancelAllDirectJobs() {
  for (const j of pending.values()) clearTimeout(j.timer);
  pending.clear();
}
