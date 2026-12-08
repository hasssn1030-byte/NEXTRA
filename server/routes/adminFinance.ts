import { Router } from 'express';
import { db, hashPassword, verifyPassword, writeAuditLog } from '../db.ts';
import {
  createSession,
  setSessionCookie,
  requireAuth,
  requireRole,
  requireAdminPermission,
  type AuthedRequest,
} from '../auth.ts';
import {
  buildSettlementBatchSummary,
  generateReferralCode,
  generateStudentCode,
  generateTemporaryPassword,
  roundMoney,
  validatePasswordStrength,
  validatePayoutStateTransition,
  validateWalletAdjustment,
  type LedgerEntryInput,
} from '../../src/lib/domain.ts';
import { dispatchWhatsAppMessage, handleWhatsAppAiQuery, triggerBookingWhatsAppNotifications } from '../whatsappAi.ts';
import { getSecurityMonitoringConfig, setSecurityMonitoringConfig } from '../securityMonitor.ts';
import { getSupportMessages, getSupportSessionById, insertSupportMessage } from '../supportAi.ts';
import { broadcastSupportAdminAlert, broadcastSupportSessionEvent, broadcastChatDeleted } from '../ws.ts';

export const adminFinanceRouter = Router();

function getReferralConfigValue() {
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

// ==================== SECURE ADMIN AUTHENTICATION (/secure-control) ====================

adminFinanceRouter.get('/api/admin/status', (_req, res) => {
  const adminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;
  const envPasscodeConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  res.json({
    needsFirstRunSetup: adminCount === 0 && !envPasscodeConfigured,
    envPasscodeConfigured,
  });
});

adminFinanceRouter.post('/api/admin/bootstrap', (req, res) => {
  const adminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;
  const envPasscodeConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  if (adminCount > 0 || envPasscodeConfigured) {
    res.status(403).json({ error: 'Super Admin bootstrap is already completed.' });
    return;
  }

  const { fullName, email, password } = req.body as { fullName?: string; email?: string; password?: string };
  if (!fullName?.trim() || !email?.trim() || !password || password.length < 8) {
    res.status(400).json({ error: 'Full name, email, and password (min 8 chars) are required.' });
    return;
  }

  const adminId = db
    .prepare(`
      INSERT INTO users (email, phone, password_hash, role, sub_role, full_name, status, preferred_lang)
      VALUES (?, '+201000000001', ?, 'admin', 'Super Admin', ?, 'active', 'ar')
    `)
    .run(email.trim().toLowerCase(), hashPassword(password), fullName.trim()).lastInsertRowid as number;

  writeAuditLog({
    actorId: adminId,
    actorName: fullName.trim(),
    actorRole: 'Super Admin',
    action: 'SUPER_ADMIN_CLAIMED',
    entityType: 'user',
    entityId: String(adminId),
  });

  const token = createSession(adminId, req.ip, req.headers['user-agent']);
  setSessionCookie(res, token);
  res.status(201).json({ ok: true, token });
});

adminFinanceRouter.post('/api/admin/login', (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();

  if (envPasscode && password === envPasscode) {
    let superAdmin = db.prepare("SELECT id, full_name, sub_role FROM users WHERE role = 'admin' LIMIT 1").get() as
      | { id: number; full_name: string; sub_role: string | null }
      | undefined;
    if (!superAdmin) {
      const id = db
        .prepare("INSERT INTO users (email, phone, password_hash, role, sub_role, full_name, status) VALUES ('admin@nexora.edu', '+201000000001', ?, 'admin', 'Super Admin', 'NEXORA Super Admin', 'active')")
        .run(hashPassword(envPasscode)).lastInsertRowid as number;
      superAdmin = { id, full_name: 'NEXORA Super Admin', sub_role: 'Super Admin' };
    }
    const token = createSession(superAdmin.id, req.ip, req.headers['user-agent']);
    setSessionCookie(res, token);
    writeAuditLog({
      actorId: superAdmin.id,
      actorName: superAdmin.full_name,
      actorRole: superAdmin.sub_role ?? 'Super Admin',
      action: 'ADMIN_LOGIN',
      entityType: 'session',
      entityId: String(superAdmin.id),
    });
    res.json({ ok: true, token });
    return;
  }

  if (!email?.trim() || !password) {
    res.status(400).json({ error: 'Admin email and password are required.' });
    return;
  }

  const adminUser = db
    .prepare("SELECT id, email, password_hash, full_name, sub_role, status FROM users WHERE email = ? AND role = 'admin'")
    .get(email.trim().toLowerCase()) as
    | { id: number; email: string; password_hash: string; full_name: string; sub_role: string | null; status: string }
    | undefined;

  if (!adminUser || !verifyPassword(password, adminUser.password_hash)) {
    res.status(401).json({ error: 'Invalid administrative credentials.' });
    return;
  }
  if (adminUser.status === 'suspended') {
    res.status(403).json({ error: 'This administrator account is suspended.' });
    return;
  }

  const token = createSession(adminUser.id, req.ip, req.headers['user-agent']);
  setSessionCookie(res, token);
  writeAuditLog({
    actorId: adminUser.id,
    actorName: adminUser.full_name,
    actorRole: adminUser.sub_role ?? 'admin',
    action: 'ADMIN_LOGIN',
    entityType: 'session',
    entityId: String(adminUser.id),
  });
  res.json({ ok: true, token });
});

// ==================== PROTECTED ADMIN ENDPOINTS ====================

adminFinanceRouter.get('/api/admin/overview', requireAuth, requireRole('admin'), (_req, res) => {
  const counts = {
    students: (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student'").get() as { c: number }).c,
    teachers: (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'teacher'").get() as { c: number }).c,
    pendingTeachers: (db.prepare("SELECT COUNT(*) as c FROM teachers WHERE verification_status = 'pending'").get() as { c: number }).c,
    parents: (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'parent'").get() as { c: number }).c,
    bookings: (db.prepare('SELECT COUNT(*) as c FROM bookings').get() as { c: number }).c,
    liveLessons: (db.prepare("SELECT COUNT(*) as c FROM lessons WHERE status IN ('scheduled','live')").get() as { c: number }).c,
    openTickets: (db.prepare("SELECT COUNT(*) as c FROM support_tickets WHERE status IN ('open','in_progress','reopened')").get() as { c: number }).c,
  };

  const payStats = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'success' THEN gross_amount ELSE 0 END), 0) as totalStudentPayments,
        COALESCE(SUM(CASE WHEN status = 'success' THEN processing_fee ELSE 0 END), 0) as totalProcessingFees,
        COUNT(CASE WHEN status = 'success' THEN 1 END) as successfulCount,
        COUNT(CASE WHEN status = 'failed' THEN 1 END) as failedCount,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pendingCount
      FROM payments
    `)
    .get();

  const ledgerStats = db
    .prepare(`
      SELECT
        COALESCE(SUM(platform_commission), 0) as totalCommission,
        COALESCE(SUM(CASE WHEN balance_bucket = 'pending' THEN net_earnings ELSE 0 END), 0) as pendingTeacherBalances,
        COALESCE(SUM(CASE WHEN balance_bucket = 'available' THEN net_earnings ELSE 0 END), 0) as availableTeacherBalances,
        COALESCE(SUM(CASE WHEN balance_bucket = 'held' THEN net_earnings ELSE 0 END), 0) as heldTeacherBalances,
        COALESCE(SUM(CASE WHEN balance_bucket = 'in_settlement' THEN net_earnings ELSE 0 END), 0) as inSettlementBalances,
        COALESCE(SUM(CASE WHEN balance_bucket = 'paid' THEN net_earnings ELSE 0 END), 0) as paidTeacherBalances
      FROM teacher_earnings_ledger
    `)
    .get();

  const recentAudit = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12').all();

  res.json({ counts, payStats, ledgerStats, recentAudit });
});

// Users & Verification
adminFinanceRouter.get('/api/admin/users', requireAuth, requireRole('admin'), (_req, res) => {
  const rawUsers = db
    .prepare(`
      SELECT u.id, u.email, u.phone, u.role, u.sub_role as subRole, u.full_name as fullName,
             u.status, u.preferred_lang as preferredLang, u.whatsapp_consent as whatsappConsent,
             u.messaging_restricted as messagingRestricted, u.created_at as createdAt,
             u.student_wallet_balance as studentWalletBalance, u.points_balance as pointsBalance,
             u.referral_code as referralCode, u.registration_ip as registrationIp,
             s.student_code as studentCode, s.stage_id as stageId, s.grade_id as gradeId, s.bio as studentBio,
             st.name_ar as stageNameAr, st.name_en as stageNameEn,
             gr.name_ar as gradeNameAr, gr.name_en as gradeNameEn,
             t.verification_status as verificationStatus, t.verification_notes as verificationNotes,
             t.qualifications, t.experience_years as experienceYears, t.bio as teacherBio,
             t.languages as teacherLanguages, t.lesson_duration_min as lessonDurationMin,
             t.verification_docs_json as docsJson,
             t.individual_rate as individualRate, t.group_rate as groupRate,
             t.min_rate_limit as minRateLimit, t.max_rate_limit as maxRateLimit,
             t.manual_balance_adjustment as manualBalanceAdjustment,
             p.address as parentAddress
      FROM users u
      LEFT JOIN students s ON s.user_id = u.id
      LEFT JOIN stages st ON st.id = s.stage_id
      LEFT JOIN grades gr ON gr.id = s.grade_id
      LEFT JOIN teachers t ON t.user_id = u.id
      LEFT JOIN parents p ON p.user_id = u.id
      ORDER BY u.id DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const availLedgerRows = db
    .prepare(`
      SELECT teacher_id, COALESCE(SUM(net_earnings), 0) as total
      FROM teacher_earnings_ledger
      WHERE balance_bucket = 'available' AND eligibility_status = 'eligible'
      GROUP BY teacher_id
    `)
    .all() as Array<{ teacher_id: number; total: number }>;
  const teacherLedgerMap = new Map<number, number>(availLedgerRows.map((r) => [r.teacher_id, Number(r.total || 0)]));

  const users = rawUsers.map((u) => {
    const uid = Number(u.id);
    const ledgerAvail = teacherLedgerMap.get(uid) || 0;
    const manualAdj = Number(u.manualBalanceAdjustment || 0);
    return {
      ...u,
      studentWalletBalance: roundMoney(Number(u.studentWalletBalance || 0)),
      pointsBalance: Math.max(0, Math.floor(Number(u.pointsBalance || 0))),
      manualBalanceAdjustment: roundMoney(manualAdj),
      teacherAvailableBalance: u.role === 'teacher' ? roundMoney(Math.max(0, ledgerAvail + manualAdj)) : 0,
    };
  });

  const parentLinks = db
    .prepare(`
      SELECT pc.*, pu.full_name as parent_name, pu.email as parent_email,
             su.full_name as student_name, su.email as student_email
      FROM parent_children pc
      JOIN users pu ON pu.id = pc.parent_id
      JOIN users su ON su.id = pc.student_id
      ORDER BY pc.requested_at DESC
    `)
    .all();

  const stages = db.prepare('SELECT id, name_en as nameEn, name_ar as nameAr FROM stages ORDER BY sort_order ASC').all();
  const grades = db.prepare('SELECT id, stage_id as stageId, name_en as nameEn, name_ar as nameAr FROM grades ORDER BY sort_order ASC').all();

  res.json({ users, parentLinks, stages, grades });
});

adminFinanceRouter.post('/api/admin/users', requireAuth, requireRole('admin'), requireAdminPermission('users:create'), (req: AuthedRequest, res) => {
  const body = req.body as Record<string, unknown>;
  const fullName = String(body.fullName || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim();
  const password = String(body.password || '');
  const role = String(body.role || 'admin');
  const subRole = body.subRole ? String(body.subRole) : null;
  const preferredLang = body.preferredLang === 'en' ? 'en' : 'ar';

  const pwCheck = validatePasswordStrength(password);
  if (!fullName || !email || !pwCheck.ok) {
    res.status(400).json({ error: pwCheck.error || 'Name, email, and valid password (min 8 chars) are required.' });
    return;
  }
  if (!['student', 'teacher', 'parent', 'admin'].includes(role)) {
    res.status(400).json({ error: 'Invalid role selected.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'Email already exists.' });
    return;
  }

  const tx = db.transaction(() => {
    const userId = db
      .prepare(`
        INSERT INTO users (email, phone, password_hash, role, sub_role, full_name, status, preferred_lang, whatsapp_consent)
        VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `)
      .run(
        email,
        phone,
        hashPassword(password),
        role,
        role === 'admin' ? subRole || 'Super Admin' : null,
        fullName,
        preferredLang,
        body.whatsappConsent === false ? 0 : 1
      )
      .lastInsertRowid as number;

    if (role === 'student') {
      const stageId = Number(body.stageId) || 1;
      const gradeId = Number(body.gradeId) || 1;
      const countRow = db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number };
      const studentCode = String(body.studentCode || '').trim() || generateStudentCode(countRow.c + 1);
      db.prepare('INSERT INTO students (user_id, student_code, stage_id, grade_id, bio) VALUES (?, ?, ?, ?, ?)').run(
        userId,
        studentCode,
        stageId,
        gradeId,
        String(body.bio || '')
      );
      db.prepare('UPDATE users SET referral_code = ? WHERE id = ?').run(generateReferralCode(userId), userId);
    } else if (role === 'teacher') {
      db.prepare(`
        INSERT INTO teachers (
          user_id, bio, qualifications, experience_years, languages,
          verification_status, individual_rate, group_rate, lesson_duration_min, min_rate_limit, max_rate_limit
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        userId,
        String(body.bio || ''),
        String(body.qualifications || 'Certified Educator'),
        Math.max(0, Number(body.experienceYears) || 1),
        String(body.languages || 'Arabic, English'),
        String(body.verificationStatus || 'approved'),
        Math.max(0, Number(body.individualRate) || 250),
        Math.max(0, Number(body.groupRate) || 120),
        Math.max(15, Number(body.lessonDurationMin) || 60),
        Math.max(0, Number(body.minRateLimit) || 100),
        Math.max(100, Number(body.maxRateLimit) || 1500)
      );
      db.prepare('INSERT INTO teacher_wallets (teacher_id, account_holder) VALUES (?, ?)').run(userId, fullName);
    } else if (role === 'parent') {
      db.prepare('INSERT INTO parents (user_id, address) VALUES (?, ?)').run(userId, String(body.address || ''));
    }

    return userId;
  });

  const userId = tx();

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'ADMIN_CREATED_USER',
    entityType: 'user',
    entityId: String(userId),
    newValue: `${role}:${subRole || ''}:${email}`,
  });

  res.status(201).json({ ok: true, id: userId });
});

adminFinanceRouter.put('/api/admin/users/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const existingUser = db.prepare('SELECT id, email, phone, role, sub_role, full_name, status, preferred_lang FROM users WHERE id = ?').get(targetId) as
    | { id: number; email: string; phone: string; role: string; sub_role: string | null; full_name: string; status: string; preferred_lang: string }
    | undefined;

  if (!existingUser) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const body = req.body as Record<string, unknown>;
  const nextEmail = body.email !== undefined ? String(body.email).trim().toLowerCase() : existingUser.email;
  const nextName = body.fullName !== undefined ? String(body.fullName).trim() : existingUser.full_name;
  const nextPhone = body.phone !== undefined ? String(body.phone).trim() : existingUser.phone;
  const nextStatus =
    body.status && ['active', 'pending', 'suspended'].includes(String(body.status))
      ? String(body.status)
      : existingUser.status;
  const nextLang =
    body.preferredLang && ['en', 'ar'].includes(String(body.preferredLang))
      ? String(body.preferredLang)
      : existingUser.preferred_lang;
  const nextSubRole =
    existingUser.role === 'admin' && body.subRole !== undefined ? String(body.subRole || '') || null : existingUser.sub_role;

  if (!nextName || !nextEmail) {
    res.status(400).json({ error: 'Full name and email cannot be empty.' });
    return;
  }

  if (nextEmail !== existingUser.email) {
    const emailConflict = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(nextEmail, targetId);
    if (emailConflict) {
      res.status(409).json({ error: 'Another account already uses this email.' });
      return;
    }
  }

  if (existingUser.role === 'student' && body.studentCode !== undefined) {
    const nextCode = String(body.studentCode).trim();
    if (!nextCode) {
      res.status(400).json({ error: 'Student code cannot be empty.' });
      return;
    }
    const codeConflict = db.prepare('SELECT user_id FROM students WHERE student_code = ? AND user_id != ?').get(nextCode, targetId);
    if (codeConflict) {
      res.status(409).json({ error: 'Another student already has this Student Code.' });
      return;
    }
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET full_name = ?,
          email = ?,
          phone = ?,
          status = ?,
          preferred_lang = ?,
          sub_role = ?,
          whatsapp_consent = COALESCE(?, whatsapp_consent)
      WHERE id = ?
    `).run(
      nextName,
      nextEmail,
      nextPhone,
      nextStatus,
      nextLang,
      nextSubRole,
      typeof body.whatsappConsent === 'boolean' ? (body.whatsappConsent ? 1 : 0) : null,
      targetId
    );

    if (existingUser.role === 'student') {
      const hasStudentRow = db.prepare('SELECT user_id FROM students WHERE user_id = ?').get(targetId);
      if (hasStudentRow) {
        db.prepare(`
          UPDATE students
          SET student_code = COALESCE(?, student_code),
              stage_id = COALESCE(?, stage_id),
              grade_id = COALESCE(?, grade_id),
              bio = COALESCE(?, bio)
          WHERE user_id = ?
        `).run(
          body.studentCode !== undefined ? String(body.studentCode).trim() : null,
          body.stageId !== undefined ? Number(body.stageId) : null,
          body.gradeId !== undefined ? Number(body.gradeId) : null,
          body.bio !== undefined ? String(body.bio) : null,
          targetId
        );
      } else {
        const countRow = db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number };
        db.prepare('INSERT INTO students (user_id, student_code, stage_id, grade_id, bio) VALUES (?, ?, ?, ?, ?)').run(
          targetId,
          String(body.studentCode || generateStudentCode(countRow.c + 1)),
          Number(body.stageId) || 1,
          Number(body.gradeId) || 1,
          String(body.bio || '')
        );
      }
    } else if (existingUser.role === 'teacher') {
      const hasTeacherRow = db.prepare('SELECT user_id FROM teachers WHERE user_id = ?').get(targetId);
      const verStatus =
        body.verificationStatus && ['pending', 'approved', 'rejected', 'docs_requested'].includes(String(body.verificationStatus))
          ? String(body.verificationStatus)
          : null;
      if (hasTeacherRow) {
        db.prepare(`
          UPDATE teachers
          SET bio = COALESCE(?, bio),
              qualifications = COALESCE(?, qualifications),
              experience_years = COALESCE(?, experience_years),
              languages = COALESCE(?, languages),
              individual_rate = COALESCE(?, individual_rate),
              group_rate = COALESCE(?, group_rate),
              lesson_duration_min = COALESCE(?, lesson_duration_min),
              min_rate_limit = COALESCE(?, min_rate_limit),
              max_rate_limit = COALESCE(?, max_rate_limit),
              verification_status = COALESCE(?, verification_status),
              verification_notes = COALESCE(?, verification_notes)
          WHERE user_id = ?
        `).run(
          body.bio !== undefined ? String(body.bio) : null,
          body.qualifications !== undefined ? String(body.qualifications) : null,
          body.experienceYears !== undefined ? Math.max(0, Number(body.experienceYears)) : null,
          body.languages !== undefined ? String(body.languages) : null,
          body.individualRate !== undefined ? Math.max(0, Number(body.individualRate)) : null,
          body.groupRate !== undefined ? Math.max(0, Number(body.groupRate)) : null,
          body.lessonDurationMin !== undefined ? Math.max(15, Number(body.lessonDurationMin)) : null,
          body.minRateLimit !== undefined ? Math.max(0, Number(body.minRateLimit)) : null,
          body.maxRateLimit !== undefined ? Math.max(0, Number(body.maxRateLimit)) : null,
          verStatus,
          body.verificationNotes !== undefined ? String(body.verificationNotes) : null,
          targetId
        );
      }
    } else if (existingUser.role === 'parent') {
      const hasParentRow = db.prepare('SELECT user_id FROM parents WHERE user_id = ?').get(targetId);
      if (hasParentRow) {
        db.prepare('UPDATE parents SET address = COALESCE(?, address) WHERE user_id = ?').run(
          body.address !== undefined ? String(body.address) : null,
          targetId
        );
      } else {
        db.prepare('INSERT INTO parents (user_id, address) VALUES (?, ?)').run(targetId, String(body.address || ''));
      }
    }
  });

  tx();

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'ADMIN_UPDATED_USER',
    entityType: 'user',
    entityId: String(targetId),
    previousValue: `${existingUser.full_name} <${existingUser.email}> (${existingUser.status})`,
    newValue: `${nextName} <${nextEmail}> (${nextStatus})`,
  });

  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/users/:id/balance', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const { direction, amount, reason } = req.body as {
    direction?: 'credit' | 'debit';
    amount?: number;
    reason?: string;
  };
  const reqLang: 'en' | 'ar' = req.headers['x-app-lang'] === 'en' ? 'en' : 'ar';

  if (direction !== 'credit' && direction !== 'debit') {
    res.status(400).json({ error: reqLang === 'ar' ? 'نوع العملية غير صالح.' : 'Invalid adjustment direction.' });
    return;
  }

  const targetUser = db
    .prepare('SELECT id, role, full_name, student_wallet_balance FROM users WHERE id = ?')
    .get(targetId) as { id: number; role: string; full_name: string; student_wallet_balance: number } | undefined;

  if (!targetUser || (targetUser.role !== 'student' && targetUser.role !== 'teacher')) {
    res.status(404).json({
      error:
        reqLang === 'ar'
          ? 'يمكن تعديل الرصيد لحسابات الطلاب والمعلمين فقط.'
          : 'Balance adjustments are only supported for student and teacher accounts.',
    });
    return;
  }

  const cleanReason =
    String(reason || '').trim() ||
    (direction === 'credit'
      ? (reqLang === 'ar' ? 'إضافة رصيد من الإدارة' : 'Administrative wallet credit')
      : (reqLang === 'ar' ? 'خصم رصيد من الإدارة' : 'Administrative wallet deduction'));

  let txResult: { balanceBefore: number; balanceAfter: number; delta: number };
  try {
    txResult = db.transaction(() => {
      let currentBalance = 0;
      if (targetUser.role === 'student') {
        const fresh = db.prepare('SELECT student_wallet_balance FROM users WHERE id = ?').get(targetId) as {
          student_wallet_balance: number;
        };
        currentBalance = roundMoney(Number(fresh.student_wallet_balance || 0));
      } else {
        const ledgerRow = db
          .prepare(
            "SELECT COALESCE(SUM(net_earnings), 0) as total FROM teacher_earnings_ledger WHERE teacher_id = ? AND balance_bucket = 'available' AND eligibility_status = 'eligible'"
          )
          .get(targetId) as { total: number };
        const teacherRow = db.prepare('SELECT manual_balance_adjustment FROM teachers WHERE user_id = ?').get(targetId) as
          | { manual_balance_adjustment: number }
          | undefined;
        currentBalance = roundMoney(
          Math.max(0, Number(ledgerRow.total || 0) + Number(teacherRow?.manual_balance_adjustment || 0))
        );
      }

      const check = validateWalletAdjustment({
        currentBalance,
        direction,
        amount: Number(amount),
      });
      if (!check.ok) {
        throw new Error(reqLang === 'ar' ? check.errorAr : check.errorEn);
      }

      if (targetUser.role === 'student') {
        db.prepare('UPDATE users SET student_wallet_balance = ? WHERE id = ?').run(check.nextBalance, targetId);
      } else {
        db.prepare('UPDATE teachers SET manual_balance_adjustment = manual_balance_adjustment + ? WHERE user_id = ?').run(
          check.delta,
          targetId
        );
      }

      const txType = direction === 'credit' ? 'admin_credit' : 'admin_debit';
      const absAmount = roundMoney(Math.abs(check.delta));
      db.prepare(`
        INSERT INTO wallet_transactions (user_id, wallet_scope, tx_type, amount, balance_before, balance_after, reason, actor_id, related_ref)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        targetId,
        targetUser.role,
        txType,
        absAmount,
        currentBalance,
        check.nextBalance,
        cleanReason,
        req.user!.id,
        `ADM-${Date.now().toString().slice(-6)}`
      );

      db.prepare(`
        INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
        VALUES (?, ?, ?, ?, ?, 'finance')
      `).run(
        targetId,
        direction === 'credit' ? 'Wallet Balance Credited' : 'Wallet Balance Deducted',
        direction === 'credit' ? 'تمت إضافة رصيد إلى حسابك' : 'تم خصم رصيد من حسابك',
        `${direction === 'credit' ? '+' : '-'}${absAmount} EGP (${cleanReason}). New balance: ${check.nextBalance} EGP.`,
        `${direction === 'credit' ? '+' : '-'}${absAmount} ج.م (${cleanReason}). الرصيد الحالي: ${check.nextBalance} ج.م.`
      );

      return { balanceBefore: currentBalance, balanceAfter: check.nextBalance, delta: check.delta };
    })();
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to adjust balance.' });
    return;
  }

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: direction === 'credit' ? 'ADMIN_BALANCE_CREDIT' : 'ADMIN_BALANCE_DEBIT',
    entityType: 'user_wallet',
    entityId: String(targetId),
    previousValue: String(txResult.balanceBefore),
    newValue: String(txResult.balanceAfter),
    reason: cleanReason,
  });

  res.json({
    ok: true,
    userId: targetId,
    role: targetUser.role,
    balanceBefore: txResult.balanceBefore,
    balanceAfter: txResult.balanceAfter,
  });
});

adminFinanceRouter.post('/api/admin/users/:id/reset-password', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const userRow = db.prepare('SELECT id, email, full_name, role FROM users WHERE id = ?').get(targetId) as
    | { id: number; email: string; full_name: string; role: string }
    | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const { newPassword, generateTemporary, revokeSessions } = req.body as {
    newPassword?: string;
    generateTemporary?: boolean;
    revokeSessions?: boolean;
  };

  let finalPassword = '';
  if (generateTemporary) {
    finalPassword = generateTemporaryPassword(12);
  } else {
    const check = validatePasswordStrength(String(newPassword || ''));
    if (!check.ok) {
      res.status(400).json({ error: check.error || 'Invalid password.' });
      return;
    }
    finalPassword = String(newPassword);
  }

  const shouldRevoke = revokeSessions !== false;
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(finalPassword), targetId);
    if (shouldRevoke) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }
  });
  tx();

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: generateTemporary ? 'ADMIN_PASSWORD_RESET_TEMP' : 'ADMIN_PASSWORD_CHANGED',
    entityType: 'user',
    entityId: String(targetId),
    newValue: `${userRow.role}:${userRow.email} (sessionsRevoked=${shouldRevoke})`,
  });

  res.json({
    ok: true,
    temporaryPassword: generateTemporary ? finalPassword : null,
    sessionsRevoked: shouldRevoke,
  });
});

adminFinanceRouter.delete('/api/admin/users/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user!.id) {
    res.status(400).json({ error: 'Cannot delete the currently signed-in administrator account.' });
    return;
  }

  const userRow = db.prepare('SELECT id, email, full_name, role FROM users WHERE id = ?').get(targetId) as
    | { id: number; email: string; full_name: string; role: string }
    | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const hasFinancialRefs =
    (db.prepare('SELECT COUNT(*) as c FROM payments WHERE student_id = ? OR teacher_id = ?').get(targetId, targetId) as { c: number }).c > 0 ||
    (db.prepare('SELECT COUNT(*) as c FROM teacher_earnings_ledger WHERE student_id = ? OR teacher_id = ?').get(targetId, targetId) as { c: number }).c > 0 ||
    (db.prepare('SELECT COUNT(*) as c FROM payouts WHERE teacher_id = ? OR transfer_operator_id = ? OR verified_by = ?').get(targetId, targetId, targetId) as { c: number }).c > 0 ||
    (db.prepare('SELECT COUNT(*) as c FROM refunds WHERE student_id = ? OR reviewed_by = ?').get(targetId, targetId) as { c: number }).c > 0 ||
    (db.prepare('SELECT COUNT(*) as c FROM settlement_batches WHERE prepared_by = ? OR approved_by = ?').get(targetId, targetId) as { c: number }).c > 0;

  if (hasFinancialRefs) {
    res.status(409).json({
      error: 'Account has immutable financial payment/ledger records and cannot be deleted; suspend it instead.',
    });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare('UPDATE support_tickets SET assigned_to = NULL WHERE assigned_to = ?').run(targetId);
    db.prepare('UPDATE cms_pages SET updated_by = NULL WHERE updated_by = ?').run(targetId);
    db.prepare('UPDATE cms_versions SET created_by = NULL WHERE created_by = ?').run(targetId);
    db.prepare('UPDATE media_assets SET uploaded_by = NULL WHERE uploaded_by = ?').run(targetId);
    db.prepare('UPDATE financial_config SET updated_by = NULL WHERE updated_by = ?').run(targetId);
    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  });
  tx();

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'ADMIN_DELETED_USER',
    entityType: 'user',
    entityId: String(targetId),
    previousValue: `${userRow.role}:${userRow.full_name} <${userRow.email}>`,
  });

  res.json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/users/:id/status', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const { status, subRole, reason } = req.body as { status?: string; subRole?: string; reason?: string };
  const prev = db.prepare('SELECT status, sub_role FROM users WHERE id = ?').get(targetId) as { status: string; sub_role: string | null } | undefined;
  if (!prev) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (status && ['active', 'pending', 'suspended'].includes(status)) {
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, targetId);
  }
  if (subRole !== undefined) {
    db.prepare('UPDATE users SET sub_role = ? WHERE id = ?').run(subRole, targetId);
  }
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'USER_STATUS_CHANGED',
    entityType: 'user',
    entityId: String(targetId),
    previousValue: `${prev.status}:${prev.sub_role ?? ''}`,
    newValue: `${status ?? prev.status}:${subRole ?? prev.sub_role ?? ''}`,
    reason: reason ?? '',
  });
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/teachers/:id/verify', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const tid = Number(req.params.id);
  const { decision, notes, minRateLimit, maxRateLimit } = req.body as {
    decision?: 'approved' | 'rejected' | 'docs_requested';
    notes?: string;
    minRateLimit?: number;
    maxRateLimit?: number;
  };
  if (!decision || !['approved', 'rejected', 'docs_requested'].includes(decision)) {
    res.status(400).json({ error: 'Valid verification decision is required.' });
    return;
  }

  db.prepare(`
    UPDATE teachers
    SET verification_status = ?,
        verification_notes = ?,
        min_rate_limit = COALESCE(?, min_rate_limit),
        max_rate_limit = COALESCE(?, max_rate_limit)
    WHERE user_id = ?
  `).run(decision, notes ?? '', minRateLimit ?? null, maxRateLimit ?? null, tid);

  if (decision === 'approved') {
    db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(tid);
  }

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'TEACHER_VERIFICATION_DECISION',
    entityType: 'teacher',
    entityId: String(tid),
    newValue: decision,
    reason: notes ?? '',
  });
  res.json({ ok: true });
});

// Subjects, Stages, Grades, Bookings, Reviews, Subscriptions, Parent Links, Support
adminFinanceRouter.get('/api/admin/operations', requireAuth, requireRole('admin'), (_req, res) => {
  const subjects = db.prepare('SELECT * FROM subjects ORDER BY id ASC').all();
  const stages = db.prepare('SELECT * FROM stages ORDER BY sort_order ASC').all();
  const grades = db.prepare('SELECT g.*, s.name_en as stage_name_en, s.name_ar as stage_name_ar FROM grades g JOIN stages s ON s.id = g.stage_id ORDER BY g.stage_id ASC, g.sort_order ASC').all();
  const subjectRequests = db
    .prepare('SELECT sr.*, u.full_name as teacher_name FROM subject_requests sr JOIN users u ON u.id = sr.teacher_id ORDER BY sr.created_at DESC')
    .all();
  const bookings = db
    .prepare(`
      SELECT b.*, su.full_name as student_name, tu.full_name as teacher_name, sub.name_en as subject_en, sub.name_ar as subject_ar, l.room_id
      FROM bookings b
      JOIN users su ON su.id = b.student_id
      JOIN users tu ON tu.id = b.teacher_id
      JOIN subjects sub ON sub.id = b.subject_id
      LEFT JOIN lessons l ON l.id = b.lesson_id
      ORDER BY b.created_at DESC
    `)
    .all();
  const reviews = db
    .prepare('SELECT r.*, su.full_name as student_name, tu.full_name as teacher_name FROM reviews r JOIN users su ON su.id = r.student_id JOIN users tu ON tu.id = r.teacher_id ORDER BY r.created_at DESC')
    .all();
  const subscriptions = db.prepare('SELECT * FROM subscriptions ORDER BY id ASC').all();
  const tickets = db
    .prepare('SELECT t.*, u.full_name as user_name, u.role as user_role FROM support_tickets t JOIN users u ON u.id = t.user_id ORDER BY t.created_at DESC')
    .all();

  res.json({ subjects, stages, grades, subjectRequests, bookings, reviews, subscriptions, tickets });
});

adminFinanceRouter.post('/api/admin/subjects', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { nameEn, nameAr, category, descriptionEn, descriptionAr } = req.body as Record<string, string>;
  if (!nameEn?.trim() || !nameAr?.trim()) {
    res.status(400).json({ error: 'English and Arabic subject names are required.' });
    return;
  }
  db.prepare('INSERT INTO subjects (name_en, name_ar, category, description_en, description_ar, active) VALUES (?, ?, ?, ?, ?, 1)').run(
    nameEn.trim(),
    nameAr.trim(),
    category || 'Core',
    descriptionEn || '',
    descriptionAr || ''
  );
  res.status(201).json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/subjects/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { nameEn, nameAr, category, active } = req.body as {
    nameEn?: string;
    nameAr?: string;
    category?: string;
    active?: boolean;
  };
  db.prepare(`
    UPDATE subjects
    SET name_en = COALESCE(?, name_en),
        name_ar = COALESCE(?, name_ar),
        category = COALESCE(?, category),
        active = COALESCE(?, active)
    WHERE id = ?
  `).run(
    nameEn !== undefined ? nameEn.trim() : null,
    nameAr !== undefined ? nameAr.trim() : null,
    category !== undefined ? category.trim() : null,
    typeof active === 'boolean' ? (active ? 1 : 0) : null,
    id
  );
  res.json({ ok: true });
});

adminFinanceRouter.delete('/api/admin/subjects/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const refs = (db.prepare('SELECT COUNT(*) as c FROM bookings WHERE subject_id = ?').get(id) as { c: number }).c;
  if (refs > 0) {
    res.status(409).json({ error: 'Subject is referenced by existing bookings; deactivate it instead.' });
    return;
  }
  db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/stages', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { nameEn, nameAr, descriptionEn, descriptionAr, sortOrder } = req.body as Record<string, unknown>;
  if (!String(nameEn || '').trim() || !String(nameAr || '').trim()) {
    res.status(400).json({ error: 'Stage names (EN & AR) are required.' });
    return;
  }
  db.prepare(
    'INSERT INTO stages (name_en, name_ar, description_en, description_ar, sort_order, active) VALUES (?, ?, ?, ?, ?, 1)'
  ).run(
    String(nameEn).trim(),
    String(nameAr).trim(),
    String(descriptionEn || ''),
    String(descriptionAr || ''),
    Number(sortOrder) || 10
  );
  res.status(201).json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/stages/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { nameEn, nameAr, descriptionEn, descriptionAr, active } = req.body as {
    nameEn?: string;
    nameAr?: string;
    descriptionEn?: string;
    descriptionAr?: string;
    active?: boolean;
  };
  db.prepare(`
    UPDATE stages
    SET name_en = COALESCE(?, name_en),
        name_ar = COALESCE(?, name_ar),
        description_en = COALESCE(?, description_en),
        description_ar = COALESCE(?, description_ar),
        active = COALESCE(?, active)
    WHERE id = ?
  `).run(
    nameEn ?? null,
    nameAr ?? null,
    descriptionEn ?? null,
    descriptionAr ?? null,
    typeof active === 'boolean' ? (active ? 1 : 0) : null,
    id
  );
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/grades', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { stageId, nameEn, nameAr, sortOrder } = req.body as Record<string, unknown>;
  if (!Number(stageId) || !String(nameEn || '').trim() || !String(nameAr || '').trim()) {
    res.status(400).json({ error: 'Stage ID and grade names are required.' });
    return;
  }
  db.prepare('INSERT INTO grades (stage_id, name_en, name_ar, sort_order) VALUES (?, ?, ?, ?)').run(
    Number(stageId),
    String(nameEn).trim(),
    String(nameAr).trim(),
    Number(sortOrder) || 10
  );
  res.status(201).json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/grades/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { stageId, nameEn, nameAr } = req.body as { stageId?: number; nameEn?: string; nameAr?: string };
  db.prepare(`
    UPDATE grades
    SET stage_id = COALESCE(?, stage_id),
        name_en = COALESCE(?, name_en),
        name_ar = COALESCE(?, name_ar)
    WHERE id = ?
  `).run(stageId ?? null, nameEn ?? null, nameAr ?? null, id);
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/parent-links', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { parentId, studentId } = req.body as { parentId?: number; studentId?: number };
  const stu = db.prepare('SELECT user_id, student_code FROM students WHERE user_id = ?').get(Number(studentId)) as
    | { user_id: number; student_code: string }
    | undefined;
  const par = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'parent'").get(Number(parentId));
  if (!stu || !par) {
    res.status(400).json({ error: 'Valid parent and student accounts are required.' });
    return;
  }
  db.prepare(`
    INSERT INTO parent_children (parent_id, student_id, student_code, status, verified_at)
    VALUES (?, ?, ?, 'verified', datetime('now'))
    ON CONFLICT(parent_id, student_id) DO UPDATE SET status = 'verified', verified_at = datetime('now')
  `).run(Number(parentId), Number(studentId), stu.student_code);

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'ADMIN_LINKED_PARENT_STUDENT',
    entityType: 'parent_children',
    entityId: `${parentId}:${studentId}`,
  });
  res.status(201).json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/parent-links/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { status } = req.body as { status?: 'verified' | 'pending' | 'unlinked' };
  if (!status || !['verified', 'pending', 'unlinked'].includes(status)) {
    res.status(400).json({ error: 'Valid link status required.' });
    return;
  }
  db.prepare("UPDATE parent_children SET status = ?, verified_at = CASE WHEN ? = 'verified' THEN datetime('now') ELSE verified_at END WHERE id = ?").run(
    status,
    status,
    id
  );
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/subject-requests/:id/review', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { status } = req.body as { status?: 'approved' | 'rejected' };
  const sr = db.prepare('SELECT * FROM subject_requests WHERE id = ?').get(Number(req.params.id)) as
    | { id: number; teacher_id: number; subject_name: string; stage_id: number | null }
    | undefined;
  if (!sr || !status) {
    res.status(400).json({ error: 'Invalid request.' });
    return;
  }
  db.prepare('UPDATE subject_requests SET status = ? WHERE id = ?').run(status, sr.id);
  if (status === 'approved') {
    const newSubId = db
      .prepare('INSERT INTO subjects (name_en, name_ar, category, active) VALUES (?, ?, ?, 1)')
      .run(sr.subject_name, sr.subject_name, 'Elective').lastInsertRowid as number;
    db.prepare('INSERT INTO teacher_subjects (teacher_id, subject_id, stage_id) VALUES (?, ?, ?)').run(
      sr.teacher_id,
      newSubId,
      sr.stage_id ?? 3
    );
  }
  res.json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/bookings/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { bookingStatus, lessonDate, startTime } = req.body as { bookingStatus?: string; lessonDate?: string; startTime?: string };
  const prev = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as
    | { id: number; lesson_date: string; start_time: string; booking_status: string; payment_status: string }
    | undefined;
  if (!prev) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if ((bookingStatus === 'confirmed' || bookingStatus === 'completed') && prev.payment_status !== 'paid') {
    res.status(409).json({ error: 'Cannot confirm or complete an unpaid booking without verified payment.' });
    return;
  }
  if (bookingStatus === 'cancelled') {
    db.prepare("UPDATE bookings SET booking_status = 'cancelled' WHERE id = ?").run(id);
    triggerBookingWhatsAppNotifications(id, 'cancelled');
  } else if (bookingStatus && ['confirmed', 'completed', 'rescheduled', 'disputed'].includes(bookingStatus) && !lessonDate) {
    db.prepare('UPDATE bookings SET booking_status = ? WHERE id = ?').run(bookingStatus, id);
  } else if (lessonDate && startTime) {
    db.prepare("UPDATE bookings SET booking_status = 'rescheduled', lesson_date = ?, start_time = ? WHERE id = ?").run(
      lessonDate,
      startTime,
      id
    );
    triggerBookingWhatsAppNotifications(id, 'rescheduled', {
      oldSchedule: `${prev.lesson_date} ${prev.start_time}`,
      newSchedule: `${lessonDate} ${startTime}`,
    });
  }
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'BOOKING_ADMIN_UPDATE',
    entityType: 'booking',
    entityId: String(id),
    previousValue: `${prev.booking_status} ${prev.lesson_date} ${prev.start_time}`,
    newValue: `${bookingStatus ?? prev.booking_status} ${lessonDate ?? prev.lesson_date} ${startTime ?? prev.start_time}`,
  });
  res.json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/reviews/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { status, comment } = req.body as { status?: string; comment?: string };
  db.prepare(`
    UPDATE reviews
    SET status = COALESCE(?, status),
        comment = COALESCE(?, comment)
    WHERE id = ?
  `).run(status && ['approved', 'hidden', 'pending'].includes(status) ? status : null, comment ?? null, id);
  res.json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/support/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { status, resolution } = req.body as { status?: string; resolution?: string };
  db.prepare("UPDATE support_tickets SET status = COALESCE(?, status), resolution = COALESCE(?, resolution), updated_at = datetime('now') WHERE id = ?").run(
    status || null,
    resolution || null,
    Number(req.params.id)
  );
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/subscriptions', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { nameEn, nameAr, price, durationDays, features } = req.body as Record<string, unknown>;
  db.prepare('INSERT INTO subscriptions (name_en, name_ar, price, duration_days, features_json, active) VALUES (?, ?, ?, ?, ?, 1)').run(
    String(nameEn || 'Plan'),
    String(nameAr || 'باقة'),
    Number(price) || 199,
    Number(durationDays) || 30,
    JSON.stringify(Array.isArray(features) ? features : ['Full platform access'])
  );
  res.status(201).json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/subscriptions/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { nameEn, nameAr, price, durationDays, active } = req.body as {
    nameEn?: string;
    nameAr?: string;
    price?: number;
    durationDays?: number;
    active?: boolean;
  };
  db.prepare(`
    UPDATE subscriptions
    SET name_en = COALESCE(?, name_en),
        name_ar = COALESCE(?, name_ar),
        price = COALESCE(?, price),
        duration_days = COALESCE(?, duration_days),
        active = COALESCE(?, active)
    WHERE id = ?
  `).run(
    nameEn ?? null,
    nameAr ?? null,
    price ?? null,
    durationDays ?? null,
    typeof active === 'boolean' ? (active ? 1 : 0) : null,
    id
  );
  res.json({ ok: true });
});

// ==================== VISUAL CMS, FEATURE FLAGS, MEDIA, ROLES, SETTINGS & AUDIT ====================

adminFinanceRouter.get('/api/admin/cms', requireAuth, requireRole('admin'), (_req, res) => {
  const pages = db.prepare('SELECT * FROM cms_pages ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  const versions = db.prepare('SELECT * FROM cms_versions ORDER BY id DESC LIMIT 40').all();
  const flags = db.prepare('SELECT * FROM feature_flags ORDER BY key ASC').all();
  const media = db.prepare('SELECT * FROM media_assets ORDER BY id DESC').all();
  const roles = db.prepare('SELECT * FROM admin_roles ORDER BY id ASC').all();
  const settingsRow = db.prepare("SELECT value_json FROM platform_settings WHERE key = 'general'").get() as { value_json: string } | undefined;

  res.json({
    pages: pages.map((p) => ({
      ...p,
      draft: JSON.parse(String(p.draft_json)),
      published: JSON.parse(String(p.published_json)),
    })),
    versions,
    flags,
    media,
    roles,
    settings: settingsRow ? JSON.parse(settingsRow.value_json) : {},
  });
});

adminFinanceRouter.put('/api/admin/cms/:target/draft', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const target = req.params.target;
  const { draft } = req.body as { draft?: Record<string, unknown> };
  if (!draft) {
    res.status(400).json({ error: 'Draft payload is required.' });
    return;
  }
  db.prepare("UPDATE cms_pages SET draft_json = ?, status = 'draft', updated_by = ?, updated_at = datetime('now') WHERE target = ?").run(
    JSON.stringify(draft),
    req.user!.id,
    target
  );
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'CMS_DRAFT_SAVED',
    entityType: 'cms_page',
    entityId: target,
  });
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/cms/:target/publish', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const target = req.params.target;
  const { draft, note } = req.body as { draft?: Record<string, unknown>; note?: string };
  const page = db.prepare('SELECT * FROM cms_pages WHERE target = ?').get(target) as
    | { id: number; version: number; draft_json: string }
    | undefined;
  if (!page) {
    res.status(404).json({ error: 'CMS target not found.' });
    return;
  }
  const contentJson = draft ? JSON.stringify(draft) : page.draft_json;
  const nextVersion = page.version + 1;

  db.prepare(`
    UPDATE cms_pages
    SET draft_json = ?, published_json = ?, status = 'published', version = ?, updated_by = ?, published_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
  `).run(contentJson, contentJson, nextVersion, req.user!.id, page.id);

  db.prepare('INSERT INTO cms_versions (page_id, version, content_json, created_by, note) VALUES (?, ?, ?, ?, ?)').run(
    page.id,
    nextVersion,
    contentJson,
    req.user!.id,
    note || `Published v${nextVersion}`
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'CMS_PUBLISHED',
    entityType: 'cms_page',
    entityId: target,
    newValue: `v${nextVersion}`,
  });
  res.json({ ok: true, version: nextVersion });
});

adminFinanceRouter.post('/api/admin/cms/:target/restore/:versionId', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const ver = db.prepare('SELECT * FROM cms_versions WHERE id = ?').get(Number(req.params.versionId)) as
    | { id: number; page_id: number; version: number; content_json: string }
    | undefined;
  if (!ver) {
    res.status(404).json({ error: 'Version not found.' });
    return;
  }
  db.prepare("UPDATE cms_pages SET draft_json = ?, published_json = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
    ver.content_json,
    ver.content_json,
    req.user!.id,
    ver.page_id
  );
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'CMS_VERSION_RESTORED',
    entityType: 'cms_page',
    entityId: req.params.target,
    newValue: `Restored v${ver.version}`,
  });
  res.json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/feature-flags/:key', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { enabled, maintenanceMsgEn, maintenanceMsgAr } = req.body as {
    enabled?: boolean;
    maintenanceMsgEn?: string;
    maintenanceMsgAr?: string;
  };
  db.prepare(`
    UPDATE feature_flags
    SET enabled = COALESCE(?, enabled),
        maintenance_msg_en = COALESCE(?, maintenance_msg_en),
        maintenance_msg_ar = COALESCE(?, maintenance_msg_ar),
        updated_at = datetime('now')
    WHERE key = ?
  `).run(
    typeof enabled === 'boolean' ? (enabled ? 1 : 0) : null,
    maintenanceMsgEn ?? null,
    maintenanceMsgAr ?? null,
    req.params.key
  );
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'FEATURE_FLAG_TOGGLED',
    entityType: 'feature_flag',
    entityId: req.params.key,
    newValue: String(enabled),
  });
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/media', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { title, category, url, mimeType } = req.body as Record<string, string>;
  if (!title?.trim() || !url?.trim()) {
    res.status(400).json({ error: 'Title and URL are required.' });
    return;
  }
  db.prepare('INSERT INTO media_assets (title, category, url, mime_type, uploaded_by) VALUES (?, ?, ?, ?, ?)').run(
    title.trim(),
    category || 'general',
    url.trim(),
    mimeType || 'image/jpeg',
    req.user!.id
  );
  res.status(201).json({ ok: true });
});

adminFinanceRouter.delete('/api/admin/media/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(Number(req.params.id)) as
    | { id: number; referenced_by: string }
    | undefined;
  if (!asset) {
    res.status(404).json({ error: 'Asset not found.' });
    return;
  }
  if (asset.referenced_by) {
    res.status(409).json({ error: `Cannot delete referenced media asset (${asset.referenced_by}). Replace references first.` });
    return;
  }
  db.prepare('DELETE FROM media_assets WHERE id = ?').run(asset.id);
  res.json({ ok: true });
});

adminFinanceRouter.put('/api/admin/roles/:id', requireAuth, requireRole('admin'), requireAdminPermission('manage_permissions'), (req: AuthedRequest, res) => {
  const { permissions } = req.body as { permissions?: string[] };
  if (!Array.isArray(permissions)) {
    res.status(400).json({ error: 'Permissions array required.' });
    return;
  }
  db.prepare('UPDATE admin_roles SET permissions_json = ? WHERE id = ?').run(JSON.stringify(permissions), Number(req.params.id));
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'ROLE_PERMISSIONS_UPDATED',
    entityType: 'admin_role',
    entityId: req.params.id,
    newValue: JSON.stringify(permissions),
  });
  res.json({ ok: true });
});

adminFinanceRouter.put('/api/admin/settings', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  db.prepare("UPDATE platform_settings SET value_json = ?, updated_at = datetime('now') WHERE key = 'general'").run(
    JSON.stringify(req.body)
  );
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'PLATFORM_SETTINGS_UPDATED',
    entityType: 'settings',
    entityId: 'general',
  });
  res.json({ ok: true });
});

adminFinanceRouter.get('/api/admin/audit-logs', requireAuth, requireRole('admin'), (_req, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 150').all();
  res.json({ logs });
});

// ==================== FINANCIAL MANAGEMENT, SETTLEMENTS, PAYOUTS & RECONCILIATION ====================

adminFinanceRouter.get('/api/admin/finance/overview', requireAuth, requireRole('admin'), (_req, res) => {
  const config = db.prepare('SELECT * FROM financial_config WHERE id = 1').get();
  const payments = db
    .prepare(`
      SELECT p.*, b.booking_ref, su.full_name as student_name, tu.full_name as teacher_name
      FROM payments p
      JOIN bookings b ON b.id = p.booking_id
      JOIN users su ON su.id = p.student_id
      JOIN users tu ON tu.id = p.teacher_id
      ORDER BY p.created_at DESC
    `)
    .all();

  const ledger = db
    .prepare(`
      SELECT l.*, b.booking_ref, su.full_name as student_name, tu.full_name as teacher_name
      FROM teacher_earnings_ledger l
      JOIN bookings b ON b.id = l.booking_id
      JOIN users su ON su.id = l.student_id
      JOIN users tu ON tu.id = l.teacher_id
      ORDER BY l.created_at DESC
    `)
    .all();

  const batches = db
    .prepare(`
      SELECT sb.*, pu.full_name as prepared_by_name, au.full_name as approved_by_name
      FROM settlement_batches sb
      LEFT JOIN users pu ON pu.id = sb.prepared_by
      LEFT JOIN users au ON au.id = sb.approved_by
      ORDER BY sb.created_at DESC
    `)
    .all();

  const payouts = db
    .prepare(`
      SELECT po.*, tu.full_name as teacher_name, sb.batch_code, sb.approved_by as settlement_approved_by,
             ou.full_name as operator_name, vu.full_name as verifier_name
      FROM payouts po
      JOIN users tu ON tu.id = po.teacher_id
      JOIN settlement_batches sb ON sb.id = po.settlement_batch_id
      LEFT JOIN users ou ON ou.id = po.transfer_operator_id
      LEFT JOIN users vu ON vu.id = po.verified_by
      ORDER BY po.created_at DESC
    `)
    .all();

  const wallets = db
    .prepare('SELECT w.*, u.full_name as teacher_name FROM teacher_wallets w JOIN users u ON u.id = w.teacher_id ORDER BY w.updated_at DESC')
    .all();

  const refunds = db
    .prepare('SELECT r.*, b.booking_ref, u.full_name as student_name FROM refunds r JOIN bookings b ON b.id = r.booking_id JOIN users u ON u.id = r.student_id ORDER BY r.created_at DESC')
    .all();

  // Reconciliation check: compare successful Paymob payments vs ledger rows
  const unmatchedPayments = db
    .prepare(`
      SELECT p.id, p.paymob_tx_id, p.gross_amount
      FROM payments p
      LEFT JOIN teacher_earnings_ledger l ON l.payment_id = p.id
      WHERE p.status = 'success' AND l.id IS NULL
    `)
    .all();

  const referralConfig = getReferralConfigValue();
  const walletTransactions = db
    .prepare(`
      SELECT wt.*, u.full_name as user_name, au.full_name as actor_name
      FROM wallet_transactions wt
      JOIN users u ON u.id = wt.user_id
      LEFT JOIN users au ON au.id = wt.actor_id
      ORDER BY wt.id DESC LIMIT 60
    `)
    .all();

  res.json({ config, payments, ledger, batches, payouts, wallets, refunds, unmatchedPayments, referralConfig, walletTransactions });
});

adminFinanceRouter.get('/api/admin/referral/config', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ config: getReferralConfigValue() });
});

adminFinanceRouter.put('/api/admin/referral/config', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { pointsPerReferral, pointsPerEgp, minRedeemPoints } = req.body as Record<string, unknown>;
  const reqLang: 'en' | 'ar' = req.headers['x-app-lang'] === 'en' ? 'en' : 'ar';

  const nextCfg = {
    pointsPerReferral: Math.max(0, Math.floor(Number(pointsPerReferral))),
    pointsPerEgp: Math.max(1, Math.floor(Number(pointsPerEgp))),
    minRedeemPoints: Math.max(1, Math.floor(Number(minRedeemPoints) || 10)),
  };

  if (!Number.isFinite(nextCfg.pointsPerReferral) || !Number.isFinite(nextCfg.pointsPerEgp)) {
    res.status(400).json({
      error: reqLang === 'ar' ? 'يرجى إدخال أرقام صحيحة لإعدادات نقاط الإحالة.' : 'Valid integer values are required for referral points settings.',
    });
    return;
  }

  const prev = getReferralConfigValue();
  db.prepare("INSERT OR REPLACE INTO platform_settings (key, value_json, updated_at) VALUES ('referral_config', ?, datetime('now'))").run(
    JSON.stringify(nextCfg)
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'REFERRAL_CONFIG_UPDATED',
    entityType: 'platform_settings',
    entityId: 'referral_config',
    previousValue: JSON.stringify(prev),
    newValue: JSON.stringify(nextCfg),
  });

  res.json({ ok: true, config: nextCfg });
});

adminFinanceRouter.patch('/api/admin/finance/config', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { commissionRatePct, processingFeePct, minPayoutThreshold, holdingPeriodHours, reason } = req.body as Record<string, unknown>;
  const prev = db.prepare('SELECT * FROM financial_config WHERE id = 1').get();
  db.prepare(`
    UPDATE financial_config
    SET commission_rate_pct = COALESCE(?, commission_rate_pct),
        processing_fee_pct = COALESCE(?, processing_fee_pct),
        min_payout_threshold = COALESCE(?, min_payout_threshold),
        holding_period_hours = COALESCE(?, holding_period_hours),
        updated_by = ?,
        updated_at = datetime('now')
    WHERE id = 1
  `).run(
    typeof commissionRatePct === 'number' ? commissionRatePct : null,
    typeof processingFeePct === 'number' ? processingFeePct : null,
    typeof minPayoutThreshold === 'number' ? minPayoutThreshold : null,
    typeof holdingPeriodHours === 'number' ? holdingPeriodHours : null,
    req.user!.id
  );
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'FINANCIAL_CONFIG_UPDATED',
    entityType: 'financial_config',
    entityId: '1',
    previousValue: JSON.stringify(prev),
    newValue: JSON.stringify(req.body),
    reason: String(reason || 'Updated commission/fee policy (historical records preserved)'),
  });
  res.json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/finance/wallets/:teacherId/verify', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { verificationStatus } = req.body as { verificationStatus?: 'verified' | 'rejected' };
  db.prepare("UPDATE teacher_wallets SET verification_status = ?, updated_at = datetime('now') WHERE teacher_id = ?").run(
    verificationStatus === 'rejected' ? 'rejected' : 'verified',
    Number(req.params.teacherId)
  );
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'WALLET_VERIFICATION_UPDATED',
    entityType: 'teacher_wallet',
    entityId: req.params.teacherId,
    newValue: verificationStatus ?? 'verified',
  });
  res.json({ ok: true });
});

// Step 5 of Financial Workflow: Create Weekly Settlement Batch from eligible available earnings
adminFinanceRouter.post('/api/admin/finance/settlements/create', requireAuth, requireRole('admin'), requireAdminPermission('finance:prepare_batch'), (req: AuthedRequest, res) => {
  const { periodStart, periodEnd, notes } = req.body as { periodStart?: string; periodEnd?: string; notes?: string };
  const cfg = db.prepare('SELECT min_payout_threshold FROM financial_config WHERE id = 1').get() as { min_payout_threshold: number };

  const availableEntries = db
    .prepare(`
      SELECT l.id, l.teacher_id as teacherId, u.full_name as teacherName, l.gross_amount as grossAmount,
             l.platform_commission as platformCommission, l.payment_fee as paymentFee,
             l.net_earnings as netEarnings, l.balance_bucket as balanceBucket, l.eligibility_status as eligibilityStatus
      FROM teacher_earnings_ledger l
      JOIN users u ON u.id = l.teacher_id
      WHERE l.balance_bucket = 'available' AND l.eligibility_status = 'eligible'
    `)
    .all() as LedgerEntryInput[];

  const summary = buildSettlementBatchSummary(availableEntries, cfg.min_payout_threshold);
  if (summary.eligibleGroups.length === 0) {
    res.status(400).json({
      error: 'No eligible teacher balances meet the minimum payout threshold for a settlement batch.',
      excludedGroups: summary.excludedGroups,
    });
    return;
  }

  const batchCode = `STL-${new Date().getFullYear()}-W${Math.floor(10 + Math.random() * 89)}`;
  const pStart = periodStart || new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const pEnd = periodEnd || new Date().toISOString().slice(0, 10);

  const batchId = db.transaction(() => {
    const bId = db
      .prepare(`
        INSERT INTO settlement_batches (batch_code, period_start, period_end, status, total_gross, total_commission, total_fees, total_net, item_count, prepared_by, notes)
        VALUES (?, ?, ?, 'under_review', ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        batchCode,
        pStart,
        pEnd,
        summary.totalGross,
        summary.totalCommission,
        summary.totalFees,
        summary.totalNet,
        summary.eligibleGroups.reduce((s, g) => s + g.lessonCount, 0),
        req.user!.id,
        notes || ''
      ).lastInsertRowid as number;

    for (const grp of summary.eligibleGroups) {
      const wallet = db.prepare('SELECT * FROM teacher_wallets WHERE teacher_id = ?').get(grp.teacherId) as
        | { provider: string; wallet_number: string; account_holder: string }
        | undefined;
      const payoutRef = `PAY-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
      const payoutId = db
        .prepare(`
          INSERT INTO payouts (payout_ref, settlement_batch_id, teacher_id, wallet_provider, wallet_number, account_holder, amount, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
        `)
        .run(
          payoutRef,
          bId,
          grp.teacherId,
          wallet?.provider ?? 'Unconfigured',
          wallet?.wallet_number ?? '',
          wallet?.account_holder ?? grp.teacherName,
          grp.totalNet
        ).lastInsertRowid as number;

      const placeholders = grp.entryIds.map(() => '?').join(',');
      db.prepare(`
        UPDATE teacher_earnings_ledger
        SET balance_bucket = 'in_settlement', settlement_batch_id = ?, payout_id = ?
        WHERE id IN (${placeholders})
      `).run(bId, payoutId, ...grp.entryIds);
    }

    return bId;
  })();

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'SETTLEMENT_BATCH_CREATED',
    entityType: 'settlement_batch',
    entityId: batchCode,
    newValue: `${summary.totalNet} EGP across ${summary.eligibleGroups.length} teachers`,
  });

  res.status(201).json({ ok: true, batchId, batchCode, excludedGroups: summary.excludedGroups });
});

// Step 7: Settlement Approval
adminFinanceRouter.post('/api/admin/finance/settlements/:id/approve', requireAuth, requireRole('admin'), requireAdminPermission('finance:approve_settlement'), (req: AuthedRequest, res) => {
  const batchId = Number(req.params.id);
  const batch = db.prepare('SELECT * FROM settlement_batches WHERE id = ?').get(batchId) as
    | { id: number; batch_code: string; status: string; prepared_by: number | null }
    | undefined;
  if (!batch) {
    res.status(404).json({ error: 'Settlement batch not found.' });
    return;
  }
  if (batch.status !== 'under_review' && batch.status !== 'draft') {
    res.status(400).json({ error: 'Settlement batch is already processed.' });
    return;
  }
  db.prepare("UPDATE settlement_batches SET status = 'approved', approved_by = ?, approved_at = datetime('now') WHERE id = ?").run(
    req.user!.id,
    batchId
  );
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'SETTLEMENT_BATCH_APPROVED',
    entityType: 'settlement_batch',
    entityId: batch.batch_code,
    newValue: 'approved',
  });
  res.json({ ok: true });
});

// Step 8-9: Manual External Payout Execution (moves status to verification_required; NEVER directly to paid!)
adminFinanceRouter.post('/api/admin/finance/payouts/:id/execute', requireAuth, requireRole('admin'), requireAdminPermission('finance:execute_payout'), (req: AuthedRequest, res) => {
  const payoutId = Number(req.params.id);
  const { transferReference, evidenceUrl } = req.body as { transferReference?: string; evidenceUrl?: string };
  if (!transferReference?.trim()) {
    res.status(400).json({ error: 'External transfer reference is required.' });
    return;
  }
  const payout = db
    .prepare('SELECT po.*, sb.status as batch_status FROM payouts po JOIN settlement_batches sb ON sb.id = po.settlement_batch_id WHERE po.id = ?')
    .get(payoutId) as { id: number; payout_ref: string; status: string; batch_status: string } | undefined;

  if (!payout) {
    res.status(404).json({ error: 'Payout record not found.' });
    return;
  }
  if (payout.batch_status !== 'approved' && payout.batch_status !== 'completed') {
    res.status(400).json({ error: 'Settlement batch must be approved before executing external payouts.' });
    return;
  }

  db.prepare(`
    UPDATE payouts
    SET status = 'verification_required',
        transfer_reference = ?,
        evidence_url = ?,
        transfer_operator_id = ?,
        executed_at = datetime('now')
    WHERE id = ?
  `).run(transferReference.trim(), evidenceUrl?.trim() || 'transfer-receipt-uploaded.pdf', req.user!.id, payoutId);

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'EXTERNAL_PAYOUT_EXECUTED',
    entityType: 'payout',
    entityId: payout.payout_ref,
    newValue: `verification_required | Ref: ${transferReference.trim()}`,
    relatedTx: transferReference.trim(),
  });
  res.json({ ok: true, status: 'verification_required' });
});

// Step 10-11: Independent Payout Verification (separate reviewer marks PAID)
adminFinanceRouter.post('/api/admin/finance/payouts/:id/verify', requireAuth, requireRole('admin'), requireAdminPermission('finance:verify_payout'), (req: AuthedRequest, res) => {
  const payoutId = Number(req.params.id);
  const { nextStatus, notes, allowSuperAdminOverride } = req.body as {
    nextStatus?: 'paid' | 'rejected' | 'failed' | 'partial';
    notes?: string;
    allowSuperAdminOverride?: boolean;
  };

  const payout = db
    .prepare('SELECT po.*, sb.approved_by as settlement_approved_by FROM payouts po JOIN settlement_batches sb ON sb.id = po.settlement_batch_id WHERE po.id = ?')
    .get(payoutId) as
    | {
        id: number;
        payout_ref: string;
        settlement_batch_id: number;
        teacher_id: number;
        amount: number;
        status: string;
        transfer_operator_id: number | null;
        settlement_approved_by: number | null;
      }
    | undefined;

  if (!payout || !nextStatus) {
    res.status(400).json({ error: 'Payout and verification decision are required.' });
    return;
  }

  const check = validatePayoutStateTransition({
    currentStatus: payout.status,
    nextStatus,
    actorId: req.user!.id,
    transferOperatorId: allowSuperAdminOverride && req.user!.subRole === 'Super Admin' ? null : payout.transfer_operator_id,
    settlementApprovedBy: allowSuperAdminOverride && req.user!.subRole === 'Super Admin' ? null : payout.settlement_approved_by,
  });

  if (!check.ok) {
    res.status(403).json({ error: check.error });
    return;
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE payouts
      SET status = ?, verified_by = ?, verified_at = datetime('now'), verification_notes = ?
      WHERE id = ?
    `).run(nextStatus, req.user!.id, notes ?? '', payoutId);

    if (nextStatus === 'paid') {
      db.prepare("UPDATE teacher_earnings_ledger SET balance_bucket = 'paid' WHERE payout_id = ?").run(payoutId);
      const remaining = (
        db
          .prepare("SELECT COUNT(*) as c FROM payouts WHERE settlement_batch_id = ? AND status != 'paid'")
          .get(payout.settlement_batch_id) as { c: number }
      ).c;
      if (remaining === 0) {
        db.prepare("UPDATE settlement_batches SET status = 'completed' WHERE id = ?").run(payout.settlement_batch_id);
      }
      db.prepare(`
        INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
        VALUES (?, 'Payout Verified & Paid', 'تم تأكيد وصرف مستحقاتك', ?, ?, 'finance')
      `).run(
        payout.teacher_id,
        `Payout ${payout.payout_ref} (${payout.amount} EGP) has been verified and marked Paid.`,
        `تم التحقق من التحويل ${payout.payout_ref} بمبلغ ${payout.amount} ج.م واعتماده كمدفوع.`
      );
    }
  })();

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'PAYOUT_VERIFIED',
    entityType: 'payout',
    entityId: payout.payout_ref,
    previousValue: payout.status,
    newValue: nextStatus,
    reason: notes ?? '',
  });
  res.json({ ok: true, status: nextStatus });
});

adminFinanceRouter.post('/api/admin/finance/refunds/:id/process', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const refundId = Number(req.params.id);
  const { decision, notes } = req.body as { decision?: 'executed' | 'rejected'; notes?: string };
  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | { id: number; refund_ref: string; booking_id: number; payment_id: number; requested_amount: number }
    | undefined;
  if (!refund || !decision) {
    res.status(400).json({ error: 'Invalid refund request.' });
    return;
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE refunds
      SET status = ?, reviewed_by = ?, executed_at = CASE WHEN ? = 'executed' THEN datetime('now') ELSE NULL END, notes = ?
      WHERE id = ?
    `).run(decision, req.user!.id, decision, notes ?? '', refundId);

    if (decision === 'executed') {
      db.prepare("UPDATE payments SET status = 'refunded' WHERE id = ?").run(refund.payment_id);
      db.prepare("UPDATE bookings SET payment_status = 'refunded', booking_status = 'cancelled' WHERE id = ?").run(refund.booking_id);
      db.prepare("UPDATE teacher_earnings_ledger SET balance_bucket = 'reversed', eligibility_status = 'refunded' WHERE payment_id = ?").run(
        refund.payment_id
      );
    }
  })();

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.subRole ?? 'admin',
    action: 'REFUND_PROCESSED',
    entityType: 'refund',
    entityId: refund.refund_ref,
    newValue: decision,
    reason: notes ?? '',
  });
  res.json({ ok: true });
});

// ==================== WHATSAPP AI CONTROL CENTER & CLOUD WEBHOOK ====================

adminFinanceRouter.get('/api/admin/whatsapp/overview', requireAuth, requireRole('admin'), (_req, res) => {
  const config = db.prepare('SELECT * FROM whatsapp_config WHERE id = 1').get();
  const templates = db.prepare('SELECT * FROM whatsapp_templates ORDER BY id ASC').all();
  const kb = db.prepare('SELECT * FROM whatsapp_knowledge_base ORDER BY id DESC').all();
  const messages = db
    .prepare(`
      SELECT wm.*, u.full_name as user_name
      FROM whatsapp_messages wm
      LEFT JOIN users u ON u.id = wm.user_id
      ORDER BY wm.id DESC LIMIT 50
    `)
    .all();
  const reminders = db
    .prepare(`
      SELECT sr.*, u.full_name as user_name, b.booking_ref
      FROM scheduled_reminders sr
      JOIN users u ON u.id = sr.user_id
      LEFT JOIN bookings b ON b.id = sr.booking_id
      ORDER BY sr.id DESC LIMIT 40
    `)
    .all();
  res.json({ config, templates, kb, messages, reminders });
});

adminFinanceRouter.patch('/api/admin/whatsapp/config', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const body = req.body as Record<string, unknown>;
  db.prepare(`
    UPDATE whatsapp_config
    SET ai_enabled = COALESCE(?, ai_enabled),
        auto_booking = COALESCE(?, auto_booking),
        auto_daily_summary = COALESCE(?, auto_daily_summary),
        auto_24h = COALESCE(?, auto_24h),
        auto_60m = COALESCE(?, auto_60m),
        auto_cancel = COALESCE(?, auto_cancel),
        auto_reschedule = COALESCE(?, auto_reschedule),
        system_prompt = COALESCE(?, system_prompt),
        updated_at = datetime('now')
    WHERE id = 1
  `).run(
    typeof body.aiEnabled === 'boolean' ? (body.aiEnabled ? 1 : 0) : null,
    typeof body.autoBooking === 'boolean' ? (body.autoBooking ? 1 : 0) : null,
    typeof body.autoDailySummary === 'boolean' ? (body.autoDailySummary ? 1 : 0) : null,
    typeof body.auto24h === 'boolean' ? (body.auto24h ? 1 : 0) : null,
    typeof body.auto60m === 'boolean' ? (body.auto60m ? 1 : 0) : null,
    typeof body.autoCancel === 'boolean' ? (body.autoCancel ? 1 : 0) : null,
    typeof body.autoReschedule === 'boolean' ? (body.autoReschedule ? 1 : 0) : null,
    typeof body.systemPrompt === 'string' ? body.systemPrompt : null
  );
  res.json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/whatsapp/templates/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { bodyEn, bodyAr, enabled } = req.body as { bodyEn?: string; bodyAr?: string; enabled?: boolean };
  db.prepare('UPDATE whatsapp_templates SET body_en = COALESCE(?, body_en), body_ar = COALESCE(?, body_ar), enabled = COALESCE(?, enabled) WHERE id = ?').run(
    bodyEn ?? null,
    bodyAr ?? null,
    typeof enabled === 'boolean' ? (enabled ? 1 : 0) : null,
    Number(req.params.id)
  );
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/whatsapp/kb', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const { category, titleEn, titleAr, contentEn, contentAr } = req.body as Record<string, string>;
  if (!titleEn?.trim() || !contentEn?.trim()) {
    res.status(400).json({ error: 'Title and content are required.' });
    return;
  }
  db.prepare('INSERT INTO whatsapp_knowledge_base (category, title_en, title_ar, content_en, content_ar, active) VALUES (?, ?, ?, ?, ?, 1)').run(
    category || 'General',
    titleEn.trim(),
    titleAr?.trim() || titleEn.trim(),
    contentEn.trim(),
    contentAr?.trim() || contentEn.trim()
  );
  res.status(201).json({ ok: true });
});

adminFinanceRouter.delete('/api/admin/whatsapp/kb/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM whatsapp_knowledge_base WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

adminFinanceRouter.post('/api/admin/whatsapp/simulate-inbound', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
  const { phone, message } = req.body as { phone?: string; message?: string };
  if (!phone?.trim() || !message?.trim()) {
    res.status(400).json({ error: 'Phone number and message are required.' });
    return;
  }
  try {
    const result = await handleWhatsAppAiQuery({ phone: phone.trim(), message: message.trim() });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to process WhatsApp AI reply.',
    });
  }
});

adminFinanceRouter.post('/api/admin/whatsapp/retry/:id', requireAuth, requireRole('admin'), async (req: AuthedRequest, res) => {
  const msg = db.prepare('SELECT * FROM whatsapp_messages WHERE id = ?').get(Number(req.params.id)) as
    | { id: number; user_id: number | null; phone: string; role: string; body: string; template_key: string }
    | undefined;
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const result = await dispatchWhatsAppMessage({
    userId: msg.user_id,
    phone: msg.phone,
    role: msg.role,
    templateKey: msg.template_key,
    body: msg.body,
  });
  res.json(result);
});

// Official Meta WhatsApp Cloud API Webhook verification & inbound message handler
adminFinanceRouter.get('/api/webhooks/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || 'nexora-verify-cloud-api';
  if (mode === 'subscribe' && token === expectedToken) {
    res.status(200).send(String(challenge || ''));
    return;
  }
  res.sendStatus(403);
});

adminFinanceRouter.post('/api/webhooks/whatsapp', async (req, res) => {
  try {
    const entry = (req.body as { entry?: Array<{ changes?: Array<{ value?: { messages?: Array<{ from: string; text?: { body: string } }> } }> }> })
      ?.entry?.[0];
    const msg = entry?.changes?.[0]?.value?.messages?.[0];
    if (msg?.from && msg?.text?.body) {
      await handleWhatsAppAiQuery({ phone: `+${msg.from.replace(/[^0-9]/g, '')}`, message: msg.text.body });
    }
    res.sendStatus(200);
  } catch {
    res.sendStatus(200);
  }
});

// ==================== ANTI-CIRCUMVENTION SECURITY & MONITORING ====================

adminFinanceRouter.get('/api/admin/security/overview', requireAuth, requireRole('admin'), (_req, res) => {
  const config = getSecurityMonitoringConfig();
  const totalRow = db.prepare('SELECT COUNT(*) as c FROM security_violations').get() as { c: number };
  const openRow = db.prepare("SELECT COUNT(*) as c FROM security_violations WHERE review_status = 'open'").get() as { c: number };
  const criticalRow = db
    .prepare("SELECT COUNT(*) as c FROM security_violations WHERE severity IN ('high', 'critical')")
    .get() as { c: number };
  const restrictedRow = db
    .prepare("SELECT COUNT(*) as c FROM users WHERE messaging_restricted = 1 AND role != 'admin'")
    .get() as { c: number };

  const violations = db
    .prepare(`
      SELECT sv.id, sv.user_id as userId, sv.user_name as userName, sv.user_role as userRole,
             sv.surface, sv.severity, sv.categories_json as categoriesJson,
             sv.masked_excerpt as maskedExcerpt, sv.action_taken as actionTaken,
             sv.review_status as reviewStatus, sv.review_notes as reviewNotes,
             sv.reviewed_by as reviewedBy, sv.created_at as createdAt,
             u.email as userEmail, u.messaging_restricted as messagingRestricted
      FROM security_violations sv
      LEFT JOIN users u ON u.id = sv.user_id
      ORDER BY sv.created_at DESC, sv.id DESC
      LIMIT 100
    `)
    .all();

  const restrictedUsers = db
    .prepare(`
      SELECT id, full_name as fullName, email, role, created_at as createdAt,
             (SELECT COUNT(*) FROM security_violations sv WHERE sv.user_id = users.id AND sv.review_status != 'dismissed') as violationCount
      FROM users
      WHERE messaging_restricted = 1 AND role != 'admin'
      ORDER BY id DESC
    `)
    .all();

  res.json({
    config,
    stats: {
      total: totalRow.c,
      open: openRow.c,
      critical: criticalRow.c,
      restrictedUsers: restrictedRow.c,
    },
    violations,
    restrictedUsers,
  });
});

adminFinanceRouter.patch('/api/admin/security/config', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const body = req.body as { enabled?: boolean; autoRestrictThreshold?: number };
  const prev = getSecurityMonitoringConfig();
  const next = setSecurityMonitoringConfig({
    enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
    autoRestrictThreshold:
      typeof body.autoRestrictThreshold === 'number' ? body.autoRestrictThreshold : prev.autoRestrictThreshold,
  });

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'SECURITY_MONITOR_CONFIG_UPDATED',
    entityType: 'platform_settings',
    entityId: 'security_monitoring',
    previousValue: JSON.stringify(prev),
    newValue: JSON.stringify(next),
  });

  res.json({ ok: true, config: next });
});

adminFinanceRouter.patch('/api/admin/security/violations/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { reviewStatus, reviewNotes } = req.body as { reviewStatus?: string; reviewNotes?: string };
  const allowedStatuses = ['open', 'reviewed', 'dismissed', 'restricted'];
  if (!reviewStatus || !allowedStatuses.includes(reviewStatus)) {
    res.status(400).json({ error: 'Valid review status is required.' });
    return;
  }

  const existing = db.prepare('SELECT id, user_id, review_status FROM security_violations WHERE id = ?').get(id) as
    | { id: number; user_id: number; review_status: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Security violation record not found.' });
    return;
  }

  db.prepare(
    'UPDATE security_violations SET review_status = ?, review_notes = ?, reviewed_by = ? WHERE id = ?'
  ).run(reviewStatus, String(reviewNotes || '').trim(), req.user!.fullName, id);

  if (reviewStatus === 'restricted') {
    db.prepare("UPDATE users SET messaging_restricted = 1 WHERE id = ? AND role != 'admin'").run(existing.user_id);
  }

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'SECURITY_VIOLATION_REVIEWED',
    entityType: 'security_violation',
    entityId: String(id),
    previousValue: existing.review_status,
    newValue: reviewStatus,
  });

  res.json({ ok: true });
});

adminFinanceRouter.patch('/api/admin/security/users/:id/restriction', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const { restricted } = req.body as { restricted?: boolean };

  const target = db.prepare('SELECT id, full_name, role, messaging_restricted FROM users WHERE id = ?').get(targetId) as
    | { id: number; full_name: string; role: string; messaging_restricted: number }
    | undefined;
  if (!target || target.role === 'admin') {
    res.status(404).json({ error: 'Target user not found or cannot be restricted.' });
    return;
  }

  const nextVal = restricted ? 1 : 0;
  db.prepare('UPDATE users SET messaging_restricted = ? WHERE id = ?').run(nextVal, targetId);

  db.prepare(`
    INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
    VALUES (?, ?, ?, ?, ?, 'security')
  `).run(
    targetId,
    nextVal ? 'Messaging Restricted by Security Team' : 'Messaging Privileges Restored',
    nextVal ? 'تقييد المراسلة بواسطة إدارة الأمان' : 'إعادة تفعيل صلاحية المراسلة',
    nextVal
      ? 'Your messaging access has been restricted due to off-platform contact policy violations.'
      : 'Your messaging privileges have been restored. Please keep all communication inside NEXORA.',
    nextVal
      ? 'تم تقييد صلاحية المراسلة الخاصة بك لمخالفة سياسة منع التواصل خارج المنصة.'
      : 'تمت إعادة تفعيل صلاحية المراسلة الخاصة بك. يرجى الالتزام بالتواصل داخل منصة نيكسورا فقط.'
  );

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: nextVal ? 'SECURITY_USER_RESTRICTED' : 'SECURITY_USER_UNRESTRICTED',
    entityType: 'user',
    entityId: String(targetId),
    previousValue: String(target.messaging_restricted),
    newValue: String(nextVal),
  });

  res.json({ ok: true, messagingRestricted: Boolean(nextVal) });
});

// ==================== ADMIN LIVE AI & HUMAN CUSTOMER SUPPORT DESK ====================

adminFinanceRouter.get('/api/admin/support-chat/sessions', requireAuth, requireRole('admin'), (_req, res) => {
  const sessions = db
    .prepare(`
      SELECT s.id, s.session_key as sessionKey, s.user_id as userId, s.visitor_name as visitorName,
             s.visitor_role as visitorRole, s.lang, s.status, s.handoff_reason as handoffReason,
             s.assigned_admin_id as assignedAdminId, s.assigned_admin_name as assignedAdminName,
             s.human_joined_at as humanJoinedAt, s.last_message_at as lastMessageAt, s.created_at as createdAt,
             (SELECT body FROM support_chat_messages m WHERE m.session_id = s.id ORDER BY m.id DESC LIMIT 1) as lastMessage,
             (SELECT COUNT(*) FROM support_chat_messages m WHERE m.session_id = s.id) as messageCount
      FROM support_chat_sessions s
      ORDER BY
        CASE s.status
          WHEN 'waiting_human' THEN 0
          WHEN 'human_active' THEN 1
          WHEN 'ai_active' THEN 2
          ELSE 3
        END ASC,
        s.last_message_at DESC,
        s.id DESC
      LIMIT 100
    `)
    .all();

  const waitingCount = (
    db.prepare("SELECT COUNT(*) as c FROM support_chat_sessions WHERE status = 'waiting_human'").get() as { c: number }
  ).c;
  const activeHumanCount = (
    db.prepare("SELECT COUNT(*) as c FROM support_chat_sessions WHERE status = 'human_active'").get() as { c: number }
  ).c;

  res.json({ sessions, waitingCount, activeHumanCount });
});

adminFinanceRouter.get('/api/admin/support-chat/sessions/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const session = getSupportSessionById(id);
  if (!session) {
    res.status(404).json({ error: 'Support chat session not found.' });
    return;
  }
  const messages = getSupportMessages(id);
  res.json({ session, messages });
});

adminFinanceRouter.post('/api/admin/support-chat/sessions/:id/join', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const session = getSupportSessionById(id);
  if (!session) {
    res.status(404).json({ error: 'Support chat session not found.' });
    return;
  }

  db.prepare(`
    UPDATE support_chat_sessions
    SET status = 'human_active',
        assigned_admin_id = ?,
        assigned_admin_name = ?,
        human_joined_at = COALESCE(human_joined_at, datetime('now')),
        last_message_at = datetime('now')
    WHERE id = ?
  `).run(req.user!.id, req.user!.fullName, id);

  const joinMsg =
    session.lang === 'en'
      ? `${req.user!.fullName} from NEXORA Customer Support has joined the conversation.`
      : `انضم ${req.user!.fullName} من فريق خدمة عملاء نيكسورا إلى المحادثة الآن.`;

  insertSupportMessage({
    sessionId: id,
    senderType: 'system',
    senderName: session.lang === 'en' ? 'Customer Service' : 'خدمة العملاء',
    body: joinMsg,
  });

  const updated = getSupportSessionById(id)!;
  const waitingCount = (
    db.prepare("SELECT COUNT(*) as c FROM support_chat_sessions WHERE status = 'waiting_human'").get() as { c: number }
  ).c;

  broadcastSupportSessionEvent(id, {
    type: 'support:status',
    sessionId: id,
    session: updated,
  });
  broadcastSupportAdminAlert({
    type: 'support:admin_sync',
    sessionId: id,
    waitingCount,
    session: updated,
  });

  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'SUPPORT_ADMIN_JOINED_CHAT',
    entityType: 'support_chat_session',
    entityId: String(id),
  });

  res.json({ session: updated, messages: getSupportMessages(id) });
});

adminFinanceRouter.post('/api/admin/support-chat/sessions/:id/message', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { message } = req.body as { message?: string };
  if (!message?.trim()) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  const session = getSupportSessionById(id);
  if (!session) {
    res.status(404).json({ error: 'Support chat session not found.' });
    return;
  }

  if (session.status !== 'human_active') {
    db.prepare(`
      UPDATE support_chat_sessions
      SET status = 'human_active',
          assigned_admin_id = COALESCE(assigned_admin_id, ?),
          assigned_admin_name = CASE WHEN assigned_admin_name = '' THEN ? ELSE assigned_admin_name END,
          human_joined_at = COALESCE(human_joined_at, datetime('now'))
      WHERE id = ?
    `).run(req.user!.id, req.user!.fullName, id);
  }

  insertSupportMessage({
    sessionId: id,
    senderType: 'admin',
    senderName: req.user!.fullName,
    body: message.trim().slice(0, 2000),
  });

  const updated = getSupportSessionById(id)!;
  const waitingCount = (
    db.prepare("SELECT COUNT(*) as c FROM support_chat_sessions WHERE status = 'waiting_human'").get() as { c: number }
  ).c;
  broadcastSupportAdminAlert({
    type: 'support:admin_sync',
    sessionId: id,
    waitingCount,
    session: updated,
  });

  res.status(201).json({ session: updated, messages: getSupportMessages(id) });
});

adminFinanceRouter.post('/api/admin/support-chat/sessions/:id/status', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { status } = req.body as { status?: string };
  if (!status || !['ai_active', 'closed'].includes(status)) {
    res.status(400).json({ error: 'Status must be ai_active or closed.' });
    return;
  }

  const session = getSupportSessionById(id);
  if (!session) {
    res.status(404).json({ error: 'Support chat session not found.' });
    return;
  }

  db.prepare("UPDATE support_chat_sessions SET status = ?, last_message_at = datetime('now') WHERE id = ?").run(status, id);

  const note =
    status === 'closed'
      ? session.lang === 'en'
        ? 'This support conversation has been marked resolved by NEXORA Support. You can send a new message anytime to reopen.'
        : 'تم إنهاء المحادثة من قِبل فريق دعم نيكسورا. يمكنك إرسال رسالة جديدة في أي وقت لإعادة فتحها.'
      : session.lang === 'en'
        ? 'Conversation handed back to NEXORA Smart AI Assistant.'
        : 'تمت إعادة المحادثة إلى مساعد نيكسورا الذكي.';

  insertSupportMessage({
    sessionId: id,
    senderType: 'system',
    senderName: session.lang === 'en' ? 'Customer Service' : 'خدمة العملاء',
    body: note,
  });

  const updated = getSupportSessionById(id)!;
  const waitingCount = (
    db.prepare("SELECT COUNT(*) as c FROM support_chat_sessions WHERE status = 'waiting_human'").get() as { c: number }
  ).c;

  broadcastSupportSessionEvent(id, {
    type: 'support:status',
    sessionId: id,
    session: updated,
  });
  broadcastSupportAdminAlert({
    type: 'support:admin_sync',
    sessionId: id,
    waitingCount,
    session: updated,
  });

  res.json({ session: updated, messages: getSupportMessages(id) });
});

// ==================== ADMIN CHAT LOGS & MESSAGE MODERATION ====================

adminFinanceRouter.get('/api/admin/chat-logs', requireRole('admin'), (req: AuthedRequest, res) => {
  const channel = String(req.query.channel || 'all');
  const search = String(req.query.q || '').trim();
  const userId = Number(req.query.userId || 0);

  let sql = `
    SELECT m.*,
           su.full_name as sender_name, su.email as sender_email, su.role as sender_role, su.avatar_url as sender_avatar,
           ru.full_name as receiver_name, ru.email as receiver_email, ru.role as receiver_role
    FROM messages m
    JOIN users su ON su.id = m.sender_id
    LEFT JOIN users ru ON ru.id = m.receiver_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (channel === 'global') {
    sql += " AND m.channel_type = 'global_group'";
  } else if (channel === 'direct') {
    sql += " AND m.channel_type = 'direct'";
  }

  if (search) {
    sql += " AND (m.body LIKE ? OR su.full_name LIKE ? OR su.email LIKE ?)";
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  if (userId > 0) {
    sql += " AND (m.sender_id = ? OR m.receiver_id = ?)";
    params.push(userId, userId);
  }

  sql += ' ORDER BY m.created_at DESC LIMIT 150';

  const rows = db.prepare(sql).all(...params);
  res.json({ messages: rows });
});

adminFinanceRouter.delete('/api/admin/messages/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  db.prepare('UPDATE messages SET deleted_by_admin = 1 WHERE id = ?').run(id);
  broadcastChatDeleted(id);
  writeAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.fullName,
    actorRole: req.user!.role,
    action: 'DELETE_CHAT_MESSAGE',
    entityType: 'messages',
    entityId: String(id),
    reason: 'Deleted message from chat logs',
  });
  res.json({ ok: true });
});



