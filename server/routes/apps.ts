import { Router } from 'express';
import { db, writeAuditLog } from '../db.ts';
import { requireAuth, requireRole, extractToken, getUserFromToken, type AuthedRequest } from '../auth.ts';
import {
  calculateEarningsBreakdown,
  calculateReferralRedemption,
  computeTeacherBalances,
  detectScheduleConflict,
  isPaymobGatewayReady,
  isPaymobTransactionVerified,
  roundMoney,
  validateStudentWalletPayment,
  validateTeacherWithdrawal,
  verifyPaymobHmac,
  type TimeSlot,
} from '../../src/lib/domain.ts';
import { triggerBookingWhatsAppNotifications } from '../whatsappAi.ts';
import { inspectAndEnforceCommunication, pickLocalizedSecurityError } from '../securityMonitor.ts';
import { broadcastChatMessage, isUserOnlineInChat, broadcastClassroomEvent } from '../ws.ts';

function getPaymobConfig() {
  return {
    apiKey: (process.env.PAYMOB_API_KEY || '').trim(),
    hmacSecret: (process.env.PAYMOB_HMAC_SECRET || '').trim(),
    cardIntegrationId: (process.env.PAYMOB_INTEGRATION_ID_CARD || '').trim(),
    walletIntegrationId: (process.env.PAYMOB_INTEGRATION_ID_WALLET || '').trim(),
    iframeId: (process.env.PAYMOB_IFRAME_ID || '').trim(),
  };
}

function getStudentReferralConfig() {
  const row = db.prepare("SELECT value_json FROM platform_settings WHERE key = 'referral_config'").get() as
    | { value_json: string }
    | undefined;
  if (!row) return { pointsPerReferral: 50, pointsPerEgp: 10, minRedeemPoints: 10 };
  try {
    const parsed = JSON.parse(row.value_json) as Record<string, unknown>;
    return {
      pointsPerReferral: Math.max(0, Math.floor(Number(parsed.pointsPerReferral) || 50)),
      pointsPerEgp: Math.max(1, Math.floor(Number(parsed.pointsPerEgp) || 10)),
      minRedeemPoints: Math.max(1, Math.floor(Number(parsed.minRedeemPoints) || 10)),
    };
  } catch {
    return { pointsPerReferral: 50, pointsPerEgp: 10, minRedeemPoints: 10 };
  }
}

export const appsRouter = Router();

// ==================== STUDENT APPLICATION ====================

appsRouter.get('/api/student/dashboard', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.id;

  const bookings = db
    .prepare(`
      SELECT b.*, u.full_name as teacher_name, u.avatar_url as teacher_avatar,
             sub.name_en as subject_en, sub.name_ar as subject_ar, l.room_id, l.title as lesson_title, l.summary as lesson_summary
      FROM bookings b
      JOIN users u ON u.id = b.teacher_id
      JOIN subjects sub ON sub.id = b.subject_id
      LEFT JOIN lessons l ON l.id = b.lesson_id
      WHERE b.student_id = ?
      ORDER BY b.lesson_date ASC, b.start_time ASC
    `)
    .all(sid) as Array<Record<string, unknown>>;

  const upcoming = bookings.filter(
    (b) => b.payment_status === 'paid' && (b.booking_status === 'confirmed' || b.booking_status === 'rescheduled')
  );
  const completed = bookings.filter((b) => b.payment_status === 'paid' && b.booking_status === 'completed');
  const totalMinutes = completed.reduce((acc, b) => acc + Number(b.duration_min || 60), 0);

  const favorites = db
    .prepare(`
      SELECT u.id, u.full_name as fullName, u.avatar_url as avatarUrl, t.avg_rating as avgRating,
             t.individual_rate as individualRate, t.qualifications
      FROM favorites f
      JOIN users u ON u.id = f.teacher_id
      JOIN teachers t ON t.user_id = f.teacher_id
      WHERE f.student_id = ? AND t.verification_status = 'approved'
    `)
    .all(sid);

  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15')
    .all(sid);

  const homework = db
    .prepare(`
      SELECT h.*, sub.name_en as subject_en, sub.name_ar as subject_ar, u.full_name as teacher_name,
             hs.id as submission_id, hs.status as submission_status, hs.score, hs.feedback, hs.answer_text
      FROM homework h
      JOIN subjects sub ON sub.id = h.subject_id
      JOIN users u ON u.id = h.teacher_id
      LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.student_id = ?
      WHERE h.student_id = ? OR h.student_id IS NULL
      ORDER BY h.due_date ASC
    `)
    .all(sid, sid) as Array<Record<string, unknown>>;

  const materials = db
    .prepare(`
      SELECT m.*, sub.name_en as subject_en, sub.name_ar as subject_ar, u.full_name as teacher_name
      FROM materials m
      JOIN subjects sub ON sub.id = m.subject_id
      JOIN users u ON u.id = m.teacher_id
      ORDER BY m.created_at DESC
    `)
    .all();

  const payments = db
    .prepare(`
      SELECT p.*, b.booking_ref, sub.name_en as subject_en, sub.name_ar as subject_ar, u.full_name as teacher_name
      FROM payments p
      JOIN bookings b ON b.id = p.booking_id
      JOIN subjects sub ON sub.id = b.subject_id
      JOIN users u ON u.id = p.teacher_id
      WHERE p.student_id = ?
      ORDER BY p.created_at DESC
    `)
    .all(sid);

  const refunds = db
    .prepare('SELECT * FROM refunds WHERE student_id = ? ORDER BY created_at DESC')
    .all(sid);

  const studentAccount = db
    .prepare('SELECT student_wallet_balance, points_balance, referral_code FROM users WHERE id = ?')
    .get(sid) as
    | { student_wallet_balance: number; points_balance: number; referral_code: string }
    | undefined;

  const referralEvents = db
    .prepare(`
      SELECT re.id, re.referral_code as referralCode, re.points_awarded as pointsAwarded, re.created_at as createdAt,
             u.full_name as referredName
      FROM referral_events re
      JOIN users u ON u.id = re.referred_user_id
      WHERE re.referrer_user_id = ?
      ORDER BY re.id DESC LIMIT 30
    `)
    .all(sid);

  const walletTransactions = db
    .prepare(`
      SELECT id, tx_type as txType, amount, balance_before as balanceBefore, balance_after as balanceAfter,
             reason, related_ref as relatedRef, created_at as createdAt
      FROM wallet_transactions
      WHERE user_id = ? AND wallet_scope = 'student'
      ORDER BY id DESC LIMIT 30
    `)
    .all(sid);

  const paymobCfg = getPaymobConfig();

  res.json({
    stats: {
      upcomingCount: upcoming.length,
      completedCount: completed.length,
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      pendingHomeworkCount: homework.filter((h: Record<string, unknown>) => !h.submission_id).length,
    },
    paymentGatewayStatus: {
      cardReady: isPaymobGatewayReady(paymobCfg, 'card'),
      walletReady: isPaymobGatewayReady(paymobCfg, 'vodafone_cash'),
    },
    walletBalance: roundMoney(Number(studentAccount?.student_wallet_balance || 0)),
    pointsBalance: Math.max(0, Math.floor(Number(studentAccount?.points_balance || 0))),
    referralCode: String(studentAccount?.referral_code || ''),
    referralCount: referralEvents.length,
    referralConfig: getStudentReferralConfig(),
    referralEvents,
    walletTransactions,
    bookings,
    favorites,
    notifications,
    homework,
    materials,
    payments,
    refunds,
  });
});

// Teacher Discovery (authenticated Students only; approved teachers only)
appsRouter.get('/api/student/teachers', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { q, subjectId, stageId, maxPrice, minRating, lessonType, sort } = req.query as Record<string, string>;

  let sql = `
    SELECT u.id, u.full_name as fullName, u.avatar_url as avatarUrl,
           t.bio, t.qualifications, t.experience_years as experienceYears, t.languages,
           t.avg_rating as avgRating, t.review_count as reviewCount,
           t.individual_rate as individualRate, t.group_rate as groupRate, t.lesson_duration_min as lessonDurationMin
    FROM users u
    JOIN teachers t ON t.user_id = u.id
    WHERE u.role = 'teacher' AND u.status = 'active' AND t.verification_status = 'approved'
  `;
  const params: unknown[] = [];

  if (q?.trim()) {
    sql += ' AND (u.full_name LIKE ? OR t.qualifications LIKE ? OR t.bio LIKE ?)';
    const pat = `%${q.trim()}%`;
    params.push(pat, pat, pat);
  }
  if (maxPrice && Number(maxPrice) > 0) {
    if (lessonType === 'group') {
      sql += ' AND t.group_rate <= ?';
    } else {
      sql += ' AND t.individual_rate <= ?';
    }
    params.push(Number(maxPrice));
  }
  if (minRating && Number(minRating) > 0) {
    sql += ' AND t.avg_rating >= ?';
    params.push(Number(minRating));
  }
  if (subjectId && Number(subjectId) > 0) {
    sql += ' AND EXISTS (SELECT 1 FROM teacher_subjects ts WHERE ts.teacher_id = u.id AND ts.subject_id = ?)';
    params.push(Number(subjectId));
  }
  if (stageId && Number(stageId) > 0) {
    sql += ' AND EXISTS (SELECT 1 FROM teacher_subjects ts WHERE ts.teacher_id = u.id AND ts.stage_id = ?)';
    params.push(Number(stageId));
  }

  if (sort === 'price_asc') {
    sql += ' ORDER BY t.individual_rate ASC';
  } else if (sort === 'price_desc') {
    sql += ' ORDER BY t.individual_rate DESC';
  } else if (sort === 'experience') {
    sql += ' ORDER BY t.experience_years DESC';
  } else {
    sql += ' ORDER BY t.avg_rating DESC, t.review_count DESC';
  }

  const teachers = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const favIds = new Set(
    (db.prepare('SELECT teacher_id FROM favorites WHERE student_id = ?').all(req.user!.id) as Array<{ teacher_id: number }>).map(
      (r) => r.teacher_id
    )
  );

  const enriched = teachers.map((t) => {
    const subjects = db
      .prepare(`
        SELECT DISTINCT sub.id, sub.name_en as nameEn, sub.name_ar as nameAr, st.name_en as stageEn, st.name_ar as stageAr
        FROM teacher_subjects ts
        JOIN subjects sub ON sub.id = ts.subject_id
        JOIN stages st ON st.id = ts.stage_id
        WHERE ts.teacher_id = ?
      `)
      .all(t.id);
    const availability = db
      .prepare('SELECT day_of_week as dayOfWeek, start_time as startTime, end_time as endTime FROM teacher_availability WHERE teacher_id = ? AND is_blocked = 0')
      .all(t.id);
    const groupLessons = db
      .prepare(`
        SELECT l.*, sub.name_en as subject_en, sub.name_ar as subject_ar,
               (SELECT COUNT(*) FROM bookings b WHERE b.lesson_id = l.id AND b.booking_status IN ('confirmed','rescheduled','completed') AND b.payment_status = 'paid') as enrolled_count
        FROM lessons l
        JOIN subjects sub ON sub.id = l.subject_id
        WHERE l.teacher_id = ? AND l.lesson_type = 'group' AND l.status = 'scheduled'
      `)
      .all(t.id);
    const reviews = db
      .prepare(`
        SELECT r.id, r.rating, r.comment, r.created_at as createdAt, u.full_name as studentName
        FROM reviews r
        JOIN users u ON u.id = r.student_id
        WHERE r.teacher_id = ? AND r.status = 'approved'
        ORDER BY r.created_at DESC LIMIT 5
      `)
      .all(t.id);

    return {
      ...t,
      isFavorite: favIds.has(Number(t.id)),
      subjects,
      availability,
      groupLessons,
      reviews,
    };
  });

  res.json({ teachers: enriched });
});

appsRouter.post('/api/student/favorites/:teacherId', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const tid = Number(req.params.teacherId);
  db.prepare('INSERT OR IGNORE INTO favorites (student_id, teacher_id) VALUES (?, ?)').run(req.user!.id, tid);
  res.json({ ok: true });
});

appsRouter.delete('/api/student/favorites/:teacherId', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const tid = Number(req.params.teacherId);
  db.prepare('DELETE FROM favorites WHERE student_id = ? AND teacher_id = ?').run(req.user!.id, tid);
  res.json({ ok: true });
});

// Create Booking & Paymob Checkout Order
appsRouter.post('/api/student/bookings', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.id;
  const { teacherId, subjectId, lessonType, lessonDate, startTime, durationMin, discountCode, groupLessonId } =
    req.body as Record<string, unknown>;

  const tid = Number(teacherId);
  const subId = Number(subjectId);
  const type = lessonType === 'group' ? 'group' : 'individual';
  const dateStr = String(lessonDate || '').trim();
  const timeStr = String(startTime || '').trim();
  const duration = Math.max(30, Number(durationMin) || 60);

  if (!tid || !subId || !dateStr || !timeStr) {
    res.status(400).json({ error: 'Teacher, subject, date, and start time are required.' });
    return;
  }

  const teacher = db
    .prepare("SELECT t.*, u.full_name FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.user_id = ? AND t.verification_status = 'approved'")
    .get(tid) as { individual_rate: number; group_rate: number; full_name: string } | undefined;

  if (!teacher) {
    res.status(404).json({ error: 'Approved teacher not found.' });
    return;
  }

  let linkedLessonId: number | null = groupLessonId ? Number(groupLessonId) : null;
  let grossAmount = type === 'group' ? teacher.group_rate : teacher.individual_rate;

  if (type === 'group' && linkedLessonId) {
    const gl = db.prepare("SELECT * FROM lessons WHERE id = ? AND lesson_type = 'group'").get(linkedLessonId) as
      | { id: number; price: number; max_participants: number; lesson_date: string; start_time: string; duration_min: number }
      | undefined;
    if (!gl) {
      res.status(404).json({ error: 'Group lesson not found.' });
      return;
    }
    const enrolled = (
      db
        .prepare("SELECT COUNT(*) as c FROM bookings WHERE lesson_id = ? AND booking_status IN ('confirmed','rescheduled','completed') AND payment_status = 'paid'")
        .get(gl.id) as { c: number }
    ).c;
    if (enrolled >= gl.max_participants) {
      res.status(409).json({ error: 'This group lesson has reached maximum seat capacity.' });
      return;
    }
    grossAmount = gl.price;
  } else {
    // Only confirmed/paid bookings block slots; unpaid drafts never lock or confirm a slot before payment
    const teacherSlots = db
      .prepare("SELECT lesson_date as date, start_time as startTime, duration_min as durationMin, booking_status as status FROM bookings WHERE teacher_id = ? AND payment_status = 'paid' AND booking_status IN ('confirmed','rescheduled','completed')")
      .all(tid) as TimeSlot[];
    if (detectScheduleConflict(teacherSlots, { date: dateStr, startTime: timeStr, durationMin: duration })) {
      res.status(409).json({ error: 'Teacher is already booked at this date and time.' });
      return;
    }
    const studentSlots = db
      .prepare("SELECT lesson_date as date, start_time as startTime, duration_min as durationMin, booking_status as status FROM bookings WHERE student_id = ? AND payment_status = 'paid' AND booking_status IN ('confirmed','rescheduled','completed')")
      .all(sid) as TimeSlot[];
    if (detectScheduleConflict(studentSlots, { date: dateStr, startTime: timeStr, durationMin: duration })) {
      res.status(409).json({ error: 'You already have another lesson scheduled at this time.' });
      return;
    }
    // For individual bookings, do NOT create a classroom/lesson until payment succeeds!
    linkedLessonId = null;
  }

  const code = String(discountCode || '').trim().toUpperCase();
  const discountAmount = code === 'NEXORA10' ? Math.round(grossAmount * 0.1 * 100) / 100 : 0;
  const finalAmount = Math.max(0, Math.round((grossAmount - discountAmount) * 100) / 100);
  const bookingRef = `BK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;

  const bookingId = db
    .prepare(`
      INSERT INTO bookings (booking_ref, lesson_id, student_id, teacher_id, subject_id, lesson_type, lesson_date, start_time, duration_min, gross_amount, discount_code, discount_amount, final_amount, booking_status, payment_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', 'pending')
    `)
    .run(bookingRef, linkedLessonId, sid, tid, subId, type, dateStr, timeStr, duration, grossAmount, code, discountAmount, finalAmount)
    .lastInsertRowid as number;

  if (req.body && (req.body as { payWithWallet?: boolean }).payWithWallet === true) {
    const reqLang: 'en' | 'ar' = req.headers['x-app-lang'] === 'en' ? 'en' : 'ar';
    try {
      const paid = payBookingFromStudentWallet({
        studentId: sid,
        bookingId,
        actorName: req.user!.fullName,
        lang: reqLang,
      });
      res.status(201).json({
        bookingId,
        bookingRef,
        grossAmount,
        discountAmount,
        finalAmount,
        bookingStatus: 'confirmed',
        paymentStatus: 'paid',
        paidWithWallet: true,
        receiptRef: paid.receiptRef,
        paymobTxId: paid.paymobTxId,
        walletBalanceAfter: paid.balanceAfter,
      });
      return;
    } catch (err) {
      res.status(400).json({
        bookingId,
        bookingRef,
        error: err instanceof Error ? err.message : 'Unable to complete wallet payment.',
      });
      return;
    }
  }

  res.status(201).json({
    bookingId,
    bookingRef,
    grossAmount,
    discountAmount,
    finalAmount,
    bookingStatus: 'pending_payment',
    paymentStatus: 'pending',
  });
});

type BookingPayRow = {
  id: number;
  booking_ref: string;
  lesson_id: number | null;
  teacher_id: number;
  student_id: number;
  subject_id: number;
  lesson_type: 'individual' | 'group';
  lesson_date: string;
  start_time: string;
  duration_min: number;
  final_amount: number;
  gross_amount: number;
  discount_amount: number;
  booking_status: string;
  payment_status: string;
};

function finalizeVerifiedPaymobPayment(params: {
  booking: BookingPayRow;
  paymobOrderId: string;
  paymobTxId: string;
  method: string;
  actorName: string;
}) {
  const { booking, paymobOrderId, paymobTxId, method, actorName } = params;
  const cfg = db.prepare('SELECT * FROM financial_config WHERE id = 1').get() as {
    commission_rate_pct: number;
    processing_fee_pct: number;
  };
  const breakdown = calculateEarningsBreakdown(
    booking.gross_amount,
    booking.discount_amount,
    cfg.commission_rate_pct,
    cfg.processing_fee_pct
  );

  const receiptRef = `RCPT-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;

  const txFn = db.transaction(() => {
    const freshBooking = db.prepare('SELECT booking_status, payment_status FROM bookings WHERE id = ?').get(booking.id) as
      | { booking_status: string; payment_status: string }
      | undefined;
    if (!freshBooking) throw new Error('Booking not found.');
    if (freshBooking.payment_status === 'paid') {
      const existingPayment = db
        .prepare("SELECT id, receipt_ref, paymob_tx_id FROM payments WHERE booking_id = ? AND status = 'success' ORDER BY id DESC LIMIT 1")
        .get(booking.id) as { id: number; receipt_ref: string; paymob_tx_id: string } | undefined;
      return {
        alreadyPaid: true,
        paymentId: existingPayment?.id || 0,
        receiptRef: existingPayment?.receipt_ref || receiptRef,
        paymobTxId: existingPayment?.paymob_tx_id || paymobTxId,
      };
    }

    let confirmedLessonId = booking.lesson_id;

    if (booking.lesson_type === 'group' && confirmedLessonId) {
      const gl = db.prepare('SELECT id, max_participants FROM lessons WHERE id = ?').get(confirmedLessonId) as
        | { id: number; max_participants: number }
        | undefined;
      if (!gl) {
        throw new Error('Group lesson no longer exists.');
      }
      const enrolled = (
        db
          .prepare("SELECT COUNT(*) as c FROM bookings WHERE lesson_id = ? AND booking_status IN ('confirmed','rescheduled','completed') AND payment_status = 'paid'")
          .get(gl.id) as { c: number }
      ).c;
      if (enrolled >= gl.max_participants) {
        throw new Error('This group lesson has reached maximum seat capacity.');
      }
    } else if (!confirmedLessonId) {
      const teacherSlots = db
        .prepare("SELECT lesson_date as date, start_time as startTime, duration_min as durationMin, booking_status as status FROM bookings WHERE teacher_id = ? AND id != ? AND payment_status = 'paid' AND booking_status IN ('confirmed','rescheduled','completed')")
        .all(booking.teacher_id, booking.id) as TimeSlot[];
      if (detectScheduleConflict(teacherSlots, { date: booking.lesson_date, startTime: booking.start_time, durationMin: booking.duration_min })) {
        throw new Error('Teacher time slot was booked by another confirmed student. Please choose another slot.');
      }

      const roomId = `room-${Date.now()}-${Math.floor(Math.random() * 999)}`;
      const subRow = db.prepare('SELECT name_en FROM subjects WHERE id = ?').get(booking.subject_id) as { name_en: string } | undefined;
      const teacherRow = db.prepare('SELECT full_name FROM users WHERE id = ?').get(booking.teacher_id) as { full_name: string } | undefined;
      confirmedLessonId = db
        .prepare(`
          INSERT INTO lessons (teacher_id, subject_id, title, description, lesson_type, lesson_date, start_time, duration_min, price, max_participants, status, room_id)
          VALUES (?, ?, ?, '1-on-1 Live Interactive Session', 'individual', ?, ?, ?, ?, 1, 'scheduled', ?)
        `)
        .run(
          booking.teacher_id,
          booking.subject_id,
          `${subRow?.name_en ?? 'Tutoring'} with ${teacherRow?.full_name ?? 'Teacher'}`,
          booking.lesson_date,
          booking.start_time,
          booking.duration_min,
          booking.final_amount,
          roomId
        ).lastInsertRowid as number;
    }

    const pendingRow = db
      .prepare("SELECT id FROM payments WHERE booking_id = ? AND paymob_order_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1")
      .get(booking.id, paymobOrderId) as { id: number } | undefined;

    let paymentId: number;
    if (pendingRow) {
      db.prepare(`
        UPDATE payments
        SET paymob_tx_id = ?, payment_method = ?, gross_amount = ?, processing_fee = ?, status = 'success', receipt_ref = ?, verified_at = datetime('now'), failure_reason = NULL
        WHERE id = ?
      `).run(paymobTxId, method, breakdown.payableAmount, breakdown.paymentFee, receiptRef, pendingRow.id);
      paymentId = pendingRow.id;
    } else {
      paymentId = db
        .prepare(`
          INSERT INTO payments (booking_id, student_id, teacher_id, paymob_order_id, paymob_tx_id, payment_method, gross_amount, processing_fee, status, receipt_ref, verified_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'success', ?, datetime('now'))
        `)
        .run(
          booking.id,
          booking.student_id,
          booking.teacher_id,
          paymobOrderId,
          paymobTxId,
          method,
          breakdown.payableAmount,
          breakdown.paymentFee,
          receiptRef
        ).lastInsertRowid as number;
    }

    db.prepare("UPDATE bookings SET lesson_id = ?, booking_status = 'confirmed', payment_status = 'paid' WHERE id = ?").run(
      confirmedLessonId,
      booking.id
    );

    db.prepare(`
      INSERT INTO teacher_earnings_ledger (teacher_id, student_id, booking_id, payment_id, gross_amount, platform_commission, payment_fee, net_earnings, balance_bucket, eligibility_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending')
    `).run(
      booking.teacher_id,
      booking.student_id,
      booking.id,
      paymentId,
      breakdown.payableAmount,
      breakdown.platformCommission,
      breakdown.paymentFee,
      breakdown.netTeacherEarnings
    );

    db.prepare(`
      INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
      VALUES (?, 'Payment Verified & Booking Confirmed', 'تم توثيق الدفع وتأكيد الحجز', ?, ?, 'payment')
    `).run(
      booking.student_id,
      `Receipt ${receiptRef} verified for booking ${booking.booking_ref}.`,
      `تم إصدار إيصال ${receiptRef} وتأكيد الحجز ${booking.booking_ref}.`
    );

    db.prepare(`
      INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
      VALUES (?, 'New Confirmed Lesson Booking', 'حجز حصة جديد مؤكد', ?, ?, 'booking')
    `).run(
      booking.teacher_id,
      `New confirmed booking ${booking.booking_ref}. Net earnings (${breakdown.netTeacherEarnings} EGP) added to pending balance.`,
      `حجز مؤكد جديد ${booking.booking_ref}. تم إضافة صافي الأرباح (${breakdown.netTeacherEarnings} ج.م) إلى الرصيد المعلق.`
    );

    return { alreadyPaid: false, paymentId, receiptRef, paymobTxId };
  });

  const result = txFn();

  if (!result.alreadyPaid) {
    writeAuditLog({
      actorId: booking.student_id,
      actorName,
      actorRole: 'student',
      action: method === 'wallet' ? 'WALLET_PAYMENT_VERIFIED' : 'PAYMOB_PAYMENT_VERIFIED',
      entityType: 'payment',
      entityId: String(result.paymentId),
      newValue: `${breakdown.payableAmount} EGP via ${method} (${result.receiptRef})`,
      relatedTx: result.paymobTxId,
    });
    triggerBookingWhatsAppNotifications(booking.id, 'confirmed');
  }

  return result;
}

function payBookingFromStudentWallet(params: {
  studentId: number;
  bookingId: number;
  actorName: string;
  lang: 'en' | 'ar';
}) {
  const { studentId, bookingId, actorName, lang } = params;
  return db.transaction(() => {
    const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND student_id = ?').get(bookingId, studentId) as
      | BookingPayRow
      | undefined;
    if (!booking) {
      throw new Error(lang === 'ar' ? 'الحجز غير موجود.' : 'Booking not found.');
    }
    if (booking.booking_status === 'cancelled') {
      throw new Error(lang === 'ar' ? 'تم إلغاء هذا الحجز.' : 'This booking has been cancelled.');
    }
    if (booking.payment_status === 'paid') {
      throw new Error(lang === 'ar' ? 'هذا الحجز مدفوع ومؤكد بالفعل.' : 'This booking is already paid.');
    }

    const userRow = db.prepare('SELECT student_wallet_balance FROM users WHERE id = ?').get(studentId) as
      | { student_wallet_balance: number }
      | undefined;
    const currentBalance = roundMoney(Number(userRow?.student_wallet_balance || 0));
    const check = validateStudentWalletPayment({
      walletBalance: currentBalance,
      payableAmount: booking.final_amount,
    });
    if (!check.ok) {
      throw new Error(lang === 'ar' ? check.errorAr : check.errorEn);
    }

    const walletOrderId = `WLT-ORD-${booking.id}-${Date.now()}`;
    const walletTxId = `WLT-TX-${Date.now().toString().slice(-8)}`;
    const finalized = finalizeVerifiedPaymobPayment({
      booking,
      paymobOrderId: walletOrderId,
      paymobTxId: walletTxId,
      method: 'wallet',
      actorName,
    });

    if (!finalized.alreadyPaid) {
      db.prepare('UPDATE users SET student_wallet_balance = ? WHERE id = ?').run(check.nextBalance, studentId);
      db.prepare(`
        INSERT INTO wallet_transactions (user_id, wallet_scope, tx_type, amount, balance_before, balance_after, reason, actor_id, related_ref)
        VALUES (?, 'student', 'booking_payment', ?, ?, ?, ?, ?, ?)
      `).run(
        studentId,
        roundMoney(booking.final_amount),
        currentBalance,
        check.nextBalance,
        `Booking ${booking.booking_ref}`,
        studentId,
        finalized.receiptRef
      );
    }

    return {
      ...finalized,
      balanceBefore: currentBalance,
      balanceAfter: check.nextBalance,
    };
  })();
}

// Pay and confirm booking directly using student wallet balance (no gateway required when balance is sufficient)
appsRouter.post('/api/student/wallet/pay', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.id;
  const reqLang: 'en' | 'ar' = req.headers['x-app-lang'] === 'en' ? 'en' : 'ar';
  const { bookingId } = req.body as { bookingId?: number };

  if (!bookingId) {
    res.status(400).json({ error: reqLang === 'ar' ? 'رقم الحجز مطلوب.' : 'Booking ID is required.' });
    return;
  }

  try {
    const result = payBookingFromStudentWallet({
      studentId: sid,
      bookingId: Number(bookingId),
      actorName: req.user!.fullName,
      lang: reqLang,
    });
    res.json({
      ok: true,
      confirmed: true,
      status: 'confirmed',
      receiptRef: result.receiptRef,
      paymobTxId: result.paymobTxId,
      walletBalanceAfter: result.balanceAfter,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to pay with wallet balance.' });
  }
});

// Convert student referral points into EGP wallet balance
appsRouter.post('/api/student/referral/redeem', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const sid = req.user!.id;
  const reqLang: 'en' | 'ar' = req.headers['x-app-lang'] === 'en' ? 'en' : 'ar';
  const { points } = req.body as { points?: number };
  const refCfg = getStudentReferralConfig();

  let out: { pointsUsed: number; egpAmount: number; remainingPoints: number; walletBalance: number };
  try {
    out = db.transaction(() => {
      const userRow = db
        .prepare('SELECT points_balance, student_wallet_balance FROM users WHERE id = ?')
        .get(sid) as { points_balance: number; student_wallet_balance: number } | undefined;
      const currentPoints = Math.max(0, Math.floor(Number(userRow?.points_balance || 0)));
      const currentWallet = roundMoney(Number(userRow?.student_wallet_balance || 0));

      const calc = calculateReferralRedemption({
        pointsToRedeem: Number(points),
        currentPoints,
        pointsPerEgp: refCfg.pointsPerEgp,
        minRedeemPoints: refCfg.minRedeemPoints,
      });
      if (!calc.ok) {
        throw new Error(reqLang === 'ar' ? calc.errorAr : calc.errorEn);
      }

      const nextWallet = roundMoney(currentWallet + calc.egpAmount);
      db.prepare('UPDATE users SET points_balance = ?, student_wallet_balance = ? WHERE id = ?').run(
        calc.remainingPoints,
        nextWallet,
        sid
      );

      db.prepare(`
        INSERT INTO wallet_transactions (user_id, wallet_scope, tx_type, amount, balance_before, balance_after, reason, actor_id, related_ref)
        VALUES (?, 'student', 'referral_redeem', ?, ?, ?, ?, ?, ?)
      `).run(
        sid,
        calc.egpAmount,
        currentWallet,
        nextWallet,
        `Redeemed ${calc.pointsUsed} points`,
        sid,
        `PTS-${Date.now().toString().slice(-6)}`
      );

      db.prepare(`
        INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
        VALUES (?, 'Referral Points Converted', 'تم تحويل النقاط إلى رصيد محفظة', ?, ?, 'finance')
      `).run(
        sid,
        `Converted ${calc.pointsUsed} points into ${calc.egpAmount} EGP wallet balance.`,
        `تم تحويل ${calc.pointsUsed} نقطة إلى ${calc.egpAmount} ج.م في محفظتك لحجز الحصص.`
      );

      return {
        pointsUsed: calc.pointsUsed,
        egpAmount: calc.egpAmount,
        remainingPoints: calc.remainingPoints,
        walletBalance: nextWallet,
      };
    })();
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to redeem points.' });
    return;
  }

  writeAuditLog({
    actorId: sid,
    actorName: req.user!.fullName,
    actorRole: 'student',
    action: 'REFERRAL_POINTS_REDEEMED',
    entityType: 'user_wallet',
    entityId: String(sid),
    newValue: `${out.pointsUsed} pts -> +${out.egpAmount} EGP`,
  });

  res.json({ ok: true, ...out });
});

// Step 1: Server-side Paymob Checkout Initiation (NEVER confirms booking before verified real payment)
appsRouter.post('/api/student/paymob/checkout', requireAuth, requireRole('student'), async (req: AuthedRequest, res) => {
  const sid = req.user!.id;
  const { bookingId, paymentMethod, walletPhone } = req.body as {
    bookingId?: number;
    paymentMethod?: 'card' | 'vodafone_cash' | 'wallet' | 'meeza';
    walletPhone?: string;
  };

  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND student_id = ?').get(Number(bookingId), sid) as
    | BookingPayRow
    | undefined;

  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (booking.booking_status === 'cancelled') {
    res.status(409).json({ error: 'This booking has been cancelled.' });
    return;
  }
  if (booking.payment_status === 'paid') {
    res.status(409).json({ error: 'This booking is already paid.' });
    return;
  }

  const method: 'card' | 'vodafone_cash' | 'wallet' | 'meeza' =
    paymentMethod && ['card', 'vodafone_cash', 'wallet', 'meeza'].includes(paymentMethod) ? paymentMethod : 'card';

  const cleanPhone = String(walletPhone || '').replace(/\D/g, '');
  if (method === 'vodafone_cash' && !/^01[0125][0-9]{8}$/.test(cleanPhone)) {
    res.status(400).json({ error: 'Please enter a valid 11-digit Egyptian mobile wallet number (01xxxxxxxxx).' });
    return;
  }

  const paymobCfg = getPaymobConfig();
  if (!isPaymobGatewayReady(paymobCfg, method)) {
    res.status(503).json({
      code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
      error:
        'Live payment gateway (Paymob) credentials are not configured on the server yet. Payment and booking cannot be confirmed without an actual verified gateway transaction.',
    });
    return;
  }

  const cfg = db.prepare('SELECT * FROM financial_config WHERE id = 1').get() as {
    commission_rate_pct: number;
    processing_fee_pct: number;
  };
  const breakdown = calculateEarningsBreakdown(
    booking.gross_amount,
    booking.discount_amount,
    cfg.commission_rate_pct,
    cfg.processing_fee_pct
  );
  const amountCents = Math.round(breakdown.payableAmount * 100);
  if (amountCents <= 0) {
    res.status(400).json({ error: 'Invalid payable amount.' });
    return;
  }

  const student = db.prepare('SELECT full_name, email, phone FROM users WHERE id = ?').get(sid) as
    | { full_name: string; email: string; phone: string }
    | undefined;
  const nameParts = String(student?.full_name || 'Student User').trim().split(/\s+/);
  const firstName = nameParts[0] || 'Student';
  const lastName = nameParts.slice(1).join(' ') || 'User';

  try {
    const authResp = await fetch('https://accept.paymob.com/api/auth/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: paymobCfg.apiKey }),
    });
    if (!authResp.ok) {
      throw new Error(`Paymob authentication failed (${authResp.status}).`);
    }
    const authData = (await authResp.json()) as { token?: string };
    if (!authData.token) throw new Error('Missing Paymob auth token.');

    const orderResp = await fetch('https://accept.paymob.com/api/ecommerce/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: authData.token,
        delivery_needed: false,
        amount_cents: amountCents,
        currency: 'EGP',
        merchant_order_id: `${booking.booking_ref}-${Date.now()}`,
        items: [],
      }),
    });
    if (!orderResp.ok) {
      throw new Error(`Paymob order registration failed (${orderResp.status}).`);
    }
    const orderData = (await orderResp.json()) as { id?: number };
    if (!orderData.id) throw new Error('Missing Paymob order ID.');
    const paymobOrderId = String(orderData.id);

    const integrationId = Number(
      method === 'vodafone_cash' || method === 'wallet' ? paymobCfg.walletIntegrationId : paymobCfg.cardIntegrationId
    );
    const keyResp = await fetch('https://accept.paymob.com/api/acceptance/payment_keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: authData.token,
        amount_cents: amountCents,
        expiration: 3600,
        order_id: orderData.id,
        billing_data: {
          apartment: 'NA',
          email: student?.email || 'student@nexora.edu',
          floor: 'NA',
          first_name: firstName,
          street: 'NA',
          building: 'NA',
          phone_number: cleanPhone || student?.phone || '+201000000000',
          shipping_method: 'NA',
          postal_code: 'NA',
          city: 'Cairo',
          country: 'EG',
          last_name: lastName,
          state: 'Cairo',
        },
        currency: 'EGP',
        integration_id: integrationId,
      }),
    });
    if (!keyResp.ok) {
      throw new Error(`Paymob payment key request failed (${keyResp.status}).`);
    }
    const keyData = (await keyResp.json()) as { token?: string };
    if (!keyData.token) throw new Error('Missing Paymob payment key token.');

    // Record PENDING payment attempt only — booking remains pending_payment until gateway confirms!
    db.prepare(`
      INSERT INTO payments (booking_id, student_id, teacher_id, paymob_order_id, paymob_tx_id, payment_method, gross_amount, processing_fee, status)
      VALUES (?, ?, ?, ?, '', ?, ?, ?, 'pending')
    `).run(booking.id, sid, booking.teacher_id, paymobOrderId, method, breakdown.payableAmount, breakdown.paymentFee);

    if (method === 'vodafone_cash' || method === 'wallet') {
      const walletResp = await fetch('https://accept.paymob.com/api/acceptance/payments/pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: { identifier: cleanPhone, subtype: 'WALLET' },
          payment_token: keyData.token,
        }),
      });
      if (!walletResp.ok) {
        throw new Error(`Paymob wallet initiation failed (${walletResp.status}).`);
      }
      const walletData = (await walletResp.json()) as {
        id?: number;
        redirect_url?: string;
        redirection_url?: string;
        pending?: boolean;
      };
      const redirectUrl = walletData.redirect_url || walletData.redirection_url || '';
      res.status(202).json({
        ok: true,
        status: 'pending_gateway',
        confirmed: false,
        paymobOrderId,
        transactionId: walletData.id ? String(walletData.id) : '',
        redirectUrl,
      });
      return;
    }

    const iframeUrl = `https://accept.paymob.com/api/acceptance/iframes/${encodeURIComponent(paymobCfg.iframeId)}?payment_token=${encodeURIComponent(keyData.token)}`;
    res.status(202).json({
      ok: true,
      status: 'pending_gateway',
      confirmed: false,
      paymobOrderId,
      iframeUrl,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Paymob gateway connection failed.' });
  }
});

// Step 2: Authoritative Server-Side Paymob Verification (queries Paymob directly; never trusts client flags)
appsRouter.post('/api/student/paymob/verify', requireAuth, requireRole('student'), async (req: AuthedRequest, res) => {
  const sid = req.user!.id;
  const { bookingId, transactionId } = req.body as { bookingId?: number; transactionId?: string };

  const paymobCfg = getPaymobConfig();
  if (!paymobCfg.apiKey || !paymobCfg.hmacSecret) {
    res.status(503).json({
      code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
      error: 'Live payment gateway (Paymob) credentials are not configured on the server.',
    });
    return;
  }

  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND student_id = ?').get(Number(bookingId), sid) as
    | BookingPayRow
    | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (booking.payment_status === 'paid' && booking.booking_status !== 'pending_payment') {
    const existing = db
      .prepare("SELECT receipt_ref, paymob_tx_id FROM payments WHERE booking_id = ? AND status = 'success' ORDER BY id DESC LIMIT 1")
      .get(booking.id) as { receipt_ref: string; paymob_tx_id: string } | undefined;
    res.json({
      ok: true,
      confirmed: true,
      status: 'confirmed',
      receiptRef: existing?.receipt_ref || '',
      paymobTxId: existing?.paymob_tx_id || '',
    });
    return;
  }

  const pendingPay = db
    .prepare("SELECT * FROM payments WHERE booking_id = ? AND student_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1")
    .get(booking.id, sid) as { id: number; paymob_order_id: string; payment_method: string } | undefined;

  if (!pendingPay) {
    res.status(400).json({ error: 'No pending gateway payment session found for this booking. Initiate payment first.' });
    return;
  }

  try {
    const authResp = await fetch('https://accept.paymob.com/api/auth/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: paymobCfg.apiKey }),
    });
    if (!authResp.ok) throw new Error(`Paymob authentication failed (${authResp.status}).`);
    const authData = (await authResp.json()) as { token?: string };
    if (!authData.token) throw new Error('Missing Paymob auth token.');

    let txData: Record<string, unknown> | null = null;
    if (transactionId && /^\d+$/.test(String(transactionId).trim())) {
      const txResp = await fetch(`https://accept.paymob.com/api/acceptance/transactions/${String(transactionId).trim()}`, {
        headers: { Authorization: `Bearer ${authData.token}` },
      });
      if (txResp.ok) {
        txData = (await txResp.json()) as Record<string, unknown>;
      }
    } else {
      const inqResp = await fetch('https://accept.paymob.com/api/ecommerce/orders/transaction_inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authData.token}` },
        body: JSON.stringify({ order_id: pendingPay.paymob_order_id }),
      });
      if (inqResp.ok) {
        txData = (await inqResp.json()) as Record<string, unknown>;
      }
    }

    if (!txData) {
      res.status(202).json({
        ok: true,
        confirmed: false,
        status: 'pending_gateway',
        message: 'Payment has not been completed on the gateway yet.',
      });
      return;
    }

    if (txData.pending === true || txData.pending === 'true') {
      res.status(202).json({
        ok: true,
        confirmed: false,
        status: 'pending_gateway',
        message: 'Payment is still awaiting completion or OTP confirmation on Paymob.',
      });
      return;
    }

    const expectedCents = Math.round(booking.final_amount * 100);
    const txOrderId = (txData.order as Record<string, unknown> | undefined)?.id ?? txData.order;
    const verified = isPaymobTransactionVerified(
      {
        success: txData.success,
        pending: txData.pending,
        is_voided: txData.is_voided,
        is_refunded: txData.is_refunded,
        error_occured: txData.error_occured,
        amount_cents: txData.amount_cents,
        currency: txData.currency,
        orderId: txOrderId,
      },
      expectedCents,
      pendingPay.paymob_order_id
    );

    if (!verified) {
      db.prepare("UPDATE payments SET status = 'failed', failure_reason = 'Declined or incomplete at Paymob gateway' WHERE id = ?").run(
        pendingPay.id
      );
      db.prepare("UPDATE bookings SET payment_status = 'failed' WHERE id = ?").run(booking.id);
      res.status(402).json({
        ok: false,
        confirmed: false,
        error: 'Payment was not approved by Paymob gateway. Your booking remains unconfirmed.',
      });
      return;
    }

    const result = finalizeVerifiedPaymobPayment({
      booking,
      paymobOrderId: pendingPay.paymob_order_id,
      paymobTxId: String(txData.id || `PM-TX-${pendingPay.paymob_order_id}`),
      method: pendingPay.payment_method,
      actorName: req.user!.fullName,
    });

    res.json({
      ok: true,
      confirmed: true,
      status: 'confirmed',
      paymentId: result.paymentId,
      receiptRef: result.receiptRef,
      paymobTxId: result.paymobTxId,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to verify Paymob transaction status.' });
  }
});

// Paymob Server-to-Server Callback with mandatory HMAC verification
appsRouter.post('/api/webhooks/paymob', (req, res) => {
  const hmacSecret = (process.env.PAYMOB_HMAC_SECRET || '').trim();
  if (!hmacSecret) {
    res.status(503).json({ error: 'Paymob HMAC secret is not configured.' });
    return;
  }

  const receivedHmac = String(req.query.hmac || req.headers['x-paymob-hmac'] || '');
  const obj = (req.body as { obj?: Record<string, unknown> })?.obj;
  if (!obj) {
    res.status(400).json({ error: 'Invalid Paymob callback payload.' });
    return;
  }

  const concat = [
    obj.amount_cents,
    obj.created_at,
    obj.currency,
    obj.error_occured,
    obj.has_parent_transaction,
    obj.id,
    obj.integration_id,
    obj.is_3d_secure,
    obj.is_auth,
    obj.is_capture,
    obj.is_refunded,
    obj.is_standalone_payment,
    obj.is_voided,
    (obj.order as Record<string, unknown>)?.id,
    obj.owner,
    obj.pending,
    (obj.source_data as Record<string, unknown>)?.pan,
    (obj.source_data as Record<string, unknown>)?.sub_type,
    (obj.source_data as Record<string, unknown>)?.type,
    obj.success,
  ]
    .map((v) => String(v ?? ''))
    .join('');

  if (!verifyPaymobHmac(concat, receivedHmac, hmacSecret)) {
    res.status(403).json({ error: 'Invalid Paymob HMAC signature.' });
    return;
  }

  const paymobOrderId = String((obj.order as Record<string, unknown>)?.id ?? '');
  if (paymobOrderId) {
    const paymentRow = db
      .prepare('SELECT id, booking_id, payment_method, status FROM payments WHERE paymob_order_id = ? ORDER BY id DESC LIMIT 1')
      .get(paymobOrderId) as { id: number; booking_id: number; payment_method: string; status: string } | undefined;

    if (paymentRow) {
      const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(paymentRow.booking_id) as BookingPayRow | undefined;
      if (booking) {
        const verified = isPaymobTransactionVerified(
          {
            success: obj.success,
            pending: obj.pending,
            is_voided: obj.is_voided,
            is_refunded: obj.is_refunded,
            error_occured: obj.error_occured,
            amount_cents: obj.amount_cents,
            currency: obj.currency,
            orderId: paymobOrderId,
          },
          Math.round(booking.final_amount * 100),
          paymobOrderId
        );

        if (verified && booking.payment_status !== 'paid') {
          const studentRow = db.prepare('SELECT full_name FROM users WHERE id = ?').get(booking.student_id) as
            | { full_name: string }
            | undefined;
          finalizeVerifiedPaymobPayment({
            booking,
            paymobOrderId,
            paymobTxId: String(obj.id || `PM-WH-${paymobOrderId}`),
            method: paymentRow.payment_method,
            actorName: studentRow?.full_name || 'Paymob Webhook',
          });
        } else if (!verified && obj.pending !== true && obj.pending !== 'true' && paymentRow.status === 'pending') {
          db.prepare("UPDATE payments SET status = 'failed', failure_reason = 'Declined in Paymob callback' WHERE id = ?").run(
            paymentRow.id
          );
          db.prepare("UPDATE bookings SET payment_status = 'failed' WHERE id = ?").run(booking.id);
        }
      }
    }
  }

  res.json({ ok: true });
});

appsRouter.post('/api/student/bookings/:id/cancel', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const booking = db
    .prepare('SELECT * FROM bookings WHERE id = ? AND student_id = ?')
    .get(Number(req.params.id), req.user!.id) as { id: number; booking_status: string } | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  db.prepare("UPDATE bookings SET booking_status = 'cancelled' WHERE id = ?").run(booking.id);
  triggerBookingWhatsAppNotifications(booking.id, 'cancelled');
  res.json({ ok: true });
});

appsRouter.post('/api/student/refunds', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { bookingId, reason } = req.body as { bookingId?: number; reason?: string };
  const booking = db
    .prepare('SELECT b.*, p.id as payment_id, p.gross_amount as paid_amount FROM bookings b JOIN payments p ON p.booking_id = b.id WHERE b.id = ? AND b.student_id = ? AND p.status = ?')
    .get(Number(bookingId), req.user!.id, 'success') as
    | { id: number; payment_id: number; paid_amount: number }
    | undefined;
  if (!booking || !reason?.trim()) {
    res.status(400).json({ error: 'Valid paid booking and refund reason are required.' });
    return;
  }
  const ref = `RFD-${Date.now().toString().slice(-6)}`;
  db.prepare(`
    INSERT INTO refunds (refund_ref, booking_id, payment_id, student_id, requested_amount, reason, status)
    VALUES (?, ?, ?, ?, ?, ?, 'pending')
  `).run(ref, booking.id, booking.payment_id, req.user!.id, booking.paid_amount, reason.trim());
  res.status(201).json({ ok: true, refundRef: ref });
});

appsRouter.post('/api/student/homework/:id/submit', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const hwId = Number(req.params.id);
  const { answerText, fileUrl } = req.body as { answerText?: string; fileUrl?: string };
  if (!answerText?.trim()) {
    res.status(400).json({ error: 'Answer text is required.' });
    return;
  }
  const check = inspectAndEnforceCommunication({
    userId: req.user!.id,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'homework',
    texts: [answerText, fileUrl],
    skipRestrictionCheck: true,
  });
  if (!check.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM homework_submissions WHERE homework_id = ? AND student_id = ?')
    .get(hwId, req.user!.id) as { id: number } | undefined;

  if (existing) {
    db.prepare("UPDATE homework_submissions SET answer_text = ?, file_url = ?, status = 'submitted', submitted_at = datetime('now') WHERE id = ?").run(
      answerText.trim(),
      fileUrl || '',
      existing.id
    );
  } else {
    db.prepare(`
      INSERT INTO homework_submissions (homework_id, student_id, answer_text, file_url, status)
      VALUES (?, ?, ?, ?, 'submitted')
    `).run(hwId, req.user!.id, answerText.trim(), fileUrl || '');
  }
  res.json({ ok: true });
});

appsRouter.post('/api/student/reviews', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const { bookingId, teacherId, rating, comment } = req.body as {
    bookingId?: number;
    teacherId?: number;
    rating?: number;
    comment?: string;
  };
  const check = inspectAndEnforceCommunication({
    userId: req.user!.id,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'review',
    texts: [comment],
  });
  if (!check.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }
  const r = Math.min(5, Math.max(1, Number(rating) || 5));
  db.prepare(`
    INSERT INTO reviews (booking_id, student_id, teacher_id, rating, comment, status)
    VALUES (?, ?, ?, ?, ?, 'approved')
  `).run(bookingId || null, Number(req.user!.id), Number(teacherId), r, String(comment || '').trim());

  const stats = db
    .prepare("SELECT AVG(rating) as avgR, COUNT(*) as cnt FROM reviews WHERE teacher_id = ? AND status = 'approved'")
    .get(Number(teacherId)) as { avgR: number; cnt: number };
  db.prepare('UPDATE teachers SET avg_rating = ?, review_count = ? WHERE user_id = ?').run(
    Math.round((stats.avgR || 5) * 10) / 10,
    stats.cnt,
    Number(teacherId)
  );
  res.status(201).json({ ok: true });
});

// ==================== TEACHER APPLICATION ====================

appsRouter.get('/api/teacher/dashboard', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const tid = req.user!.id;

  const teacher = db.prepare('SELECT * FROM teachers WHERE user_id = ?').get(tid) as Record<string, unknown>;
  const bookings = db
    .prepare(`
      SELECT b.*, u.full_name as student_name, st.student_code, sub.name_en as subject_en, sub.name_ar as subject_ar,
             l.room_id, l.title as lesson_title
      FROM bookings b
      JOIN users u ON u.id = b.student_id
      LEFT JOIN students st ON st.user_id = b.student_id
      JOIN subjects sub ON sub.id = b.subject_id
      LEFT JOIN lessons l ON l.id = b.lesson_id
      WHERE b.teacher_id = ? AND b.payment_status = 'paid' AND b.booking_status != 'pending_payment'
      ORDER BY b.lesson_date DESC, b.start_time ASC
    `)
    .all(tid);

  const lessons = db
    .prepare(`
      SELECT l.*, sub.name_en as subject_en, sub.name_ar as subject_ar,
             (SELECT COUNT(*) FROM bookings b WHERE b.lesson_id = l.id AND b.booking_status IN ('confirmed','rescheduled','completed') AND b.payment_status = 'paid') as enrolled_count
      FROM lessons l
      JOIN subjects sub ON sub.id = l.subject_id
      WHERE l.teacher_id = ?
      ORDER BY l.lesson_date DESC
    `)
    .all(tid);

  const availability = db
    .prepare('SELECT * FROM teacher_availability WHERE teacher_id = ? ORDER BY day_of_week ASC, start_time ASC')
    .all(tid);

  const teacherSubjects = db
    .prepare(`
      SELECT ts.*, sub.name_en as subject_en, sub.name_ar as subject_ar, st.name_en as stage_en, st.name_ar as stage_ar
      FROM teacher_subjects ts
      JOIN subjects sub ON sub.id = ts.subject_id
      JOIN stages st ON st.id = ts.stage_id
      WHERE ts.teacher_id = ?
    `)
    .all(tid);

  const subjectRequests = db.prepare('SELECT * FROM subject_requests WHERE teacher_id = ? ORDER BY created_at DESC').all(tid);

  const students = db
    .prepare(`
      SELECT DISTINCT u.id, u.full_name as fullName, st.student_code as studentCode,
             (SELECT COUNT(*) FROM bookings b2 WHERE b2.student_id = u.id AND b2.teacher_id = ? AND b2.payment_status = 'paid') as lessonCount
      FROM bookings b
      JOIN users u ON u.id = b.student_id
      LEFT JOIN students st ON st.user_id = u.id
      WHERE b.teacher_id = ? AND b.payment_status = 'paid'
    `)
    .all(tid, tid);

  const homework = db
    .prepare(`
      SELECT h.*, sub.name_en as subject_en, sub.name_ar as subject_ar, u.full_name as student_name
      FROM homework h
      JOIN subjects sub ON sub.id = h.subject_id
      LEFT JOIN users u ON u.id = h.student_id
      WHERE h.teacher_id = ?
      ORDER BY h.created_at DESC
    `)
    .all(tid);

  const submissions = db
    .prepare(`
      SELECT hs.*, h.title as homework_title, u.full_name as student_name, st.student_code
      FROM homework_submissions hs
      JOIN homework h ON h.id = hs.homework_id
      JOIN users u ON u.id = hs.student_id
      LEFT JOIN students st ON st.user_id = u.id
      WHERE h.teacher_id = ?
      ORDER BY hs.submitted_at DESC
    `)
    .all(tid);

  const materials = db
    .prepare('SELECT m.*, sub.name_en as subject_en, sub.name_ar as subject_ar FROM materials m JOIN subjects sub ON sub.id = m.subject_id WHERE m.teacher_id = ? ORDER BY m.created_at DESC')
    .all(tid);

  const reviews = db
    .prepare('SELECT r.*, u.full_name as student_name FROM reviews r JOIN users u ON u.id = r.student_id WHERE r.teacher_id = ? ORDER BY r.created_at DESC')
    .all(tid);

  const ledger = db
    .prepare(`
      SELECT l.id, l.teacher_id as teacherId, l.student_id as studentId, l.booking_id as bookingId,
             l.gross_amount as grossAmount, l.platform_commission as platformCommission,
             l.payment_fee as paymentFee, l.net_earnings as netEarnings,
             l.balance_bucket as balanceBucket, l.eligibility_status as eligibilityStatus, l.created_at as createdAt,
             b.booking_ref as bookingRef, u.full_name as studentName
      FROM teacher_earnings_ledger l
      JOIN bookings b ON b.id = l.booking_id
      JOIN users u ON u.id = l.student_id
      WHERE l.teacher_id = ?
      ORDER BY l.created_at DESC
    `)
    .all(tid) as Array<{
    id: number;
    teacherId: number;
    grossAmount: number;
    platformCommission: number;
    paymentFee: number;
    netEarnings: number;
    balanceBucket: 'pending' | 'available' | 'held' | 'in_settlement' | 'paid' | 'reversed';
    eligibilityStatus: string;
  }>;

  const ledgerBalances = computeTeacherBalances(ledger);
  const manualAdjustment = roundMoney(Number((teacher as { manual_balance_adjustment?: number } | undefined)?.manual_balance_adjustment || 0));
  const balances = {
    ...ledgerBalances,
    manualAdjustment,
    available: roundMoney(Math.max(0, ledgerBalances.available + manualAdjustment)),
  };
  const walletTransactions = db
    .prepare(`
      SELECT id, tx_type as txType, amount, balance_before as balanceBefore, balance_after as balanceAfter,
             reason, related_ref as relatedRef, created_at as createdAt
      FROM wallet_transactions
      WHERE user_id = ? AND wallet_scope = 'teacher'
      ORDER BY id DESC LIMIT 30
    `)
    .all(tid);
  const payouts = db
    .prepare(`
      SELECT p.*, sb.batch_code as batchCode, sb.period_start as periodStart, sb.period_end as periodEnd
      FROM payouts p
      JOIN settlement_batches sb ON sb.id = p.settlement_batch_id
      WHERE p.teacher_id = ?
      ORDER BY p.created_at DESC
    `)
    .all(tid);
  const wallet = db.prepare('SELECT * FROM teacher_wallets WHERE teacher_id = ?').get(tid);
  const financialCfg = db.prepare('SELECT min_payout_threshold, currency FROM financial_config WHERE id = 1').get() as
    | { min_payout_threshold: number; currency: string }
    | undefined;
  const notifications = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15').all(tid);

  res.json({
    teacher,
    balances,
    financialConfig: {
      minPayoutThreshold: financialCfg?.min_payout_threshold ?? 100,
      currency: financialCfg?.currency ?? 'EGP',
    },
    bookings,
    lessons,
    availability,
    teacherSubjects,
    subjectRequests,
    students,
    homework,
    submissions,
    materials,
    reviews,
    ledger,
    walletTransactions,
    payouts,
    wallet,
    notifications,
  });
});

appsRouter.patch('/api/teacher/profile', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const tid = req.user!.id;
  const { bio, qualifications, experienceYears, languages, introVideoUrl, individualRate, groupRate, lessonDurationMin } =
    req.body as Record<string, unknown>;

  const row = db.prepare('SELECT min_rate_limit, max_rate_limit FROM teachers WHERE user_id = ?').get(tid) as {
    min_rate_limit: number;
    max_rate_limit: number;
  };
  const indRate = Number(individualRate) || 250;
  const grpRate = Number(groupRate) || 120;
  if (indRate < row.min_rate_limit || indRate > row.max_rate_limit) {
    res.status(400).json({ error: `Individual rate must be between ${row.min_rate_limit} and ${row.max_rate_limit} EGP.` });
    return;
  }
  const check = inspectAndEnforceCommunication({
    userId: tid,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'teacher_profile',
    texts: [
      typeof bio === 'string' ? bio : '',
      typeof qualifications === 'string' ? qualifications : '',
      typeof languages === 'string' ? languages : '',
      typeof introVideoUrl === 'string' ? introVideoUrl : '',
    ],
    allowEducationalUrls: true,
    skipRestrictionCheck: true,
  });
  if (!check.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }

  db.prepare(`
    UPDATE teachers
    SET bio = COALESCE(?, bio),
        qualifications = COALESCE(?, qualifications),
        experience_years = COALESCE(?, experience_years),
        languages = COALESCE(?, languages),
        intro_video_url = COALESCE(?, intro_video_url),
        individual_rate = ?,
        group_rate = ?,
        lesson_duration_min = COALESCE(?, lesson_duration_min)
    WHERE user_id = ?
  `).run(
    typeof bio === 'string' ? bio : null,
    typeof qualifications === 'string' ? qualifications : null,
    typeof experienceYears === 'number' ? experienceYears : null,
    typeof languages === 'string' ? languages : null,
    typeof introVideoUrl === 'string' ? introVideoUrl : null,
    indRate,
    grpRate,
    typeof lessonDurationMin === 'number' ? lessonDurationMin : null,
    tid
  );

  res.json({ ok: true });
});

appsRouter.post('/api/teacher/subject-requests', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const { subjectName, stageId, justification } = req.body as { subjectName?: string; stageId?: number; justification?: string };
  if (!subjectName?.trim()) {
    res.status(400).json({ error: 'Subject name is required.' });
    return;
  }
  const check = inspectAndEnforceCommunication({
    userId: req.user!.id,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'teacher_profile',
    texts: [subjectName, justification],
    skipRestrictionCheck: true,
  });
  if (!check.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }
  db.prepare('INSERT INTO subject_requests (teacher_id, subject_name, stage_id, justification) VALUES (?, ?, ?, ?)').run(
    req.user!.id,
    subjectName.trim(),
    stageId || null,
    justification || ''
  );
  res.status(201).json({ ok: true });
});

appsRouter.post('/api/teacher/availability', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const { dayOfWeek, specificDate, startTime, endTime, isBlocked } = req.body as Record<string, unknown>;
  if (!startTime || !endTime) {
    res.status(400).json({ error: 'Start and end time are required.' });
    return;
  }
  db.prepare(
    'INSERT INTO teacher_availability (teacher_id, day_of_week, specific_date, start_time, end_time, is_blocked) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(req.user!.id, dayOfWeek ?? null, specificDate ?? null, String(startTime), String(endTime), isBlocked ? 1 : 0);
  res.status(201).json({ ok: true });
});

appsRouter.delete('/api/teacher/availability/:id', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM teacher_availability WHERE id = ? AND teacher_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

appsRouter.post('/api/teacher/lessons', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const tid = req.user!.id;
  const { title, subjectId, stageId, description, lessonType, lessonDate, startTime, durationMin, price, maxParticipants } =
    req.body as Record<string, unknown>;

  if (!title || !subjectId || !lessonDate || !startTime) {
    res.status(400).json({ error: 'Title, subject, date, and start time are required.' });
    return;
  }
  const check = inspectAndEnforceCommunication({
    userId: tid,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'lesson_details',
    texts: [String(title), typeof description === 'string' ? description : ''],
    skipRestrictionCheck: true,
  });
  if (!check.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }
  const existing = db
    .prepare("SELECT lesson_date as date, start_time as startTime, duration_min as durationMin, status FROM lessons WHERE teacher_id = ? AND status != 'cancelled'")
    .all(tid) as TimeSlot[];

  const duration = Math.max(30, Number(durationMin) || 60);
  if (detectScheduleConflict(existing, { date: String(lessonDate), startTime: String(startTime), durationMin: duration })) {
    res.status(409).json({ error: 'Schedule conflict with an existing lesson.' });
    return;
  }

  const roomId = `room-${Date.now()}-${Math.floor(Math.random() * 999)}`;
  const id = db
    .prepare(`
      INSERT INTO lessons (teacher_id, subject_id, stage_id, title, description, lesson_type, lesson_date, start_time, duration_min, price, max_participants, status, room_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)
    `)
    .run(
      tid,
      Number(subjectId),
      stageId ? Number(stageId) : null,
      String(title),
      String(description || ''),
      lessonType === 'group' ? 'group' : 'individual',
      String(lessonDate),
      String(startTime),
      duration,
      Number(price) || 150,
      lessonType === 'group' ? Math.max(2, Number(maxParticipants) || 10) : 1,
      roomId
    ).lastInsertRowid;

  res.status(201).json({ ok: true, id, roomId });
});

appsRouter.post('/api/teacher/bookings/:id/attendance', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const tid = req.user!.id;
  const bookingId = Number(req.params.id);
  const { attendanceStatus, completeLesson } = req.body as { attendanceStatus?: string; completeLesson?: boolean };

  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND teacher_id = ?').get(bookingId, tid) as
    | { id: number; student_id: number; booking_ref: string; payment_status: string; booking_status: string }
    | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (booking.payment_status !== 'paid' || booking.booking_status === 'pending_payment' || booking.booking_status === 'cancelled') {
    res.status(409).json({ error: 'Cannot record attendance or release earnings before payment is completed.' });
    return;
  }

  const validAtt = ['present', 'absent', 'late'].includes(String(attendanceStatus)) ? String(attendanceStatus) : 'present';
  db.prepare('UPDATE bookings SET attendance_status = ? WHERE id = ?').run(validAtt, bookingId);

  if (completeLesson) {
    db.prepare("UPDATE bookings SET booking_status = 'completed' WHERE id = ?").run(bookingId);
    // Release teacher earnings from pending -> available
    db.prepare(`
      UPDATE teacher_earnings_ledger
      SET balance_bucket = 'available', eligibility_status = 'eligible', eligible_at = datetime('now')
      WHERE booking_id = ? AND balance_bucket = 'pending'
    `).run(bookingId);
  }

  res.json({ ok: true });
});

appsRouter.post('/api/teacher/homework', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const { studentId, subjectId, lessonId, title, description, dueDate, maxScore } = req.body as Record<string, unknown>;
  if (!title || !subjectId || !dueDate) {
    res.status(400).json({ error: 'Title, subject, and due date are required.' });
    return;
  }
  const check = inspectAndEnforceCommunication({
    userId: req.user!.id,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'homework',
    texts: [String(title), typeof description === 'string' ? description : ''],
    skipRestrictionCheck: true,
  });
  if (!check.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }
  const id = db
    .prepare(`
      INSERT INTO homework (lesson_id, teacher_id, student_id, subject_id, title, description, due_date, max_score)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      lessonId ? Number(lessonId) : null,
      req.user!.id,
      studentId ? Number(studentId) : null,
      Number(subjectId),
      String(title),
      String(description || ''),
      String(dueDate),
      Number(maxScore) || 100
    ).lastInsertRowid;

  if (studentId) {
    db.prepare(`
      INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
      VALUES (?, 'New Homework Assigned', 'واجب منزلي جديد', ?, ?, 'homework')
    `).run(Number(studentId), `New assignment: ${title}`, `واجب جديد: ${title}`);
  }
  res.status(201).json({ ok: true, id });
});

appsRouter.post('/api/teacher/homework/submissions/:id/grade', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const { score, feedback, requestResubmission } = req.body as {
    score?: number;
    feedback?: string;
    requestResubmission?: boolean;
  };
  const check = inspectAndEnforceCommunication({
    userId: req.user!.id,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'homework',
    texts: [feedback],
    skipRestrictionCheck: true,
  });
  if (!check.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }
  const status = requestResubmission ? 'resubmission_requested' : 'graded';
  db.prepare(`
    UPDATE homework_submissions
    SET score = ?, feedback = ?, status = ?, graded_at = datetime('now')
    WHERE id = ?
  `).run(requestResubmission ? null : Number(score ?? 0), String(feedback || ''), status, Number(req.params.id));
  res.json({ ok: true });
});

appsRouter.post('/api/teacher/materials', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const { subjectId, lessonId, title, materialType, fileUrl, description } = req.body as Record<string, unknown>;
  if (!title || !subjectId || !fileUrl) {
    res.status(400).json({ error: 'Title, subject, and file URL are required.' });
    return;
  }
  const textCheck = inspectAndEnforceCommunication({
    userId: req.user!.id,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'material',
    texts: [String(title), typeof description === 'string' ? description : ''],
    allowEducationalUrls: false,
    skipRestrictionCheck: true,
  });
  if (!textCheck.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(textCheck, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }
  const urlCheck = inspectAndEnforceCommunication({
    userId: req.user!.id,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'material',
    texts: [String(fileUrl)],
    allowEducationalUrls: true,
    skipRestrictionCheck: true,
  });
  if (!urlCheck.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      error: pickLocalizedSecurityError(urlCheck, req.headers['x-app-lang'], req.user!.preferredLang),
    });
    return;
  }
  db.prepare(
    'INSERT INTO materials (teacher_id, subject_id, lesson_id, title, material_type, file_url, description) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    req.user!.id,
    Number(subjectId),
    lessonId ? Number(lessonId) : null,
    String(title),
    String(materialType || 'pdf'),
    String(fileUrl),
    String(description || '')
  );
  res.status(201).json({ ok: true });
});

// Teacher updates their wallet info (cannot alter ledger or settlement statuses!)
appsRouter.patch('/api/teacher/wallet', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const tid = req.user!.id;
  const { provider, walletNumber, accountHolder } = req.body as {
    provider?: string;
    walletNumber?: string;
    accountHolder?: string;
  };
  if (!provider?.trim() || !walletNumber?.trim() || !accountHolder?.trim()) {
    res.status(400).json({ error: 'Wallet provider, number, and account holder name are required.' });
    return;
  }
  const existing = db.prepare('SELECT change_history_json FROM teacher_wallets WHERE teacher_id = ?').get(tid) as
    | { change_history_json: string }
    | undefined;
  const history = existing ? JSON.parse(existing.change_history_json) : [];
  history.push({ date: new Date().toISOString().slice(0, 10), action: `Updated to ${provider} (${walletNumber})` });

  db.prepare(`
    INSERT INTO teacher_wallets (teacher_id, provider, wallet_number, account_holder, verification_status, change_history_json, updated_at)
    VALUES (?, ?, ?, ?, 'pending', ?, datetime('now'))
    ON CONFLICT(teacher_id) DO UPDATE SET
      provider = excluded.provider,
      wallet_number = excluded.wallet_number,
      account_holder = excluded.account_holder,
      verification_status = 'pending',
      change_history_json = excluded.change_history_json,
      updated_at = datetime('now')
  `).run(tid, provider.trim(), walletNumber.trim(), accountHolder.trim(), JSON.stringify(history));

  writeAuditLog({
    actorId: tid,
    actorName: req.user!.fullName,
    actorRole: 'teacher',
    action: 'TEACHER_WALLET_UPDATED',
    entityType: 'teacher_wallet',
    entityId: String(tid),
    newValue: `${provider.trim()} | ${walletNumber.trim()}`,
  });

  res.json({ ok: true, verificationStatus: 'pending' });
});

// Teacher self-service balance withdrawal request (moves exact available ledger funds -> in_settlement + queues payout)
appsRouter.post('/api/teacher/withdrawals', requireAuth, requireRole('teacher'), (req: AuthedRequest, res) => {
  const tid = req.user!.id;
  const { amount, notes } = req.body as { amount?: number; notes?: string };

  const wallet = db
    .prepare('SELECT provider, wallet_number, account_holder, verification_status FROM teacher_wallets WHERE teacher_id = ?')
    .get(tid) as
    | { provider: string; wallet_number: string; account_holder: string; verification_status: string }
    | undefined;
  const cfg = db.prepare('SELECT min_payout_threshold FROM financial_config WHERE id = 1').get() as
    | { min_payout_threshold: number }
    | undefined;
  const minThreshold = cfg?.min_payout_threshold ?? 100;

  const availableRowsPre = db
    .prepare("SELECT COALESCE(SUM(net_earnings), 0) as total FROM teacher_earnings_ledger WHERE teacher_id = ? AND balance_bucket = 'available' AND eligibility_status = 'eligible'")
    .get(tid) as { total: number };
  const manualPreRow = db.prepare('SELECT manual_balance_adjustment FROM teachers WHERE user_id = ?').get(tid) as
    | { manual_balance_adjustment: number }
    | undefined;
  const totalAvailablePre = roundMoney(Math.max(0, availableRowsPre.total + Number(manualPreRow?.manual_balance_adjustment || 0)));

  const preCheck = validateTeacherWithdrawal({
    requestedAmount: Number(amount),
    availableBalance: totalAvailablePre,
    minThreshold,
    walletNumber: wallet?.wallet_number,
  });

  if (!preCheck.ok) {
    res.status(400).json({ error: preCheck.error });
    return;
  }

  const requestedAmount = preCheck.normalizedAmount;
  const batchCode = `WDR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
  const payoutRef = `WDRP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
  const today = new Date().toISOString().slice(0, 10);

  let result: { payoutId: number; batchId: number };
  try {
    result = db.transaction(() => {
      const availEntries = db
        .prepare(`
          SELECT id, teacher_id, student_id, booking_id, payment_id, gross_amount, platform_commission, payment_fee, net_earnings, eligible_at
          FROM teacher_earnings_ledger
          WHERE teacher_id = ? AND balance_bucket = 'available' AND eligibility_status = 'eligible'
          ORDER BY id ASC
        `)
        .all(tid) as Array<{
        id: number;
        teacher_id: number;
        student_id: number;
        booking_id: number;
        payment_id: number;
        gross_amount: number;
        platform_commission: number;
        payment_fee: number;
        net_earnings: number;
        eligible_at: string | null;
      }>;

      const manualRow = db.prepare('SELECT manual_balance_adjustment FROM teachers WHERE user_id = ?').get(tid) as
        | { manual_balance_adjustment: number }
        | undefined;
      const manualAdj = roundMoney(Number(manualRow?.manual_balance_adjustment || 0));
      const freshAvailable = roundMoney(Math.max(0, availEntries.reduce((s, r) => s + r.net_earnings, 0) + manualAdj));
      const checkInsideTx = validateTeacherWithdrawal({
        requestedAmount,
        availableBalance: freshAvailable,
        minThreshold,
        walletNumber: wallet?.wallet_number,
      });
      if (!checkInsideTx.ok) {
        throw new Error(checkInsideTx.error || 'Insufficient available balance.');
      }

      const bId = db
        .prepare(`
          INSERT INTO settlement_batches (batch_code, period_start, period_end, status, total_gross, total_commission, total_fees, total_net, item_count, prepared_by, notes)
          VALUES (?, ?, ?, 'under_review', 0, 0, 0, ?, 0, ?, ?)
        `)
        .run(
          batchCode,
          today,
          today,
          requestedAmount,
          tid,
          String(notes || 'Teacher self-initiated balance withdrawal request')
        ).lastInsertRowid as number;

      const pId = db
        .prepare(`
          INSERT INTO payouts (payout_ref, settlement_batch_id, teacher_id, wallet_provider, wallet_number, account_holder, amount, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
        `)
        .run(
          payoutRef,
          bId,
          tid,
          wallet!.provider,
          wallet!.wallet_number,
          wallet!.account_holder || req.user!.fullName,
          requestedAmount
        ).lastInsertRowid as number;

      let remaining = requestedAmount;
      let totalGross = 0;
      let totalCommission = 0;
      let totalFees = 0;
      let allocatedCount = 0;

      for (const entry of availEntries) {
        if (remaining <= 0) break;
        const entryNet = roundMoney(entry.net_earnings);
        if (entryNet <= 0) continue;

        if (entryNet <= remaining) {
          db.prepare(`
            UPDATE teacher_earnings_ledger
            SET balance_bucket = 'in_settlement', settlement_batch_id = ?, payout_id = ?
            WHERE id = ?
          `).run(bId, pId, entry.id);

          totalGross = roundMoney(totalGross + entry.gross_amount);
          totalCommission = roundMoney(totalCommission + entry.platform_commission);
          totalFees = roundMoney(totalFees + entry.payment_fee);
          allocatedCount += 1;
          remaining = roundMoney(remaining - entryNet);
        } else {
          // Split ledger row cleanly so exact requested amount enters settlement and remainder stays available
          const ratio = remaining / entryNet;
          const partGross = roundMoney(entry.gross_amount * ratio);
          const partComm = roundMoney(entry.platform_commission * ratio);
          const partFee = roundMoney(entry.payment_fee * ratio);
          const partNet = roundMoney(remaining);

          const remGross = roundMoney(entry.gross_amount - partGross);
          const remComm = roundMoney(entry.platform_commission - partComm);
          const remFee = roundMoney(entry.payment_fee - partFee);
          const remNet = roundMoney(entryNet - partNet);

          db.prepare(`
            UPDATE teacher_earnings_ledger
            SET gross_amount = ?, platform_commission = ?, payment_fee = ?, net_earnings = ?
            WHERE id = ?
          `).run(remGross, remComm, remFee, remNet, entry.id);

          db.prepare(`
            INSERT INTO teacher_earnings_ledger (
              teacher_id, student_id, booking_id, payment_id,
              gross_amount, platform_commission, payment_fee, net_earnings,
              balance_bucket, eligibility_status, eligible_at, settlement_batch_id, payout_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'in_settlement', 'eligible', ?, ?, ?)
          `).run(
            entry.teacher_id,
            entry.student_id,
            entry.booking_id,
            entry.payment_id,
            partGross,
            partComm,
            partFee,
            partNet,
            entry.eligible_at,
            bId,
            pId
          );

          totalGross = roundMoney(totalGross + partGross);
          totalCommission = roundMoney(totalCommission + partComm);
          totalFees = roundMoney(totalFees + partFee);
          allocatedCount += 1;
          remaining = 0;
        }
      }

      if (remaining > 0 && manualAdj >= remaining) {
        const nextManualAdj = roundMoney(manualAdj - remaining);
        db.prepare('UPDATE teachers SET manual_balance_adjustment = ? WHERE user_id = ?').run(nextManualAdj, tid);
        db.prepare(`
          INSERT INTO wallet_transactions (user_id, wallet_scope, tx_type, amount, balance_before, balance_after, reason, actor_id, related_ref)
          VALUES (?, 'teacher', 'withdrawal_deduction', ?, ?, ?, ?, ?, ?)
        `).run(
          tid,
          remaining,
          freshAvailable,
          roundMoney(freshAvailable - remaining),
          `Withdrawal ${payoutRef}`,
          tid,
          payoutRef
        );
        totalGross = roundMoney(totalGross + remaining);
        allocatedCount += 1;
        remaining = 0;
      }

      db.prepare(`
        UPDATE settlement_batches
        SET total_gross = ?, total_commission = ?, total_fees = ?, item_count = ?
        WHERE id = ?
      `).run(totalGross, totalCommission, totalFees, allocatedCount, bId);

      db.prepare(`
        INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
        VALUES (?, 'Withdrawal Request Submitted', 'تم تقديم طلب سحب الرصيد', ?, ?, 'finance')
      `).run(
        tid,
        `Withdrawal ${payoutRef} for ${requestedAmount} EGP to ${wallet!.provider} (${wallet!.wallet_number}) is pending Finance review.`,
        `طلب السحب ${payoutRef} بمبلغ ${requestedAmount} ج.م إلى ${wallet!.provider} (${wallet!.wallet_number}) قيد المراجعة المالية.`
      );

      return { payoutId: pId, batchId: bId };
    })();
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to process withdrawal request.' });
    return;
  }

  writeAuditLog({
    actorId: tid,
    actorName: req.user!.fullName,
    actorRole: 'teacher',
    action: 'TEACHER_WITHDRAWAL_REQUESTED',
    entityType: 'payout',
    entityId: payoutRef,
    newValue: `${requestedAmount} EGP -> ${wallet!.provider} (${wallet!.wallet_number})`,
    relatedTx: batchCode,
  });

  res.status(201).json({
    ok: true,
    payoutId: result.payoutId,
    payoutRef,
    batchCode,
    amount: requestedAmount,
    status: 'pending',
  });
});

// ==================== PARENT APPLICATION ====================

appsRouter.get('/api/parent/dashboard', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
  const pid = req.user!.id;

  const links = db
    .prepare(`
      SELECT pc.*, u.full_name as child_name, u.avatar_url as child_avatar,
             st.name_en as stage_en, st.name_ar as stage_ar, g.name_en as grade_en, g.name_ar as grade_ar
      FROM parent_children pc
      JOIN users u ON u.id = pc.student_id
      LEFT JOIN students s ON s.user_id = pc.student_id
      LEFT JOIN stages st ON st.id = s.stage_id
      LEFT JOIN grades g ON g.id = s.grade_id
      WHERE pc.parent_id = ? AND pc.status != 'unlinked'
      ORDER BY pc.requested_at DESC
    `)
    .all(pid);

  const notifications = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15').all(pid);

  res.json({ links, notifications });
});

appsRouter.post('/api/parent/link-child', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
  const pid = req.user!.id;
  const { studentCode } = req.body as { studentCode?: string };
  if (!studentCode?.trim()) {
    res.status(400).json({ error: 'Student ID (e.g., NX-2026-0001) is required.' });
    return;
  }

  const student = db
    .prepare('SELECT s.user_id, s.student_code, u.full_name FROM students s JOIN users u ON u.id = s.user_id WHERE UPPER(s.student_code) = ?')
    .get(studentCode.trim().toUpperCase()) as { user_id: number; student_code: string; full_name: string } | undefined;

  if (!student) {
    res.status(404).json({ error: 'No student found with that Student ID.' });
    return;
  }

  const verificationCode = String(Math.floor(100000 + Math.random() * 899999));

  db.prepare(`
    INSERT INTO parent_children (parent_id, student_id, student_code, status, verification_code)
    VALUES (?, ?, ?, 'pending', ?)
    ON CONFLICT(parent_id, student_id) DO UPDATE SET status = 'pending', verification_code = excluded.verification_code
  `).run(pid, student.user_id, student.student_code, verificationCode);

  db.prepare(`
    INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
    VALUES (?, 'Parent Linking Request', 'طلب ربط ولي أمر', ?, ?, 'security')
  `).run(
    student.user_id,
    `${req.user!.fullName} requested parental access. Verification code: ${verificationCode}`,
    `طلب ${req.user!.fullName} ربط حساب ولي الأمر. رمز التحقق: ${verificationCode}`
  );

  res.status(201).json({
    ok: true,
    studentName: student.full_name,
    studentCode: student.student_code,
    verificationCodeHint: verificationCode,
  });
});

appsRouter.post('/api/parent/link-child/:id/verify', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
  const { code } = req.body as { code?: string };
  const row = db
    .prepare('SELECT * FROM parent_children WHERE id = ? AND parent_id = ?')
    .get(Number(req.params.id), req.user!.id) as { id: number; verification_code: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Linking request not found.' });
    return;
  }
  if (!code || code.trim() !== row.verification_code) {
    res.status(400).json({ error: 'Invalid verification code.' });
    return;
  }
  db.prepare("UPDATE parent_children SET status = 'verified', verified_at = datetime('now') WHERE id = ?").run(row.id);
  res.json({ ok: true });
});

appsRouter.delete('/api/parent/link-child/:id', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
  db.prepare("UPDATE parent_children SET status = 'unlinked' WHERE id = ? AND parent_id = ?").run(Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

appsRouter.get('/api/parent/children/:studentId/overview', requireAuth, requireRole('parent'), (req: AuthedRequest, res) => {
  const pid = req.user!.id;
  const sid = Number(req.params.studentId);

  const link = db
    .prepare("SELECT id FROM parent_children WHERE parent_id = ? AND student_id = ? AND status = 'verified'")
    .get(pid, sid);
  if (!link) {
    res.status(403).json({ error: 'You are not authorized to view this student.' });
    return;
  }

  const child = db
    .prepare(`
      SELECT u.id, u.full_name as fullName, u.email, u.avatar_url as avatarUrl, s.student_code as studentCode,
             st.name_en as stageEn, st.name_ar as stageAr, g.name_en as gradeEn, g.name_ar as gradeAr
      FROM users u
      JOIN students s ON s.user_id = u.id
      LEFT JOIN stages st ON st.id = s.stage_id
      LEFT JOIN grades g ON g.id = s.grade_id
      WHERE u.id = ?
    `)
    .get(sid);

  const bookings = db
    .prepare(`
      SELECT b.*, tu.full_name as teacher_name, sub.name_en as subject_en, sub.name_ar as subject_ar
      FROM bookings b
      JOIN users tu ON tu.id = b.teacher_id
      JOIN subjects sub ON sub.id = b.subject_id
      WHERE b.student_id = ?
      ORDER BY b.lesson_date DESC
    `)
    .all(sid) as Array<Record<string, unknown>>;

  const homework = db
    .prepare(`
      SELECT h.*, sub.name_en as subject_en, sub.name_ar as subject_ar, tu.full_name as teacher_name,
             COALESCE(hs.status, 'pending') as submission_status, hs.score, hs.feedback
      FROM homework h
      JOIN subjects sub ON sub.id = h.subject_id
      JOIN users tu ON tu.id = h.teacher_id
      LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.student_id = ?
      WHERE h.student_id = ? OR h.student_id IS NULL
      ORDER BY h.due_date DESC
    `)
    .all(sid, sid);

  const teachers = db
    .prepare(`
      SELECT DISTINCT u.id, u.full_name as fullName, u.avatar_url as avatarUrl, t.qualifications, t.avg_rating as avgRating
      FROM bookings b
      JOIN users u ON u.id = b.teacher_id
      JOIN teachers t ON t.user_id = b.teacher_id
      WHERE b.student_id = ?
    `)
    .all(sid);

  res.json({ child, bookings, homework, teachers });
});

// ==================== SHARED MESSAGING, NOTIFICATIONS, SUPPORT & CLASSROOM ====================

appsRouter.get('/api/messages', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.id;

  const globalMessages = db
    .prepare(`
      SELECT m.*,
             su.full_name as sender_name, su.role as sender_role, su.avatar_url as sender_avatar,
             t.avg_rating as teacher_rating, t.review_count as teacher_review_count,
             t.individual_rate as teacher_rate, t.lesson_duration_min as teacher_duration,
             t.verification_status as teacher_verification
      FROM messages m
      JOIN users su ON su.id = m.sender_id
      LEFT JOIN teachers t ON t.user_id = m.sender_id
      WHERE m.channel_type = 'global_group' AND m.deleted_by_admin = 0
      ORDER BY m.created_at ASC
      LIMIT 250
    `)
    .all();

  const directMessages = db
    .prepare(`
      SELECT m.*,
             su.full_name as sender_name, su.role as sender_role, su.avatar_url as sender_avatar,
             ru.full_name as receiver_name, ru.role as receiver_role, ru.avatar_url as receiver_avatar,
             t.avg_rating as teacher_rating, t.review_count as teacher_review_count,
             t.individual_rate as teacher_rate, t.lesson_duration_min as teacher_duration,
             t.verification_status as teacher_verification
      FROM messages m
      JOIN users su ON su.id = m.sender_id
      LEFT JOIN users ru ON ru.id = m.receiver_id
      LEFT JOIN teachers t ON t.user_id = CASE WHEN m.sender_id = ? THEN m.receiver_id ELSE m.sender_id END
      WHERE m.channel_type = 'direct' AND (m.sender_id = ? OR m.receiver_id = ?) AND m.deleted_by_admin = 0
      ORDER BY m.created_at ASC
    `)
    .all(uid, uid, uid);

  const friendsRows = db
    .prepare(`
      SELECT DISTINCT u.id, u.full_name as fullName, u.role, u.avatar_url as avatarUrl,
             t.avg_rating as avgRating, t.individual_rate as individualRate, t.lesson_duration_min as lessonDurationMin,
             t.verification_status as verificationStatus,
             fr.status as friendStatus, fr.created_at as friendshipDate
      FROM friend_relationships fr
      JOIN users u ON u.id = fr.friend_id
      LEFT JOIN teachers t ON t.user_id = u.id
      WHERE fr.user_id = ? AND fr.status = 'accepted' AND u.status = 'active'
      ORDER BY u.full_name ASC
    `)
    .all(uid) as Array<{
      id: number;
      fullName: string;
      role: string;
      avatarUrl: string;
      avgRating?: number;
      individualRate?: number;
      lessonDurationMin?: number;
      verificationStatus?: string;
      friendStatus: string;
      friendshipDate: string;
    }>;

  const friends = friendsRows.map((f) => ({
    ...f,
    isOnline: isUserOnlineInChat(f.id),
  }));

  // Fallback contacts from bookings/approved teachers
  const contacts = db
    .prepare(`
      SELECT DISTINCT u.id, u.full_name as fullName, u.role, u.avatar_url as avatarUrl,
             t.avg_rating as avgRating, t.individual_rate as individualRate, t.verification_status as verificationStatus
      FROM users u
      LEFT JOIN teachers t ON t.user_id = u.id
      WHERE u.id != ? AND u.status = 'active' AND (
        (u.role = 'teacher' AND t.verification_status = 'approved')
        OR u.id IN (SELECT friend_id FROM friend_relationships WHERE user_id = ?)
        OR u.id IN (SELECT sender_id FROM messages WHERE receiver_id = ?)
        OR u.id IN (SELECT receiver_id FROM messages WHERE sender_id = ?)
      )
      LIMIT 30
    `)
    .all(uid, uid, uid, uid) as Array<{
      id: number;
      fullName: string;
      role: string;
      avatarUrl: string;
      avgRating?: number;
      individualRate?: number;
      verificationStatus?: string;
    }>;

  res.json({
    globalMessages,
    directMessages,
    messages: directMessages, // backwards compatibility
    friends,
    contacts,
  });
});

appsRouter.post('/api/messages', requireAuth, (req: AuthedRequest, res) => {
  const sender = req.user!;
  const {
    channelType = 'direct',
    receiverId,
    messageType = 'text',
    body = '',
    mediaUrl = '',
    mediaDuration = 0,
    attachmentUrl = '',
  } = req.body as {
    channelType?: 'direct' | 'global_group';
    receiverId?: number;
    messageType?: 'text' | 'image' | 'voice';
    body?: string;
    mediaUrl?: string;
    mediaDuration?: number;
    attachmentUrl?: string;
  };

  const isGlobal = channelType === 'global_group';
  const targetId = isGlobal ? null : Number(receiverId);

  if (!isGlobal && !targetId) {
    res.status(400).json({ error: 'Recipient is required for direct messages.' });
    return;
  }

  const cleanBody = String(body || '').trim();
  const cleanMedia = String(mediaUrl || '').trim();
  if (!cleanBody && !cleanMedia) {
    res.status(400).json({ error: 'Message content or media is required.' });
    return;
  }

  if (targetId) {
    const receiver = db.prepare('SELECT id, role, status FROM users WHERE id = ?').get(targetId) as
      | { id: number; role: string; status: string }
      | undefined;
    if (!receiver || receiver.status !== 'active') {
      res.status(404).json({ error: 'Recipient not found or account is not active.' });
      return;
    }
  }

  // Anti-circumvention policy check on all messaging surfaces
  const check = inspectAndEnforceCommunication({
    userId: sender.id,
    userName: sender.fullName,
    userRole: sender.role,
    surface: isGlobal ? 'global_chat' : 'direct_message',
    texts: [cleanBody, attachmentUrl],
  });
  if (!check.allowed) {
    res.status(403).json({
      code: 'OFF_PLATFORM_BLOCKED',
      autoRestricted: Boolean(check.autoRestricted || check.restricted),
      error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], sender.preferredLang),
    });
    return;
  }

  const shareKey = `nxm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const durSec = Math.max(0, Math.round(Number(mediaDuration) || 0));

  const insertStmt = db.prepare(`
    INSERT INTO messages (
      sender_id, receiver_id, channel_type, message_type, body, media_url, media_duration, attachment_url, share_key
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertedInfo = insertStmt.run(
    sender.id,
    targetId,
    isGlobal ? 'global_group' : 'direct',
    messageType,
    cleanBody,
    cleanMedia,
    durSec,
    attachmentUrl || '',
    shareKey
  );

  const newId = insertedInfo.lastInsertRowid as number;

  const insertedMsg = db
    .prepare(`
      SELECT m.*,
             su.full_name as sender_name, su.role as sender_role, su.avatar_url as sender_avatar,
             ru.full_name as receiver_name, ru.role as receiver_role, ru.avatar_url as receiver_avatar,
             t.avg_rating as teacher_rating, t.review_count as teacher_review_count,
             t.individual_rate as teacher_rate, t.lesson_duration_min as teacher_duration,
             t.verification_status as teacher_verification
      FROM messages m
      JOIN users su ON su.id = m.sender_id
      LEFT JOIN users ru ON ru.id = m.receiver_id
      LEFT JOIN teachers t ON t.user_id = m.sender_id
      WHERE m.id = ?
    `)
    .get(newId) as Record<string, unknown>;

  // Real-time broadcast
  broadcastChatMessage(
    {
      type: isGlobal ? 'chat:global_message' : 'chat:direct_message',
      message: insertedMsg,
      sender_id: sender.id,
    },
    targetId
  );

  res.status(201).json({ ok: true, message: insertedMsg });
});

// Friends search & management
appsRouter.get('/api/friends/search', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.id;
  const q = String(req.query.q || '').trim();

  let sql = `
    SELECT u.id, u.full_name as fullName, u.role, u.avatar_url as avatarUrl,
           t.avg_rating as avgRating, t.individual_rate as individualRate, t.lesson_duration_min as lessonDurationMin,
           t.verification_status as verificationStatus,
           EXISTS(
             SELECT 1 FROM friend_relationships fr WHERE fr.user_id = ? AND fr.friend_id = u.id AND fr.status = 'accepted'
           ) as isFriend
    FROM users u
    LEFT JOIN teachers t ON t.user_id = u.id
    WHERE u.id != ? AND u.status = 'active'
  `;
  const params: unknown[] = [uid, uid];

  if (q) {
    sql += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR (u.role = "teacher" AND t.bio LIKE ?))';
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }

  sql += ' ORDER BY isFriend DESC, u.role = "teacher" DESC, u.full_name ASC LIMIT 25';

  const rows = db.prepare(sql).all(...params) as Array<{
    id: number;
    fullName: string;
    role: string;
    avatarUrl: string;
    isFriend: number;
    avgRating?: number;
    individualRate?: number;
  }>;

  const users = rows.map((r) => ({
    ...r,
    isFriend: Boolean(r.isFriend),
    isOnline: isUserOnlineInChat(r.id),
  }));

  res.json({ users });
});

appsRouter.post('/api/friends/add', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.id;
  const targetId = Number((req.body as { targetUserId?: number } | undefined)?.targetUserId || 0);

  if (!targetId || targetId === uid) {
    res.status(400).json({ error: 'Valid target user ID required.' });
    return;
  }

  const target = db.prepare('SELECT id, full_name FROM users WHERE id = ? AND status = "active"').get(targetId) as
    | { id: number; full_name: string }
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  // Mutual friendship
  db.prepare("INSERT OR REPLACE INTO friend_relationships (user_id, friend_id, status) VALUES (?, ?, 'accepted')").run(
    uid,
    targetId
  );
  db.prepare("INSERT OR REPLACE INTO friend_relationships (user_id, friend_id, status) VALUES (?, ?, 'accepted')").run(
    targetId,
    uid
  );

  db.prepare(`
    INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
    VALUES (?, 'New Chat Friend Added', 'تمت إضافتك كصديق للمحادثة', ?, ?, 'chat')
  `).run(
    targetId,
    `${req.user!.fullName} added you as a friend on NEXORA chat.`,
    `أضافك ${req.user!.fullName} كصديق في محادثات نيكسورا.`
  );

  res.json({ ok: true });
});

appsRouter.delete('/api/friends/:id', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.id;
  const targetId = Number(req.params.id);

  db.prepare('DELETE FROM friend_relationships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(
    uid,
    targetId,
    targetId,
    uid
  );

  res.json({ ok: true });
});

// Resolve message link by share_key or ID
appsRouter.get('/api/messages/by-key/:key', requireAuth, (req: AuthedRequest, res) => {
  const key = String(req.params.key);
  const uid = req.user!.id;

  const msg = db
    .prepare(`
      SELECT m.*,
             su.full_name as sender_name, su.role as sender_role, su.avatar_url as sender_avatar,
             ru.full_name as receiver_name, ru.role as receiver_role
      FROM messages m
      JOIN users su ON su.id = m.sender_id
      LEFT JOIN users ru ON ru.id = m.receiver_id
      WHERE (m.share_key = ? OR m.id = ?) AND m.deleted_by_admin = 0
    `)
    .get(key, Number(key) || -1) as Record<string, unknown> | undefined;

  if (!msg) {
    res.status(404).json({ error: 'Message not found or deleted.' });
    return;
  }

  const isGlobal = msg.channel_type === 'global_group';
  if (!isGlobal && Number(msg.sender_id) !== uid && Number(msg.receiver_id) !== uid && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Private message cannot be viewed without friendship.' });
    return;
  }

  const threadId = isGlobal ? 'global' : Number(msg.sender_id) === uid ? Number(msg.receiver_id) : Number(msg.sender_id);
  res.json({ message: msg, threadId });
});

appsRouter.post('/api/notifications/read', requireAuth, (req: AuthedRequest, res) => {
  const notificationId = Number((req.body as { notificationId?: number } | undefined)?.notificationId || 0);
  if (notificationId > 0) {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id = ?').run(req.user!.id, notificationId);
  } else {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  }
  const unreadRow = db
    .prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.user!.id) as { c: number };
  res.json({ ok: true, unreadCount: unreadRow.c });
});

appsRouter.get('/api/support/tickets', requireAuth, (req: AuthedRequest, res) => {
  const tickets = db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  res.json({ tickets });
});

appsRouter.post('/api/support/tickets', requireAuth, (req: AuthedRequest, res) => {
  const { category, priority, subject, description, bookingId } = req.body as Record<string, unknown>;
  if (!subject || !description) {
    res.status(400).json({ error: 'Subject and description are required.' });
    return;
  }
  const ref = `TKT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
  db.prepare(`
    INSERT INTO support_tickets (ticket_ref, user_id, booking_id, category, priority, subject, description)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    ref,
    req.user!.id,
    bookingId ? Number(bookingId) : null,
    String(category || 'General'),
    String(priority || 'medium'),
    String(subject),
    String(description)
  );
  res.status(201).json({ ok: true, ticketRef: ref });
});

appsRouter.get('/api/classroom/:roomId', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.params.roomId;
  const lesson = db
    .prepare(`
      SELECT l.*, sub.name_en as subject_en, sub.name_ar as subject_ar, u.full_name as teacher_name
      FROM lessons l
      JOIN subjects sub ON sub.id = l.subject_id
      JOIN users u ON u.id = l.teacher_id
      WHERE l.room_id = ?
    `)
    .get(roomId) as (Record<string, unknown> & { id: number; teacher_id: number; lesson_type: string; duration_min: number }) | undefined;

  if (!lesson) {
    res.status(404).json({ error: 'Virtual classroom not found.' });
    return;
  }

  const booking = db
    .prepare(`
      SELECT b.id, b.student_id, u.full_name as student_name
      FROM bookings b
      JOIN users u ON u.id = b.student_id
      WHERE b.lesson_id = ? AND b.payment_status = 'paid'
      ORDER BY b.id DESC LIMIT 1
    `)
    .get(lesson.id) as { id: number; student_id: number; student_name: string } | undefined;

  if (req.user!.role === 'student') {
    const paidBooking = db
      .prepare(`
        SELECT id FROM bookings
        WHERE lesson_id = ? AND student_id = ? AND payment_status = 'paid' AND booking_status IN ('confirmed','rescheduled','completed')
      `)
      .get(lesson.id, req.user!.id);
    if (!paidBooking) {
      res.status(403).json({ error: 'Payment must be completed before accessing this classroom.' });
      return;
    }
  } else if (req.user!.role === 'teacher') {
    if (lesson.teacher_id !== req.user!.id) {
      res.status(403).json({ error: 'You are not assigned to this classroom.' });
      return;
    }
    if (lesson.lesson_type === 'individual') {
      const paidBooking = db
        .prepare(`
          SELECT id FROM bookings
          WHERE lesson_id = ? AND payment_status = 'paid' AND booking_status IN ('confirmed','rescheduled','completed')
        `)
        .get(lesson.id);
      if (!paidBooking) {
        res.status(403).json({ error: 'Student payment is required before starting this individual session.' });
        return;
      }
    }
  }

  // Persistent classroom session state
  const state = db.prepare('SELECT * FROM classroom_state WHERE room_id = ?').get(roomId) as
    | {
        started_at: string | null;
        ended_at: string | null;
        scheduled_duration_min?: number;
        final_duration_sec?: number;
        summary: string;
      }
    | undefined;

  const startedAt = state?.started_at || (lesson as any).started_at || null;
  const endedAt = state?.ended_at || (lesson as any).ended_at || null;
  const scheduledDur = Number(state?.scheduled_duration_min || lesson.duration_min || 60);
  const finalDurationSec = Number(state?.final_duration_sec || (lesson as any).final_duration_sec || 0);
  const sessionStatus = endedAt ? 'ended' : startedAt ? 'started' : 'not_started';

  res.json({
    lesson: {
      ...lesson,
      student_name: booking?.student_name || '',
      student_id: booking?.student_id || null,
      started_at: startedAt,
      ended_at: endedAt,
      scheduled_duration_min: scheduledDur,
      final_duration_sec: finalDurationSec,
      session_status: sessionStatus,
      summary: state?.summary || lesson.summary || '',
    },
    viewerRole: req.user!.role,
    viewerName: req.user!.fullName,
    viewerId: req.user!.id,
  });
});

appsRouter.post('/api/classroom/:roomId/start', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.params.roomId;
  const lesson = db.prepare('SELECT * FROM lessons WHERE room_id = ?').get(roomId) as
    | (Record<string, unknown> & { id: number; teacher_id: number; duration_min: number })
    | undefined;

  if (!lesson) {
    res.status(404).json({ error: 'Classroom not found.' });
    return;
  }
  if (req.user!.role !== 'teacher' && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Only teachers can start the class session.' });
    return;
  }
  if (lesson.teacher_id !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'You are not the designated teacher for this session.' });
    return;
  }

  const state = db.prepare('SELECT * FROM classroom_state WHERE room_id = ?').get(roomId) as
    | { started_at: string | null; ended_at: string | null; scheduled_duration_min: number }
    | undefined;

  let startedAt = state?.started_at || null;
  const scheduledDur = Number(state?.scheduled_duration_min || lesson.duration_min || 60);

  // Prevent duplicate starts
  if (!startedAt) {
    startedAt = new Date().toISOString();
    db.prepare("UPDATE classroom_state SET started_at = ?, updated_at = datetime('now') WHERE room_id = ?").run(
      startedAt,
      roomId
    );
    db.prepare("UPDATE lessons SET status = 'live', started_at = ? WHERE id = ?").run(startedAt, lesson.id);
  }

  broadcastClassroomEvent(roomId, {
    type: 'lesson:started',
    startedAt,
    scheduledDurationMin: scheduledDur,
    sessionStatus: 'started',
  });

  res.json({ ok: true, startedAt, scheduledDurationMin: scheduledDur, sessionStatus: 'started' });
});

appsRouter.post('/api/classroom/:roomId/end', requireAuth, (req: AuthedRequest, res) => {
  const roomId = req.params.roomId;
  const lesson = db.prepare('SELECT * FROM lessons WHERE room_id = ?').get(roomId) as
    | (Record<string, unknown> & { id: number; teacher_id: number; duration_min: number })
    | undefined;

  if (!lesson) {
    res.status(404).json({ error: 'Classroom not found.' });
    return;
  }
  if (req.user!.role !== 'teacher' && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Only teachers can end the class session.' });
    return;
  }
  if (lesson.teacher_id !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'You are not the designated teacher for this session.' });
    return;
  }

  const state = db.prepare('SELECT * FROM classroom_state WHERE room_id = ?').get(roomId) as
    | { started_at: string | null; ended_at: string | null }
    | undefined;

  if (!state?.started_at) {
    res.status(400).json({ error: 'Class has not been started yet.' });
    return;
  }

  const endedAt = new Date().toISOString();
  const startMs = new Date(state.started_at).getTime();
  const finalDurationSec = Math.max(0, Math.round((new Date(endedAt).getTime() - startMs) / 1000));
  const summary = typeof req.body?.summary === 'string' ? String(req.body.summary).trim() : '';

  db.prepare(
    "UPDATE classroom_state SET ended_at = ?, final_duration_sec = ?, summary = ?, updated_at = datetime('now') WHERE room_id = ?"
  ).run(endedAt, finalDurationSec, summary, roomId);

  db.prepare(
    "UPDATE lessons SET status = 'completed', ended_at = ?, final_duration_sec = ?, summary = ? WHERE id = ?"
  ).run(endedAt, finalDurationSec, summary, lesson.id);

  db.prepare(
    "UPDATE bookings SET booking_status = 'completed' WHERE lesson_id = ? AND booking_status = 'confirmed' AND payment_status = 'paid'"
  ).run(lesson.id);

  db.prepare(`
    UPDATE teacher_earnings_ledger
    SET balance_bucket = 'available', eligibility_status = 'eligible', eligible_at = datetime('now')
    WHERE booking_id IN (SELECT id FROM bookings WHERE lesson_id = ?) AND balance_bucket = 'pending'
  `).run(lesson.id);

  broadcastClassroomEvent(roomId, {
    type: 'lesson:ended',
    endedAt,
    finalDurationSec,
    summary,
    sessionStatus: 'ended',
  });

  res.json({ ok: true, endedAt, finalDurationSec, summary, sessionStatus: 'ended' });
});

/* =========================================================================
   SOCIAL PROFILES, FOLLOWS, FRIENDS, POSTS, & SOCIAL DISCOVERY API
========================================================================= */

// 1. Fetch Complete Profile by User ID (or Self Profile)
appsRouter.get(['/api/profile', '/api/profile/:id'], (req: AuthedRequest, res) => {
  const token = extractToken(req);
  const authUser = getUserFromToken(token);
  const currentUserId = authUser?.id || 0;
  const paramId = req.params?.id;

  let targetUserId = currentUserId;
  if (paramId && paramId !== 'me') {
    targetUserId = Number(paramId);
  }

  if (!targetUserId || isNaN(targetUserId)) {
    if (!authUser) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لعرض الملف الشخصي' });
      return;
    }
    res.status(400).json({ error: 'Invalid user ID' });
    return;
  }

  const userRow = db.prepare(`
    SELECT id, email, phone, role, full_name, avatar_url, username, bio, status, created_at
    FROM users WHERE id = ?
  `).get(targetUserId) as {
    id: number;
    email: string;
    phone: string;
    role: 'student' | 'teacher' | 'parent' | 'admin';
    full_name: string;
    avatar_url: string;
    username: string;
    bio: string;
    status: string;
    created_at: string;
  } | undefined;

  if (!userRow) {
    res.status(404).json({ error: 'User profile not found' });
    return;
  }

  const isSelf = currentUserId === targetUserId;

  // Real Counts from DB
  const followersCount = (db.prepare('SELECT COUNT(*) as c FROM user_follows WHERE following_id = ?').get(targetUserId) as { c: number })?.c || 0;
  const followingCount = (db.prepare('SELECT COUNT(*) as c FROM user_follows WHERE follower_id = ?').get(targetUserId) as { c: number })?.c || 0;
  const friendsCount = (db.prepare(`
    SELECT COUNT(*) as c FROM friend_relationships
    WHERE (user_id = ? OR friend_id = ?) AND status = 'accepted'
  `).get(targetUserId, targetUserId) as { c: number })?.c || 0;
  const postsCount = (db.prepare('SELECT COUNT(*) as c FROM user_posts WHERE user_id = ?').get(targetUserId) as { c: number })?.c || 0;

  // Completed Lessons calculation
  let completedLessonsCount = 0;
  if (userRow.role === 'teacher') {
    completedLessonsCount = (db.prepare("SELECT COUNT(*) as c FROM lessons WHERE teacher_id = ? AND status = 'completed'").get(targetUserId) as { c: number })?.c || 0;
  } else if (userRow.role === 'student') {
    completedLessonsCount = (db.prepare("SELECT COUNT(*) as c FROM bookings WHERE student_id = ? AND booking_status = 'completed'").get(targetUserId) as { c: number })?.c || 0;
  } else if (userRow.role === 'parent') {
    completedLessonsCount = (db.prepare(`
      SELECT COUNT(*) as c FROM bookings
      WHERE student_id IN (SELECT student_id FROM parent_children WHERE parent_id = ?) AND booking_status = 'completed'
    `).get(targetUserId) as { c: number })?.c || 0;
  }

  // Teacher ratings or default
  let avgRating = 4.8;
  let reviewsCount = 12;
  if (userRow.role === 'teacher') {
    const tRow = db.prepare('SELECT avg_rating, review_count FROM teachers WHERE user_id = ?').get(targetUserId) as { avg_rating: number; review_count: number } | undefined;
    if (tRow) {
      avgRating = Number(tRow.avg_rating) || 5.0;
      reviewsCount = Number(tRow.review_count) || 0;
    }
  }

  // Relationship with current authenticated viewer
  let isFollowing = false;
  let friendStatus: 'self' | 'accepted' | 'pending_sent' | 'pending_received' | 'none' = 'none';

  if (isSelf) {
    friendStatus = 'self';
  } else {
    const followCheck = db.prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?').get(currentUserId, targetUserId);
    isFollowing = Boolean(followCheck);

    const friendRel = db.prepare(`
      SELECT user_id, friend_id, status FROM friend_relationships
      WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)
    `).get(currentUserId, targetUserId, targetUserId, currentUserId) as { user_id: number; friend_id: number; status: string } | undefined;

    if (friendRel) {
      if (friendRel.status === 'accepted') {
        friendStatus = 'accepted';
      } else if (friendRel.status === 'pending') {
        friendStatus = friendRel.user_id === currentUserId ? 'pending_sent' : 'pending_received';
      }
    }
  }

  // Teacher specific details
  let teacherData: Record<string, unknown> | undefined = undefined;
  let availableLessons: Array<Record<string, unknown>> = [];
  if (userRow.role === 'teacher') {
    const tRow = db.prepare('SELECT * FROM teachers WHERE user_id = ?').get(targetUserId) as Record<string, unknown> | undefined;
    const subjects = db.prepare(`
      SELECT s.id, s.name_ar as nameAr, s.name_en as nameEn, COALESCE(st.name_ar, 'المرحلة الإعدادية') as gradeNameAr
      FROM teacher_subjects ts
      JOIN subjects s ON s.id = ts.subject_id
      LEFT JOIN stages st ON st.id = ts.stage_id
      WHERE ts.teacher_id = ?
    `).all(targetUserId);

    const availability = db.prepare(`
      SELECT day_of_week as dayOfWeek, start_time as startTime, end_time as endTime
      FROM teacher_availability WHERE teacher_id = ?
    `).all(targetUserId);

    teacherData = {
      bio: tRow?.bio || userRow.bio,
      qualifications: tRow?.qualifications || 'بكالوريوس تربية / ماجستير تخصصي',
      experienceYears: tRow?.experience_years ?? 8,
      languages: tRow?.languages || 'العربية، الإنجليزية',
      individualRate: tRow?.individual_rate ?? 150,
      groupRate: tRow?.group_rate ?? 90,
      lessonDurationMin: tRow?.lesson_duration_min ?? 60,
      avgRating,
      reviewCount: reviewsCount,
      verificationStatus: tRow?.verification_status || 'verified',
      subjects,
      availability,
    };

    availableLessons = db.prepare(`
      SELECT l.id, l.title, s.name_ar as subjectNameAr, l.duration_min as durationMin,
             l.price, (l.lesson_date || ' ' || l.start_time) as scheduledAt, l.lesson_type as lessonType
      FROM lessons l
      LEFT JOIN subjects s ON s.id = l.subject_id
      WHERE l.teacher_id = ? AND l.status IN ('scheduled', 'published')
      ORDER BY l.lesson_date ASC, l.start_time ASC LIMIT 10
    `).all(targetUserId) as Array<Record<string, unknown>>;
  }

  // Student specific details
  let studentData: Record<string, unknown> | undefined = undefined;
  if (userRow.role === 'student') {
    const sRow = db.prepare(`
      SELECT s.student_code as studentCode, st.name_ar as stageNameAr, g.name_ar as gradeNameAr, s.bio
      FROM students s
      LEFT JOIN stages st ON st.id = s.stage_id
      LEFT JOIN grades g ON g.id = s.grade_id
      WHERE s.user_id = ?
    `).get(targetUserId) as Record<string, unknown> | undefined;

    studentData = {
      studentCode: sRow?.studentCode || `STD-${targetUserId}`,
      stageNameAr: sRow?.stageNameAr || 'المرحلة الإعدادية',
      gradeNameAr: sRow?.gradeNameAr || 'الصف الثالث الإعدادي',
      bio: sRow?.bio || userRow.bio || 'طالب مجتهد ومحب للتعلم في منصة نكسورا',
    };
  }

  // Parent specific details
  let parentData: Record<string, unknown> | undefined = undefined;
  if (userRow.role === 'parent') {
    const pRow = db.prepare('SELECT address FROM parents WHERE user_id = ?').get(targetUserId) as { address: string } | undefined;
    const children = db.prepare(`
      SELECT u.id, u.full_name as fullName, u.avatar_url as avatarUrl,
             st.name_ar as stageNameAr, g.name_ar as gradeNameAr
      FROM parent_children pc
      JOIN users u ON u.id = pc.student_id
      LEFT JOIN students s ON s.user_id = u.id
      LEFT JOIN stages st ON st.id = s.stage_id
      LEFT JOIN grades g ON g.id = s.grade_id
      WHERE pc.parent_id = ?
    `).all(targetUserId);

    parentData = {
      address: isSelf ? (pRow?.address || 'القاهرة، مصر') : undefined,
      children,
    };
  }

  // Real Posts
  const rawPosts = db.prepare(`
    SELECT p.id, p.content, p.media_url as mediaUrl, p.likes_count as likesCount,
           p.comments_count as commentsCount, p.created_at as createdAt,
           EXISTS(SELECT 1 FROM user_post_likes l WHERE l.post_id = p.id AND l.user_id = ?) as likedByMe
    FROM user_posts p
    WHERE p.user_id = ?
    ORDER BY p.created_at DESC LIMIT 30
  `).all(currentUserId, targetUserId) as Array<{
    id: number;
    content: string;
    mediaUrl: string;
    likesCount: number;
    commentsCount: number;
    createdAt: string;
    likedByMe: number;
  }>;

  const posts = rawPosts.map((p) => ({
    ...p,
    likedByMe: Boolean(p.likedByMe),
  }));

  // Real Activities
  const activities = db.prepare(`
    SELECT id, activity_type as activityType, title_ar as titleAr, title_en as titleEn,
           description_ar as descriptionAr, description_en as descriptionEn, created_at as createdAt
    FROM user_activities
    WHERE user_id = ?
    ORDER BY created_at DESC LIMIT 25
  `).all(targetUserId);

  // Real Achievements
  const achievements = db.prepare(`
    SELECT id, badge_key as badgeKey, title_ar as titleAr, title_en as titleEn,
           description_ar as descriptionAr, description_en as descriptionEn, icon, awarded_at as awardedAt
    FROM user_achievements
    WHERE user_id = ?
    ORDER BY awarded_at DESC
  `).all(targetUserId);

  res.json({
    id: userRow.id,
    fullName: userRow.full_name,
    username: userRow.username || `user_${userRow.id}`,
    role: userRow.role,
    avatarUrl: userRow.avatar_url || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=256&h=256&q=80',
    bio: userRow.bio || (userRow.role === 'teacher' ? 'معلم معتمد ومتميز في منصة نكسورا التعليمية' : 'مستخدم نشط في منصة نكسورا'),
    email: userRow.email,
    phone: isSelf || friendStatus === 'accepted' ? userRow.phone : undefined,
    createdAt: userRow.created_at,
    isSelf,
    relationship: {
      isFollowing,
      friendStatus,
    },
    stats: {
      followersCount,
      followingCount,
      friendsCount,
      completedLessonsCount,
      avgRating,
      reviewsCount,
      postsCount,
    },
    teacherData,
    studentData,
    parentData,
    availableLessons,
    posts,
    activities,
    achievements,
  });
});

// 2. Follow / Unfollow User
appsRouter.post('/api/users/:id/follow', requireAuth, (req: AuthedRequest, res) => {
  const followerId = req.user!.id;
  const targetId = Number(req.params.id);

  if (!targetId || targetId === followerId) {
    res.status(400).json({ error: 'Cannot follow yourself.' });
    return;
  }

  const existing = db.prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?').get(followerId, targetId);

  if (existing) {
    db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(followerId, targetId);
  } else {
    db.prepare('INSERT INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(followerId, targetId);

    // Activity & Notification
    db.prepare(`
      INSERT INTO user_activities (user_id, activity_type, title_ar, title_en, description_ar, description_en)
      VALUES (?, 'follow', 'متابعة مستخدم جديد', 'Followed User', ?, ?)
    `).run(
      followerId,
      `قمت بمتابعة حساب جديد في منصة نكسورا.`,
      `You started following a user on NEXORA.`
    );

    db.prepare(`
      INSERT INTO notifications (user_id, type, title, body)
      VALUES (?, 'social', 'متابع جديد', ?)
    `).run(targetId, `${req.user!.fullName} بدأ بمتابعة ملفك الشخصي.`);
  }

  const followersCount = (db.prepare('SELECT COUNT(*) as c FROM user_follows WHERE following_id = ?').get(targetId) as { c: number })?.c || 0;
  res.json({ ok: true, isFollowing: !existing, followersCount });
});

appsRouter.delete('/api/users/:id/follow', requireAuth, (req: AuthedRequest, res) => {
  const followerId = req.user!.id;
  const targetId = Number(req.params.id);
  db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(followerId, targetId);
  const followersCount = (db.prepare('SELECT COUNT(*) as c FROM user_follows WHERE following_id = ?').get(targetId) as { c: number })?.c || 0;
  res.json({ ok: true, isFollowing: false, followersCount });
});

// 3. Get Followers List
appsRouter.get('/api/users/:id/followers', requireAuth, (req: AuthedRequest, res) => {
  const currentUserId = req.user!.id;
  const targetId = Number(req.params.id);

  const rows = db.prepare(`
    SELECT u.id, u.full_name as fullName, u.role, u.avatar_url as avatarUrl, u.username, u.bio,
           EXISTS(SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = u.id) as isFollowing,
           EXISTS(SELECT 1 FROM friend_relationships WHERE ((user_id = ? AND friend_id = u.id) OR (user_id = u.id AND friend_id = ?)) AND status = 'accepted') as isFriend
    FROM user_follows uf
    JOIN users u ON u.id = uf.follower_id
    WHERE uf.following_id = ?
    ORDER BY uf.created_at DESC LIMIT 50
  `).all(currentUserId, currentUserId, currentUserId, targetId) as Array<Record<string, unknown>>;

  const followers = rows.map((r) => ({
    ...r,
    isFollowing: Boolean(r.isFollowing),
    isFriend: Boolean(r.isFriend),
  }));

  res.json({ followers });
});

// 4. Get Following List
appsRouter.get('/api/users/:id/following', requireAuth, (req: AuthedRequest, res) => {
  const currentUserId = req.user!.id;
  const targetId = Number(req.params.id);

  const rows = db.prepare(`
    SELECT u.id, u.full_name as fullName, u.role, u.avatar_url as avatarUrl, u.username, u.bio,
           EXISTS(SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = u.id) as isFollowing,
           EXISTS(SELECT 1 FROM friend_relationships WHERE ((user_id = ? AND friend_id = u.id) OR (user_id = u.id AND friend_id = ?)) AND status = 'accepted') as isFriend
    FROM user_follows uf
    JOIN users u ON u.id = uf.following_id
    WHERE uf.follower_id = ?
    ORDER BY uf.created_at DESC LIMIT 50
  `).all(currentUserId, currentUserId, currentUserId, targetId) as Array<Record<string, unknown>>;

  const following = rows.map((r) => ({
    ...r,
    isFollowing: Boolean(r.isFollowing),
    isFriend: Boolean(r.isFriend),
  }));

  res.json({ following });
});

// 5. Send Friend Request
appsRouter.post('/api/users/:id/friend-request', requireAuth, (req: AuthedRequest, res) => {
  const currentUserId = req.user!.id;
  const targetId = Number(req.params.id);

  if (!targetId || targetId === currentUserId) {
    res.status(400).json({ error: 'Cannot send friend request to yourself.' });
    return;
  }

  // Check existing
  const existing = db.prepare(`
    SELECT status, user_id FROM friend_relationships
    WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)
  `).get(currentUserId, targetId, targetId, currentUserId) as { status: string; user_id: number } | undefined;

  if (existing) {
    if (existing.status === 'accepted') {
      res.json({ ok: true, friendStatus: 'accepted' });
      return;
    }
    res.json({ ok: true, friendStatus: existing.user_id === currentUserId ? 'pending_sent' : 'pending_received' });
    return;
  }

  db.prepare(`
    INSERT INTO friend_relationships (user_id, friend_id, status)
    VALUES (?, ?, 'pending')
  `).run(currentUserId, targetId);

  db.prepare(`
    INSERT INTO notifications (user_id, type, title, body)
    VALUES (?, 'social', 'طلب صداقة جديد', ?)
  `).run(targetId, `أرسل لك ${req.user!.fullName} طلب صداقة في منصة نكسورا.`);

  res.json({ ok: true, friendStatus: 'pending_sent' });
});

// 6. Accept Friend Request
appsRouter.post('/api/users/:id/friend-accept', requireAuth, (req: AuthedRequest, res) => {
  const currentUserId = req.user!.id;
  const senderId = Number(req.params.id);

  db.prepare(`
    UPDATE friend_relationships SET status = 'accepted'
    WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)
  `).run(senderId, currentUserId, currentUserId, senderId);

  // Ensure reciprocal entry for fast bi-directional querying
  db.prepare(`
    INSERT OR IGNORE INTO friend_relationships (user_id, friend_id, status)
    VALUES (?, ?, 'accepted')
  `).run(currentUserId, senderId);

  db.prepare(`
    INSERT INTO notifications (user_id, type, title, body)
    VALUES (?, 'social', 'تم قبول طلب الصداقة', ?)
  `).run(senderId, `وافق ${req.user!.fullName} على طلب الصداقة.`);

  res.json({ ok: true, friendStatus: 'accepted' });
});

// 7. Reject Friend Request
appsRouter.post('/api/users/:id/friend-reject', requireAuth, (req: AuthedRequest, res) => {
  const currentUserId = req.user!.id;
  const senderId = Number(req.params.id);

  db.prepare(`
    DELETE FROM friend_relationships
    WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)
  `).run(senderId, currentUserId, currentUserId, senderId);

  res.json({ ok: true, friendStatus: 'none' });
});

// 8. Cancel Sent Friend Request
appsRouter.delete('/api/users/:id/friend-cancel', requireAuth, (req: AuthedRequest, res) => {
  const currentUserId = req.user!.id;
  const targetId = Number(req.params.id);

  db.prepare(`
    DELETE FROM friend_relationships
    WHERE user_id = ? AND friend_id = ? AND status = 'pending'
  `).run(currentUserId, targetId);

  res.json({ ok: true, friendStatus: 'none' });
});

// 9. Remove Friend
appsRouter.delete('/api/users/:id/friend-remove', requireAuth, (req: AuthedRequest, res) => {
  const currentUserId = req.user!.id;
  const friendId = Number(req.params.id);

  db.prepare(`
    DELETE FROM friend_relationships
    WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)
  `).run(currentUserId, friendId, friendId, currentUserId);

  res.json({ ok: true, friendStatus: 'none' });
});

// 10. Create Post
appsRouter.post('/api/posts', requireAuth, (req: AuthedRequest, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const mediaUrl = typeof req.body?.mediaUrl === 'string' ? req.body.mediaUrl.trim() : '';

  if (!content) {
    res.status(400).json({ error: 'Post content cannot be empty.' });
    return;
  }

  const check = inspectAndEnforceCommunication({
    userId: req.user!.id,
    userName: req.user!.fullName,
    userRole: req.user!.role,
    surface: 'global_chat',
    texts: [content],
  });

  if (!check.allowed) {
    res.status(403).json({
      error: check.errorAr || 'تم حظر المنشور لمنعه التواصل الخارجي.',
    });
    return;
  }

  const result = db.prepare(`
    INSERT INTO user_posts (user_id, content, media_url)
    VALUES (?, ?, ?)
  `).run(req.user!.id, content, mediaUrl);

  const postId = Number(result.lastInsertRowid);

  // Add activity
  db.prepare(`
    INSERT INTO user_activities (user_id, activity_type, title_ar, title_en, description_ar, description_en, entity_id)
    VALUES (?, 'post', 'نشر مشاركة جديدة', 'New Post Published', ?, ?, ?)
  `).run(
    req.user!.id,
    content.slice(0, 80),
    content.slice(0, 80),
    postId
  );

  const post = db.prepare('SELECT * FROM user_posts WHERE id = ?').get(postId);
  res.json({ ok: true, post });
});

// 11. Like / Unlike Post
appsRouter.post('/api/posts/:id/like', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const postId = Number(req.params.id);

  const existing = db.prepare('SELECT 1 FROM user_post_likes WHERE post_id = ? AND user_id = ?').get(postId, userId);

  if (existing) {
    db.prepare('DELETE FROM user_post_likes WHERE post_id = ? AND user_id = ?').run(postId, userId);
    db.prepare('UPDATE user_posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?').run(postId);
  } else {
    db.prepare('INSERT INTO user_post_likes (post_id, user_id) VALUES (?, ?)').run(postId, userId);
    db.prepare('UPDATE user_posts SET likes_count = likes_count + 1 WHERE id = ?').run(postId);
  }

  const post = db.prepare('SELECT likes_count FROM user_posts WHERE id = ?').get(postId) as { likes_count: number } | undefined;
  res.json({ ok: true, liked: !existing, likesCount: post?.likes_count || 0 });
});

// 12. Update Avatar
appsRouter.post('/api/profile/avatar', requireAuth, (req: AuthedRequest, res) => {
  const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : '';
  if (!avatarUrl) {
    res.status(400).json({ error: 'Avatar URL is required.' });
    return;
  }
  db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(avatarUrl, req.user!.id);
  res.json({ ok: true, avatarUrl });
});

// 13. Update Bio
appsRouter.post('/api/profile/bio', requireAuth, (req: AuthedRequest, res) => {
  const bio = typeof req.body?.bio === 'string' ? req.body.bio.trim() : '';
  db.prepare('UPDATE users SET bio = ? WHERE id = ?').run(bio, req.user!.id);
  if (req.user!.role === 'teacher') {
    db.prepare('UPDATE teachers SET bio = ? WHERE user_id = ?').run(bio, req.user!.id);
  } else if (req.user!.role === 'student') {
    db.prepare('UPDATE students SET bio = ? WHERE user_id = ?').run(bio, req.user!.id);
  }
  res.json({ ok: true, bio });
});

// 14. Global User Search
appsRouter.get('/api/users/search', requireAuth, (req: AuthedRequest, res) => {
  const query = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
  const role = typeof req.query?.role === 'string' ? req.query.role.trim() : '';

  let sql = `
    SELECT u.id, u.full_name as fullName, u.role, u.avatar_url as avatarUrl, u.username, u.bio
    FROM users u
    WHERE u.id != ?
  `;
  const params: unknown[] = [req.user!.id];

  if (query) {
    sql += ' AND (u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ?)';
    params.push(`%${query}%`, `%${query}%`, `%${query}%`);
  }

  if (role && role !== 'all') {
    sql += ' AND u.role = ?';
    params.push(role);
  }

  sql += ' ORDER BY u.full_name ASC LIMIT 30';

  const users = db.prepare(sql).all(...params);
  res.json({ users });
});

// 15. Book Slot with Teacher from Profile
appsRouter.post('/api/teachers/:teacherId/book-slot', requireAuth, (req: AuthedRequest, res) => {
  const studentId = req.user!.id;
  const teacherId = Number(req.params.teacherId);
  const subjectId = Number(req.body?.subjectId || 1);
  const scheduledAt = typeof req.body?.scheduledAt === 'string' ? req.body.scheduledAt : new Date(Date.now() + 86400000).toISOString();
  const durationMin = Number(req.body?.durationMin || 60);

  const teacher = db.prepare('SELECT id, full_name, email FROM users WHERE id = ? AND role = ?').get(teacherId, 'teacher') as { id: number; full_name: string; email: string } | undefined;
  if (!teacher) {
    res.status(404).json({ error: 'Teacher not found' });
    return;
  }

  const teacherRow = db.prepare('SELECT individual_rate FROM teachers WHERE user_id = ?').get(teacherId) as { individual_rate: number } | undefined;
  const price = teacherRow?.individual_rate ?? 150;
  const roomId = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  // Create lesson
  const lessonRes = db.prepare(`
    INSERT INTO lessons (teacher_id, subject_id, title, status, scheduled_at, duration_min, price, room_id)
    VALUES (?, ?, ?, 'scheduled', ?, ?, ?, ?)
  `).run(
    teacherId,
    subjectId,
    `حصة دراسية فردية مع ${teacher.full_name}`,
    scheduledAt,
    durationMin,
    price,
    roomId
  );

  const lessonId = Number(lessonRes.lastInsertRowid);

  // Create booking
  const bookingRes = db.prepare(`
    INSERT INTO bookings (lesson_id, student_id, booking_status, payment_status, total_amount)
    VALUES (?, ?, 'confirmed', 'paid', ?)
  `).run(lessonId, studentId, price);

  const bookingId = Number(bookingRes.lastInsertRowid);

  // Add activity for student
  db.prepare(`
    INSERT INTO user_activities (user_id, activity_type, title_ar, title_en, description_ar, description_en, entity_id)
    VALUES (?, 'lesson_booked', 'حجز حصة دراسية جديدة', 'Booked New Lesson', ?, ?, ?)
  `).run(
    studentId,
    `تم حجز حصة دراسية مع ${teacher.full_name} في موعد ${new Date(scheduledAt).toLocaleDateString('ar-EG')}.`,
    `Booked a lesson with ${teacher.full_name}.`,
    bookingId
  );

  // Add notification to teacher
  db.prepare(`
    INSERT INTO notifications (user_id, type, title, body)
    VALUES (?, 'booking', 'حجز حصة دراسية جديدة', ?)
  `).run(teacherId, `قام الطالب ${req.user!.fullName} بحجز حصة جديدة معك.`);

  res.json({ ok: true, bookingId, lessonId, roomId });
});
