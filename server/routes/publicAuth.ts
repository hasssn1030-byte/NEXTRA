import { Router } from 'express';
import crypto from 'node:crypto';
import { db, hashPassword, verifyPassword, writeAuditLog } from '../db.ts';
import {
  createSession,
  setSessionCookie,
  clearSessionCookie,
  extractToken,
  getUserFromToken,
  requireAuth,
  type AuthedRequest,
} from '../auth.ts';
import { canRegisterFromIp, generateReferralCode, generateStudentCode, normalizeClientIp } from '../../src/lib/domain.ts';
import { inspectAndEnforceCommunication, pickLocalizedSecurityError } from '../securityMonitor.ts';
import {
  createOrResumeSupportSession,
  getSupportMessages,
  getSupportSessionByKey,
  processSupportChatMessage,
  triggerHumanHandoff,
} from '../supportAi.ts';

export const publicAuthRouter = Router();

function extractClientIp(req: { headers: Record<string, unknown>; ip?: string; socket?: { remoteAddress?: string } }): string {
  const forwarded = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'] : '';
  return normalizeClientIp(forwarded || req.ip || req.socket?.remoteAddress || '');
}

function getReferralConfig() {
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

// Public Website Bootstrap — strictly excludes private teacher profiles, prices, bookings, and admin paths
publicAuthRouter.get('/api/public/bootstrap', (_req, res) => {
  const cmsRow = db
    .prepare("SELECT target, slug, title_en, title_ar, status, version, published_json, published_at, updated_at FROM cms_pages WHERE target = 'public_website'")
    .get() as
    | {
        target: string;
        slug: string;
        title_en: string;
        title_ar: string;
        status: string;
        version: number;
        published_json: string;
        published_at: string;
        updated_at: string;
      }
    | undefined;

  const stages = db
    .prepare('SELECT id, name_en as nameEn, name_ar as nameAr, description_en as descriptionEn, description_ar as descriptionAr, image_url as imageUrl, sort_order as sortOrder, active FROM stages WHERE active = 1 ORDER BY sort_order ASC')
    .all();

  const grades = db
    .prepare('SELECT id, stage_id as stageId, name_en as nameEn, name_ar as nameAr, sort_order as sortOrder FROM grades ORDER BY sort_order ASC')
    .all();

  const subjects = db
    .prepare('SELECT id, name_en as nameEn, name_ar as nameAr, category, description_en as descriptionEn, description_ar as descriptionAr, icon_name as iconName, active FROM subjects WHERE active = 1 ORDER BY id ASC')
    .all();

  const flags = db
    .prepare('SELECT key, label_en as labelEn, label_ar as labelAr, enabled, maintenance_msg_en as maintenanceMsgEn, maintenance_msg_ar as maintenanceMsgAr FROM feature_flags')
    .all() as Array<{ key: string; labelEn: string; labelAr: string; enabled: number; maintenanceMsgEn: string; maintenanceMsgAr: string }>;

  const settingsRow = db.prepare("SELECT value_json FROM platform_settings WHERE key = 'general'").get() as { value_json: string } | undefined;

  const parsedCms = cmsRow ? JSON.parse(cmsRow.published_json) : { theme: {}, sections: [] };

  res.json({
    cms: {
      target: cmsRow?.target ?? 'public_website',
      titleEn: cmsRow?.title_en ?? 'NEXORA',
      titleAr: cmsRow?.title_ar ?? 'نيكسورا',
      version: cmsRow?.version ?? 1,
      ...parsedCms,
    },
    stages,
    grades,
    subjects,
    featureFlags: flags.map((f) => ({ ...f, enabled: Boolean(f.enabled) })),
    settings: settingsRow ? JSON.parse(settingsRow.value_json) : {},
  });
});

// Public contact form
publicAuthRouter.post('/api/public/contact', (req, res) => {
  const { name, email, subject, message } = req.body as Record<string, string>;
  if (!name?.trim() || !email?.trim() || !message?.trim()) {
    res.status(400).json({ error: 'Name, email, and message are required.' });
    return;
  }
  const ref = `INQ-${Date.now().toString().slice(-6)}`;
  writeAuditLog({
    actorId: null,
    actorName: name.trim(),
    actorRole: 'visitor',
    action: 'PUBLIC_CONTACT_INQUIRY',
    entityType: 'inquiry',
    entityId: ref,
    newValue: `${email.trim()} | ${subject || 'General'} | ${message.slice(0, 120)}`,
  });
  res.json({ ok: true, reference: ref, message: 'Inquiry received by NEXORA Support.' });
});

// Independent Role Registration (Student, Teacher, Parent)
publicAuthRouter.post('/api/auth/register', (req, res) => {
  const body = req.body as Record<string, unknown>;
  const role = String(body.role || '');
  const fullName = String(body.fullName || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim();
  const password = String(body.password || '');
  const preferredLang = body.preferredLang === 'en' ? 'en' : 'ar';
  const reqLang: 'en' | 'ar' = req.headers['x-app-lang'] === 'en' ? 'en' : preferredLang;

  if (!['student', 'teacher', 'parent'].includes(role)) {
    res.status(400).json({ error: reqLang === 'ar' ? 'نوع الحساب المحدد غير صالح.' : 'Invalid account type selected.' });
    return;
  }
  if (!fullName || !email || !phone || password.length < 8) {
    res.status(400).json({
      error:
        reqLang === 'ar'
          ? 'الاسم الكامل والبريد الإلكتروني ورقم الهاتف وكلمة مرور من 8 أحرف على الأقل مطلوبة.'
          : 'Full name, email, phone, and a password of at least 8 characters are required.',
    });
    return;
  }

  const flagKey = `${role}_registration`;
  const flag = db.prepare('SELECT enabled, maintenance_msg_en, maintenance_msg_ar FROM feature_flags WHERE key = ?').get(flagKey) as
    | { enabled: number; maintenance_msg_en: string; maintenance_msg_ar: string }
    | undefined;
  if (flag && !flag.enabled) {
    res.status(503).json({ error: reqLang === 'ar' ? flag.maintenance_msg_ar : flag.maintenance_msg_en });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({
      error: reqLang === 'ar' ? 'يوجد حساب مسجل بهذا البريد الإلكتروني بالفعل.' : 'An account with this email already exists.',
    });
    return;
  }

  const clientIp = extractClientIp(req);
  const existingIps = (
    db.prepare("SELECT registration_ip FROM users WHERE registration_ip != ''").all() as Array<{ registration_ip: string }>
  ).map((r) => r.registration_ip);
  const ipCheck = canRegisterFromIp(existingIps, clientIp);
  if (!ipCheck.ok) {
    res.status(409).json({
      code: 'IP_REGISTRATION_LIMIT',
      error: reqLang === 'ar' ? ipCheck.errorAr : ipCheck.errorEn,
    });
    return;
  }

  if (role === 'teacher' && !String(body.qualifications || '').trim()) {
    res.status(400).json({
      error: reqLang === 'ar' ? 'المؤهلات العلمية للمعلم مطلوبة للمراجعة.' : 'Teacher qualifications are required for verification.',
    });
    return;
  }

  const refInput = String(body.referralCode || '').trim().toUpperCase();
  const referrer = refInput
    ? (db
        .prepare("SELECT id, full_name FROM users WHERE referral_code = ? AND role = 'student' AND status = 'active'")
        .get(refInput) as { id: number; full_name: string } | undefined)
    : undefined;

  const passwordHash = hashPassword(password);
  const initialStatus = role === 'teacher' ? 'pending' : 'active';

  const userId = db.transaction(() => {
    const newId = db
      .prepare(`
        INSERT INTO users (
          email, phone, password_hash, role, full_name, status, preferred_lang,
          whatsapp_verified, whatsapp_consent, registration_ip, referred_by
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      `)
      .run(
        email,
        phone,
        passwordHash,
        role,
        fullName,
        initialStatus,
        preferredLang,
        body.whatsappConsent ? 1 : 0,
        ipCheck.normalizedIp,
        referrer ? referrer.id : null
      )
      .lastInsertRowid as number;

    if (role === 'student') {
      const stageId = Number(body.stageId) || 1;
      const gradeId = Number(body.gradeId) || 1;
      const countRow = db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number };
      const studentCode = generateStudentCode(countRow.c + 1);
      db.prepare('INSERT INTO students (user_id, student_code, stage_id, grade_id, bio) VALUES (?, ?, ?, ?, ?)').run(
        newId,
        studentCode,
        stageId,
        gradeId,
        ''
      );
      const myRefCode = generateReferralCode(newId);
      db.prepare('UPDATE users SET referral_code = ? WHERE id = ?').run(myRefCode, newId);
    } else if (role === 'teacher') {
      const qualifications = String(body.qualifications || '').trim();
      const experienceYears = Math.max(0, Number(body.experienceYears) || 1);
      const bio = String(body.bio || '').trim();
      const subjectIds = Array.isArray(body.subjectIds) ? body.subjectIds.map(Number).filter(Boolean) : [];
      const stageId = Number(body.stageId) || 3;
      const certificateName = String(body.certificateName || 'Academic_Certificate.pdf').trim();

      db.prepare(`
        INSERT INTO teachers (user_id, bio, qualifications, experience_years, verification_status, verification_docs_json)
        VALUES (?, ?, ?, ?, 'pending', ?)
      `).run(
        newId,
        bio,
        qualifications,
        experienceYears,
        JSON.stringify([{ name: certificateName, status: 'pending_review' }])
      );

      for (const subId of subjectIds) {
        db.prepare('INSERT INTO teacher_subjects (teacher_id, subject_id, stage_id) VALUES (?, ?, ?)').run(
          newId,
          subId,
          stageId
        );
      }
      db.prepare('INSERT INTO teacher_wallets (teacher_id, account_holder) VALUES (?, ?)').run(newId, fullName);
    } else if (role === 'parent') {
      db.prepare('INSERT INTO parents (user_id, address) VALUES (?, ?)').run(newId, String(body.address || ''));
    }

    if (referrer && referrer.id !== newId) {
      const refCfg = getReferralConfig();
      const pts = refCfg.pointsPerReferral;
      if (pts > 0) {
        db.prepare('UPDATE users SET points_balance = points_balance + ? WHERE id = ?').run(pts, referrer.id);
        db.prepare(
          'INSERT INTO referral_events (referrer_user_id, referred_user_id, referral_code, points_awarded) VALUES (?, ?, ?, ?)'
        ).run(referrer.id, newId, refInput, pts);
        db.prepare(`
          INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
          VALUES (?, 'Referral Bonus Points Earned', 'حصلت على نقاط ترويجية جديدة', ?, ?, 'referral')
        `).run(
          referrer.id,
          `You earned ${pts} points because ${fullName} joined using your referral link.`,
          `حصلت على ${pts} نقطة ترويجية لتسجيل ${fullName} عبر رابطك الخاص.`
        );
      }
    }

    return newId;
  })();

  writeAuditLog({
    actorId: userId,
    actorName: fullName,
    actorRole: role,
    action: 'USER_REGISTERED',
    entityType: 'user',
    entityId: String(userId),
    newValue: `${role}:${email}${referrer ? ` (ref:${refInput})` : ''}`,
  });

  const token = createSession(userId, req.ip, req.headers['user-agent']);
  setSessionCookie(res, token);

  res.status(201).json({
    token,
    role,
    redirectTo: `/${role}`,
    pendingVerification: role === 'teacher',
  });
});

// Standard login for Student, Teacher, Parent
publicAuthRouter.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  const reqLang: 'en' | 'ar' = req.headers['x-app-lang'] === 'en' ? 'en' : 'ar';
  if (!email?.trim() || !password) {
    res.status(400).json({
      error: reqLang === 'ar' ? 'البريد الإلكتروني وكلمة المرور مطلوبان.' : 'Email and password are required.',
    });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail) as
    | {
        id: number;
        email: string;
        password_hash: string;
        role: 'student' | 'teacher' | 'parent' | 'admin';
        sub_role: string | null;
        full_name: string;
        status: string;
      }
    | undefined;

  if (!user || user.role === 'admin' || !verifyPassword(password, user.password_hash)) {
    db.prepare('INSERT INTO login_history (user_id, email, role, status, ip) VALUES (?, ?, ?, ?, ?)').run(
      user?.id ?? null,
      normalizedEmail,
      user?.role ?? 'unknown',
      'failed',
      req.ip ?? ''
    );
    res.status(401).json({
      error: reqLang === 'ar' ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Invalid email or password.',
    });
    return;
  }

  if (user.status === 'suspended') {
    res.status(403).json({
      error: reqLang === 'ar' ? 'تم إيقاف هذا الحساب من قبل الإدارة.' : 'This account has been suspended by administration.',
    });
    return;
  }

  db.prepare('INSERT INTO login_history (user_id, email, role, status, ip) VALUES (?, ?, ?, ?, ?)').run(
    user.id,
    user.email,
    user.role,
    'success',
    req.ip ?? ''
  );

  writeAuditLog({
    actorId: user.id,
    actorName: user.full_name,
    actorRole: user.role,
    action: 'USER_LOGIN',
    entityType: 'user',
    entityId: String(user.id),
  });

  const token = createSession(user.id, req.ip, req.headers['user-agent']);
  setSessionCookie(res, token);

  res.json({
    token,
    role: user.role,
    redirectTo: `/${user.role}`,
  });
});

// Explicit non-admin demo persona preview login (Student, Teacher, Parent only)
publicAuthRouter.post('/api/auth/demo-session', (req, res) => {
  const { role } = req.body as { role?: string };
  const emailMap: Record<string, string> = {
    student: 'sara.student@nexora.edu',
    teacher: 'dr.tariq@nexora.edu',
    parent: 'nadia.parent@nexora.edu',
  };
  const targetEmail = role ? emailMap[role] : undefined;
  if (!targetEmail) {
    res.status(400).json({ error: 'Invalid demo persona role.' });
    return;
  }
  const user = db.prepare('SELECT id, role, full_name FROM users WHERE email = ?').get(targetEmail) as
    | { id: number; role: string; full_name: string }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'Demo persona unavailable.' });
    return;
  }
  const token = createSession(user.id, req.ip, req.headers['user-agent']);
  setSessionCookie(res, token);
  res.json({ token, role: user.role, redirectTo: `/${user.role}` });
});

publicAuthRouter.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.sessionToken) {
    const hash = crypto.createHash('sha256').update(req.sessionToken).digest('hex');
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

publicAuthRouter.post('/api/auth/recover', (req, res) => {
  const { email } = req.body as { email?: string };
  if (!email?.trim()) {
    res.status(400).json({ error: 'Please provide your registered email.' });
    return;
  }
  // Never reveal account existence publicly
  res.json({
    ok: true,
    message: 'If an account matches this email, password recovery instructions have been dispatched.',
  });
});

publicAuthRouter.get('/api/auth/me', (req: AuthedRequest, res) => {
  const u = getUserFromToken(extractToken(req));
  if (!u || u.status === 'suspended') {
    const flags = db
      .prepare('SELECT key, label_en as labelEn, label_ar as labelAr, enabled, maintenance_msg_en as maintenanceMsgEn, maintenance_msg_ar as maintenanceMsgAr FROM feature_flags')
      .all() as Array<{ key: string; enabled: number }>;
    res.json({
      user: null,
      appCms: null,
      featureFlags: flags.map((f) => ({ ...f, enabled: Boolean(f.enabled) })),
    });
    return;
  }
  const row = db
    .prepare(`
      SELECT id, email, phone, role, sub_role as subRole, full_name as fullName, avatar_url as avatarUrl,
             status, mfa_enabled as mfaEnabled, preferred_lang as preferredLang,
             whatsapp_verified as whatsappVerified, whatsapp_consent as whatsappConsent,
             whatsapp_daily_summary as whatsappDailySummary, whatsapp_daily_time as whatsappDailyTime,
             quiet_hours_start as quietHoursStart, quiet_hours_end as quietHoursEnd,
             messaging_restricted as messagingRestricted,
             student_wallet_balance as studentWalletBalance,
             points_balance as pointsBalance,
             referral_code as referralCode
      FROM users WHERE id = ?
    `)
    .get(u.id) as Record<string, unknown>;

  let extra: Record<string, unknown> = {};
  if (u.role === 'student') {
    const st = db
      .prepare(`
        SELECT s.student_code as studentCode, s.stage_id as stageId, s.grade_id as gradeId, s.bio,
               st.name_en as stageNameEn, st.name_ar as stageNameAr, g.name_en as gradeNameEn, g.name_ar as gradeNameAr
        FROM students s
        LEFT JOIN stages st ON st.id = s.stage_id
        LEFT JOIN grades g ON g.id = s.grade_id
        WHERE s.user_id = ?
      `)
      .get(u.id) as Record<string, unknown> | undefined;
    extra = st ?? {};
  } else if (u.role === 'teacher') {
    const tc = db
      .prepare(`
        SELECT bio, qualifications, experience_years as experienceYears, languages, intro_video_url as introVideoUrl,
               verification_status as verificationStatus, avg_rating as avgRating, review_count as reviewCount,
               individual_rate as individualRate, group_rate as groupRate, lesson_duration_min as lessonDurationMin,
               min_rate_limit as minRateLimit, max_rate_limit as maxRateLimit,
               manual_balance_adjustment as manualBalanceAdjustment
        FROM teachers WHERE user_id = ?
      `)
      .get(u.id) as Record<string, unknown> | undefined;
    extra = tc ?? {};
  } else if (u.role === 'parent') {
    const pr = db
      .prepare('SELECT address FROM parents WHERE user_id = ?')
      .get(u.id) as Record<string, unknown> | undefined;
    extra = pr ?? { address: '' };
  }

  const targetMap: Record<string, string> = {
    student: 'student_app',
    teacher: 'teacher_app',
    parent: 'parent_app',
  };
  let appCms = null;
  if (targetMap[u.role]) {
    const cms = db.prepare('SELECT published_json FROM cms_pages WHERE target = ?').get(targetMap[u.role]) as
      | { published_json: string }
      | undefined;
    appCms = cms ? JSON.parse(cms.published_json) : null;
  }

  const flags = db
    .prepare('SELECT key, label_en as labelEn, label_ar as labelAr, enabled, maintenance_msg_en as maintenanceMsgEn, maintenance_msg_ar as maintenanceMsgAr FROM feature_flags')
    .all() as Array<{ key: string; enabled: number }>;

  res.json({
    user: {
      ...row,
      mfaEnabled: Boolean(row.mfaEnabled),
      whatsappVerified: Boolean(row.whatsappVerified),
      whatsappConsent: Boolean(row.whatsappConsent),
      whatsappDailySummary: Boolean(row.whatsappDailySummary),
      messagingRestricted: Boolean(row.messagingRestricted),
      permissions: u.permissions,
      ...extra,
    },
    appCms,
    featureFlags: flags.map((f) => ({ ...f, enabled: Boolean(f.enabled) })),
  });
});

publicAuthRouter.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
  const u = req.user!;
  const body = req.body as Record<string, unknown>;

  const updates: string[] = [];
  const params: unknown[] = [];

  if (typeof body.fullName === 'string' && body.fullName.trim()) {
    const check = inspectAndEnforceCommunication({
      userId: u.id,
      userName: u.fullName,
      userRole: u.role,
      surface: 'profile_name',
      texts: [body.fullName],
      skipRestrictionCheck: true,
    });
    if (!check.allowed) {
      res.status(403).json({
        code: 'OFF_PLATFORM_BLOCKED',
        error: pickLocalizedSecurityError(check, req.headers['x-app-lang'], u.preferredLang),
      });
      return;
    }
    updates.push('full_name = ?');
    params.push(body.fullName.trim());
  }
  if (typeof body.phone === 'string' && body.phone.trim()) {
    updates.push('phone = ?');
    params.push(body.phone.trim());
  }
  if (body.preferredLang === 'en' || body.preferredLang === 'ar') {
    updates.push('preferred_lang = ?');
    params.push(body.preferredLang);
  }
  if (typeof body.mfaEnabled === 'boolean') {
    updates.push('mfa_enabled = ?');
    params.push(body.mfaEnabled ? 1 : 0);
  }
  if (typeof body.whatsappConsent === 'boolean') {
    updates.push('whatsapp_consent = ?');
    params.push(body.whatsappConsent ? 1 : 0);
  }
  if (typeof body.whatsappDailySummary === 'boolean') {
    updates.push('whatsapp_daily_summary = ?');
    params.push(body.whatsappDailySummary ? 1 : 0);
  }
  if (typeof body.whatsappDailyTime === 'string') {
    updates.push('whatsapp_daily_time = ?');
    params.push(body.whatsappDailyTime);
  }
  if (typeof body.quietHoursStart === 'string' || body.quietHoursStart === null) {
    updates.push('quiet_hours_start = ?');
    params.push(body.quietHoursStart);
  }
  if (typeof body.quietHoursEnd === 'string' || body.quietHoursEnd === null) {
    updates.push('quiet_hours_end = ?');
    params.push(body.quietHoursEnd);
  }

  let roleUpdated = false;
  if (u.role === 'student') {
    const hasStage = body.stageId !== undefined && Number(body.stageId) > 0;
    const hasGrade = body.gradeId !== undefined && Number(body.gradeId) > 0;
    const hasBio = typeof body.bio === 'string';
    if (hasBio && body.bio && String(body.bio).trim()) {
      const bioCheck = inspectAndEnforceCommunication({
        userId: u.id,
        userName: u.fullName,
        userRole: u.role,
        surface: 'student_profile_bio',
        texts: [String(body.bio)],
        skipRestrictionCheck: true,
      });
      if (!bioCheck.allowed) {
        res.status(403).json({
          code: 'OFF_PLATFORM_BLOCKED',
          error: pickLocalizedSecurityError(bioCheck, req.headers['x-app-lang'], u.preferredLang),
        });
        return;
      }
    }
    if (hasStage || hasGrade || hasBio) {
      db.prepare(`
        UPDATE students
        SET stage_id = COALESCE(?, stage_id),
            grade_id = COALESCE(?, grade_id),
            bio = COALESCE(?, bio)
        WHERE user_id = ?
      `).run(
        hasStage ? Number(body.stageId) : null,
        hasGrade ? Number(body.gradeId) : null,
        hasBio ? String(body.bio).trim() : null,
        u.id
      );
      roleUpdated = true;
    }
  } else if (u.role === 'parent' && typeof body.address === 'string') {
    if (body.address.trim()) {
      const addrCheck = inspectAndEnforceCommunication({
        userId: u.id,
        userName: u.fullName,
        userRole: u.role,
        surface: 'parent_profile_address',
        texts: [body.address],
        skipRestrictionCheck: true,
      });
      if (!addrCheck.allowed) {
        res.status(403).json({
          code: 'OFF_PLATFORM_BLOCKED',
          error: pickLocalizedSecurityError(addrCheck, req.headers['x-app-lang'], u.preferredLang),
        });
        return;
      }
    }
    db.prepare(`
      INSERT INTO parents (user_id, address)
      VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET address = excluded.address
    `).run(u.id, body.address.trim());
    roleUpdated = true;
  }

  if (updates.length > 0) {
    params.push(u.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }

  if (updates.length > 0 || roleUpdated) {
    writeAuditLog({
      actorId: u.id,
      actorName: u.fullName,
      actorRole: u.role,
      action: 'PROFILE_UPDATED',
      entityType: 'user',
      entityId: String(u.id),
    });
  }

  res.json({ ok: true });
});

publicAuthRouter.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const u = req.user!;
  const body = (req.body || {}) as {
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  };
  const headerLang = req.headers['x-app-lang'];
  const lang: 'en' | 'ar' =
    headerLang === 'en' || headerLang === 'ar'
      ? headerLang
      : u.preferredLang === 'en'
        ? 'en'
        : 'ar';

  const currentPassword = String(body.currentPassword || '');
  const newPassword = String(body.newPassword || '');
  const confirmPassword = String(body.confirmPassword || '');

  if (!currentPassword || !newPassword || !confirmPassword) {
    res.status(400).json({
      error:
        lang === 'ar'
          ? 'يرجى إدخال كلمة المرور الحالية والجديدة وتأكيدها.'
          : 'Current password, new password, and confirmation are required.',
    });
    return;
  }

  if (newPassword.length < 8) {
    res.status(400).json({
      error:
        lang === 'ar'
          ? 'يجب أن لا تقل كلمة المرور الجديدة عن 8 أحرف.'
          : 'New password must be at least 8 characters long.',
    });
    return;
  }

  if (newPassword !== confirmPassword) {
    res.status(400).json({
      error:
        lang === 'ar'
          ? 'كلمة المرور الجديدة وتأكيدها غير متطابقين.'
          : 'New password and confirmation do not match.',
    });
    return;
  }

  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(u.id) as
    | { password_hash: string }
    | undefined;

  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(401).json({
      error:
        lang === 'ar' ? 'كلمة المرور الحالية غير صحيحة.' : 'Current password is incorrect.',
    });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), u.id);

  writeAuditLog({
    actorId: u.id,
    actorName: u.fullName,
    actorRole: u.role,
    action: 'PASSWORD_CHANGED',
    entityType: 'user',
    entityId: String(u.id),
  });

  res.json({ ok: true });
});

// ==================== PLATFORM SMART AI SUPPORT CHAT & HUMAN HANDOFF ====================

function resolveOptionalSupportUser(req: AuthedRequest) {
  const token = extractToken(req);
  return token ? getUserFromToken(token) : null;
}

publicAuthRouter.post('/api/support-chat/session', (req: AuthedRequest, res) => {
  const user = resolveOptionalSupportUser(req);
  const body = (req.body || {}) as { sessionKey?: string; lang?: string };
  const headerLang = req.headers['x-app-lang'];
  const lang: 'en' | 'ar' =
    body.lang === 'en' || body.lang === 'ar'
      ? body.lang
      : headerLang === 'en' || headerLang === 'ar'
        ? headerLang
        : user?.preferredLang === 'en'
          ? 'en'
          : 'ar';

  const result = createOrResumeSupportSession({
    sessionKey: body.sessionKey,
    user: user ? { id: user.id, fullName: user.fullName, role: user.role, preferredLang: user.preferredLang } : null,
    lang,
  });

  res.json(result);
});

publicAuthRouter.get('/api/support-chat/session', (req: AuthedRequest, res) => {
  const user = resolveOptionalSupportUser(req);
  const sessionKey = String(req.query.sessionKey || req.headers['x-support-session'] || '').trim();
  if (!sessionKey) {
    res.status(400).json({ error: 'Support session key is required.' });
    return;
  }

  const session = getSupportSessionByKey(sessionKey);
  if (!session) {
    res.status(404).json({ error: 'Support session not found.' });
    return;
  }
  if (session.userId && (!user || (user.id !== session.userId && user.role !== 'admin'))) {
    res.status(403).json({ error: 'Not authorized to access this support session.' });
    return;
  }

  res.json({ session, messages: getSupportMessages(session.id) });
});

publicAuthRouter.post('/api/support-chat/message', async (req: AuthedRequest, res) => {
  const user = resolveOptionalSupportUser(req);
  const body = (req.body || {}) as { sessionKey?: string; message?: string; lang?: string };
  const sessionKey = String(body.sessionKey || req.headers['x-support-session'] || '').trim();
  const messageText = String(body.message || '').trim();
  const lang: 'en' | 'ar' =
    body.lang === 'en' || body.lang === 'ar'
      ? body.lang
      : req.headers['x-app-lang'] === 'en'
        ? 'en'
        : 'ar';

  if (!sessionKey || !messageText) {
    res.status(400).json({
      error: lang === 'ar' ? 'يرجى كتابة الرسالة قبل الإرسال.' : 'Please enter a message before sending.',
    });
    return;
  }

  const session = getSupportSessionByKey(sessionKey);
  if (!session) {
    res.status(404).json({ error: lang === 'ar' ? 'تعذر العثور على جلسة الدعم.' : 'Support session not found.' });
    return;
  }
  if (session.userId && (!user || (user.id !== session.userId && user.role !== 'admin'))) {
    res.status(403).json({ error: lang === 'ar' ? 'غير مصرح بالوصول لهذه المحادثة.' : 'Unauthorized support session.' });
    return;
  }

  try {
    const result = await processSupportChatMessage({
      sessionId: session.id,
      messageBody: messageText.slice(0, 2000),
      lang,
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر الاتصال بخدمة المساعد الذكي حالياً.'
            : 'Failed to reach AI support service.',
    });
  }
});

publicAuthRouter.post('/api/support-chat/handoff', (req: AuthedRequest, res) => {
  const user = resolveOptionalSupportUser(req);
  const body = (req.body || {}) as { sessionKey?: string; reason?: string; lang?: string };
  const sessionKey = String(body.sessionKey || req.headers['x-support-session'] || '').trim();
  const lang: 'en' | 'ar' =
    body.lang === 'en' || body.lang === 'ar'
      ? body.lang
      : req.headers['x-app-lang'] === 'en'
        ? 'en'
        : 'ar';

  if (!sessionKey) {
    res.status(400).json({ error: 'Support session key is required.' });
    return;
  }

  const session = getSupportSessionByKey(sessionKey);
  if (!session) {
    res.status(404).json({ error: 'Support session not found.' });
    return;
  }
  if (session.userId && (!user || (user.id !== session.userId && user.role !== 'admin'))) {
    res.status(403).json({ error: 'Unauthorized support session.' });
    return;
  }

  const reason =
    String(body.reason || '').trim() ||
    (lang === 'ar' ? 'طلب العميل التحدث مع خدمة العملاء البشرية' : 'User requested live human customer support');

  const handoff = triggerHumanHandoff({
    sessionId: session.id,
    reason,
    lang,
  });

  res.json({
    session: handoff.session,
    messages: getSupportMessages(session.id),
  });
});

