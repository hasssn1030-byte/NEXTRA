import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import path from 'node:path';

const dbPath = path.resolve(process.cwd(), 'nexora.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student','teacher','parent','admin')),
      sub_role TEXT,
      full_name TEXT NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending','suspended')),
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      preferred_lang TEXT NOT NULL DEFAULT 'ar' CHECK(preferred_lang IN ('en','ar')),
      whatsapp_verified INTEGER NOT NULL DEFAULT 0,
      whatsapp_consent INTEGER NOT NULL DEFAULT 0,
      whatsapp_daily_summary INTEGER NOT NULL DEFAULT 1,
      whatsapp_daily_time TEXT NOT NULL DEFAULT '08:00',
      quiet_hours_start TEXT,
      quiet_hours_end TEXT,
      messaging_restricted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      ip TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL,
      ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      permissions_json TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS stages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name_en TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      description_en TEXT NOT NULL DEFAULT '',
      description_ar TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stage_id INTEGER NOT NULL REFERENCES stages(id) ON DELETE CASCADE,
      name_en TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name_en TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Core',
      description_en TEXT NOT NULL DEFAULT '',
      description_ar TEXT NOT NULL DEFAULT '',
      icon_name TEXT NOT NULL DEFAULT 'BookOpen',
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS students (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      student_code TEXT NOT NULL UNIQUE,
      stage_id INTEGER REFERENCES stages(id),
      grade_id INTEGER REFERENCES grades(id),
      bio TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS teachers (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      bio TEXT NOT NULL DEFAULT '',
      qualifications TEXT NOT NULL DEFAULT '',
      experience_years INTEGER NOT NULL DEFAULT 1,
      languages TEXT NOT NULL DEFAULT 'Arabic, English',
      intro_video_url TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending','approved','rejected','docs_requested')),
      verification_docs_json TEXT NOT NULL DEFAULT '[]',
      verification_notes TEXT NOT NULL DEFAULT '',
      avg_rating REAL NOT NULL DEFAULT 5.0,
      review_count INTEGER NOT NULL DEFAULT 0,
      individual_rate REAL NOT NULL DEFAULT 250,
      group_rate REAL NOT NULL DEFAULT 120,
      lesson_duration_min INTEGER NOT NULL DEFAULT 60,
      min_rate_limit REAL NOT NULL DEFAULT 100,
      max_rate_limit REAL NOT NULL DEFAULT 1200
    );

    CREATE TABLE IF NOT EXISTS teacher_subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      stage_id INTEGER NOT NULL REFERENCES stages(id) ON DELETE CASCADE,
      custom_rate REAL
    );

    CREATE TABLE IF NOT EXISTS subject_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_name TEXT NOT NULL,
      stage_id INTEGER REFERENCES stages(id),
      justification TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teacher_availability (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day_of_week INTEGER,
      specific_date TEXT,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      is_blocked INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS parents (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      address TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS parent_children (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified','unlinked')),
      verification_code TEXT NOT NULL DEFAULT '',
      requested_at TEXT NOT NULL DEFAULT (datetime('now')),
      verified_at TEXT,
      UNIQUE(parent_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id),
      stage_id INTEGER REFERENCES stages(id),
      grade_id INTEGER REFERENCES grades(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      lesson_type TEXT NOT NULL CHECK(lesson_type IN ('individual','group')),
      lesson_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 60,
      price REAL NOT NULL,
      max_participants INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','live','completed','cancelled')),
      room_id TEXT NOT NULL UNIQUE,
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_ref TEXT NOT NULL UNIQUE,
      lesson_id INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id),
      lesson_type TEXT NOT NULL CHECK(lesson_type IN ('individual','group')),
      lesson_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 60,
      gross_amount REAL NOT NULL,
      discount_code TEXT NOT NULL DEFAULT '',
      discount_amount REAL NOT NULL DEFAULT 0,
      final_amount REAL NOT NULL,
      booking_status TEXT NOT NULL DEFAULT 'pending_payment' CHECK(booking_status IN ('pending_payment','confirmed','completed','cancelled','rescheduled','disputed')),
      payment_status TEXT NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending','paid','failed','refunded')),
      attendance_status TEXT NOT NULL DEFAULT 'pending' CHECK(attendance_status IN ('pending','present','absent','late')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id),
      teacher_id INTEGER NOT NULL REFERENCES users(id),
      paymob_order_id TEXT NOT NULL,
      paymob_tx_id TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL CHECK(payment_method IN ('card','vodafone_cash','wallet','meeza')),
      gross_amount REAL NOT NULL,
      processing_fee REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','success','failed','refunded')),
      failure_reason TEXT NOT NULL DEFAULT '',
      receipt_ref TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teacher_wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL DEFAULT 'Vodafone Cash',
      wallet_number TEXT NOT NULL DEFAULT '',
      account_holder TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending','verified','rejected')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      change_history_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS settlement_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_code TEXT NOT NULL UNIQUE,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','under_review','approved','completed','rejected')),
      total_gross REAL NOT NULL DEFAULT 0,
      total_commission REAL NOT NULL DEFAULT 0,
      total_fees REAL NOT NULL DEFAULT 0,
      total_net REAL NOT NULL DEFAULT 0,
      item_count INTEGER NOT NULL DEFAULT 0,
      prepared_by INTEGER REFERENCES users(id),
      approved_by INTEGER REFERENCES users(id),
      approved_at TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payout_ref TEXT NOT NULL UNIQUE,
      settlement_batch_id INTEGER NOT NULL REFERENCES settlement_batches(id),
      teacher_id INTEGER NOT NULL REFERENCES users(id),
      wallet_provider TEXT NOT NULL,
      wallet_number TEXT NOT NULL,
      account_holder TEXT NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','verification_required','paid','failed','partial','reversed','rejected')),
      transfer_reference TEXT NOT NULL DEFAULT '',
      evidence_url TEXT NOT NULL DEFAULT '',
      transfer_operator_id INTEGER REFERENCES users(id),
      executed_at TEXT,
      verified_by INTEGER REFERENCES users(id),
      verified_at TEXT,
      verification_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teacher_earnings_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id),
      student_id INTEGER NOT NULL REFERENCES users(id),
      booking_id INTEGER NOT NULL REFERENCES bookings(id),
      payment_id INTEGER NOT NULL REFERENCES payments(id),
      gross_amount REAL NOT NULL,
      platform_commission REAL NOT NULL,
      payment_fee REAL NOT NULL,
      net_earnings REAL NOT NULL,
      balance_bucket TEXT NOT NULL CHECK(balance_bucket IN ('pending','available','held','in_settlement','paid','reversed')),
      eligibility_status TEXT NOT NULL DEFAULT 'pending' CHECK(eligibility_status IN ('pending','eligible','held','disputed','refunded')),
      eligible_at TEXT,
      settlement_batch_id INTEGER REFERENCES settlement_batches(id),
      payout_id INTEGER REFERENCES payouts(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS refunds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      refund_ref TEXT NOT NULL UNIQUE,
      booking_id INTEGER NOT NULL REFERENCES bookings(id),
      payment_id INTEGER NOT NULL REFERENCES payments(id),
      student_id INTEGER NOT NULL REFERENCES users(id),
      requested_amount REAL NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','executed')),
      reviewed_by INTEGER REFERENCES users(id),
      executed_at TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS financial_config (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      commission_rate_pct REAL NOT NULL DEFAULT 15,
      processing_fee_pct REAL NOT NULL DEFAULT 2.5,
      min_payout_threshold REAL NOT NULL DEFAULT 100,
      holding_period_hours INTEGER NOT NULL DEFAULT 24,
      currency TEXT NOT NULL DEFAULT 'EGP',
      updated_by INTEGER REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL,
      attachment_url TEXT NOT NULL DEFAULT '',
      max_score INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS homework_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      homework_id INTEGER NOT NULL REFERENCES homework(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      answer_text TEXT NOT NULL DEFAULT '',
      file_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','graded','resubmission_requested')),
      score INTEGER,
      feedback TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      graded_at TEXT
    );

    CREATE TABLE IF NOT EXISTS materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id),
      lesson_id INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      material_type TEXT NOT NULL CHECK(material_type IN ('pdf','image','document','video','link')),
      file_url TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      receiver_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      channel_type TEXT NOT NULL DEFAULT 'direct' CHECK(channel_type IN ('direct', 'global_group')),
      message_type TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text', 'image', 'voice', 'system')),
      lesson_id INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
      body TEXT NOT NULL DEFAULT '',
      media_url TEXT NOT NULL DEFAULT '',
      media_duration INTEGER NOT NULL DEFAULT 0,
      attachment_url TEXT NOT NULL DEFAULT '',
      share_key TEXT NOT NULL DEFAULT '',
      read_at TEXT,
      deleted_by_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS friend_relationships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'accepted' CHECK(status IN ('pending', 'accepted', 'blocked')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, friend_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title_en TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      body_en TEXT NOT NULL,
      body_ar TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      link TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS favorites (
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (student_id, teacher_id)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('pending','approved','hidden')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name_en TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      price REAL NOT NULL,
      duration_days INTEGER NOT NULL,
      features_json TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS user_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id INTEGER NOT NULL REFERENCES subscriptions(id),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','expired','cancelled')),
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      invoice_ref TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_ref TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
      category TEXT NOT NULL DEFAULT 'General',
      priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high','urgent')),
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved','reopened','closed')),
      assigned_to INTEGER REFERENCES users(id),
      resolution TEXT NOT NULL DEFAULT '',
      responses_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cms_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target TEXT NOT NULL UNIQUE CHECK(target IN ('public_website','student_app','teacher_app','parent_app')),
      slug TEXT NOT NULL,
      title_en TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft','published','scheduled')),
      version INTEGER NOT NULL DEFAULT 1,
      draft_json TEXT NOT NULL,
      published_json TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id),
      published_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cms_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      page_id INTEGER NOT NULL REFERENCES cms_pages(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      content_json TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS feature_flags (
      key TEXT PRIMARY KEY,
      label_en TEXT NOT NULL,
      label_ar TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      maintenance_msg_en TEXT NOT NULL DEFAULT 'This service is temporarily under maintenance.',
      maintenance_msg_ar TEXT NOT NULL DEFAULT 'هذه الخدمة قيد الصيانة المؤقتة حالياً.',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS media_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      url TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
      size_label TEXT NOT NULL DEFAULT '240 KB',
      referenced_by TEXT NOT NULL DEFAULT '',
      uploaded_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      previous_value TEXT NOT NULL DEFAULT '',
      new_value TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      related_tx TEXT NOT NULL DEFAULT '',
      integrity_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_config (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      api_status TEXT NOT NULL DEFAULT 'connected',
      ai_enabled INTEGER NOT NULL DEFAULT 1,
      auto_booking INTEGER NOT NULL DEFAULT 1,
      auto_daily_summary INTEGER NOT NULL DEFAULT 1,
      auto_24h INTEGER NOT NULL DEFAULT 1,
      auto_60m INTEGER NOT NULL DEFAULT 1,
      auto_cancel INTEGER NOT NULL DEFAULT 1,
      auto_reschedule INTEGER NOT NULL DEFAULT 1,
      cloud_phone_id TEXT NOT NULL DEFAULT 'PNID-NEXORA-CLOUD',
      business_account_id TEXT NOT NULL DEFAULT 'WABA-NEXORA-PROD',
      webhook_verify_token TEXT NOT NULL DEFAULT 'nexora-verify-cloud-api',
      system_prompt TEXT NOT NULL DEFAULT 'You are the official NEXORA AI WhatsApp Assistant. Respond politely and concisely in the user''s language (Arabic or English). Only use facts from the user''s authorized database context and the NEXORA Knowledge Base. Never invent bookings, grades, or financial figures.',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'UTILITY',
      language TEXT NOT NULL DEFAULT 'en_ar',
      body_en TEXT NOT NULL,
      body_ar TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS whatsapp_knowledge_base (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      title_en TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      content_en TEXT NOT NULL,
      content_ar TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      phone TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'guest',
      direction TEXT NOT NULL CHECK(direction IN ('inbound','outbound')),
      message_type TEXT NOT NULL DEFAULT 'ai_reply',
      template_key TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'delivered' CHECK(status IN ('queued','sent','delivered','read','failed')),
      ai_handled INTEGER NOT NULL DEFAULT 0,
      escalated_to_staff INTEGER NOT NULL DEFAULT 0,
      error_msg TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS scheduled_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reminder_type TEXT NOT NULL CHECK(reminder_type IN ('daily_summary','24h_before','60m_before')),
      scheduled_for TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','sent','cancelled','skipped_quiet_hours')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS classroom_state (
      room_id TEXT PRIMARY KEY,
      lesson_id INTEGER REFERENCES lessons(id) ON DELETE CASCADE,
      active_page INTEGER NOT NULL DEFAULT 0,
      strokes_json TEXT NOT NULL DEFAULT '[]',
      chat_json TEXT NOT NULL DEFAULT '[]',
      files_json TEXT NOT NULL DEFAULT '[]',
      participants_json TEXT NOT NULL DEFAULT '[]',
      started_at TEXT,
      ended_at TEXT,
      summary TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS security_violations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL DEFAULT '',
      user_role TEXT NOT NULL DEFAULT '',
      surface TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'high' CHECK(severity IN ('low','medium','high','critical')),
      categories_json TEXT NOT NULL DEFAULT '[]',
      masked_excerpt TEXT NOT NULL DEFAULT '',
      action_taken TEXT NOT NULL DEFAULT 'blocked' CHECK(action_taken IN ('blocked','redacted','restricted')),
      review_status TEXT NOT NULL DEFAULT 'open' CHECK(review_status IN ('open','reviewed','dismissed','restricted')),
      reviewed_by INTEGER REFERENCES users(id),
      review_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_chat_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_key TEXT NOT NULL UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      visitor_name TEXT NOT NULL DEFAULT '',
      visitor_role TEXT NOT NULL DEFAULT 'guest',
      lang TEXT NOT NULL DEFAULT 'ar',
      status TEXT NOT NULL DEFAULT 'ai_active' CHECK(status IN ('ai_active','waiting_human','human_active','closed')),
      handoff_reason TEXT NOT NULL DEFAULT '',
      assigned_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assigned_admin_name TEXT NOT NULL DEFAULT '',
      human_joined_at TEXT,
      last_message_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES support_chat_sessions(id) ON DELETE CASCADE,
      sender_type TEXT NOT NULL CHECK(sender_type IN ('user','ai','admin','system')),
      sender_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      wallet_scope TEXT NOT NULL CHECK(wallet_scope IN ('student','teacher')),
      tx_type TEXT NOT NULL CHECK(tx_type IN ('admin_credit','admin_debit','referral_redeem','booking_payment','withdrawal_deduction','refund')),
      amount REAL NOT NULL,
      balance_before REAL NOT NULL,
      balance_after REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      related_ref TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS referral_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      referrer_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referred_user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      referral_code TEXT NOT NULL,
      points_awarded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_student ON bookings(student_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_teacher ON bookings(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_teacher_bucket ON teacher_earnings_ledger(teacher_id, balance_bucket);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_wa_messages_user ON whatsapp_messages(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_security_violations_created ON security_violations(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_support_chat_sessions_status ON support_chat_sessions(status, last_message_at DESC);
    CREATE INDEX IF NOT EXISTS idx_support_chat_messages_session ON support_chat_messages(session_id, id ASC);
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_referral_events_referrer ON referral_events(referrer_user_id, created_at DESC);

    -- Social System: Follows, Posts, Post Likes, Activities & Achievements
    CREATE TABLE IF NOT EXISTS user_follows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(follower_id, following_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_follows_follower ON user_follows(follower_id);
    CREATE INDEX IF NOT EXISTS idx_user_follows_following ON user_follows(following_id);

    CREATE TABLE IF NOT EXISTS user_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      media_url TEXT NOT NULL DEFAULT '',
      likes_count INTEGER NOT NULL DEFAULT 0,
      comments_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_user_posts_user ON user_posts(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_post_likes (
      post_id INTEGER NOT NULL REFERENCES user_posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS user_activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      activity_type TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      entity_id INTEGER,
      entity_type TEXT DEFAULT '',
      metadata TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_user_activities_user ON user_activities(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_achievements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      badge_key TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT 'award',
      awarded_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, badge_key)
    );
    CREATE INDEX IF NOT EXISTS idx_user_achievements_user ON user_achievements(user_id);
  `);

  const userCols = db.prepare("PRAGMA table_info('users')").all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'username')) {
    db.exec("ALTER TABLE users ADD COLUMN username TEXT NOT NULL DEFAULT ''");
  }
  if (!userCols.some((c) => c.name === 'bio')) {
    db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''");
  }
  if (!userCols.some((c) => c.name === 'messaging_restricted')) {
    db.exec('ALTER TABLE users ADD COLUMN messaging_restricted INTEGER NOT NULL DEFAULT 0');
  }
  if (!userCols.some((c) => c.name === 'student_wallet_balance')) {
    db.exec('ALTER TABLE users ADD COLUMN student_wallet_balance REAL NOT NULL DEFAULT 0');
  }
  if (!userCols.some((c) => c.name === 'points_balance')) {
    db.exec('ALTER TABLE users ADD COLUMN points_balance INTEGER NOT NULL DEFAULT 0');
  }
  if (!userCols.some((c) => c.name === 'referral_code')) {
    db.exec("ALTER TABLE users ADD COLUMN referral_code TEXT NOT NULL DEFAULT ''");
  }
  if (!userCols.some((c) => c.name === 'referred_by')) {
    db.exec('ALTER TABLE users ADD COLUMN referred_by INTEGER REFERENCES users(id) ON DELETE SET NULL');
  }
  if (!userCols.some((c) => c.name === 'registration_ip')) {
    db.exec("ALTER TABLE users ADD COLUMN registration_ip TEXT NOT NULL DEFAULT ''");
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code) WHERE referral_code != '';
    CREATE INDEX IF NOT EXISTS idx_users_reg_ip ON users(registration_ip) WHERE registration_ip != '';
  `);

  const teacherCols = db.prepare("PRAGMA table_info('teachers')").all() as Array<{ name: string }>;
  if (!teacherCols.some((c) => c.name === 'manual_balance_adjustment')) {
    db.exec('ALTER TABLE teachers ADD COLUMN manual_balance_adjustment REAL NOT NULL DEFAULT 0');
  }

  // Messages table migration & indexes
  const msgCols = db.prepare("PRAGMA table_info('messages')").all() as Array<{ name: string; notnull: number }>;
  const receiverCol = msgCols.find((c) => c.name === 'receiver_id');
  if (receiverCol && receiverCol.notnull === 1) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS messages_temp (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        receiver_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        channel_type TEXT NOT NULL DEFAULT 'direct',
        message_type TEXT NOT NULL DEFAULT 'text',
        lesson_id INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
        body TEXT NOT NULL DEFAULT '',
        media_url TEXT NOT NULL DEFAULT '',
        media_duration INTEGER NOT NULL DEFAULT 0,
        attachment_url TEXT NOT NULL DEFAULT '',
        share_key TEXT NOT NULL DEFAULT '',
        read_at TEXT,
        deleted_by_admin INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO messages_temp (id, sender_id, receiver_id, lesson_id, body, attachment_url, read_at, created_at)
        SELECT id, sender_id, receiver_id, lesson_id, body, attachment_url, read_at, created_at FROM messages;
      DROP TABLE messages;
      ALTER TABLE messages_temp RENAME TO messages;
    `);
  } else {
    if (!msgCols.some((c) => c.name === 'channel_type')) {
      db.exec("ALTER TABLE messages ADD COLUMN channel_type TEXT NOT NULL DEFAULT 'direct'");
    }
    if (!msgCols.some((c) => c.name === 'message_type')) {
      db.exec("ALTER TABLE messages ADD COLUMN message_type TEXT NOT NULL DEFAULT 'text'");
    }
    if (!msgCols.some((c) => c.name === 'media_url')) {
      db.exec("ALTER TABLE messages ADD COLUMN media_url TEXT NOT NULL DEFAULT ''");
    }
    if (!msgCols.some((c) => c.name === 'media_duration')) {
      db.exec("ALTER TABLE messages ADD COLUMN media_duration INTEGER NOT NULL DEFAULT 0");
    }
    if (!msgCols.some((c) => c.name === 'share_key')) {
      db.exec("ALTER TABLE messages ADD COLUMN share_key TEXT NOT NULL DEFAULT ''");
    }
    if (!msgCols.some((c) => c.name === 'deleted_by_admin')) {
      db.exec("ALTER TABLE messages ADD COLUMN deleted_by_admin INTEGER NOT NULL DEFAULT 0");
    }
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_type, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_messages_direct ON messages(sender_id, receiver_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_messages_share_key ON messages(share_key) WHERE share_key != '';
    CREATE INDEX IF NOT EXISTS idx_friends_user ON friend_relationships(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_friends_friend ON friend_relationships(friend_id, status);
  `);

  const csCols = db.pragma('table_info(classroom_state)') as Array<{ name: string }>;
  if (!csCols.some((c) => c.name === 'scheduled_duration_min')) {
    db.exec('ALTER TABLE classroom_state ADD COLUMN scheduled_duration_min INTEGER NOT NULL DEFAULT 60');
  }
  if (!csCols.some((c) => c.name === 'final_duration_sec')) {
    db.exec('ALTER TABLE classroom_state ADD COLUMN final_duration_sec INTEGER NOT NULL DEFAULT 0');
  }

  const lessonCols = db.pragma('table_info(lessons)') as Array<{ name: string }>;
  if (!lessonCols.some((c) => c.name === 'started_at')) {
    db.exec('ALTER TABLE lessons ADD COLUMN started_at TEXT');
  }
  if (!lessonCols.some((c) => c.name === 'ended_at')) {
    db.exec('ALTER TABLE lessons ADD COLUMN ended_at TEXT');
  }
  if (!lessonCols.some((c) => c.name === 'final_duration_sec')) {
    db.exec('ALTER TABLE lessons ADD COLUMN final_duration_sec INTEGER NOT NULL DEFAULT 0');
  }

  db.prepare(
    "INSERT OR IGNORE INTO platform_settings (key, value_json) VALUES ('security_monitoring', ?)"
  ).run(JSON.stringify({ enabled: true, autoRestrictThreshold: 3 }));

  db.prepare(
    "INSERT OR IGNORE INTO platform_settings (key, value_json) VALUES ('referral_config', ?)"
  ).run(JSON.stringify({ pointsPerReferral: 50, pointsPerEgp: 10, minRedeemPoints: 10 }));

  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (userCount === 0) {
    seedInitialData();
  }

  // Universal unique referral code for EVERY user on the platform
  const allUsersMissingRef = db
    .prepare("SELECT id FROM users WHERE referral_code IS NULL OR referral_code = ''")
    .all() as Array<{ id: number }>;
  for (const u of allUsersMissingRef) {
    db.prepare('UPDATE users SET referral_code = ? WHERE id = ?').run(
      `NXREF${String(u.id).padStart(4, '0')}`,
      u.id
    );
  }

  // Ensure all existing messages have a unique share_key
  const msgsWithoutShareKey = db
    .prepare("SELECT id FROM messages WHERE share_key IS NULL OR share_key = ''")
    .all() as Array<{ id: number }>;
  for (const m of msgsWithoutShareKey) {
    db.prepare('UPDATE messages SET share_key = ? WHERE id = ?').run(`nxm_${m.id}_${Math.random().toString(36).slice(2, 8)}`, m.id);
  }

  // Seed default friendly welcome message in Global Community Chat
  const globalCount = (db.prepare("SELECT COUNT(*) as c FROM messages WHERE channel_type = 'global_group'").get() as { c: number }).c;
  if (globalCount === 0) {
    const adminUser = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get() as { id: number } | undefined;
    const tariqUser = db.prepare("SELECT id FROM users WHERE email = 'dr.tariq@nexora.edu'").get() as { id: number } | undefined;
    if (adminUser) {
      db.prepare(`
        INSERT INTO messages (sender_id, receiver_id, channel_type, message_type, body, share_key)
        VALUES (?, NULL, 'global_group', 'text', ?, ?)
      `).run(
        adminUser.id,
        'مرحباً بكم جميعاً في المحادثة العامة لمنصة نيكسورا التعليمية! هنا يمكن للطلاب وأولياء الأمور والمعلمين التواصل ومناقشة الحصص والدروس.',
        `nxm_global_welcome_${Date.now()}`
      );
    }
    if (tariqUser) {
      db.prepare(`
        INSERT INTO messages (sender_id, receiver_id, channel_type, message_type, body, share_key)
        VALUES (?, NULL, 'global_group', 'text', ?, ?)
      `).run(
        tariqUser.id,
        'أهلاً بكم يا شباب! أنا د. طارق حسن مدرس الرياضيات. يسعدني الإجابة عن أي استفسار أو حجز حصص تدريبية مباشرة من حسابي.',
        `nxm_global_tariq_${Date.now()}`
      );
    }
  }

  // Seed initial accepted friend connections among demo accounts
  const friendCount = (db.prepare('SELECT COUNT(*) as c FROM friend_relationships').get() as { c: number }).c;
  if (friendCount === 0) {
    const sara = db.prepare("SELECT id FROM users WHERE email = 'sara.student@nexora.edu'").get() as { id: number } | undefined;
    const omar = db.prepare("SELECT id FROM users WHERE email = 'omar.student@nexora.edu'").get() as { id: number } | undefined;
    const tariq = db.prepare("SELECT id FROM users WHERE email = 'dr.tariq@nexora.edu'").get() as { id: number } | undefined;
    const layla = db.prepare("SELECT id FROM users WHERE email = 'dr.layla@nexora.edu'").get() as { id: number } | undefined;
    const addFriendPair = (u1: number, u2: number) => {
      db.prepare("INSERT OR IGNORE INTO friend_relationships (user_id, friend_id, status) VALUES (?, ?, 'accepted')").run(u1, u2);
      db.prepare("INSERT OR IGNORE INTO friend_relationships (user_id, friend_id, status) VALUES (?, ?, 'accepted')").run(u2, u1);
    };
    if (sara && tariq) addFriendPair(sara.id, tariq.id);
    if (sara && layla) addFriendPair(sara.id, layla.id);
    if (sara && omar) addFriendPair(sara.id, omar.id);
    if (omar && tariq) addFriendPair(omar.id, tariq.id);
  }

  const langMigrationDone = db
    .prepare("SELECT value_json FROM platform_settings WHERE key = 'default_lang_ar_v1'")
    .get();
  if (!langMigrationDone) {
    db.prepare(`
      UPDATE users
      SET preferred_lang = 'ar'
      WHERE email IN (
        'sara.student@nexora.edu',
        'omar.student@nexora.edu',
        'dr.tariq@nexora.edu',
        'dr.layla@nexora.edu',
        'prof.amira@nexora.edu',
        'karim.pending@nexora.edu',
        'nadia.parent@nexora.edu',
        'admin@nexora.edu'
      )
    `).run();

    const generalRow = db
      .prepare("SELECT value_json FROM platform_settings WHERE key = 'general'")
      .get() as { value_json: string } | undefined;
    if (generalRow) {
      try {
        const parsed = JSON.parse(generalRow.value_json) as Record<string, unknown>;
        parsed.defaultLanguage = 'ar';
        db.prepare("UPDATE platform_settings SET value_json = ? WHERE key = 'general'").run(
          JSON.stringify(parsed)
        );
      } catch {
        // ignore invalid JSON
      }
    }

    db.prepare(
      "INSERT OR REPLACE INTO platform_settings (key, value_json) VALUES ('default_lang_ar_v1', ?)"
    ).run(JSON.stringify({ applied: true, at: new Date().toISOString() }));
  }
}

export function writeAuditLog(params: {
  actorId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValue?: string;
  newValue?: string;
  reason?: string;
  relatedTx?: string;
}): void {
  const prevHashRow = db
    .prepare('SELECT integrity_hash FROM audit_logs ORDER BY id DESC LIMIT 1')
    .get() as { integrity_hash: string } | undefined;
  const prevHash = prevHashRow?.integrity_hash ?? 'GENESIS';
  const payload = JSON.stringify({
    prevHash,
    ...params,
    ts: new Date().toISOString(),
  });
  const integrityHash = crypto.createHash('sha256').update(payload).digest('hex');

  db.prepare(`
    INSERT INTO audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, previous_value, new_value, reason, related_tx, integrity_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.actorId,
    params.actorName,
    params.actorRole,
    params.action,
    params.entityType,
    params.entityId,
    params.previousValue ?? '',
    params.newValue ?? '',
    params.reason ?? '',
    params.relatedTx ?? '',
    integrityHash
  );
}

function seedInitialData(): void {
  const insertStage = db.prepare(
    'INSERT INTO stages (name_en, name_ar, description_en, description_ar, image_url, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
  );
  const s1 = insertStage.run(
    'Primary Stage',
    'المرحلة الابتدائية',
    'Foundational literacy, numeracy, and bilingual curiosity for Grades 1 to 6.',
    'بناء الأساس المتين في القراءة والرياضيات والعلوم للصفوف من الأول إلى السادس.',
    '/src/assets/images/nexora_hero_learning_1796174542907.jpg',
    1
  ).lastInsertRowid as number;
  const s2 = insertStage.run(
    'Preparatory Stage',
    'المرحلة الإعدادية',
    'Analytical reasoning, core sciences, and structured problem solving for Grades 7 to 9.',
    'تنمية التفكير التحليلي والعلوم الأساسية وحل المشكلات للصفوف من السابع إلى التاسع.',
    '/src/assets/images/nexora_classroom_preview_1796174544239.jpg',
    2
  ).lastInsertRowid as number;
  const s3 = insertStage.run(
    'Secondary Stage',
    'المرحلة الثانوية',
    'Exam mastery, STEM specialization, and university readiness for Grades 10 to 12.',
    'إتقان المناهج الثانوية والتخصصات العلمية والتأهيل الجامعي للصفوف من العاشر إلى الثاني عشر.',
    '/src/assets/images/nexora_hero_learning_1796174542907.jpg',
    3
  ).lastInsertRowid as number;
  const s4 = insertStage.run(
    'International & IGCSE',
    'الدولي و IGCSE',
    'Cambridge, IB, and American Diploma structured tutoring with certified specialists.',
    'برامج كامبريدج والبكالوريا الدولية والدبلومة الأمريكية مع معلمين معتمدين.',
    '/src/assets/images/nexora_classroom_preview_1796174544239.jpg',
    4
  ).lastInsertRowid as number;

  const insertGrade = db.prepare('INSERT INTO grades (stage_id, name_en, name_ar, sort_order) VALUES (?, ?, ?, ?)');
  const g1 = insertGrade.run(s1, 'Grade 4', 'الصف الرابع الابتدائي', 4).lastInsertRowid as number;
  insertGrade.run(s1, 'Grade 5', 'الصف الخامس الابتدائي', 5);
  insertGrade.run(s1, 'Grade 6', 'الصف السادس الابتدائي', 6);
  const g7 = insertGrade.run(s2, 'Grade 7', 'الصف الأول الإعدادي', 7).lastInsertRowid as number;
  const g8 = insertGrade.run(s2, 'Grade 8', 'الصف الثاني الإعدادي', 8).lastInsertRowid as number;
  insertGrade.run(s2, 'Grade 9', 'الصف الثالث الإعدادي', 9);
  insertGrade.run(s3, 'Grade 10', 'الصف الأول الثانوي', 10);
  const g11 = insertGrade.run(s3, 'Grade 11', 'الصف الثاني الثانوي', 11).lastInsertRowid as number;
  insertGrade.run(s3, 'Grade 12', 'الصف الثالث الثانوي', 12);
  insertGrade.run(s4, 'IGCSE Year 10', 'IGCSE السنة العاشرة', 10);
  insertGrade.run(s4, 'IGCSE Year 11', 'IGCSE السنة الحادية عشرة', 11);

  const insertSubject = db.prepare(
    'INSERT INTO subjects (name_en, name_ar, category, description_en, description_ar, icon_name, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
  );
  const subMath = insertSubject.run('Mathematics', 'الرياضيات', 'STEM', 'Algebra, calculus, geometry, and olympiad problem solving.', 'الجبر والتفاضل والهندسة ومهارات حل المسائل.', 'Calculator').lastInsertRowid as number;
  const subPhysics = insertSubject.run('Physics', 'الفيزياء', 'STEM', 'Mechanics, electromagnetism, optics, and experimental concepts.', 'الميكانيكا والكهرباء والمغناطيسية والبصريات.', 'Atom').lastInsertRowid as number;
  const subChem = insertSubject.run('Chemistry', 'الكيمياء', 'STEM', 'Organic, inorganic, stoichiometry, and laboratory analysis.', 'الكيمياء العضوية وغير العضوية والتحليلية.', 'FlaskConical').lastInsertRowid as number;
  const subArabic = insertSubject.run('Arabic Language & Literature', 'اللغة العربية والأدب', 'Languages', 'Grammar, rhetoric, classic texts, and expressive composition.', 'النحو والبلاغة والأدب العربي والتعبير.', 'BookOpen').lastInsertRowid as number;
  const subEnglish = insertSubject.run('English Language', 'اللغة الإنجليزية', 'Languages', 'Academic writing, fluency, comprehension, and IELTS prep.', 'الكتابة الأكاديمية والمحادثة والقراءة المتقدمة.', 'Globe').lastInsertRowid as number;
  const subCS = insertSubject.run('Computer Science', 'علوم الحاسب', 'Technology', 'Algorithms, Python, data structures, and web foundations.', 'الخوارزميات والبرمجة وهياكل البيانات.', 'Code2').lastInsertRowid as number;

  // Admin roles from spec section 19
  const insertRole = db.prepare('INSERT INTO admin_roles (name, permissions_json, description) VALUES (?, ?, ?)');
  const rolesSeed: Array<[string, string[], string]> = [
    ['Super Admin', ['*'], 'Full platform control across all apps, CMS, users, finances, and settings.'],
    ['Website Manager', ['cms:view', 'cms:edit', 'cms:publish', 'media:manage'], 'Controls public website content and layout publishing.'],
    ['Student App Manager', ['cms:view', 'cms:edit', 'cms:publish', 'students:view'], 'Controls Student application UI and discovery configuration.'],
    ['Teacher App Manager', ['cms:view', 'cms:edit', 'cms:publish', 'teachers:view'], 'Controls Teacher application customization.'],
    ['Parent App Manager', ['cms:view', 'cms:edit', 'cms:publish', 'parents:view'], 'Controls Parent application customization.'],
    ['User Manager', ['users:view', 'users:create', 'users:edit', 'users:suspend'], 'Manages student, teacher, and parent accounts.'],
    ['Teacher Verification Officer', ['teachers:view', 'teachers:verify', 'teachers:approve', 'teachers:reject'], 'Reviews teacher certificates and approves applications.'],
    ['Booking Manager', ['bookings:view', 'bookings:edit', 'bookings:cancel', 'classroom:view'], 'Oversees bookings, individual/group lessons, and disputes.'],
    ['Content Manager', ['cms:view', 'cms:edit', 'subjects:manage', 'media:manage'], 'Manages subjects, stages, and educational content.'],
    ['Support Manager', ['support:view', 'support:respond', 'support:resolve', 'whatsapp:manage'], 'Handles support tickets, complaints, and WhatsApp handover.'],
    ['Finance Viewer', ['finance:view'], 'Read-only access to transactions, ledgers, and reports.'],
    ['Finance Operator', ['finance:view', 'finance:prepare_batch', 'finance:execute_payout', 'refunds:manage'], 'Prepares settlement batches and records external payouts.'],
    ['Settlement Approver', ['finance:view', 'finance:approve_settlement'], 'Reviews and approves weekly settlement batches.'],
    ['Payout Reviewer', ['finance:view', 'finance:verify_payout'], 'Independently verifies external payouts before marking Paid.'],
    ['Auditor', ['finance:view', 'audit:view', 'audit:export'], 'Reviews immutable financial and administrative audit logs.'],
  ];
  for (const [name, perms, desc] of rolesSeed) {
    insertRole.run(name, JSON.stringify(perms), desc);
  }

  // Default password hash for demo non-admin personas only (usable via explicit demo sign-in or password)
  const demoStudentPass = hashPassword('NexoraStudent#2026');
  const demoTeacherPass = hashPassword('NexoraTeacher#2026');
  const demoParentPass = hashPassword('NexoraParent#2026');

  const insertUser = db.prepare(`
    INSERT INTO users (email, phone, password_hash, role, sub_role, full_name, avatar_url, status, mfa_enabled, preferred_lang, whatsapp_verified, whatsapp_consent, whatsapp_daily_summary, whatsapp_daily_time, quiet_hours_start, quiet_hours_end)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
  `);

  const student1Id = insertUser.run(
    'sara.student@nexora.edu',
    '+201001112233',
    demoStudentPass,
    'student',
    null,
    'Sara Al-Mansour',
    '',
    'active',
    'ar',
    1,
    1,
    1,
    '08:00',
    '22:30',
    '07:00'
  ).lastInsertRowid as number;

  const student2Id = insertUser.run(
    'omar.student@nexora.edu',
    '+201009998877',
    demoStudentPass,
    'student',
    null,
    'Omar Khalid',
    '',
    'active',
    'ar',
    1,
    1,
    1,
    '07:30',
    '22:00',
    '06:30'
  ).lastInsertRowid as number;

  const teacher1Id = insertUser.run(
    'dr.tariq@nexora.edu',
    '+201112223344',
    demoTeacherPass,
    'teacher',
    null,
    'Dr. Tariq Hassan',
    '/src/assets/images/nexora_teacher_math_1796174542057.jpg',
    'active',
    'ar',
    1,
    1,
    1,
    '07:00',
    '23:00',
    '06:30'
  ).lastInsertRowid as number;

  const teacher2Id = insertUser.run(
    'dr.layla@nexora.edu',
    '+201113334455',
    demoTeacherPass,
    'teacher',
    null,
    'Dr. Layla Nabil',
    '/src/assets/images/nexora_teacher_science_1796174541002.jpg',
    'active',
    'ar',
    1,
    1,
    1,
    '08:30',
    '22:00',
    '07:00'
  ).lastInsertRowid as number;

  const teacher3Id = insertUser.run(
    'prof.amira@nexora.edu',
    '+201114445566',
    demoTeacherPass,
    'teacher',
    null,
    'Prof. Amira El-Sayed',
    '/src/assets/images/nexora_teacher_arabic_1796174543706.jpg',
    'active',
    'ar',
    1,
    1,
    1,
    '08:00',
    '22:00',
    '07:00'
  ).lastInsertRowid as number;

  const teacher4Id = insertUser.run(
    'karim.pending@nexora.edu',
    '+201115556677',
    demoTeacherPass,
    'teacher',
    null,
    'Karim Youssef',
    '',
    'pending',
    'ar',
    0,
    0,
    0,
    '08:00',
    null,
    null
  ).lastInsertRowid as number;

  const parent1Id = insertUser.run(
    'nadia.parent@nexora.edu',
    '+201223334455',
    demoParentPass,
    'parent',
    null,
    'Nadia Al-Mansour',
    '',
    'active',
    'ar',
    1,
    1,
    1,
    '09:00',
    '22:00',
    '07:00'
  ).lastInsertRowid as number;

  db.prepare('INSERT INTO students (user_id, student_code, stage_id, grade_id, bio) VALUES (?, ?, ?, ?, ?)').run(
    student1Id,
    'NX-2026-0001',
    s3,
    g11,
    'Grade 11 STEM student preparing for calculus and physics honors.'
  );
  db.prepare('INSERT INTO students (user_id, student_code, stage_id, grade_id, bio) VALUES (?, ?, ?, ?, ?)').run(
    student2Id,
    'NX-2026-0002',
    s2,
    g8,
    'Grade 8 student focused on mathematics and Arabic rhetoric.'
  );
  // Suppress unused variable warnings for seeded grades
  void g1;
  void g7;

  const insertTeacher = db.prepare(`
    INSERT INTO teachers (user_id, bio, qualifications, experience_years, languages, intro_video_url, verification_status, verification_docs_json, avg_rating, review_count, individual_rate, group_rate, lesson_duration_min, min_rate_limit, max_rate_limit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 100, 1200)
  `);
  insertTeacher.run(
    teacher1Id,
    'Ph.D. in Applied Mathematics with 14 years mentoring Secondary & IGCSE students to top percentile scores.',
    'Ph.D. Applied Mathematics, Cairo University; Cambridge IGCSE Certified Examiner',
    14,
    'Arabic, English',
    'https://nexora.edu/intro/tariq',
    'approved',
    JSON.stringify([{ name: 'PhD_Certificate.pdf', status: 'verified' }, { name: 'IGCSE_Examiner_ID.pdf', status: 'verified' }]),
    4.9,
    42,
    350,
    180,
    60
  );
  insertTeacher.run(
    teacher2Id,
    'Senior Physics & Chemistry lecturer specializing in conceptual visual problem-solving and lab preparation.',
    'M.Sc. Theoretical Physics; STEM Curriculum Specialist',
    11,
    'Arabic, English',
    'https://nexora.edu/intro/layla',
    'approved',
    JSON.stringify([{ name: 'MSc_Physics_Degree.pdf', status: 'verified' }]),
    4.8,
    31,
    320,
    160,
    60
  );
  insertTeacher.run(
    teacher3Id,
    'Arabic Literature & Classical Rhetoric specialist helping students master grammar, essay composition, and literary analysis.',
    'M.A. Arabic Literature & Linguistics, Ain Shams University',
    12,
    'Arabic, English',
    'https://nexora.edu/intro/amira',
    'approved',
    JSON.stringify([{ name: 'MA_Arabic_Lit.pdf', status: 'verified' }]),
    5.0,
    28,
    280,
    140,
    60
  );
  insertTeacher.run(
    teacher4Id,
    'Software engineering educator teaching algorithms, Python, and Olympiad coding.',
    'B.Sc. Computer Engineering',
    5,
    'Arabic, English',
    '',
    'pending',
    JSON.stringify([{ name: 'Engineering_Degree.pdf', status: 'pending_review' }]),
    5.0,
    0,
    300,
    150,
    60
  );

  // Teacher subjects
  const insertTS = db.prepare('INSERT INTO teacher_subjects (teacher_id, subject_id, stage_id, custom_rate) VALUES (?, ?, ?, ?)');
  insertTS.run(teacher1Id, subMath, s3, 350);
  insertTS.run(teacher1Id, subMath, s4, 380);
  insertTS.run(teacher2Id, subPhysics, s3, 320);
  insertTS.run(teacher2Id, subChem, s3, 320);
  insertTS.run(teacher3Id, subArabic, s2, 260);
  insertTS.run(teacher3Id, subArabic, s3, 280);
  insertTS.run(teacher4Id, subCS, s3, 300);

  // Availability slots
  const insertAvail = db.prepare('INSERT INTO teacher_availability (teacher_id, day_of_week, specific_date, start_time, end_time, is_blocked) VALUES (?, ?, ?, ?, ?, 0)');
  for (const dow of [0, 1, 2, 3, 4, 6]) {
    insertAvail.run(teacher1Id, dow, null, '14:00', '20:00');
    insertAvail.run(teacher2Id, dow, null, '15:00', '21:00');
    insertAvail.run(teacher3Id, dow, null, '13:00', '19:00');
  }

  // Parent & verified link
  db.prepare('INSERT INTO parents (user_id, address) VALUES (?, ?)').run(parent1Id, 'New Cairo, Cairo, Egypt');
  db.prepare(`
    INSERT INTO parent_children (parent_id, student_id, student_code, status, verification_code, verified_at)
    VALUES (?, ?, 'NX-2026-0001', 'verified', '849201', datetime('now', '-10 days'))
  `).run(parent1Id, student1Id);

  // Wallets
  const insertWallet = db.prepare(`
    INSERT INTO teacher_wallets (teacher_id, provider, wallet_number, account_holder, verification_status, change_history_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertWallet.run(teacher1Id, 'Vodafone Cash', '01005551234', 'Tariq Hassan Mohamed', 'verified', JSON.stringify([{ date: '2026-11-01', action: 'Verified by Finance Ops' }]));
  insertWallet.run(teacher2Id, 'InstaPay', 'layla.nabil@instapay', 'Layla Nabil Ibrahim', 'verified', JSON.stringify([{ date: '2026-11-03', action: 'Verified by Finance Ops' }]));
  insertWallet.run(teacher3Id, 'Vodafone Cash', '01007778899', 'Amira El-Sayed Ali', 'verified', JSON.stringify([{ date: '2026-11-05', action: 'Verified by Finance Ops' }]));

  // Financial config
  db.prepare(`
    INSERT INTO financial_config (id, commission_rate_pct, processing_fee_pct, min_payout_threshold, holding_period_hours, currency)
    VALUES (1, 15.0, 2.5, 200.0, 24, 'EGP')
  `).run();

  // Seed lessons, bookings, payments, ledger, settlement batch, payout
  const insertLesson = db.prepare(`
    INSERT INTO lessons (teacher_id, subject_id, stage_id, grade_id, title, description, lesson_type, lesson_date, start_time, duration_min, price, max_participants, status, room_id, summary)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const today = new Date();
  const fmtDate = (offsetDays: number) => {
    const d = new Date(today.getTime() + offsetDays * 86400000);
    return d.toISOString().slice(0, 10);
  };

  const l1 = insertLesson.run(teacher1Id, subMath, s3, g11, 'Differential Calculus & Derivatives', 'Core derivative rules, chain rule, and tangent line applications.', 'individual', fmtDate(-5), '17:00', 60, 350, 1, 'completed', 'room-calc-101', 'Covered power rule, product rule, and 6 worked tangent problems.').lastInsertRowid as number;
  const l2 = insertLesson.run(teacher2Id, subPhysics, s3, g11, 'Newtonian Dynamics & Friction', 'Free body diagrams, inclined planes, and tension systems.', 'individual', fmtDate(-2), '18:00', 60, 320, 1, 'completed', 'room-phys-102', 'Solved inclined plane equilibrium and kinetic friction exercises.').lastInsertRowid as number;
  const l3 = insertLesson.run(teacher1Id, subMath, s3, g11, 'Integration Techniques Workshop', 'Substitution, integration by parts, and definite integrals.', 'individual', fmtDate(1), '16:00', 60, 350, 1, 'scheduled', 'room-calc-201', '').lastInsertRowid as number;
  const l4 = insertLesson.run(teacher3Id, subArabic, s3, g11, 'Classical Rhetoric & Balagha Seminar', 'Simile, metaphor, and analytical essay writing.', 'group', fmtDate(2), '18:00', 60, 140, 8, 'scheduled', 'room-arab-301', '').lastInsertRowid as number;

  const insertBooking = db.prepare(`
    INSERT INTO bookings (booking_ref, lesson_id, student_id, teacher_id, subject_id, lesson_type, lesson_date, start_time, duration_min, gross_amount, discount_code, discount_amount, final_amount, booking_status, payment_status, attendance_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?, 'paid', ?)
  `);

  const b1 = insertBooking.run('BK-2026-1001', l1, student1Id, teacher1Id, subMath, 'individual', fmtDate(-5), '17:00', 60, 350, 350, 'completed', 'present').lastInsertRowid as number;
  const b2 = insertBooking.run('BK-2026-1002', l2, student1Id, teacher2Id, subPhysics, 'individual', fmtDate(-2), '18:00', 60, 320, 320, 'completed', 'present').lastInsertRowid as number;
  const b3 = insertBooking.run('BK-2026-1003', l3, student1Id, teacher1Id, subMath, 'individual', fmtDate(1), '16:00', 60, 350, 350, 'confirmed', 'pending').lastInsertRowid as number;
  const b4 = insertBooking.run('BK-2026-1004', l4, student1Id, teacher3Id, subArabic, 'group', fmtDate(2), '18:00', 60, 140, 140, 'confirmed', 'pending').lastInsertRowid as number;

  const insertPayment = db.prepare(`
    INSERT INTO payments (booking_id, student_id, teacher_id, paymob_order_id, paymob_tx_id, payment_method, gross_amount, processing_fee, status, receipt_ref, verified_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'success', ?, datetime('now', '-2 days'))
  `);

  const p1 = insertPayment.run(b1, student1Id, teacher1Id, 'PM-ORD-9001', 'PM-TX-88001', 'card', 350, 8.75, 'RCPT-2026-1001').lastInsertRowid as number;
  const p2 = insertPayment.run(b2, student1Id, teacher2Id, 'PM-ORD-9002', 'PM-TX-88002', 'vodafone_cash', 320, 8.0, 'RCPT-2026-1002').lastInsertRowid as number;
  const p3 = insertPayment.run(b3, student1Id, teacher1Id, 'PM-ORD-9003', 'PM-TX-88003', 'card', 350, 8.75, 'RCPT-2026-1003').lastInsertRowid as number;
  const p4 = insertPayment.run(b4, student1Id, teacher3Id, 'PM-ORD-9004', 'PM-TX-88004', 'vodafone_cash', 140, 3.5, 'RCPT-2026-1004').lastInsertRowid as number;

  // Historical completed settlement batch for b1
  const sb1 = db.prepare(`
    INSERT INTO settlement_batches (batch_code, period_start, period_end, status, total_gross, total_commission, total_fees, total_net, item_count, approved_at, notes)
    VALUES ('STL-2026-W47', ?, ?, 'completed', 350, 52.5, 8.75, 288.75, 1, datetime('now', '-3 days'), 'Weekly settlement batch completed and verified.')
  `).run(fmtDate(-10), fmtDate(-4)).lastInsertRowid as number;

  const po1 = db.prepare(`
    INSERT INTO payouts (payout_ref, settlement_batch_id, teacher_id, wallet_provider, wallet_number, account_holder, amount, status, transfer_reference, evidence_url, executed_at, verified_at, verification_notes)
    VALUES ('PAY-2026-0041', ?, ?, 'Vodafone Cash', '01005551234', 'Tariq Hassan Mohamed', 288.75, 'paid', 'VF-TXN-7719204', 'transfer-receipt-7719204.pdf', datetime('now', '-3 days'), datetime('now', '-2 days'), 'Verified external wallet transfer reference and receipt.')
  `).run(sb1, teacher1Id).lastInsertRowid as number;

  const insertLedger = db.prepare(`
    INSERT INTO teacher_earnings_ledger (teacher_id, student_id, booking_id, payment_id, gross_amount, platform_commission, payment_fee, net_earnings, balance_bucket, eligibility_status, eligible_at, settlement_batch_id, payout_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?)
  `);
  // b1 -> paid
  insertLedger.run(teacher1Id, student1Id, b1, p1, 350, 52.5, 8.75, 288.75, 'paid', 'eligible', sb1, po1);
  // b2 -> available for weekly settlement!
  insertLedger.run(teacher2Id, student1Id, b2, p2, 320, 48.0, 8.0, 264.0, 'available', 'eligible', null, null);
  // b3 -> pending (lesson not completed yet)
  insertLedger.run(teacher1Id, student1Id, b3, p3, 350, 52.5, 8.75, 288.75, 'pending', 'pending', null, null);
  // b4 -> pending (lesson not completed yet)
  insertLedger.run(teacher3Id, student1Id, b4, p4, 140, 21.0, 3.5, 115.5, 'pending', 'pending', null, null);

  // Homework
  const hw1 = db.prepare(`
    INSERT INTO homework (lesson_id, teacher_id, student_id, subject_id, title, description, due_date, max_score)
    VALUES (?, ?, ?, ?, ?, ?, ?, 100)
  `).run(l1, teacher1Id, student1Id, subMath, 'Chain Rule & Implicit Differentiation Problem Set', 'Solve exercises 1 to 10 showing step-by-step derivative workings.', fmtDate(3)).lastInsertRowid as number;
  const hw2 = db.prepare(`
    INSERT INTO homework (lesson_id, teacher_id, student_id, subject_id, title, description, due_date, max_score)
    VALUES (?, ?, ?, ?, ?, ?, ?, 100)
  `).run(l2, teacher2Id, student1Id, subPhysics, 'Free Body Diagrams Lab Sheet', 'Draw force vectors and compute net acceleration for 4 inclined-plane systems.', fmtDate(-1)).lastInsertRowid as number;

  db.prepare(`
    INSERT INTO homework_submissions (homework_id, student_id, answer_text, status, score, feedback, graded_at)
    VALUES (?, ?, 'Completed all 4 free body force diagrams with mu_k = 0.25.', 'graded', 94, 'Excellent vector decomposition and unit consistency.', datetime('now', '-1 days'))
  `).run(hw2, student1Id);
  void hw1;

  // Materials
  const insertMat = db.prepare('INSERT INTO materials (teacher_id, subject_id, lesson_id, title, material_type, file_url, description) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insertMat.run(teacher1Id, subMath, l1, 'Calculus Formula Reference Sheet (PDF)', 'pdf', '/assets/calculus-sheet.pdf', 'Complete table of derivatives, chain rule identities, and limits.');
  insertMat.run(teacher2Id, subPhysics, l2, 'Newtonian Mechanics Diagram Pack', 'image', '/src/assets/images/nexora_classroom_preview_1796174544239.jpg', 'Annotated force diagram examples.');
  insertMat.run(teacher3Id, subArabic, l4, 'Balagha & Literary Devices Guide', 'document', '/assets/balagha-guide.docx', 'Structured summary of similes, metaphors, and rhetoric.');

  // Reviews
  db.prepare('INSERT INTO reviews (booking_id, student_id, teacher_id, rating, comment, status) VALUES (?, ?, ?, 5, ?, ?)').run(
    b1,
    student1Id,
    teacher1Id,
    'Dr. Tariq explained the chain rule with remarkable clarity and visual examples.',
    'approved'
  );
  db.prepare('INSERT INTO reviews (booking_id, student_id, teacher_id, rating, comment, status) VALUES (?, ?, ?, 5, ?, ?)').run(
    b2,
    student1Id,
    teacher2Id,
    'Very structured physics session—every inclined plane problem clicked immediately.',
    'approved'
  );

  // Messages & Notifications
  db.prepare('INSERT INTO messages (sender_id, receiver_id, lesson_id, body) VALUES (?, ?, ?, ?)').run(
    teacher1Id,
    student1Id,
    l3,
    'Hello Sara! Please review the integration substitution sheet before our upcoming session.'
  );
  db.prepare('INSERT INTO notifications (user_id, title_en, title_ar, body_en, body_ar, category) VALUES (?, ?, ?, ?, ?, ?)').run(
    student1Id,
    'Upcoming Integration Lesson',
    'درس قادم: تقنيات التكامل',
    'Your individual Mathematics session with Dr. Tariq Hassan is confirmed.',
    'تم تأكيد حصتك الفردية في الرياضيات مع د. طارق حسن.',
    'booking'
  );

  // Subscriptions
  db.prepare('INSERT INTO subscriptions (name_en, name_ar, price, duration_days, features_json, active) VALUES (?, ?, ?, ?, ?, 1)').run(
    'NEXORA Plus Learning Pass',
    'باقة نيكسورا بلس التعليمية',
    299,
    30,
    JSON.stringify(['Priority classroom booking', 'Unlimited recorded summary downloads', 'Monthly parent PDF analytics'])
  );
  db.prepare('INSERT INTO subscriptions (name_en, name_ar, price, duration_days, features_json, active) VALUES (?, ?, ?, ?, ?, 1)').run(
    'NEXORA Annual Scholar',
    'باقة التفوق السنوية',
    2490,
    365,
    JSON.stringify(['5% discount on individual lessons', 'Dedicated academic advisor', 'Full bilingual parent reports'])
  );

  // Support ticket
  db.prepare(`
    INSERT INTO support_tickets (ticket_ref, user_id, booking_id, category, priority, subject, description, status)
    VALUES ('TKT-2026-0018', ?, ?, 'Schedule', 'medium', 'Request to verify parent WhatsApp alert timing', 'Please confirm my daily summary arrives at 09:00 AM Cairo time.', 'open')
  `).run(parent1Id, b3);

  // Feature flags
  const insertFlag = db.prepare('INSERT INTO feature_flags (key, label_en, label_ar, enabled) VALUES (?, ?, ?, 1)');
  const flags: Array<[string, string, string]> = [
    ['student_registration', 'Student Registration', 'تسجيل الطلاب'],
    ['teacher_registration', 'Teacher Registration', 'تسجيل المعلمين'],
    ['parent_registration', 'Parent Registration', 'تسجيل أولياء الأمور'],
    ['individual_lessons', 'Individual Lessons', 'الدروس الفردية'],
    ['group_lessons', 'Group Lessons', 'الدروس الجماعية'],
    ['payments', 'Paymob Payments', 'مدفوعات Paymob'],
    ['messaging', 'In-App Messaging', 'الرسائل الداخلية'],
    ['homework', 'Homework System', 'نظام الواجبات'],
    ['live_classroom', 'Live Virtual Classroom', 'الفصل الافتراضي المباشر'],
    ['reviews', 'Teacher Reviews', 'تقييمات المعلمين'],
    ['subscriptions', 'Subscriptions', 'الاشتراكات'],
    ['teacher_applications', 'Teacher Verification Applications', 'طلبات اعتماد المعلمين'],
    ['subject_requests', 'New Subject Requests', 'طلبات المواد الجديدة'],
    ['parent_child_linking', 'Parent-Child Linking', 'ربط ولي الأمر بالطالب'],
  ];
  for (const [k, en, ar] of flags) {
    insertFlag.run(k, en, ar);
  }

  // Media assets
  const insertMedia = db.prepare('INSERT INTO media_assets (title, category, url, mime_type, size_label, referenced_by) VALUES (?, ?, ?, ?, ?, ?)');
  insertMedia.run('NEXORA Hero Study Space', 'public_website', '/src/assets/images/nexora_hero_learning_1796174542907.jpg', 'image/jpeg', '412 KB', 'public_website.hero');
  insertMedia.run('Virtual Classroom Tablet Preview', 'public_website', '/src/assets/images/nexora_classroom_preview_1796174544239.jpg', 'image/jpeg', '385 KB', 'public_website.features');
  insertMedia.run('Dr. Tariq Hassan Portrait', 'teachers', '/src/assets/images/nexora_teacher_math_1796174542057.jpg', 'image/jpeg', '210 KB', 'teacher.1');
  insertMedia.run('Dr. Layla Nabil Portrait', 'teachers', '/src/assets/images/nexora_teacher_science_1796174541002.jpg', 'image/jpeg', '198 KB', 'teacher.2');
  insertMedia.run('Prof. Amira El-Sayed Portrait', 'teachers', '/src/assets/images/nexora_teacher_arabic_1796174543706.jpg', 'image/jpeg', '205 KB', 'teacher.3');

  // CMS Pages (4 separate publishing targets)
  const publicSections = [
    {
      id: 'sec-hero',
      type: 'hero',
      visible: true,
      titleEn: 'Learn Without Borders with Verified Educators',
      titleAr: 'تعلّم بلا حدود مع نخبة المعلمين المعتمدين',
      subtitleEn: 'NEXORA connects students, verified educators, and parents inside one unified classroom, progress tracking, and bilingual learning workspace.',
      subtitleAr: 'منصة نيكسورا تجمع الطلاب والمعلمين المعتمدين وأولياء الأمور في بيئة تعليمية متكاملة تشمل الفصول المباشرة ومتابعة التقدم الأكاديمي.',
      ctaLabelEn: 'Create Free Account',
      ctaLabelAr: 'إنشاء حساب مجاني',
      ctaLink: '/register',
      imageUrl: '/src/assets/images/nexora_hero_learning_1796174542907.jpg',
      bgColor: '#FFFFFF',
      textColor: '#173D6A',
    },
    {
      id: 'sec-stages',
      type: 'stages',
      visible: true,
      titleEn: 'Educational Stages Covered',
      titleAr: 'المراحل التعليمية المعتمدة',
      subtitleEn: 'Structured curricula tailored across primary, preparatory, secondary, and international tracks.',
      subtitleAr: 'مناهج منظمة تغطي المرحلة الابتدائية والإعدادية والثانوية والمسارات الدولية.',
    },
    {
      id: 'sec-subjects',
      type: 'subjects',
      visible: true,
      titleEn: 'Core Subjects & Academic Disciplines',
      titleAr: 'المواد والتخصصات الأكاديمية',
      subtitleEn: 'Every subject taught by background-verified specialists after strict credential review.',
      subtitleAr: 'جميع المواد يدرسها متخصصون تم التحقق من مؤهلاتهم وشهاداتهم بدقة.',
    },
    {
      id: 'sec-features',
      type: 'features',
      visible: true,
      titleEn: 'Built for Measurable Academic Progress',
      titleAr: 'مصممة لتحقيق تقدم أكاديمي ملموس',
      subtitleEn: 'Three purpose-built applications — Student, Teacher, and Parent — synchronized in real time.',
      subtitleAr: 'ثلاثة تطبيقات مستقلة للطالب والمعلم وولي الأمر متزامنة لحظياً.',
      imageUrl: '/src/assets/images/nexora_classroom_preview_1796174544239.jpg',
      items: [
        { id: 'f1', titleEn: 'Live Interactive Classroom', titleAr: 'فصل افتراضي تفاعلي مباشر', descEn: 'HD audio/video, multi-page synchronized whiteboard, equation tools, and instant attendance.', descAr: 'صوت وفيديو مباشر وسبورة تفاعلية متعددة الصفحات وأدوات معادلات رياضية.', icon: 'Video' },
        { id: 'f2', titleEn: 'Parent Progress Transparency', titleAr: 'متابعة دقيقة لولي الأمر', descEn: 'Linked Student ID verification, attendance logs, homework grades, and downloadable PDF reports.', descAr: 'ربط آمن برقم الطالب مع تقارير الحضور والواجبات وتقارير PDF الدورية.', icon: 'ShieldCheck' },
        { id: 'f3', titleEn: 'Verified Educators & Secure Payments', titleAr: 'معلمون معتمدون ومدفوعات موثقة', descEn: 'Protected Paymob checkout with Vodafone Cash & cards, plus transparent teacher settlement governance.', descAr: 'دفع آمن عبر Paymob وفودافون كاش مع نظام تسويات مالية مدقق للمعلمين.', icon: 'CreditCard' },
        { id: 'f4', titleEn: 'NEXORA AI WhatsApp Assistant', titleAr: 'مساعد نيكسورا الذكي عبر واتساب', descEn: 'Official Cloud API booking confirmations, 24h & 60m reminders, and instant bilingual Q&A.', descAr: 'تأكيدات الحجز وتذكيرات الحصص وإجابات ذكية باللغتين العربية والإنجليزية.', icon: 'MessageSquare' },
      ],
    },
    {
      id: 'sec-how',
      type: 'how_it_works',
      visible: true,
      titleEn: 'How NEXORA Works',
      titleAr: 'كيف تعمل منصة نيكسورا',
      subtitleEn: 'Four clear steps from registration to live mastery.',
      subtitleAr: 'أربع خطوات واضحة من التسجيل حتى إتقان الدروس المباشرة.',
      items: [
        { id: 'h1', titleEn: '01. Choose Your Account Role', titleAr: '٠١. اختر نوع حسابك', descEn: 'Register independently as a Student, Teacher, or Parent with tailored verification.', descAr: 'سجّل كطالب أو معلم أو ولي أمر مع خطوات تحقق مخصصة لكل دور.' },
        { id: 'h2', titleEn: '02. Match & Schedule', titleAr: '٠٢. اكتشف المعلمين واحجز', descEn: 'Authenticated students browse approved teachers, availability slots, and lesson formats.', descAr: 'يتصفح الطلاب المسجلون المعلمين المعتمدين والمواعيد المتاحة بسهولة.' },
        { id: 'h3', titleEn: '03. Learn in the Live Classroom', titleAr: '٠٣. تعلّم في الفصل المباشر', descEn: 'Collaborate on the live whiteboard, share files, and complete graded homework.', descAr: 'تفاعل على السبورة التفاعلية وشارك الملفات وأنجز الواجبات المنزلية.' },
        { id: 'h4', titleEn: '04. Track Every Milestone', titleAr: '٠٤. تابع التقدم باستمرار', descEn: 'Parents receive verified attendance, grade reports, and WhatsApp schedule updates.', descAr: 'يتلقى أولياء الأمور تقارير الحضور والدرجات وتنبيهات الجدول لحظياً.' },
      ],
    },
    {
      id: 'sec-about',
      type: 'about',
      visible: true,
      titleEn: 'About NEXORA',
      titleAr: 'عن منصة نيكسورا',
      subtitleEn: 'Founded to bring institutional rigor, bilingual clarity, and trustworthy financial governance to online tutoring across the MENA region and beyond.',
      subtitleAr: 'تأسست نيكسورا لتقديم تعليم إلكتروني منظم يجمع بين جودة المعلمين المعتمدين، والوضوح التام لأولياء الأمور، والحوكمة المالية الدقيقة.',
    },
    {
      id: 'sec-testimonials',
      type: 'testimonials',
      visible: true,
      titleEn: 'Approved Community Reviews',
      titleAr: 'آراء مجتمع نيكسورا المعتمدة',
      subtitleEn: 'Verified feedback from families and learners using NEXORA every week.',
      subtitleAr: 'تقييمات حقيقية معتمدة من الطلاب وأولياء الأمور.',
      items: [
        { id: 't1', titleEn: 'Nadia Al-Mansour', titleAr: 'نادية المنصور', descEn: 'Linking my daughter with her Student ID gives me complete weekly visibility on attendance and calculus grades without constant messaging.', descAr: 'ربط حساب ابنتي برقم الطالب منحني متابعة أسبوعية دقيقة للحضور والدرجات دون عناء.', metaEn: 'Parent · Grade 11 STEM', metaAr: 'ولية أمر · الصف الثاني الثانوي' },
        { id: 't2', titleEn: 'Sara Al-Mansour', titleAr: 'سارة المنصور', descEn: 'The interactive equation whiteboard and organized PDF library make revision before exams effortless.', descAr: 'السبورة التفاعلية ومكتبة الملفات المنظمة جعلت المراجعة قبل الاختبارات أكثر سهولة.', metaEn: 'Student · Secondary Stage', metaAr: 'طالبة · المرحلة الثانوية' },
        { id: 't3', titleEn: 'Dr. Tariq Hassan', titleAr: 'د. طارق حسن', descEn: 'NEXORA handles scheduling conflicts, automated WhatsApp reminders, and transparent weekly settlement statements.', descAr: 'المنصة تنظم المواعيد وتمنع التعارض وترسل التذكيرات وتوفر كشوف تسوية مالية شفافة.', metaEn: 'Verified Mathematics Educator', metaAr: 'معلم رياضيات معتمد' },
      ],
    },
    {
      id: 'sec-faq',
      type: 'faq',
      visible: true,
      titleEn: 'Frequently Asked Questions',
      titleAr: 'الأسئلة الشائعة',
      subtitleEn: 'Clear answers about verification, privacy, payments, and parent monitoring.',
      subtitleAr: 'إجابات واضحة حول التحقق من المعلمين والخصوصية والمدفوعات.',
      items: [
        { id: 'q1', titleEn: 'Why are teacher profiles and prices hidden before login?', titleAr: 'لماذا لا تظهر ملفات المعلمين والأسعار قبل تسجيل الدخول؟', descEn: 'To protect educator privacy and ensure students only discover verified teachers matched to their educational stage inside the authenticated Student Application.', descAr: 'لحماية خصوصية المعلمين وضمان تصفح المعلمين المعتمدين فقط داخل تطبيق الطالب بعد تسجيل الدخول.' },
        { id: 'q2', titleEn: 'How are teachers verified on NEXORA?', titleAr: 'كيف يتم اعتماد المعلمين في نيكسورا؟', descEn: 'Every teacher submits academic degrees, experience records, and certificates reviewed by a dedicated Teacher Verification Officer before becoming discoverable.', descAr: 'يقدم كل معلم مؤهلاته وشهاداته ليتم مراجعتها واعتمادها من مسؤول التحقق قبل الظهور للطلاب.' },
        { id: 'q3', titleEn: 'How does parent-child linking work?', titleAr: 'كيف يعمل ربط ولي الأمر بالطالب؟', descEn: 'Parents submit their child’s unique Student ID (e.g., NX-2026-0001) and complete authorization verification before accessing attendance and progress reports.', descAr: 'يدخل ولي الأمر رقم الطالب الفريد ويكمل خطوة التحقق الأمني للوصول إلى تقارير الحضور والتقدم.' },
        { id: 'q4', titleEn: 'Which payment methods are supported?', titleAr: 'ما طرق الدفع المتاحة؟', descEn: 'Student lesson bookings are processed securely via Paymob, supporting bank cards and mobile wallets including Vodafone Cash where available.', descAr: 'تتم المدفوعات عبر بوابة Paymob الموثقة وتدعم البطاقات البنكية والمحافظ الإلكترونية مثل فودافون كاش.' },
      ],
    },
    {
      id: 'sec-contact',
      type: 'contact',
      visible: true,
      titleEn: 'Get in Touch with NEXORA Support',
      titleAr: 'تواصل مع فريق دعم نيكسورا',
      subtitleEn: 'Have questions about school partnerships, verification, or parent access? Send us a message.',
      subtitleAr: 'هل لديك استفسار حول التسجيل أو الشراكات التعليمية؟ أرسل لنا رسالتك.',
    },
  ];

  const defaultTheme = {
    navyColor: '#173D6A',
    primaryColor: '#3185D8',
    greenColor: '#269B69',
    bgColor: '#F5F7FA',
    fontSizeScale: 'md',
    cardRadius: 'lg',
  };

  const insertCms = db.prepare(`
    INSERT INTO cms_pages (target, slug, title_en, title_ar, status, version, draft_json, published_json, published_at)
    VALUES (?, ?, ?, ?, 'published', 1, ?, ?, datetime('now'))
  `);
  const pubPayload = JSON.stringify({ theme: defaultTheme, sections: publicSections });
  const pubPageId = insertCms.run('public_website', 'home', 'NEXORA Public Website', 'الموقع العام لنيكسورا', pubPayload, pubPayload).lastInsertRowid as number;

  const studentAppPayload = JSON.stringify({
    theme: defaultTheme,
    sections: [
      { id: 'stu-welcome', type: 'hero', visible: true, titleEn: 'Your Learning Command Center', titleAr: 'مركزك التعليمي المتكامل', subtitleEn: 'Discover verified educators, join live classrooms, and submit homework on time.', subtitleAr: 'اكتشف المعلمين المعتمدين وانضم للفصول المباشرة وسلّم واجباتك في موعدها.' },
    ],
  });
  const stuPageId = insertCms.run('student_app', 'student', 'Student Application Layout', 'تخصيص تطبيق الطالب', studentAppPayload, studentAppPayload).lastInsertRowid as number;

  const teacherAppPayload = JSON.stringify({
    theme: defaultTheme,
    sections: [
      { id: 'tch-welcome', type: 'hero', visible: true, titleEn: 'Educator Studio & Financial Ledger', titleAr: 'استوديو المعلم والسجل المالي', subtitleEn: 'Manage availability, host live interactive lessons, and track weekly verified settlements.', subtitleAr: 'أدر جدولك وقدّم حصصك المباشرة وتابع تسوياتك الأسبوعية بشفافية.' },
    ],
  });
  const tchPageId = insertCms.run('teacher_app', 'teacher', 'Teacher Application Layout', 'تخصيص تطبيق المعلم', teacherAppPayload, teacherAppPayload).lastInsertRowid as number;

  const parentAppPayload = JSON.stringify({
    theme: defaultTheme,
    sections: [
      { id: 'par-welcome', type: 'hero', visible: true, titleEn: 'Family Academic Oversight', titleAr: 'متابعة ولي الأمر الأكاديمية', subtitleEn: 'Monitor attendance, teacher feedback, and downloadable PDF progress reports.', subtitleAr: 'راقب الحضور وملاحظات المعلمين وتقارير التقدم PDF لكل ابن.' },
    ],
  });
  const parPageId = insertCms.run('parent_app', 'parent', 'Parent Application Layout', 'تخصيص تطبيق ولي الأمر', parentAppPayload, parentAppPayload).lastInsertRowid as number;

  const insertVer = db.prepare('INSERT INTO cms_versions (page_id, version, content_json, note) VALUES (?, 1, ?, ?)');
  insertVer.run(pubPageId, pubPayload, 'Initial approved NEXORA template');
  insertVer.run(stuPageId, studentAppPayload, 'Initial Student App layout');
  insertVer.run(tchPageId, teacherAppPayload, 'Initial Teacher App layout');
  insertVer.run(parPageId, parentAppPayload, 'Initial Parent App layout');

  // WhatsApp config, templates, KB, logs
  db.prepare('INSERT INTO whatsapp_config (id) VALUES (1)').run();
  const insertTpl = db.prepare('INSERT INTO whatsapp_templates (key, name, category, body_en, body_ar, enabled) VALUES (?, ?, ?, ?, ?, 1)');
  insertTpl.run(
    'booking_confirmation_student',
    'Booking Confirmation (Student)',
    'UTILITY',
    'Hello {{studentName}}, your {{subject}} lesson with {{teacherName}} on {{date}} at {{time}} ({{duration}} min) is CONFIRMED. Ref: {{bookingRef}}.',
    'مرحباً {{studentName}}، تم تأكيد حصتك في {{subject}} مع {{teacherName}} يوم {{date}} الساعة {{time}} ({{duration}} دقيقة). رقم الحجز: {{bookingRef}}.'
  );
  insertTpl.run(
    'booking_confirmation_teacher',
    'Booking Confirmation (Teacher)',
    'UTILITY',
    'Hello {{teacherName}}, new confirmed {{lessonType}} booking from {{studentName}} ({{grade}}) for {{subject}} on {{date}} at {{time}}. Ref: {{bookingRef}}.',
    'مرحباً {{teacherName}}، حجز جديد مؤكد من الطالب {{studentName}} ({{grade}}) لمادة {{subject}} يوم {{date}} الساعة {{time}}. المرجع: {{bookingRef}}.'
  );
  insertTpl.run(
    'booking_confirmation_parent',
    'Booking Confirmation (Parent)',
    'UTILITY',
    'Hello Parent, {{childName}} has a confirmed {{subject}} lesson with {{teacherName}} on {{date}} at {{time}}.',
    'مرحباً ولي الأمر، تم تأكيد حصة {{subject}} لابنكم {{childName}} مع {{teacherName}} يوم {{date}} الساعة {{time}}.'
  );
  insertTpl.run(
    'reminder_24h',
    '24-Hour Lesson Reminder',
    'UTILITY',
    'Reminder: Your {{subject}} lesson starts in 24 hours ({{date}} at {{time}}).',
    'تذكير: حصتك في {{subject}} تبدأ خلال 24 ساعة ({{date}} الساعة {{time}}).'
  );
  insertTpl.run(
    'reminder_60m',
    '60-Minute Lesson Reminder',
    'UTILITY',
    'Starting soon: Your {{subject}} live classroom opens in 60 minutes ({{time}}).',
    'تبدأ قريباً: فصلك المباشر لمادة {{subject}} يفتح خلال 60 دقيقة ({{time}}).'
  );
  insertTpl.run(
    'daily_schedule_summary',
    'Daily Schedule Summary',
    'UTILITY',
    'Good morning! Here is your NEXORA schedule for today: {{summary}}.',
    'صباح الخير! إليك جدول حصصك اليوم على منصة نيكسورا: {{summary}}.'
  );
  insertTpl.run(
    'lesson_cancelled',
    'Cancellation Alert',
    'UTILITY',
    'Notice: The {{subject}} lesson scheduled for {{date}} at {{time}} (Ref: {{bookingRef}}) has been cancelled. Pending reminders were cleared.',
    'تنبيه: تم إلغاء حصة {{subject}} المقررة يوم {{date}} الساعة {{time}} (مرجع: {{bookingRef}}) وإلغاء التذكيرات.'
  );
  insertTpl.run(
    'lesson_rescheduled',
    'Rescheduling Alert',
    'UTILITY',
    'Schedule Update: Your {{subject}} lesson moved from {{oldSchedule}} to {{newSchedule}}. Ref: {{bookingRef}}.',
    'تحديث الموعد: تم نقل حصة {{subject}} من {{oldSchedule}} إلى {{newSchedule}}. مرجع: {{bookingRef}}.'
  );

  const insertKB = db.prepare('INSERT INTO whatsapp_knowledge_base (category, title_en, title_ar, content_en, content_ar, active) VALUES (?, ?, ?, ?, ?, 1)');
  insertKB.run('Policies', 'Cancellation & Rescheduling Policy', 'سياسة الإلغاء وإعادة الجدولة', 'Lessons cancelled at least 24 hours in advance qualify for full credit or rescheduling. Late cancellations under 6 hours require admin review.', 'يمكن إلغاء أو تعديل الحصة قبل الموعد بـ 24 ساعة مجاناً. الإلغاء قبل الحصة بأقل من 6 ساعات يخضع لمراجعة الإدارة.');
  insertKB.run('Payments', 'Paymob & Refund Process', 'المدفوعات والاسترداد عبر Paymob', 'Student payments are verified server-side via Paymob callbacks (Card & Vodafone Cash). Approved refunds are returned via ledger reversal.', 'تُوثّق المدفوعات عبر Paymob من الخادم وتدعم البطاقات وفودافون كاش. وتُعالج طلبات الاسترداد عبر السجل المالي.');
  insertKB.run('Classroom', 'Joining the Live Virtual Classroom', 'دخول الفصل الافتراضي المباشر', 'Open your Lessons tab 10 minutes before start time and click Join Classroom to access live audio/video and the interactive whiteboard.', 'افتح تبويب الحصص قبل الموعد بـ 10 دقائق واضغط على دخول الفصل الافتراضي.');

  db.prepare(`
    INSERT INTO whatsapp_messages (user_id, phone, role, direction, message_type, template_key, body, status, ai_handled)
    VALUES (?, '+201001112233', 'student', 'outbound', 'template', 'booking_confirmation_student', 'Hello Sara Al-Mansour, your Mathematics lesson with Dr. Tariq Hassan is CONFIRMED. Ref: BK-2026-1003.', 'delivered', 0)
  `).run(student1Id);

  db.prepare(`
    INSERT INTO scheduled_reminders (booking_id, user_id, reminder_type, scheduled_for, status)
    VALUES (?, ?, '24h_before', datetime('now', '+6 hours'), 'scheduled')
  `).run(b3, student1Id);
  db.prepare(`
    INSERT INTO scheduled_reminders (booking_id, user_id, reminder_type, scheduled_for, status)
    VALUES (?, ?, '60m_before', datetime('now', '+23 hours'), 'scheduled')
  `).run(b3, student1Id);

  // Platform settings
  const insertSetting = db.prepare('INSERT INTO platform_settings (key, value_json) VALUES (?, ?)');
  insertSetting.run('general', JSON.stringify({
    platformName: 'NEXORA',
    taglineEn: 'Learn Without Borders',
    taglineAr: 'تعلّم بلا حدود',
    domain: 'nexora.edu',
    defaultLanguage: 'ar',
    currency: 'EGP',
    timezone: 'Africa/Cairo',
    supportEmail: 'support@nexora.edu',
    supportPhone: '+20 2 2555 0199',
    maintenanceMode: false,
    cancellationWindowHours: 24,
    maxUploadMb: 25,
  }));

  writeAuditLog({
    actorId: null,
    actorName: 'System Bootstrap',
    actorRole: 'system',
    action: 'DATABASE_SEEDED',
    entityType: 'system',
    entityId: 'nexora.db',
    newValue: 'Initial production schema and seed records created',
  });
}
