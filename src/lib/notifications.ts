import type { Language } from '../types/nexora';

export interface NotificationItem {
  id?: number | string;
  is_read?: number | boolean | null;
  title_en?: string;
  title_ar?: string;
  body_en?: string;
  body_ar?: string;
  category?: string;
  created_at?: string;
  [key: string]: unknown;
}

export function getUnreadNotificationCount(notifications: NotificationItem[] | null | undefined): number {
  if (!Array.isArray(notifications)) return 0;
  return notifications.filter((n) => Number(n?.is_read ?? 0) === 0).length;
}

export function markNotificationsReadLocally<T extends NotificationItem>(notifications: T[] | null | undefined): T[] {
  if (!Array.isArray(notifications)) return [];
  return notifications.map((n) => ({ ...n, is_read: 1 }));
}

export function shouldPlayNotificationSound(prevUnreadCount: number | null, nextUnreadCount: number): boolean {
  if (nextUnreadCount <= 0) return false;
  if (prevUnreadCount === null) return false;
  return nextUnreadCount > prevUnreadCount;
}

let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let unlockListenerAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function ensureNotificationAudioUnlocked(): void {
  if (typeof window === 'undefined' || unlockListenerAttached) return;
  unlockListenerAttached = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().then(() => {
        audioUnlocked = true;
      }).catch(() => {});
    } else {
      audioUnlocked = true;
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

export function playNotificationSound(): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(880, 0, 0.14, 0.11);
    playTone(1174.66, 0.1, 0.19, 0.12);
    audioUnlocked = true;
    return true;
  } catch {
    return audioUnlocked;
  }
}

const STATUS_AR: Record<string, string> = {
  pending: 'قيد المراجعة',
  approved: 'معتمد',
  rejected: 'مرفوض',
  docs_requested: 'مطلوب مستندات',
  confirmed: 'مؤكد',
  completed: 'مكتمل',
  cancelled: 'ملغى',
  rescheduled: 'مُعاد جدولته',
  pending_payment: 'بانتظار الدفع',
  disputed: 'قيد النزاع',
  present: 'حاضر',
  absent: 'غائب',
  late: 'متأخر',
  submitted: 'تم التسليم',
  graded: 'تم التقييم',
  resubmission_requested: 'مطلوب إعادة التسليم',
  verified: 'موثق',
  unlinked: 'غير مرتبط',
  open: 'مفتوح',
  in_progress: 'قيد المعالجة',
  resolved: 'تم الحل',
  reopened: 'مُعاد فتحه',
  closed: 'مغلق',
  scheduled: 'مجدول',
  live: 'مباشر الآن',
  paid: 'مدفوع',
  failed: 'فشل',
  refunded: 'مسترد',
  success: 'مكتمل',
  blocked: 'محجوب',
};

const STATUS_EN: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  docs_requested: 'Docs Requested',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  rescheduled: 'Rescheduled',
  pending_payment: 'Pending Payment',
  disputed: 'Disputed',
  present: 'Present',
  absent: 'Absent',
  late: 'Late',
  submitted: 'Submitted',
  graded: 'Graded',
  resubmission_requested: 'Resubmission Requested',
  verified: 'Verified',
  unlinked: 'Unlinked',
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  reopened: 'Reopened',
  closed: 'Closed',
  scheduled: 'Scheduled',
  live: 'Live',
  paid: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
  success: 'Completed',
  blocked: 'Blocked',
};

export function localizeStatusLabel(status: string | null | undefined, lang: Language): string {
  const key = String(status || 'pending').trim().toLowerCase();
  if (lang === 'ar') {
    return STATUS_AR[key] || 'قيد المتابعة';
  }
  return STATUS_EN[key] || key.replace(/_/g, ' ');
}

export function localizeMaterialType(type: string | null | undefined, lang: Language): string {
  const key = String(type || 'document').trim().toLowerCase();
  if (lang === 'ar') {
    if (key === 'pdf') return 'ملف مستند';
    if (key === 'document') return 'مستند دراسي';
    if (key === 'image') return 'صورة تعليمية';
    if (key === 'video') return 'فيديو تعليمي';
    if (key === 'link') return 'رابط تعليمي';
    if (key === 'summary') return 'ملخص دراسي';
    return 'ملف تعليمي';
  }
  if (key === 'pdf') return 'PDF Document';
  if (key === 'document') return 'Document';
  if (key === 'image') return 'Image';
  if (key === 'video') return 'Video';
  if (key === 'link') return 'Link';
  if (key === 'summary') return 'Summary';
  return 'Study File';
}

export function localizeWalletProvider(provider: string | null | undefined, lang: Language): string {
  const raw = String(provider || '').trim();
  if (lang !== 'ar') return raw || 'Electronic Wallet';
  const low = raw.toLowerCase();
  if (low.includes('vodafone')) return 'فودافون كاش';
  if (low.includes('instapay')) return 'إنستا باي';
  if (low.includes('orange')) return 'أورنج كاش';
  if (low.includes('etisalat')) return 'اتصالات كاش';
  return raw || 'محفظة إلكترونية';
}

export function localizeLessonType(type: string | null | undefined, lang: Language): string {
  const isGroup = String(type || '').toLowerCase() === 'group';
  if (lang === 'ar') return isGroup ? 'جماعية' : 'فردية';
  return isGroup ? 'Group' : '1-on-1';
}
