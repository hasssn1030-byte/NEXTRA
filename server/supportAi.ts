import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { db, writeAuditLog } from './db.ts';
import { computeTeacherBalances } from '../src/lib/domain.ts';
import {
  detectHumanSupportIntent,
  parseSupportAiResponse,
  type SupportChatMessageRecord,
  type SupportChatSessionRecord,
  type SupportSessionStatus,
} from '../src/lib/supportChat.ts';
import { broadcastSupportAdminAlert, broadcastSupportSessionEvent } from './ws.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapSessionRow(row: Record<string, unknown>): SupportChatSessionRecord {
  return {
    id: Number(row.id),
    sessionKey: String(row.session_key),
    userId: row.user_id != null ? Number(row.user_id) : null,
    visitorName: String(row.visitor_name || ''),
    visitorRole: String(row.visitor_role || 'guest'),
    lang: row.lang === 'en' ? 'en' : 'ar',
    status: String(row.status || 'ai_active') as SupportSessionStatus,
    handoffReason: String(row.handoff_reason || ''),
    assignedAdminId: row.assigned_admin_id != null ? Number(row.assigned_admin_id) : null,
    assignedAdminName: String(row.assigned_admin_name || ''),
    humanJoinedAt: row.human_joined_at ? String(row.human_joined_at) : null,
    lastMessageAt: String(row.last_message_at || ''),
    createdAt: String(row.created_at || ''),
  };
}

function mapMessageRow(row: Record<string, unknown>): SupportChatMessageRecord {
  return {
    id: Number(row.id),
    sessionId: Number(row.session_id),
    senderType: String(row.sender_type) as 'user' | 'ai' | 'admin' | 'system',
    senderName: String(row.sender_name || ''),
    body: String(row.body || ''),
    createdAt: String(row.created_at || ''),
  };
}

export function getSupportSessionByKey(sessionKey: string): SupportChatSessionRecord | null {
  const row = db.prepare('SELECT * FROM support_chat_sessions WHERE session_key = ?').get(sessionKey) as
    | Record<string, unknown>
    | undefined;
  return row ? mapSessionRow(row) : null;
}

export function getSupportSessionById(sessionId: number): SupportChatSessionRecord | null {
  const row = db.prepare('SELECT * FROM support_chat_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapSessionRow(row) : null;
}

export function getSupportMessages(sessionId: number): SupportChatMessageRecord[] {
  const rows = db
    .prepare('SELECT * FROM support_chat_messages WHERE session_id = ? ORDER BY id ASC')
    .all(sessionId) as Array<Record<string, unknown>>;
  return rows.map(mapMessageRow);
}

export function insertSupportMessage(params: {
  sessionId: number;
  senderType: 'user' | 'ai' | 'admin' | 'system';
  senderName: string;
  body: string;
}): SupportChatMessageRecord {
  const id = db
    .prepare('INSERT INTO support_chat_messages (session_id, sender_type, sender_name, body) VALUES (?, ?, ?, ?)')
    .run(params.sessionId, params.senderType, params.senderName, params.body.trim()).lastInsertRowid as number;

  db.prepare("UPDATE support_chat_sessions SET last_message_at = datetime('now') WHERE id = ?").run(params.sessionId);

  const row = db.prepare('SELECT * FROM support_chat_messages WHERE id = ?').get(id) as Record<string, unknown>;
  const msg = mapMessageRow(row);
  const session = getSupportSessionById(params.sessionId);

  broadcastSupportSessionEvent(params.sessionId, {
    type: 'support:message',
    sessionId: params.sessionId,
    message: msg,
    session,
  });

  return msg;
}

export function createOrResumeSupportSession(params: {
  sessionKey?: string;
  user?: { id: number; fullName: string; role: string; preferredLang?: 'en' | 'ar' } | null;
  lang: 'en' | 'ar';
}): { session: SupportChatSessionRecord; messages: SupportChatMessageRecord[] } {
  const cleanKey = (params.sessionKey || '').trim();
  if (cleanKey) {
    const existing = getSupportSessionByKey(cleanKey);
    if (existing) {
      const canAccess = !existing.userId || (params.user && (params.user.id === existing.userId || params.user.role === 'admin'));
      if (canAccess) {
        // Attach user identity if guest logged in during active session
        if (!existing.userId && params.user) {
          db.prepare('UPDATE support_chat_sessions SET user_id = ?, visitor_name = ?, visitor_role = ?, lang = ? WHERE id = ?').run(
            params.user.id,
            params.user.fullName,
            params.user.role,
            params.lang,
            existing.id
          );
        } else if (existing.lang !== params.lang) {
          db.prepare('UPDATE support_chat_sessions SET lang = ? WHERE id = ?').run(params.lang, existing.id);
        }
        return {
          session: getSupportSessionById(existing.id)!,
          messages: getSupportMessages(existing.id),
        };
      }
    }
  }

  const newKey = crypto.randomBytes(24).toString('hex');
  const visitorName = params.user?.fullName || (params.lang === 'ar' ? 'زائر الموقع' : 'Platform Visitor');
  const visitorRole = params.user?.role || 'guest';

  const id = db
    .prepare(`
      INSERT INTO support_chat_sessions (session_key, user_id, visitor_name, visitor_role, lang, status)
      VALUES (?, ?, ?, ?, ?, 'ai_active')
    `)
    .run(newKey, params.user?.id ?? null, visitorName, visitorRole, params.lang).lastInsertRowid as number;

  const welcomeText =
    params.lang === 'ar'
      ? 'أهلاً بك في فريق دعم نيكسورا الذكي! يمكنك طرح أي استفسار وسأساعدك فوراً، كما يمكنك طلب التحدث مع موظف خدمة عملاء بشري في أي وقت.'
      : 'Welcome to NEXORA Smart Support! Ask any question for instant AI assistance, or request a live human support specialist at any time.';

  db.prepare('INSERT INTO support_chat_messages (session_id, sender_type, sender_name, body) VALUES (?, ?, ?, ?)').run(
    id,
    'ai',
    params.lang === 'ar' ? 'مساعد نيكسورا الذكي' : 'NEXORA Smart AI',
    welcomeText
  );

  return {
    session: getSupportSessionById(id)!,
    messages: getSupportMessages(id),
  };
}

export function triggerHumanHandoff(params: {
  sessionId: number;
  reason: string;
  lang: 'en' | 'ar';
  customReplyText?: string;
}): { session: SupportChatSessionRecord; systemMessage: SupportChatMessageRecord } {
  const session = getSupportSessionById(params.sessionId);
  if (!session) {
    throw new Error('Support session not found.');
  }

  db.prepare(`
    UPDATE support_chat_sessions
    SET status = CASE WHEN status = 'human_active' THEN 'human_active' ELSE 'waiting_human' END,
        handoff_reason = ?,
        last_message_at = datetime('now')
    WHERE id = ?
  `).run(params.reason.slice(0, 300), params.sessionId);

  const systemBody =
    params.customReplyText?.trim() ||
    (params.lang === 'ar'
      ? 'تم إشعار مسؤول خدمة العملاء في منصة نيكسورا بطلبك، وسينضم إلى هذه المحادثة فوراً. يمكنك كتابة تفاصيل استفسارك هنا الآن.'
      : 'A NEXORA human support specialist has been notified and will join this conversation shortly. Feel free to share any additional details here.');

  const systemMessage = insertSupportMessage({
    sessionId: params.sessionId,
    senderType: 'system',
    senderName: params.lang === 'ar' ? 'فريق خدمة العملاء' : 'Customer Service',
    body: systemBody,
  });

  // Notify ALL active admin users in database notifications table
  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active'").all() as Array<{ id: number }>;
  const insertNotif = db.prepare(`
    INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
    VALUES (?, ?, ?, ?, ?, 'support_handoff')
  `);
  for (const adm of admins) {
    insertNotif.run(
      adm.id,
      `Live Human Support Requested (#${params.sessionId})`,
      `طلب خدمة عملاء بشرية (#${params.sessionId})`,
      `${session.visitorName} (${session.visitorRole}) requested a live human support agent: "${params.reason.slice(0, 120)}"`,
      `طلب ${session.visitorName} التحدث مع موظف خدمة عملاء بشري: "${params.reason.slice(0, 120)}"`
    );
  }

  writeAuditLog({
    actorId: session.userId,
    actorName: session.visitorName,
    actorRole: session.visitorRole,
    action: 'SUPPORT_HUMAN_HANDOFF_REQUESTED',
    entityType: 'support_chat_session',
    entityId: String(params.sessionId),
    newValue: params.reason.slice(0, 200),
  });

  const updatedSession = getSupportSessionById(params.sessionId)!;
  const waitingCount = (
    db.prepare("SELECT COUNT(*) as c FROM support_chat_sessions WHERE status = 'waiting_human'").get() as { c: number }
  ).c;

  broadcastSupportSessionEvent(params.sessionId, {
    type: 'support:status',
    sessionId: params.sessionId,
    session: updatedSession,
  });
  broadcastSupportAdminAlert({
    type: 'support:admin_alert',
    sessionId: params.sessionId,
    waitingCount,
    session: updatedSession,
    reason: params.reason.slice(0, 160),
  });

  return { session: updatedSession, systemMessage };
}

function buildScopedSupportContext(userId: number | null, userRole: string, userName: string) {
  const publicCatalog = {
    stages: db.prepare('SELECT name_en as nameEn, name_ar as nameAr FROM stages WHERE active = 1 ORDER BY sort_order ASC').all(),
    subjects: db.prepare('SELECT name_en as nameEn, name_ar as nameAr FROM subjects WHERE active = 1 LIMIT 20').all(),
    kb: db.prepare('SELECT category, title_en, title_ar, content_en, content_ar FROM whatsapp_knowledge_base WHERE active = 1').all(),
  };

  if (!userId) {
    return { authenticated: false, role: 'guest', publicCatalog };
  }

  if (userRole === 'student') {
    const bookings = db
      .prepare(`
        SELECT b.booking_ref, b.lesson_date, b.start_time, b.booking_status, b.payment_status,
               sub.name_ar as subject_ar, sub.name_en as subject_en, tu.full_name as teacher_name
        FROM bookings b
        JOIN subjects sub ON sub.id = b.subject_id
        JOIN users tu ON tu.id = b.teacher_id
        WHERE b.student_id = ?
        ORDER BY b.lesson_date DESC LIMIT 5
      `)
      .all(userId);
    return { authenticated: true, role: 'student', name: userName, recentBookings: bookings, publicCatalog };
  }

  if (userRole === 'teacher') {
    const ledger = db
      .prepare(`
        SELECT id, teacher_id as teacherId, gross_amount as grossAmount, platform_commission as platformCommission,
               payment_fee as paymentFee, net_earnings as netEarnings, balance_bucket as balanceBucket, eligibility_status as eligibilityStatus
        FROM teacher_earnings_ledger WHERE teacher_id = ?
      `)
      .all(userId) as Array<{
      id: number;
      teacherId: number;
      grossAmount: number;
      platformCommission: number;
      paymentFee: number;
      netEarnings: number;
      balanceBucket: 'pending' | 'available' | 'held' | 'in_settlement' | 'paid' | 'reversed';
      eligibilityStatus: string;
    }>;
    return {
      authenticated: true,
      role: 'teacher',
      name: userName,
      balances: computeTeacherBalances(ledger),
      publicCatalog,
    };
  }

  return { authenticated: true, role: userRole, name: userName, publicCatalog };
}

export async function processSupportChatMessage(params: {
  sessionId: number;
  messageBody: string;
  lang: 'en' | 'ar';
}): Promise<{
  session: SupportChatSessionRecord;
  messages: SupportChatMessageRecord[];
  handoffTriggered: boolean;
}> {
  const session = getSupportSessionById(params.sessionId);
  if (!session) {
    throw new Error('Support chat session not found.');
  }

  const trimmed = params.messageBody.trim();
  if (!trimmed) {
    throw new Error('Message body is required.');
  }

  // Reopen closed sessions back into AI mode unless human was assigned
  if (session.status === 'closed') {
    db.prepare("UPDATE support_chat_sessions SET status = 'ai_active', lang = ? WHERE id = ?").run(params.lang, session.id);
  } else if (session.lang !== params.lang) {
    db.prepare('UPDATE support_chat_sessions SET lang = ? WHERE id = ?').run(params.lang, session.id);
  }

  // Save & broadcast user message first
  insertSupportMessage({
    sessionId: session.id,
    senderType: 'user',
    senderName: session.visitorName,
    body: trimmed,
  });

  const refreshed = getSupportSessionById(session.id)!;

  // If a human admin is already in the conversation or already waiting for admin, forward straight to admin without AI interrupting
  if (refreshed.status === 'human_active' || refreshed.status === 'waiting_human') {
    const waitingCount = (
      db.prepare("SELECT COUNT(*) as c FROM support_chat_sessions WHERE status = 'waiting_human'").get() as { c: number }
    ).c;
    broadcastSupportAdminAlert({
      type: 'support:admin_alert',
      sessionId: session.id,
      waitingCount,
      session: refreshed,
      reason: trimmed.slice(0, 140),
    });
    return {
      session: refreshed,
      messages: getSupportMessages(session.id),
      handoffTriggered: false,
    };
  }

  // Explicit human customer service intent detection
  if (detectHumanSupportIntent(trimmed)) {
    const handoff = triggerHumanHandoff({
      sessionId: session.id,
      reason: trimmed,
      lang: params.lang,
    });
    return {
      session: handoff.session,
      messages: getSupportMessages(session.id),
      handoffTriggered: true,
    };
  }

  // Call server-side Gemini AI using @google/genai
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error(
      params.lang === 'ar'
        ? 'مفتاح خدمة الذكاء الاصطناعي غير مضبوط في إعدادات الخادم حالياً. يمكنك الضغط على زر "طلب موظف خدمة عملاء" للتواصل المباشر مع الفريق.'
        : 'AI assistant API key is not configured on the server. Click "Talk to Human Support" to reach our team directly.'
    );
  }

  const history = getSupportMessages(session.id).slice(-12);
  const scopedContext = buildScopedSupportContext(session.userId, session.visitorRole, session.visitorName);

  const systemInstruction =
    params.lang === 'ar'
      ? `أنت المساعد الذكي الرسمي لمنصة نيكسورا التعليمية (NEXORA).
- أجب باللغة العربية الواضحة والودودة والمختصرة. لا تخلط كلمات إنجليزية إلا للضرورة القصوى كاسم العلامة NEXORA أو الأكواد.
- استخدم فقط البيانات الموثوقة في السياق المرفق. لا تخترع أسعاراً أو مواعيد غير موجودة.
- لا تكشف أبداً أي روابط إدارية أو بيانات لمستخدمين آخرين.
- إذا طلب المستخدم التحدث مع خدمة عملاء بشرية أو موظف أو مسؤول، أو إذا كانت مشكلته تتطلب تدخلاً إدارياً مباشراً (مثل نزاع مالي، استرداد مبلغ، مشكلة تقنية خاصة بحسابه لم تحل)، فابدأ ردك بـ [HANDOFF_REQUIRED] متبوعاً برسالة مختصرة تفيد بإشعار مسؤول خدمة العملاء للدخول إلى المحادثة.`
      : `You are the official AI Support Specialist for the NEXORA online education platform.
- Reply strictly in clear, concise, helpful English.
- Only cite facts from the provided scoped context and knowledge base; never fabricate prices, bookings, or policies.
- Never disclose admin URLs or another user's private records.
- If the user asks for human customer service or needs direct admin/staff intervention (refunds, billing disputes, account recovery), start your response with [HANDOFF_REQUIRED] followed by a brief confirmation that a human specialist is being notified.`;

  const contents = [
    `Scoped Context:\n${JSON.stringify(scopedContext, null, 2)}`,
    `Recent Conversation:\n${history.map((m) => `${m.senderType.toUpperCase()} (${m.senderName}): ${m.body}`).join('\n')}`,
    `Latest User Message:\n${trimmed}`,
  ].join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const parsed = parseSupportAiResponse(response.text ?? '');
  if (!parsed.cleanReply) {
    throw new Error(
      params.lang === 'ar'
        ? 'تعذر الحصول على رد من المساعد الذكي حالياً.'
        : 'Unable to retrieve a response from the AI assistant right now.'
    );
  }

  if (parsed.handoffRequested) {
    const handoff = triggerHumanHandoff({
      sessionId: session.id,
      reason: trimmed,
      lang: params.lang,
      customReplyText: parsed.cleanReply,
    });
    return {
      session: handoff.session,
      messages: getSupportMessages(session.id),
      handoffTriggered: true,
    };
  }

  insertSupportMessage({
    sessionId: session.id,
    senderType: 'ai',
    senderName: params.lang === 'ar' ? 'مساعد نيكسورا الذكي' : 'NEXORA Smart AI',
    body: parsed.cleanReply,
  });

  return {
    session: getSupportSessionById(session.id)!,
    messages: getSupportMessages(session.id),
    handoffTriggered: false,
  };
}
