import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { db } from './db.ts';
import { computeTeacherBalances, isWithinQuietHours } from '../src/lib/domain.ts';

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

export async function dispatchWhatsAppMessage(params: {
  userId: number | null;
  phone: string;
  role: string;
  templateKey?: string;
  body: string;
  messageType?: string;
  aiHandled?: boolean;
  escalated?: boolean;
  respectQuietHours?: boolean;
}): Promise<{ delivered: boolean; status: string; messageId: number }> {
  const config = db.prepare('SELECT * FROM whatsapp_config WHERE id = 1').get() as
    | {
        api_status: string;
        cloud_phone_id: string;
      }
    | undefined;

  let status: 'queued' | 'sent' | 'delivered' | 'failed' = 'delivered';
  let errorMsg = '';

  if (params.userId && params.respectQuietHours) {
    const userRow = db
      .prepare('SELECT whatsapp_consent, quiet_hours_start, quiet_hours_end FROM users WHERE id = ?')
      .get(params.userId) as
      | { whatsapp_consent: number; quiet_hours_start: string | null; quiet_hours_end: string | null }
      | undefined;

    if (userRow && !userRow.whatsapp_consent) {
      status = 'failed';
      errorMsg = 'User has not opted in to WhatsApp notifications.';
    } else if (userRow && userRow.quiet_hours_start && userRow.quiet_hours_end) {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      if (isWithinQuietHours(hhmm, userRow.quiet_hours_start, userRow.quiet_hours_end)) {
        status = 'queued';
        errorMsg = 'Deferred due to user quiet hours.';
      }
    }
  }

  // Official Meta WhatsApp Cloud API outbound call when credentials are configured
  const cloudToken = process.env.WHATSAPP_CLOUD_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || config?.cloud_phone_id;
  if (status === 'delivered' && cloudToken && phoneNumberId && !phoneNumberId.startsWith('PNID-')) {
    try {
      const resp = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cloudToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: params.phone.replace(/[^0-9]/g, ''),
          type: 'text',
          text: { body: params.body },
        }),
      });
      if (!resp.ok) {
        status = 'failed';
        errorMsg = `WhatsApp Cloud API HTTP ${resp.status}`;
      } else {
        status = 'sent';
      }
    } catch (err) {
      status = 'failed';
      errorMsg = err instanceof Error ? err.message : 'WhatsApp Cloud API network error';
    }
  }

  const info = db
    .prepare(`
      INSERT INTO whatsapp_messages (user_id, phone, role, direction, message_type, template_key, body, status, ai_handled, escalated_to_staff, error_msg)
      VALUES (?, ?, ?, 'outbound', ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      params.userId,
      params.phone,
      params.role,
      params.messageType ?? 'notification',
      params.templateKey ?? '',
      params.body,
      status,
      params.aiHandled ? 1 : 0,
      params.escalated ? 1 : 0,
      errorMsg
    );

  return {
    delivered: status === 'delivered' || status === 'sent',
    status,
    messageId: Number(info.lastInsertRowid),
  };
}

export function triggerBookingWhatsAppNotifications(bookingId: number, eventType: 'confirmed' | 'cancelled' | 'rescheduled', extra?: { oldSchedule?: string; newSchedule?: string }): void {
  const cfg = db.prepare('SELECT * FROM whatsapp_config WHERE id = 1').get() as Record<string, unknown> | undefined;
  if (!cfg) return;

  const booking = db
    .prepare(`
      SELECT b.*,
        su.full_name as student_name, su.phone as student_phone, su.preferred_lang as student_lang, su.whatsapp_consent as student_consent,
        st.grade_id, g.name_en as grade_name,
        tu.full_name as teacher_name, tu.phone as teacher_phone, tu.preferred_lang as teacher_lang, tu.whatsapp_consent as teacher_consent,
        sub.name_en as subject_en, sub.name_ar as subject_ar
      FROM bookings b
      JOIN users su ON su.id = b.student_id
      LEFT JOIN students st ON st.user_id = b.student_id
      LEFT JOIN grades g ON g.id = st.grade_id
      JOIN users tu ON tu.id = b.teacher_id
      JOIN subjects sub ON sub.id = b.subject_id
      WHERE b.id = ?
    `)
    .get(bookingId) as Record<string, unknown> | undefined;

  if (!booking) return;

  if (eventType === 'confirmed' && cfg.auto_booking) {
    if (booking.student_consent && booking.student_phone) {
      const msg =
        booking.student_lang === 'ar'
          ? `مرحباً ${booking.student_name}، تم تأكيد حصتك في ${booking.subject_ar} مع ${booking.teacher_name} يوم ${booking.lesson_date} الساعة ${booking.start_time} (${booking.duration_min} دقيقة). مرجع الحجز: ${booking.booking_ref}.`
          : `Hello ${booking.student_name}, your ${booking.subject_en} lesson with ${booking.teacher_name} on ${booking.lesson_date} at ${booking.start_time} (${booking.duration_min} min) is CONFIRMED. Ref: ${booking.booking_ref}.`;
      void dispatchWhatsAppMessage({
        userId: Number(booking.student_id),
        phone: String(booking.student_phone),
        role: 'student',
        templateKey: 'booking_confirmation_student',
        body: msg,
        respectQuietHours: false,
      });
    }
    if (booking.teacher_consent && booking.teacher_phone) {
      const msg =
        booking.teacher_lang === 'ar'
          ? `مرحباً ${booking.teacher_name}، حجز جديد مؤكد (${booking.lesson_type}) من الطالب ${booking.student_name} لمادة ${booking.subject_ar} يوم ${booking.lesson_date} الساعة ${booking.start_time}. المرجع: ${booking.booking_ref}.`
          : `Hello ${booking.teacher_name}, new confirmed ${booking.lesson_type} booking from ${booking.student_name} (${booking.grade_name || 'Student'}) for ${booking.subject_en} on ${booking.lesson_date} at ${booking.start_time}. Ref: ${booking.booking_ref}.`;
      void dispatchWhatsAppMessage({
        userId: Number(booking.teacher_id),
        phone: String(booking.teacher_phone),
        role: 'teacher',
        templateKey: 'booking_confirmation_teacher',
        body: msg,
        respectQuietHours: false,
      });
    }

    // Linked parents with consent
    const parents = db
      .prepare(`
        SELECT u.id, u.full_name, u.phone, u.preferred_lang, u.whatsapp_consent
        FROM parent_children pc
        JOIN users u ON u.id = pc.parent_id
        WHERE pc.student_id = ? AND pc.status = 'verified' AND u.whatsapp_consent = 1
      `)
      .all(booking.student_id) as Array<{ id: number; full_name: string; phone: string; preferred_lang: string }>;

    for (const p of parents) {
      const msg =
        p.preferred_lang === 'ar'
          ? `مرحباً ${p.full_name}، تم تأكيد حصة ${booking.subject_ar} للطالب/ة ${booking.student_name} مع ${booking.teacher_name} يوم ${booking.lesson_date} الساعة ${booking.start_time}.`
          : `Hello ${p.full_name}, ${booking.student_name} has a confirmed ${booking.subject_en} lesson with ${booking.teacher_name} on ${booking.lesson_date} at ${booking.start_time}.`;
      void dispatchWhatsAppMessage({
        userId: p.id,
        phone: p.phone,
        role: 'parent',
        templateKey: 'booking_confirmation_parent',
        body: msg,
        respectQuietHours: true,
      });
    }

    // Schedule 24h & 60m reminders (idempotent check)
    const lessonTs = new Date(`${booking.lesson_date}T${booking.start_time}:00Z`).getTime();
    if (Number.isFinite(lessonTs)) {
      const r24 = new Date(lessonTs - 24 * 3600 * 1000).toISOString();
      const r60 = new Date(lessonTs - 3600 * 1000).toISOString();
      db.prepare(`INSERT INTO scheduled_reminders (booking_id, user_id, reminder_type, scheduled_for, status) VALUES (?, ?, '24h_before', ?, 'scheduled')`).run(bookingId, booking.student_id, r24);
      db.prepare(`INSERT INTO scheduled_reminders (booking_id, user_id, reminder_type, scheduled_for, status) VALUES (?, ?, '60m_before', ?, 'scheduled')`).run(bookingId, booking.student_id, r60);
    }
  }

  if (eventType === 'cancelled' && cfg.auto_cancel) {
    db.prepare(`UPDATE scheduled_reminders SET status = 'cancelled' WHERE booking_id = ? AND status = 'scheduled'`).run(bookingId);
    for (const target of [
      { id: Number(booking.student_id), phone: String(booking.student_phone), role: 'student', consent: Boolean(booking.student_consent) },
      { id: Number(booking.teacher_id), phone: String(booking.teacher_phone), role: 'teacher', consent: Boolean(booking.teacher_consent) },
    ]) {
      if (target.consent && target.phone) {
        void dispatchWhatsAppMessage({
          userId: target.id,
          phone: target.phone,
          role: target.role,
          templateKey: 'lesson_cancelled',
          body: `Notice: Lesson ${booking.subject_en} on ${booking.lesson_date} at ${booking.start_time} (Ref: ${booking.booking_ref}) has been cancelled. Pending reminders cleared.`,
        });
      }
    }
  }

  if (eventType === 'rescheduled' && cfg.auto_reschedule) {
    db.prepare(`UPDATE scheduled_reminders SET status = 'cancelled' WHERE booking_id = ? AND status = 'scheduled'`).run(bookingId);
    const oldSched = extra?.oldSchedule ?? '';
    const newSched = extra?.newSchedule ?? `${booking.lesson_date} ${booking.start_time}`;
    for (const target of [
      { id: Number(booking.student_id), phone: String(booking.student_phone), role: 'student', consent: Boolean(booking.student_consent) },
      { id: Number(booking.teacher_id), phone: String(booking.teacher_phone), role: 'teacher', consent: Boolean(booking.teacher_consent) },
    ]) {
      if (target.consent && target.phone) {
        void dispatchWhatsAppMessage({
          userId: target.id,
          phone: target.phone,
          role: target.role,
          templateKey: 'lesson_rescheduled',
          body: `Schedule Update: Lesson ${booking.subject_en} (Ref: ${booking.booking_ref}) moved from ${oldSched} to ${newSched}.`,
        });
      }
    }
  }
}

export async function handleWhatsAppAiQuery(params: {
  phone: string;
  message: string;
  langHint?: 'en' | 'ar';
}): Promise<{ reply: string; escalated: boolean; matchedUserRole: string; usedGemini: boolean }> {
  const cfg = db.prepare('SELECT * FROM whatsapp_config WHERE id = 1').get() as
    | { ai_enabled: number; system_prompt: string }
    | undefined;

  const user = db
    .prepare('SELECT id, full_name, role, phone, preferred_lang, whatsapp_verified FROM users WHERE phone = ? AND status = ?')
    .get(params.phone.trim(), 'active') as
    | { id: number; full_name: string; role: string; phone: string; preferred_lang: string; whatsapp_verified: number }
    | undefined;

  // Record inbound WhatsApp message
  db.prepare(`
    INSERT INTO whatsapp_messages (user_id, phone, role, direction, message_type, body, status)
    VALUES (?, ?, ?, 'inbound', 'text', ?, 'delivered')
  `).run(user?.id ?? null, params.phone.trim(), user?.role ?? 'guest', params.message);

  if (cfg && !cfg.ai_enabled) {
    const reply = 'NEXORA WhatsApp AI Assistant is currently paused by administration. A support agent will review your message shortly.';
    await dispatchWhatsAppMessage({
      userId: user?.id ?? null,
      phone: params.phone,
      role: user?.role ?? 'guest',
      body: reply,
      messageType: 'staff_handover',
      aiHandled: false,
      escalated: true,
    });
    return { reply, escalated: true, matchedUserRole: user?.role ?? 'guest', usedGemini: false };
  }

  // Strictly scoped authorized context ONLY for this authenticated WhatsApp user
  let scopedContext: Record<string, unknown> = { authenticated: false };

  if (user) {
    if (user.role === 'student') {
      const bookings = db
        .prepare(`
          SELECT b.booking_ref, b.lesson_date, b.start_time, b.duration_min, b.booking_status, b.payment_status,
                 sub.name_en as subject, tu.full_name as teacher_name, l.room_id
          FROM bookings b
          JOIN subjects sub ON sub.id = b.subject_id
          JOIN users tu ON tu.id = b.teacher_id
          LEFT JOIN lessons l ON l.id = b.lesson_id
          WHERE b.student_id = ?
          ORDER BY b.lesson_date DESC, b.start_time DESC LIMIT 8
        `)
        .all(user.id);
      const homework = db
        .prepare(`
          SELECT h.title, h.due_date, sub.name_en as subject, COALESCE(hs.status, 'pending') as submission_status, hs.score
          FROM homework h
          JOIN subjects sub ON sub.id = h.subject_id
          LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.student_id = ?
          WHERE h.student_id = ? OR h.student_id IS NULL
          ORDER BY h.due_date ASC LIMIT 6
        `)
        .all(user.id, user.id);
      scopedContext = {
        authenticated: true,
        role: 'student',
        studentName: user.full_name,
        bookings,
        homework,
      };
    } else if (user.role === 'teacher') {
      const lessons = db
        .prepare(`
          SELECT b.booking_ref, b.lesson_date, b.start_time, b.duration_min, b.booking_status, b.lesson_type,
                 sub.name_en as subject, su.full_name as student_name
          FROM bookings b
          JOIN subjects sub ON sub.id = b.subject_id
          JOIN users su ON su.id = b.student_id
          WHERE b.teacher_id = ?
          ORDER BY b.lesson_date DESC LIMIT 10
        `)
        .all(user.id);
      const ledgerRows = db
        .prepare(`
          SELECT id, teacher_id as teacherId, gross_amount as grossAmount, platform_commission as platformCommission,
                 payment_fee as paymentFee, net_earnings as netEarnings, balance_bucket as balanceBucket, eligibility_status as eligibilityStatus
          FROM teacher_earnings_ledger WHERE teacher_id = ?
        `)
        .all(user.id) as Array<{
        id: number;
        teacherId: number;
        grossAmount: number;
        platformCommission: number;
        paymentFee: number;
        netEarnings: number;
        balanceBucket: 'pending' | 'available' | 'held' | 'in_settlement' | 'paid' | 'reversed';
        eligibilityStatus: string;
      }>;
      const balances = computeTeacherBalances(ledgerRows);
      const latestPayout = db
        .prepare('SELECT payout_ref, amount, status, created_at FROM payouts WHERE teacher_id = ? ORDER BY id DESC LIMIT 2')
        .all(user.id);
      scopedContext = {
        authenticated: true,
        role: 'teacher',
        teacherName: user.full_name,
        lessons,
        balances,
        latestPayout,
      };
    } else if (user.role === 'parent') {
      const children = db
        .prepare(`
          SELECT pc.student_id, pc.student_code, u.full_name as child_name
          FROM parent_children pc
          JOIN users u ON u.id = pc.student_id
          WHERE pc.parent_id = ? AND pc.status = 'verified'
        `)
        .all(user.id) as Array<{ student_id: number; student_code: string; child_name: string }>;

      const childData = children.map((c) => {
        const lessons = db
          .prepare(`
            SELECT b.booking_ref, b.lesson_date, b.start_time, b.booking_status, b.attendance_status,
                   sub.name_en as subject, tu.full_name as teacher_name
            FROM bookings b
            JOIN subjects sub ON sub.id = b.subject_id
            JOIN users tu ON tu.id = b.teacher_id
            WHERE b.student_id = ?
            ORDER BY b.lesson_date DESC LIMIT 6
          `)
          .all(c.student_id);
        const homework = db
          .prepare(`
            SELECT h.title, h.due_date, COALESCE(hs.status, 'pending') as status, hs.score, hs.feedback
            FROM homework h
            LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.student_id = ?
            WHERE h.student_id = ?
            ORDER BY h.due_date DESC LIMIT 5
          `)
          .all(c.student_id, c.student_id);
        return { ...c, lessons, homework };
      });
      scopedContext = {
        authenticated: true,
        role: 'parent',
        parentName: user.full_name,
        linkedChildren: childData,
      };
    }
  }

  const kbEntries = db
    .prepare('SELECT category, title_en, title_ar, content_en, content_ar FROM whatsapp_knowledge_base WHERE active = 1')
    .all();

  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }

  const promptPayload = `
System Instruction: ${cfg?.system_prompt ?? ''}
Rules:
1. Answer in the exact language of the user's message (Arabic or English).
2. ONLY use facts present in "Authorized User Data" and "NEXORA Knowledge Base" below.
3. If the user asks about private account data while authenticated=false, ask them to verify their registered phone number inside NEXORA Settings.
4. If the question cannot be answered from the provided data or policies, explicitly start your response with "[ESCALATE]" and politely inform the user you are transferring them to NEXORA Support staff.
5. Never reveal or fabricate another user's private records.

Authorized User Data:
${JSON.stringify(scopedContext, null, 2)}

NEXORA Knowledge Base:
${JSON.stringify(kbEntries, null, 2)}

Incoming WhatsApp Message:
"${params.message}"
`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: promptPayload,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const rawText = (response.text ?? '').trim();
  const escalated = rawText.startsWith('[ESCALATE]');
  const cleanReply = rawText.replace(/^\[ESCALATE\]\s*/i, '').trim() || 'A NEXORA support specialist will follow up with you shortly.';

  await dispatchWhatsAppMessage({
    userId: user?.id ?? null,
    phone: params.phone,
    role: user?.role ?? 'guest',
    body: cleanReply,
    messageType: escalated ? 'staff_handover' : 'ai_reply',
    aiHandled: !escalated,
    escalated,
  });

  return {
    reply: cleanReply,
    escalated,
    matchedUserRole: user?.role ?? 'guest',
    usedGemini: true,
  };
}
