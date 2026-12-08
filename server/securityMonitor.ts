import { db, writeAuditLog } from './db.ts';
import { detectOffPlatformContact, type ViolationCategory, type ViolationSeverity } from '../src/lib/antiCircumvention.ts';

export type MonitoringSurface =
  | 'direct_message'
  | 'global_chat'
  | 'classroom_chat'
  | 'classroom_whiteboard'
  | 'classroom_file'
  | 'teacher_profile'
  | 'lesson_details'
  | 'homework'
  | 'material'
  | 'review'
  | 'profile_name'
  | 'student_profile_bio'
  | 'parent_profile_address';

export interface SecurityViolationAlertPayload {
  id: number;
  userId: number;
  userName: string;
  userRole: string;
  surface: MonitoringSurface;
  severity: ViolationSeverity;
  categories: ViolationCategory[];
  maskedExcerpt: string;
  actionTaken: 'blocked' | 'restricted';
  createdAt: string;
}

let violationBroadcaster: ((alert: SecurityViolationAlertPayload) => void) | null = null;

export function setSecurityViolationBroadcaster(fn: (alert: SecurityViolationAlertPayload) => void): void {
  violationBroadcaster = fn;
}

export interface SecurityMonitoringConfig {
  enabled: boolean;
  autoRestrictThreshold: number;
}

export interface EnforcementResult {
  allowed: boolean;
  restricted?: boolean;
  autoRestricted?: boolean;
  violationId?: number;
  severity?: ViolationSeverity;
  categories?: ViolationCategory[];
  errorEn?: string;
  errorAr?: string;
}

export function getSecurityMonitoringConfig(): SecurityMonitoringConfig {
  const row = db
    .prepare("SELECT value_json FROM platform_settings WHERE key = 'security_monitoring'")
    .get() as { value_json: string } | undefined;
  if (!row) {
    return { enabled: true, autoRestrictThreshold: 3 };
  }
  try {
    const parsed = JSON.parse(row.value_json) as { enabled?: boolean; autoRestrictThreshold?: number };
    return {
      enabled: parsed.enabled !== false,
      autoRestrictThreshold: Math.max(1, Math.min(20, Number(parsed.autoRestrictThreshold) || 3)),
    };
  } catch {
    return { enabled: true, autoRestrictThreshold: 3 };
  }
}

export function setSecurityMonitoringConfig(cfg: SecurityMonitoringConfig): SecurityMonitoringConfig {
  const normalized: SecurityMonitoringConfig = {
    enabled: Boolean(cfg.enabled),
    autoRestrictThreshold: Math.max(1, Math.min(20, Math.round(Number(cfg.autoRestrictThreshold) || 3))),
  };
  db.prepare(`
    INSERT INTO platform_settings (key, value_json, updated_at)
    VALUES ('security_monitoring', ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')
  `).run(JSON.stringify(normalized));
  return normalized;
}

export function isUserMessagingRestricted(userId: number): boolean {
  const row = db
    .prepare('SELECT messaging_restricted FROM users WHERE id = ?')
    .get(userId) as { messaging_restricted: number } | undefined;
  return Boolean(row?.messaging_restricted);
}

export function inspectAndEnforceCommunication(params: {
  userId: number;
  userName: string;
  userRole: string;
  surface: MonitoringSurface;
  texts: Array<string | null | undefined>;
  allowEducationalUrls?: boolean;
  skipRestrictionCheck?: boolean;
}): EnforcementResult {
  const cfg = getSecurityMonitoringConfig();

  const restrictedSurfaces: MonitoringSurface[] = ['direct_message', 'global_chat', 'classroom_chat', 'classroom_file', 'classroom_whiteboard', 'review'];
  if (!params.skipRestrictionCheck && restrictedSurfaces.includes(params.surface) && isUserMessagingRestricted(params.userId)) {
    return {
      allowed: false,
      restricted: true,
      errorEn:
        'Your messaging privileges are temporarily restricted by NEXORA Security due to repeated off-platform contact violations. Please contact support.',
      errorAr:
        'تم تقييد صلاحية المراسلة الخاصة بك مؤقتاً بواسطة نظام الأمان لتكرار محاولات مشاركة بيانات التواصل خارج المنصة. يرجى مراجعة الدعم.',
    };
  }

  if (!cfg.enabled || params.userRole === 'admin') {
    return { allowed: true };
  }

  const combinedText = params.texts
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .join(' | ');

  if (!combinedText) {
    return { allowed: true };
  }

  const detection = detectOffPlatformContact(combinedText, {
    allowEducationalUrls: Boolean(params.allowEducationalUrls),
  });

  if (!detection.blocked) {
    return { allowed: true };
  }

  const currentStrikes = (
    db
      .prepare("SELECT COUNT(*) as c FROM security_violations WHERE user_id = ? AND review_status != 'dismissed'")
      .get(params.userId) as { c: number }
  ).c;

  const newTotalStrikes = currentStrikes + 1;
  const shouldRestrict = newTotalStrikes >= cfg.autoRestrictThreshold;
  const actionTaken = shouldRestrict ? 'restricted' : 'blocked';

  const violationId = db
    .prepare(`
      INSERT INTO security_violations (user_id, user_name, user_role, surface, severity, categories_json, masked_excerpt, action_taken, review_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      params.userId,
      params.userName,
      params.userRole,
      params.surface,
      detection.severity,
      JSON.stringify(detection.categories),
      detection.maskedExcerpt,
      actionTaken,
      shouldRestrict ? 'restricted' : 'open'
    ).lastInsertRowid as number;

  if (shouldRestrict) {
    db.prepare('UPDATE users SET messaging_restricted = 1 WHERE id = ?').run(params.userId);
    db.prepare(`
      INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
      VALUES (?, 'Messaging Restricted — Security Policy', 'تقييد المراسلة — مخالفة سياسة الأمان', ?, ?, 'security')
    `).run(
      params.userId,
      'Your messaging privileges have been automatically restricted after multiple attempts to share off-platform contact details.',
      'تم تقييد صلاحية المراسلة تلقائياً بعد تكرار محاولات مشاركة وسائل تواصل خارج منصة نيكسورا.'
    );
  } else {
    db.prepare(`
      INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category)
      VALUES (?, 'Security Policy Warning', 'تنبيه سياسة الأمان ومنع التواصل الخارجي', ?, ?, 'security')
    `).run(
      params.userId,
      `Attempt blocked (${newTotalStrikes}/${cfg.autoRestrictThreshold}). Do not share phone numbers, emails, social handles, or external contact links.`,
      `تم حظر محاولة مشاركة بيانات تواصل خارجي (${newTotalStrikes}/${cfg.autoRestrictThreshold}). يُمنع مشاركة أرقام الهواتف أو الحسابات أو الروابط الخارجية.`
    );
  }

  // Notify all active admins in DB and broadcast real-time alert to open admin consoles
  const admins = db
    .prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active'")
    .all() as Array<{ id: number }>;
  const insertAdminNotif = db.prepare(`
    INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category, link)
    VALUES (?, ?, ?, ?, ?, 'security', '/secure-control')
  `);
  for (const admin of admins) {
    insertAdminNotif.run(
      admin.id,
      'Security Alert: Off-Platform Contact Blocked',
      'تنبيه أمني: محاولة تواصل خارج المنصة',
      `${params.userName} (${params.userRole}) attempted off-platform contact on ${params.surface}.`,
      `رصد محاولة تواصل خارج المنصة من ${params.userName} (${params.userRole}) في (${params.surface}): ${detection.maskedExcerpt}`
    );
  }

  violationBroadcaster?.({
    id: violationId,
    userId: params.userId,
    userName: params.userName,
    userRole: params.userRole,
    surface: params.surface,
    severity: detection.severity,
    categories: detection.categories,
    maskedExcerpt: detection.maskedExcerpt,
    actionTaken,
    createdAt: new Date().toISOString(),
  });

  writeAuditLog({
    actorId: params.userId,
    actorName: params.userName,
    actorRole: params.userRole,
    action: shouldRestrict ? 'SECURITY_USER_AUTO_RESTRICTED' : 'ANTI_CIRCUMVENTION_BLOCKED',
    entityType: 'security_violation',
    entityId: String(violationId),
    newValue: `${params.surface} | ${detection.categories.join(',')} | ${detection.maskedExcerpt}`,
  });

  return {
    allowed: false,
    autoRestricted: shouldRestrict,
    violationId,
    severity: detection.severity,
    categories: detection.categories,
    errorEn: shouldRestrict
      ? `${detection.reasonEn} Your messaging has been restricted after ${newTotalStrikes} violations.`
      : `${detection.reasonEn} (Warning ${newTotalStrikes}/${cfg.autoRestrictThreshold}).`,
    errorAr: shouldRestrict
      ? `${detection.reasonAr} تم تقييد المراسلة تلقائياً بعد ${newTotalStrikes} مخالفات.`
      : `${detection.reasonAr} (تنبيه ${newTotalStrikes} من ${cfg.autoRestrictThreshold}).`,
  };
}

export function pickLocalizedSecurityError(
  result: EnforcementResult,
  reqLang?: string | string[] | null,
  fallbackUserLang?: 'en' | 'ar'
): string {
  const headerVal = Array.isArray(reqLang) ? reqLang[0] : reqLang;
  const lang = headerVal === 'en' || headerVal === 'ar' ? headerVal : fallbackUserLang === 'en' ? 'en' : 'ar';
  return lang === 'ar' ? (result.errorAr || result.errorEn || 'تم الحظر بواسطة نظام الأمان.') : (result.errorEn || 'Blocked by security policy.');
}
