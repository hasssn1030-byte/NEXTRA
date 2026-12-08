import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Home,
  MessageSquare,
  Plus,
  Settings,
  Star,
  Trash2,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { PortalShell, type NavItem } from '../components/PortalShell';
import { StatusText } from '../components/NexoraBrand';
import { AccountSettingsPanel, MessagesPanel } from '../components/AccountPanels';
import { SocialProfilePage } from './SocialProfilePage';
import { useApp } from '../contexts/AppContext';
import { apiFetch } from '../lib/api';
import {
  ensureNotificationAudioUnlocked,
  getUnreadNotificationCount,
  localizeLessonType,
  localizeMaterialType,
  localizeStatusLabel,
  localizeWalletProvider,
  markNotificationsReadLocally,
  playNotificationSound,
  shouldPlayNotificationSound,
  type NotificationItem,
} from '../lib/notifications';
import type { Stage, Subject } from '../types/nexora';

const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function TeacherApp() {
  const { user, lang, navigate } = useApp();
  const [tab, setTab] = useState(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('tab') === 'messages' || sp.has('msg') || sp.has('shareKey')) return 'messages';
      if (sp.get('tab') === 'settings') return 'settings';
    }
    return 'overview';
  });
  const [dash, setDash] = useState<Record<string, unknown> | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const prevUnreadRef = useRef<number | null>(null);

  const switchTab = (nextTab: string) => {
    setTab((current) => {
      if (current === nextTab) return current;
      window.history.pushState({ nexoraTeacherTab: nextTab }, '', window.location.pathname + window.location.search);
      return nextTab;
    });
  };

  const [profileForm, setProfileForm] = useState({
    bio: '',
    qualifications: '',
    experienceYears: 5,
    languages: 'Arabic, English',
    introVideoUrl: '',
    individualRate: 250,
    groupRate: 120,
    lessonDurationMin: 60,
  });

  const [subjectReq, setSubjectReq] = useState({ subjectName: '', stageId: 1, justification: '' });
  const [availForm, setAvailForm] = useState({
    mode: 'weekly' as 'weekly' | 'date',
    dayOfWeek: 0,
    specificDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    startTime: '16:00',
    endTime: '20:00',
    isBlocked: false,
  });

  const [lessonForm, setLessonForm] = useState({
    title: '',
    subjectId: 1,
    stageId: 1,
    description: '',
    lessonType: 'group' as 'individual' | 'group',
    lessonDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    startTime: '18:00',
    durationMin: 60,
    price: 120,
    maxParticipants: 10,
  });

  const [hwForm, setHwForm] = useState({
    studentId: '',
    subjectId: 1,
    title: '',
    description: '',
    dueDate: new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10),
    maxScore: 100,
  });

  const [gradeDrafts, setGradeDrafts] = useState<Record<number, { score: string; feedback: string }>>({});

  const [materialForm, setMaterialForm] = useState({
    subjectId: 1,
    title: '',
    materialType: 'pdf',
    fileUrl: '',
    description: '',
  });

  const [walletForm, setWalletForm] = useState({
    provider: 'Vodafone Cash',
    walletNumber: '',
    accountHolder: '',
  });
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawNotes, setWithdrawNotes] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  const loadDashboard = () => {
    apiFetch<Record<string, unknown>>('/api/teacher/dashboard')
      .then((d) => {
        setDash(d);
        const t = d.teacher as Record<string, unknown> | undefined;
        if (t) {
          setProfileForm({
            bio: String(t.bio || ''),
            qualifications: String(t.qualifications || ''),
            experienceYears: Number(t.experience_years || 0),
            languages: String(t.languages || 'Arabic, English'),
            introVideoUrl: String(t.intro_video_url || ''),
            individualRate: Number(t.individual_rate || 250),
            groupRate: Number(t.group_rate || 120),
            lessonDurationMin: Number(t.lesson_duration_min || 60),
          });
        }
        const w = d.wallet as Record<string, unknown> | undefined;
        if (w) {
          setWalletForm({
            provider: String(w.provider || 'Vodafone Cash'),
            walletNumber: String(w.wallet_number || ''),
            accountHolder: String(w.account_holder || ''),
          });
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    ensureNotificationAudioUnlocked();
    loadDashboard();
    apiFetch<{ subjects: Subject[]; stages: Stage[] }>('/api/public/bootstrap')
      .then((d) => {
        setSubjects(d.subjects);
        setStages(d.stages);
        if (d.subjects[0]) {
          setLessonForm((p) => ({ ...p, subjectId: d.subjects[0].id }));
          setHwForm((p) => ({ ...p, subjectId: d.subjects[0].id }));
          setMaterialForm((p) => ({ ...p, subjectId: d.subjects[0].id }));
        }
      })
      .catch(() => {});

    if (!window.history.state?.nexoraTeacherTab) {
      window.history.replaceState({ nexoraTeacherTab: 'overview' }, '', window.location.pathname + window.location.search);
    }
    const onPopState = (ev: PopStateEvent) => {
      const targetTab = ev.state?.nexoraTeacherTab;
      setTab(typeof targetTab === 'string' ? targetTab : 'overview');
    };
    window.addEventListener('popstate', onPopState);
    const poll = window.setInterval(loadDashboard, 20000);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.clearInterval(poll);
    };
  }, []);

  const flash = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 5000);
  };

  const navItems: NavItem[] = [
    { id: 'overview', labelEn: 'Dashboard', labelAr: 'لوحة المعلم', icon: <Home className="w-4 h-4" /> },
    { id: 'profile', labelEn: 'Profile & Rates', labelAr: 'الملف والأسعار', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'availability', labelEn: 'Availability', labelAr: 'أوقات التفرغ', icon: <Clock className="w-4 h-4" /> },
    { id: 'lessons', labelEn: 'Lessons', labelAr: 'الحصص', icon: <Video className="w-4 h-4" /> },
    { id: 'bookings', labelEn: 'Bookings & Attendance', labelAr: 'الحجوزات والحضور', icon: <Calendar className="w-4 h-4" /> },
    { id: 'students', labelEn: 'Students & Reviews', labelAr: 'الطلاب والتقييمات', icon: <Users className="w-4 h-4" /> },
    { id: 'homework', labelEn: 'Homework', labelAr: 'الواجبات', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'materials', labelEn: 'Materials', labelAr: 'المواد التعليمية', icon: <FileText className="w-4 h-4" /> },
    { id: 'earnings', labelEn: 'Earnings & Wallet', labelAr: 'الأرباح وسحب الرصيد', icon: <Wallet className="w-4 h-4" /> },
    { id: 'messages', labelEn: 'Messages', labelAr: 'الرسائل', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'settings', labelEn: 'Profile & Settings', labelAr: 'ملفي والإعدادات', icon: <Settings className="w-4 h-4" /> },
  ];

  const teacher = (dash?.teacher || {}) as Record<string, unknown>;
  const balances = (dash?.balances || {
    pending: 0,
    available: 0,
    held: 0,
    inSettlement: 0,
    paid: 0,
    reversed: 0,
  }) as Record<string, number>;
  const bookings = (dash?.bookings || []) as Array<Record<string, unknown>>;
  const lessons = (dash?.lessons || []) as Array<Record<string, unknown>>;
  const availability = (dash?.availability || []) as Array<Record<string, unknown>>;
  const teacherSubjects = (dash?.teacherSubjects || []) as Array<Record<string, unknown>>;
  const subjectRequests = (dash?.subjectRequests || []) as Array<Record<string, unknown>>;
  const students = (dash?.students || []) as Array<Record<string, unknown>>;
  const homework = (dash?.homework || []) as Array<Record<string, unknown>>;
  const submissions = (dash?.submissions || []) as Array<Record<string, unknown>>;
  const materials = (dash?.materials || []) as Array<Record<string, unknown>>;
  const reviews = (dash?.reviews || []) as Array<Record<string, unknown>>;
  const ledger = (dash?.ledger || []) as Array<Record<string, unknown>>;
  const payouts = (dash?.payouts || []) as Array<Record<string, unknown>>;
  const walletTransactions = (dash?.walletTransactions || []) as Array<Record<string, unknown>>;
  const wallet = (dash?.wallet || null) as Record<string, unknown> | null;
  const financialConfig = (dash?.financialConfig || { minPayoutThreshold: 100, currency: 'EGP' }) as {
    minPayoutThreshold: number;
    currency: string;
  };
  const notifications = (dash?.notifications || []) as NotificationItem[];
  const unreadCount = getUnreadNotificationCount(notifications);

  useEffect(() => {
    if (!dash) return;
    if (shouldPlayNotificationSound(prevUnreadRef.current, unreadCount)) {
      playNotificationSound();
    }
    prevUnreadRef.current = unreadCount;
  }, [dash, unreadCount]);

  const markNotificationsRead = async () => {
    setDash((prev) => {
      if (!prev) return prev;
      const list = (prev.notifications as NotificationItem[]) || [];
      return { ...prev, notifications: markNotificationsReadLocally(list) };
    });
    prevUnreadRef.current = 0;
    try {
      await apiFetch('/api/notifications/read', { method: 'POST' });
    } catch {
      // Keep local read state
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      flash('ok', lang === 'ar' ? 'تم حفظ الملف التعليمي والأسعار.' : 'Profile and lesson rates saved.');
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : lang === 'ar' ? 'تعذر تحديث الملف التعليمي.' : 'Failed to update profile.');
    }
  };

  const requestNewSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/subject-requests', {
        method: 'POST',
        body: JSON.stringify(subjectReq),
      });
      setSubjectReq({ subjectName: '', stageId: 1, justification: '' });
      flash('ok', lang === 'ar' ? 'تم إرسال طلب إضافة المادة للمراجعة.' : 'Subject request submitted for Admin review.');
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : lang === 'ar' ? 'تعذر إرسال طلب المادة.' : 'Failed to request subject.');
    }
  };

  const addAvailability = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/availability', {
        method: 'POST',
        body: JSON.stringify({
          dayOfWeek: availForm.mode === 'weekly' ? availForm.dayOfWeek : null,
          specificDate: availForm.mode === 'date' ? availForm.specificDate : null,
          startTime: availForm.startTime,
          endTime: availForm.endTime,
          isBlocked: availForm.isBlocked,
        }),
      });
      flash('ok', lang === 'ar' ? 'تم تحديث جدول التفرغ.' : 'Availability slot added.');
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : lang === 'ar' ? 'تعذر إضافة وقت التفرغ.' : 'Failed to add availability.');
    }
  };

  const deleteAvailability = async (id: number) => {
    await apiFetch(`/api/teacher/availability/${id}`, { method: 'DELETE' });
    loadDashboard();
  };

  const createLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/lessons', {
        method: 'POST',
        body: JSON.stringify(lessonForm),
      });
      setLessonForm((p) => ({ ...p, title: '', description: '' }));
      flash('ok', lang === 'ar' ? 'تم إنشاء الحصة وإعداد الفصل الافتراضي.' : 'Lesson created with virtual classroom ready.');
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : lang === 'ar' ? 'تعذر إنشاء الحصة.' : 'Failed to create lesson.');
    }
  };

  const markAttendance = async (bookingId: number, attendanceStatus: string, completeLesson: boolean) => {
    try {
      await apiFetch(`/api/teacher/bookings/${bookingId}/attendance`, {
        method: 'POST',
        body: JSON.stringify({ attendanceStatus, completeLesson }),
      });
      flash(
        'ok',
        completeLesson
          ? lang === 'ar'
            ? 'تم تأكيد إتمام الحصة وتحويل الأرباح للرصيد المتاح.'
            : 'Lesson marked completed and earnings released to Available balance.'
          : lang === 'ar'
            ? 'تم تسجيل الحضور.'
            : 'Attendance recorded.'
      );
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to update attendance.');
    }
  };

  const createHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/homework', {
        method: 'POST',
        body: JSON.stringify({
          ...hwForm,
          studentId: hwForm.studentId ? Number(hwForm.studentId) : null,
        }),
      });
      setHwForm((p) => ({ ...p, title: '', description: '' }));
      flash('ok', lang === 'ar' ? 'تم إرسال الواجب للطلاب.' : 'Homework assignment published.');
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to create homework.');
    }
  };

  const gradeSubmission = async (subId: number, requestResubmission: boolean) => {
    const draft = gradeDrafts[subId] || { score: '95', feedback: '' };
    try {
      await apiFetch(`/api/teacher/homework/submissions/${subId}/grade`, {
        method: 'POST',
        body: JSON.stringify({
          score: Number(draft.score || 0),
          feedback: draft.feedback,
          requestResubmission,
        }),
      });
      flash(
        'ok',
        requestResubmission
          ? (lang === 'ar' ? 'تم طلب إعادة التسليم.' : 'Resubmission requested.')
          : (lang === 'ar' ? 'تم تقييم الواجب بنجاح.' : 'Submission graded.')
      );
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : (lang === 'ar' ? 'تعذر حفظ التقييم.' : 'Failed to grade submission.'));
    }
  };

  const addMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/materials', {
        method: 'POST',
        body: JSON.stringify(materialForm),
      });
      setMaterialForm((p) => ({ ...p, title: '', fileUrl: '', description: '' }));
      flash('ok', lang === 'ar' ? 'تمت إضافة المادة التعليمية.' : 'Learning material added.');
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to upload material.');
    }
  };

  const saveWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/teacher/wallet', {
        method: 'PATCH',
        body: JSON.stringify(walletForm),
      });
      flash(
        'ok',
        lang === 'ar'
          ? 'تم تحديث بيانات المحفظة الإلكترونية وهي بانتظار التحقق الإداري.'
          : 'Electronic wallet saved and queued for Finance Admin verification.'
      );
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save wallet.');
    }
  };

  const submitWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(withdrawAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      flash('err', lang === 'ar' ? 'يرجى إدخال مبلغ سحب صحيح.' : 'Please enter a valid withdrawal amount.');
      return;
    }
    setWithdrawing(true);
    try {
      const res = await apiFetch<{ payoutRef: string; amount: number }>('/api/teacher/withdrawals', {
        method: 'POST',
        body: JSON.stringify({ amount: amt, notes: withdrawNotes }),
      });
      setWithdrawAmount('');
      setWithdrawNotes('');
      flash(
        'ok',
        lang === 'ar'
          ? `تم إرسال طلب سحب الرصيد (${res.payoutRef}) بمبلغ ${res.amount} ج.م بنجاح.`
          : `Withdrawal request (${res.payoutRef}) for ${res.amount} EGP submitted successfully.`
      );
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : (lang === 'ar' ? 'تعذر تنفيذ طلب السحب.' : 'Withdrawal request failed.'));
    } finally {
      setWithdrawing(false);
    }
  };

  const verificationStatus = String(teacher.verification_status || user?.verificationStatus || 'pending');
  const upcomingBookings = bookings.filter((b) => b.booking_status === 'confirmed' || b.booking_status === 'rescheduled');
  const completedBookings = bookings.filter((b) => b.booking_status === 'completed');

  return (
    <PortalShell
      portalTitleEn="Teacher Application"
      portalTitleAr="تطبيق المعلم"
      navItems={navItems}
      mobilePrimaryIds={['overview', 'lessons', 'bookings', 'earnings']}
      activeTab={tab}
      onSelectTab={switchTab}
      notifications={notifications}
      onMarkNotificationsRead={markNotificationsRead}
    >
      {notice && (
        <div
          role="alert"
          className={`mb-5 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-[#269B69]/10 text-[#269B69] border border-[#269B69]/30'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {verificationStatus !== 'approved' && (
        <div className="mb-5 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-amber-900">
              {lang === 'ar'
                ? `حالة توثيق المعلم: ${localizeStatusLabel(verificationStatus, lang)}`
                : `Teacher Verification Status: ${localizeStatusLabel(verificationStatus, lang)}`}
            </p>
            <p className="text-xs text-amber-800 mt-0.5">
              {String(
                teacher.verification_notes ||
                  (lang === 'ar'
                    ? 'لن يظهر ملفك في بحث الطلاب حتى يتم اعتماد حسابك من الإدارة.'
                    : 'Your profile remains hidden from Student discovery until approved by the Verification Officer.')
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => switchTab('profile')}
            className="px-4 py-2 rounded-xl bg-amber-900 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'استكمال الملف' : 'Complete Profile'}
          </button>
        </div>
      )}

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#3185D8]">
                {lang === 'ar' ? 'مركز التدريس' : 'Teaching Command Center'}
              </p>
              <h1 className="text-2xl font-bold text-[#173D6A] mt-1">
                {lang === 'ar' ? `مرحباً، ${user?.fullName}` : `Welcome, ${user?.fullName}`}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                {lang === 'ar' ? 'الحالة:' : 'Verification:'}{' '}
                <StatusText
                  status={verificationStatus === 'approved' ? 'success' : 'warning'}
                  label={localizeStatusLabel(verificationStatus, lang)}
                />
                {' · '}
                <span className="font-mono-num">
                  {Number(teacher.avg_rating || 5).toFixed(1)} ★ ({Number(teacher.review_count || 0)})
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => switchTab('lessons')}
              className="px-4 py-2.5 rounded-xl bg-[#3185D8] text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إنشاء حصة جديدة' : 'Schedule Lesson'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: lang === 'ar' ? 'الطلاب' : 'Enrolled Students', val: students.length },
              { label: lang === 'ar' ? 'حجوزات قادمة' : 'Upcoming Bookings', val: upcomingBookings.length },
              { label: lang === 'ar' ? 'حصص مكتملة' : 'Completed Lessons', val: completedBookings.length },
              { label: lang === 'ar' ? 'متاح للتسوية' : 'Available Balance', val: `${balances.available.toFixed(0)} ${lang === 'ar' ? 'ج.م' : 'EGP'}` },
            ].map((s) => (
              <div key={s.label} className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500 font-medium">{s.label}</p>
                <p className="text-2xl font-bold text-[#173D6A] font-mono-num mt-1">{s.val}</p>
              </div>
            ))}
          </div>

          {/* 6 Financial Buckets */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-[#173D6A]">
                {lang === 'ar' ? 'ملخص الأرصدة المالية' : 'Earnings Balance Buckets'}
              </h2>
              <button
                type="button"
                onClick={() => switchTab('earnings')}
                className="text-xs font-semibold text-[#3185D8] hover:underline"
              >
                {lang === 'ar' ? 'سجل الأرباح والمحفظة' : 'View Ledger & Wallet'}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: lang === 'ar' ? 'معلق' : 'Pending', val: balances.pending, cls: 'text-amber-700' },
                { label: lang === 'ar' ? 'متاح' : 'Available', val: balances.available, cls: 'text-[#269B69]' },
                { label: lang === 'ar' ? 'محتجز' : 'Held', val: balances.held, cls: 'text-slate-700' },
                { label: lang === 'ar' ? 'قيد التسوية' : 'In Settlement', val: balances.inSettlement, cls: 'text-[#3185D8]' },
                { label: lang === 'ar' ? 'مدفوع' : 'Paid', val: balances.paid, cls: 'text-[#173D6A]' },
                { label: lang === 'ar' ? 'مسترد' : 'Reversed', val: balances.reversed, cls: 'text-red-700' },
              ].map((b) => (
                <div key={b.label} className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200">
                  <p className="text-[11px] text-slate-500">{b.label}</p>
                  <p className={`text-lg font-bold font-mono-num mt-0.5 ${b.cls}`}>{b.val.toFixed(2)}</p>
                  <p className="text-[10px] text-slate-400">{lang === 'ar' ? 'ج.م' : 'EGP'}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h3 className="text-base font-bold text-[#173D6A] mb-3">
                {lang === 'ar' ? 'الحصص القادمة' : 'Upcoming Bookings'}
              </h3>
              <div className="space-y-3">
                {upcomingBookings.slice(0, 4).map((b) => (
                  <div key={String(b.id)} className="p-3.5 rounded-xl bg-[#F5F7FA] flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-[#173D6A]">
                        {lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en)} · {String(b.student_name)}
                      </p>
                      <p className="text-xs text-slate-600 font-mono-num mt-0.5">
                        {String(b.lesson_date)} · {String(b.start_time)} ({String(b.duration_min)} {lang === 'ar' ? 'د' : 'min'})
                      </p>
                    </div>
                    {Boolean(b.room_id) && (
                      <button
                        type="button"
                        onClick={() => navigate(`/classroom/${String(b.room_id)}`)}
                        className="px-3 py-1.5 rounded-lg bg-[#269B69] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        {lang === 'ar' ? 'بدء الفصل' : 'Launch Room'}
                      </button>
                    )}
                  </div>
                ))}
                {upcomingBookings.length === 0 && (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    {lang === 'ar' ? 'لا توجد حجوزات قادمة حالياً.' : 'No upcoming bookings yet.'}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h3 className="text-base font-bold text-[#173D6A] mb-3">
                {lang === 'ar' ? 'الإشعارات' : 'Recent Notifications'}
              </h3>
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {notifications.map((n, idx) => (
                  <div key={String(n.id ?? idx)} className="p-3 rounded-xl bg-[#F5F7FA] text-xs">
                    <p className="font-bold text-[#173D6A]">
                      {lang === 'ar' ? String(n.title_ar || n.title_en || '') : String(n.title_en || n.title_ar || '')}
                    </p>
                    <p className="text-slate-600 mt-0.5">
                      {lang === 'ar' ? String(n.body_ar || n.body_en || '') : String(n.body_en || n.body_ar || '')}
                    </p>
                  </div>
                ))}
                {notifications.length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-6">
                    {lang === 'ar' ? 'لا توجد إشعارات حتى الآن.' : 'No notifications yet.'}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PROFILE & RATES */}
      {tab === 'profile' && <SocialProfilePage />}
      {false && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-base font-bold text-[#173D6A]">{user?.fullName}</p>
              <p className="text-xs text-slate-500 font-mono-num">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={() => switchTab('settings')}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#173D6A] hover:bg-slate-50"
            >
              {lang === 'ar' ? 'إعدادات الحساب وكلمة المرور' : 'Account & Password Settings'}
            </button>
          </div>

          <form onSubmit={saveProfile} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-[#173D6A]">
                {lang === 'ar' ? 'الملف التعليمي وأسعار الحصص' : 'Teaching Profile & Rate Settings'}
              </h2>
              <span className="text-xs text-slate-500 font-mono-num">
                {lang === 'ar' ? 'نطاق السعر المسموح:' : 'Allowed Rate Cap:'} {Number(teacher.min_rate_limit || 100)}–{Number(teacher.max_rate_limit || 1500)} {lang === 'ar' ? 'ج.م' : 'EGP'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المؤهلات العلمية' : 'Academic Qualifications'}
                </label>
                <input
                  type="text"
                  value={profileForm.qualifications}
                  onChange={(e) => setProfileForm({ ...profileForm, qualifications: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'لغات التدريس' : 'Teaching Languages'}
                </label>
                <input
                  type="text"
                  value={profileForm.languages}
                  onChange={(e) => setProfileForm({ ...profileForm, languages: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'سعر الحصة الفردية (ج.م)' : 'Individual Lesson Rate (EGP)'}
                </label>
                <input
                  type="number"
                  value={profileForm.individualRate}
                  onChange={(e) => setProfileForm({ ...profileForm, individualRate: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'سعر الحصة الجماعية (ج.م)' : 'Group Lesson Rate (EGP)'}
                </label>
                <input
                  type="number"
                  value={profileForm.groupRate}
                  onChange={(e) => setProfileForm({ ...profileForm, groupRate: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'سنوات الخبرة' : 'Years of Experience'}
                </label>
                <input
                  type="number"
                  value={profileForm.experienceYears}
                  onChange={(e) => setProfileForm({ ...profileForm, experienceYears: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المدة الافتراضية للحصة (دقيقة)' : 'Default Lesson Duration (min)'}
                </label>
                <select
                  value={profileForm.lessonDurationMin}
                  onChange={(e) => setProfileForm({ ...profileForm, lessonDurationMin: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value={45}>{lang === 'ar' ? '45 دقيقة' : '45 min'}</option>
                  <option value={60}>{lang === 'ar' ? '60 دقيقة' : '60 min'}</option>
                  <option value={90}>{lang === 'ar' ? '90 دقيقة' : '90 min'}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'نبذة تعريفية' : 'Teacher Biography'}
              </label>
              <textarea
                rows={3}
                value={profileForm.bio}
                onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-semibold hover:bg-[#102c4d]"
            >
              {lang === 'ar' ? 'حفظ التعديلات' : 'Save Profile & Rates'}
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-[#173D6A]">
              {lang === 'ar' ? 'المواد المعتمدة وطلب إضافة مادة جديدة' : 'Assigned Subjects & New Subject Request'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {teacherSubjects.map((ts) => (
                <div key={String(ts.id)} className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200 text-xs">
                  <p className="font-bold text-[#173D6A]">{lang === 'ar' ? String(ts.subject_ar) : String(ts.subject_en)}</p>
                  <p className="text-slate-500 mt-0.5">{lang === 'ar' ? String(ts.stage_ar) : String(ts.stage_en)}</p>
                </div>
              ))}
            </div>

            <form onSubmit={requestNewSubject} className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
              <input
                type="text"
                required
                placeholder={lang === 'ar' ? 'اسم المادة المقترحة' : 'Proposed subject name'}
                value={subjectReq.subjectName}
                onChange={(e) => setSubjectReq({ ...subjectReq, subjectName: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <select
                value={subjectReq.stageId}
                onChange={(e) => setSubjectReq({ ...subjectReq, stageId: Number(e.target.value) })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {stages.map((st) => (
                  <option key={st.id} value={st.id}>
                    {lang === 'ar' ? st.nameAr : st.nameEn}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder={lang === 'ar' ? 'مبرر الطلب' : 'Justification / syllabus'}
                value={subjectReq.justification}
                onChange={(e) => setSubjectReq({ ...subjectReq, justification: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#3185D8] text-white text-sm font-semibold">
                {lang === 'ar' ? 'إرسال الطلب' : 'Request Subject'}
              </button>
            </form>

            {subjectRequests.length > 0 && (
              <div className="space-y-1.5 text-xs">
                {subjectRequests.map((sr) => (
                  <div key={String(sr.id)} className="flex items-center justify-between p-2.5 rounded-lg bg-[#F5F7FA]">
                    <span className="font-medium text-[#173D6A]">{String(sr.subject_name)}</span>
                    <StatusText
                      status={sr.status === 'approved' ? 'success' : sr.status === 'rejected' ? 'danger' : 'warning'}
                      label={localizeStatusLabel(String(sr.status), lang)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* AVAILABILITY */}
      {tab === 'availability' && (
        <div className="space-y-6">
          <form onSubmit={addAvailability} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-bold text-[#173D6A]">
              {lang === 'ar' ? 'تحديد أوقات التفرغ والإجازات' : 'Weekly Availability & Blocked Dates'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {lang === 'ar' ? 'النمط' : 'Mode'}
                </label>
                <select
                  value={availForm.mode}
                  onChange={(e) => setAvailForm({ ...availForm, mode: e.target.value as 'weekly' | 'date' })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="weekly">{lang === 'ar' ? 'أسبوعي متكرر' : 'Weekly Recurring'}</option>
                  <option value="date">{lang === 'ar' ? 'تاريخ محدد' : 'Specific Date'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {availForm.mode === 'weekly' ? (lang === 'ar' ? 'اليوم' : 'Day') : lang === 'ar' ? 'التاريخ' : 'Date'}
                </label>
                {availForm.mode === 'weekly' ? (
                  <select
                    value={availForm.dayOfWeek}
                    onChange={(e) => setAvailForm({ ...availForm, dayOfWeek: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                  >
                    {DAYS_EN.map((d, idx) => (
                      <option key={d} value={idx}>
                        {lang === 'ar' ? DAYS_AR[idx] : d}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="date"
                    value={availForm.specificDate}
                    onChange={(e) => setAvailForm({ ...availForm, specificDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {lang === 'ar' ? 'من الساعة' : 'Start'}
                </label>
                <input
                  type="time"
                  value={availForm.startTime}
                  onChange={(e) => setAvailForm({ ...availForm, startTime: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {lang === 'ar' ? 'إلى الساعة' : 'End'}
                </label>
                <input
                  type="time"
                  value={availForm.endTime}
                  onChange={(e) => setAvailForm({ ...availForm, endTime: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <button type="submit" className="px-4 py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-semibold">
                {lang === 'ar' ? 'إضافة فترة' : 'Add Slot'}
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={availForm.isBlocked}
                onChange={(e) => setAvailForm({ ...availForm, isBlocked: e.target.checked })}
              />
              <span>{lang === 'ar' ? 'تحديد كفترة محجوبة / إجازة' : 'Mark as blocked / time off'}</span>
            </label>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="text-base font-bold text-[#173D6A] mb-3">
              {lang === 'ar' ? 'الجدول الحالي' : 'Active Availability Windows'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {availability.map((a) => (
                <div key={String(a.id)} className="p-3.5 rounded-xl bg-[#F5F7FA] border border-slate-200 flex items-center justify-between">
                  <div className="text-xs">
                    <p className="font-bold text-[#173D6A]">
                      {a.specific_date
                        ? String(a.specific_date)
                        : lang === 'ar'
                          ? DAYS_AR[Number(a.day_of_week)]
                          : DAYS_EN[Number(a.day_of_week)]}
                    </p>
                    <p className="text-slate-600 font-mono-num mt-0.5">
                      {String(a.start_time)} – {String(a.end_time)}
                    </p>
                    {Boolean(a.is_blocked) && <StatusText status="danger" label={localizeStatusLabel('blocked', lang)} />}
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteAvailability(Number(a.id))}
                    className="p-2 text-slate-400 hover:text-red-600"
                    aria-label={lang === 'ar' ? 'حذف الفترة' : 'Delete slot'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* LESSONS */}
      {tab === 'lessons' && (
        <div className="space-y-6">
          <form onSubmit={createLesson} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-bold text-[#173D6A]">
              {lang === 'ar' ? 'إنشاء حصة فردية أو جماعية' : 'Create Individual or Group Lesson'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'عنوان الحصة' : 'Lesson Title'}
                </label>
                <input
                  type="text"
                  required
                  value={lessonForm.title}
                  onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
                  placeholder={lang === 'ar' ? 'مثال: مراجعة التفاضل للصف الثالث الثانوي' : 'e.g., Grade 11 Calculus Intensive'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'نوع الحصة' : 'Type'}
                </label>
                <select
                  value={lessonForm.lessonType}
                  onChange={(e) => setLessonForm({ ...lessonForm, lessonType: e.target.value as 'individual' | 'group' })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="group">{lang === 'ar' ? 'حصة جماعية' : 'Group Lesson'}</option>
                  <option value="individual">{lang === 'ar' ? 'حصة فردية خاصة' : 'Individual 1-on-1'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المادة الدراسية' : 'Subject'}
                </label>
                <select
                  value={lessonForm.subjectId}
                  onChange={(e) => setLessonForm({ ...lessonForm, subjectId: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {lang === 'ar' ? s.nameAr : s.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'تاريخ الحصة' : 'Date'}
                </label>
                <input
                  type="date"
                  value={lessonForm.lessonDate}
                  onChange={(e) => setLessonForm({ ...lessonForm, lessonDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'وقت البدء' : 'Start Time'}
                </label>
                <input
                  type="time"
                  value={lessonForm.startTime}
                  onChange={(e) => setLessonForm({ ...lessonForm, startTime: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'السعر (ج.م)' : 'Price (EGP)'}
                </label>
                <input
                  type="number"
                  value={lessonForm.price}
                  onChange={(e) => setLessonForm({ ...lessonForm, price: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                />
              </div>
              <div className="sm:col-span-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'المدة المخططة للحصة (دقيقة)' : 'Planned Session Duration (minutes)'}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {[30, 45, 60, 90, 120].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setLessonForm({ ...lessonForm, durationMin: mins })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        lessonForm.durationMin === mins
                          ? 'bg-[#173D6A] text-white shadow-sm'
                          : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      {mins} {lang === 'ar' ? 'دقيقة' : 'min'}
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5 ms-auto sm:ms-2">
                    <span className="text-xs text-slate-500 font-medium">
                      {lang === 'ar' ? 'أو مخصصة:' : 'or custom:'}
                    </span>
                    <input
                      type="number"
                      min={15}
                      max={300}
                      value={lessonForm.durationMin}
                      onChange={(e) =>
                        setLessonForm({
                          ...lessonForm,
                          durationMin: Math.max(15, Number(e.target.value) || 15),
                        })
                      }
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num text-center"
                    />
                    <span className="text-xs text-slate-500">{lang === 'ar' ? 'دقيقة' : 'min'}</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  {lang === 'ar'
                    ? 'يتم تخزين المدة المخططة مع الحصة الافتراضية، ولا يبدأ مؤقت الحصة إلا بعد ضغط المعلم على زر "بدء الحصة".'
                    : 'The scheduled duration is saved with the virtual classroom; session timer starts only when the teacher presses Start Class.'}
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'أقصى عدد طلاب' : 'Max Seats'}
                </label>
                <input
                  type="number"
                  value={lessonForm.maxParticipants}
                  onChange={(e) => setLessonForm({ ...lessonForm, maxParticipants: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                />
              </div>
            </div>
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-semibold">
              {lang === 'ar' ? 'نشر الحصة' : 'Create Lesson & Classroom'}
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
            <h3 className="text-base font-bold text-[#173D6A]">{lang === 'ar' ? 'الحصص المجدولة' : 'My Scheduled Lessons'}</h3>
            {lessons.map((l) => (
              <div key={String(l.id)} className="p-4 rounded-xl bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-[#173D6A]">{String(l.title)}</p>
                  <p className="text-xs text-slate-600 mt-0.5 font-mono-num">
                    {lang === 'ar' ? String(l.subject_ar || l.subject_en) : String(l.subject_en)} · {localizeLessonType(String(l.lesson_type), lang)} · {String(l.lesson_date)} {String(l.start_time)} ·{' '}
                    {Number(l.enrolled_count || 0)}/{Number(l.max_participants || 1)} {lang === 'ar' ? 'مقعد' : 'seats'} · {Number(l.price)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/classroom/${String(l.room_id)}`)}
                  className="px-4 py-2 rounded-xl bg-[#269B69] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {lang === 'ar' ? 'دخول الفصل' : 'Open Classroom'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BOOKINGS & ATTENDANCE */}
      {tab === 'bookings' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-lg font-bold text-[#173D6A]">
            {lang === 'ar' ? 'إدارة الحجوزات وتسجيل الحضور' : 'Bookings & Attendance Confirmation'}
          </h2>
          <p className="text-xs text-slate-600">
            {lang === 'ar'
              ? 'تأكيد إتمام الحصة ينقل صافي الأرباح من الرصيد المعلق إلى الرصيد المتاح للتسوية الأسبوعية.'
              : 'Marking attendance and confirming lesson completion moves net teacher earnings from Pending to Available for weekly settlement.'}
          </p>
          <div className="space-y-3">
            {bookings.map((b) => (
              <div key={String(b.id)} className="p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-[#173D6A]">
                    {String(b.booking_ref)} · {String(b.student_name)} ({String(b.student_code || '')})
                  </p>
                  <p className="text-xs text-slate-600 font-mono-num mt-0.5">
                    {lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en)} · {String(b.lesson_date)} {String(b.start_time)}
                  </p>
                  <div className="flex items-center gap-3 mt-1">
                    <StatusText
                      status={b.booking_status === 'completed' ? 'success' : b.booking_status === 'cancelled' ? 'danger' : 'info'}
                      label={localizeStatusLabel(String(b.booking_status), lang)}
                    />
                    <span className="text-xs text-slate-500">
                      {lang === 'ar' ? 'الحضور:' : 'Attendance:'} {localizeStatusLabel(String(b.attendance_status || 'pending'), lang)}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {Boolean(b.room_id) && (
                    <button
                      type="button"
                      onClick={() => navigate(`/classroom/${String(b.room_id)}`)}
                      className="px-3 py-1.5 rounded-lg bg-[#3185D8] text-white text-xs font-semibold"
                    >
                      {lang === 'ar' ? 'دخول الغرفة' : 'Join Room'}
                    </button>
                  )}
                  {b.booking_status !== 'completed' && b.booking_status !== 'cancelled' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void markAttendance(Number(b.id), 'present', false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-[#173D6A]"
                      >
                        {lang === 'ar' ? 'تسجيل حضور' : 'Mark Present'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void markAttendance(Number(b.id), 'present', true)}
                        className="px-3 py-1.5 rounded-lg bg-[#269B69] text-white text-xs font-semibold"
                      >
                        {lang === 'ar' ? 'إتمام الحصة وإتاحة الأرباح' : 'Complete Lesson & Release Earnings'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* STUDENTS & REVIEWS */}
      {tab === 'students' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h2 className="text-lg font-bold text-[#173D6A] mb-4">{lang === 'ar' ? 'طلابي' : 'Student Roster'}</h2>
            <div className="space-y-3">
              {students.map((st) => (
                <div key={String(st.id)} className="p-3.5 rounded-xl bg-[#F5F7FA] flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold text-[#173D6A]">{String(st.fullName)}</p>
                    <p className="text-xs text-slate-500 font-mono-num">
                      {String(st.studentCode || '—')}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#3185D8] font-mono-num">
                    {Number(st.lessonCount)} {lang === 'ar' ? 'حصة' : 'lessons'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h2 className="text-lg font-bold text-[#173D6A] mb-4">{lang === 'ar' ? 'تقييمات الطلاب' : 'Student Reviews'}</h2>
            <div className="space-y-3">
              {reviews.map((r) => (
                <div key={String(r.id)} className="p-3.5 rounded-xl bg-[#F5F7FA]">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-[#173D6A]">{String(r.student_name)}</p>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 font-mono-num">
                      <Star className="w-3.5 h-3.5 fill-amber-500" />
                      {String(r.rating)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{String(r.comment)}</p>
                </div>
              ))}
              {reviews.length === 0 && (
                <p className="text-xs text-slate-400">
                  {lang === 'ar' ? 'لا توجد تقييمات حتى الآن.' : 'No reviews yet.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* HOMEWORK */}
      {tab === 'homework' && (
        <div className="space-y-6">
          <form onSubmit={createHomework} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-bold text-[#173D6A]">{lang === 'ar' ? 'إنشاء واجب منزلي' : 'Assign Homework'}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                required
                placeholder={lang === 'ar' ? 'عنوان الواجب' : 'Assignment title'}
                value={hwForm.title}
                onChange={(e) => setHwForm({ ...hwForm, title: e.target.value })}
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <select
                value={hwForm.subjectId}
                onChange={(e) => setHwForm({ ...hwForm, subjectId: Number(e.target.value) })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {lang === 'ar' ? s.nameAr : s.nameEn}
                  </option>
                ))}
              </select>
              <select
                value={hwForm.studentId}
                onChange={(e) => setHwForm({ ...hwForm, studentId: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">{lang === 'ar' ? 'جميع الطلاب' : 'All Students'}</option>
                {students.map((st) => (
                  <option key={String(st.id)} value={String(st.id)}>
                    {String(st.fullName)}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={hwForm.dueDate}
                onChange={(e) => setHwForm({ ...hwForm, dueDate: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <input
                type="number"
                value={hwForm.maxScore}
                onChange={(e) => setHwForm({ ...hwForm, maxScore: Number(e.target.value) })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                placeholder={lang === 'ar' ? 'الدرجة النهائية' : 'Max Score'}
              />
              <input
                type="text"
                placeholder={lang === 'ar' ? 'تعليمات الواجب' : 'Instructions'}
                value={hwForm.description}
                onChange={(e) => setHwForm({ ...hwForm, description: e.target.value })}
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <button type="submit" className="px-5 py-2 rounded-xl bg-[#173D6A] text-white text-sm font-semibold">
              {lang === 'ar' ? 'نشر الواجب' : 'Publish Homework'}
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-[#173D6A]">
              {lang === 'ar' ? 'تسليمات الطلاب والتصحيح' : 'Student Submissions & Grading'}
            </h3>
            {submissions.map((sub) => {
              const id = Number(sub.id);
              const draft = gradeDrafts[id] || {
                score: sub.score != null ? String(sub.score) : '95',
                feedback: String(sub.feedback || ''),
              };
              return (
                <div key={id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold text-[#173D6A]">
                      {String(sub.homework_title)} · {String(sub.student_name)}
                    </p>
                    <StatusText
                      status={sub.status === 'graded' ? 'success' : 'info'}
                      label={localizeStatusLabel(String(sub.status), lang)}
                    />
                  </div>
                  <p className="text-xs text-slate-700 bg-[#F5F7FA] p-3 rounded-lg">{String(sub.answer_text)}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="number"
                      value={draft.score}
                      onChange={(e) => setGradeDrafts({ ...gradeDrafts, [id]: { ...draft, score: e.target.value } })}
                      className="w-24 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-mono-num"
                      placeholder={lang === 'ar' ? 'الدرجة' : 'Score'}
                    />
                    <input
                      type="text"
                      value={draft.feedback}
                      onChange={(e) => setGradeDrafts({ ...gradeDrafts, [id]: { ...draft, feedback: e.target.value } })}
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                      placeholder={lang === 'ar' ? 'ملاحظات المعلم...' : 'Teacher feedback...'}
                    />
                    <button
                      type="button"
                      onClick={() => void gradeSubmission(id, false)}
                      className="px-3 py-1.5 rounded-lg bg-[#269B69] text-white text-xs font-semibold"
                    >
                      {lang === 'ar' ? 'حفظ الدرجة' : 'Save Grade'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void gradeSubmission(id, true)}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800 text-xs font-semibold"
                    >
                      {lang === 'ar' ? 'طلب إعادة التسليم' : 'Request Resubmission'}
                    </button>
                  </div>
                </div>
              );
            })}
            {homework.length > 0 && submissions.length === 0 && (
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? `الواجبات المنشورة: ${homework.length}. بانتظار تسليم الطلاب.`
                  : `Assignments published: ${homework.length}. Waiting for student submissions.`}
              </p>
            )}
          </div>
        </div>
      )}

      {/* MATERIALS */}
      {tab === 'materials' && (
        <div className="space-y-6">
          <form onSubmit={addMaterial} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-bold text-[#173D6A]">
              {lang === 'ar' ? 'رفع المواد التعليمية' : 'Upload Study Materials'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                required
                placeholder={lang === 'ar' ? 'عنوان الملف' : 'Material Title'}
                value={materialForm.title}
                onChange={(e) => setMaterialForm({ ...materialForm, title: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
              <select
                value={materialForm.subjectId}
                onChange={(e) => setMaterialForm({ ...materialForm, subjectId: Number(e.target.value) })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {lang === 'ar' ? s.nameAr : s.nameEn}
                  </option>
                ))}
              </select>
              <select
                value={materialForm.materialType}
                onChange={(e) => setMaterialForm({ ...materialForm, materialType: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="pdf">{lang === 'ar' ? 'مستند PDF' : 'PDF'}</option>
                <option value="document">{lang === 'ar' ? 'مستند نصي' : 'Document'}</option>
                <option value="image">{lang === 'ar' ? 'صورة' : 'Image'}</option>
                <option value="video">{lang === 'ar' ? 'فيديو' : 'Video'}</option>
              </select>
              <input
                type="text"
                required
                placeholder={lang === 'ar' ? 'رابط الملف (/assets/... أو https://...)' : 'Resource URL (/assets/... or https://...)'}
                value={materialForm.fileUrl}
                onChange={(e) => setMaterialForm({ ...materialForm, fileUrl: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <button type="submit" className="px-5 py-2 rounded-xl bg-[#173D6A] text-white text-sm font-semibold">
              {lang === 'ar' ? 'إضافة المادة' : 'Add Material'}
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {materials.map((m) => (
              <div key={String(m.id)} className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-semibold text-[#3185D8] uppercase">
                  {localizeMaterialType(String(m.material_type || ''), lang)}
                </p>
                <p className="text-sm font-bold text-[#173D6A] mt-1">{String(m.title)}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {lang === 'ar' ? String(m.subject_ar || m.subject_en || '') : String(m.subject_en || '')}
                </p>
                <p className="text-[11px] font-mono-num text-slate-400 truncate mt-2">{String(m.file_url)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* EARNINGS, WITHDRAWAL, LEDGER, PAYOUTS & WALLET */}
      {tab === 'earnings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: lang === 'ar' ? 'رصيد معلق' : 'Pending', val: balances.pending },
              { label: lang === 'ar' ? 'متاح للسحب' : 'Available', val: balances.available },
              { label: lang === 'ar' ? 'محتجز' : 'Held', val: balances.held },
              { label: lang === 'ar' ? 'قيد التحويل' : 'In Settlement', val: balances.inSettlement },
              { label: lang === 'ar' ? 'تم صرفه' : 'Paid', val: balances.paid },
              { label: lang === 'ar' ? 'مسترد' : 'Reversed', val: balances.reversed },
            ].map((b) => (
              <div key={b.label} className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">{b.label}</p>
                <p className="text-xl font-bold text-[#173D6A] font-mono-num mt-1">
                  {b.val.toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                </p>
              </div>
            ))}
          </div>
          {Number(balances.manualAdjustment || 0) !== 0 && (
            <div className="px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-100 text-xs text-[#173D6A] font-semibold">
              {lang === 'ar'
                ? `إجمالي تسويات الإدارة المطبقة على الرصيد المتاح: ${Number(balances.manualAdjustment) > 0 ? '+' : ''}${Number(balances.manualAdjustment).toFixed(2)} ج.م`
                : `Net administrative balance adjustments applied to Available balance: ${Number(balances.manualAdjustment) > 0 ? '+' : ''}${Number(balances.manualAdjustment).toFixed(2)} EGP`}
            </div>
          )}

          {/* Teacher Balance Withdrawal Form */}
          <div className="bg-white rounded-2xl border border-emerald-200 p-6 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#173D6A] flex items-center gap-2">
                  <ArrowDownToLine className="w-5 h-5 text-[#269B69]" />
                  <span>{lang === 'ar' ? 'سحب الرصيد المتاح' : 'Withdraw Available Balance'}</span>
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {lang === 'ar'
                    ? `يمكنك طلب سحب رصيدك المتاح (${balances.available.toFixed(2)} ج.م) بحد أدنى ${financialConfig.minPayoutThreshold} ج.م إلى محفظتك الإلكترونية.`
                    : `Request a payout from your available balance (${balances.available.toFixed(2)} EGP, minimum ${financialConfig.minPayoutThreshold} EGP) to your saved wallet.`}
                </p>
              </div>
              <div className="px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-end">
                <p className="text-[11px] font-semibold text-emerald-700">
                  {lang === 'ar' ? 'المتاح للسحب الآن' : 'Available to Withdraw'}
                </p>
                <p className="text-xl font-black text-[#269B69] font-mono-num">
                  {balances.available.toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                </p>
              </div>
            </div>

            {!wallet?.wallet_number ? (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">
                {lang === 'ar'
                  ? 'يرجى حفظ رقم المحفظة الإلكترونية أدناه أولاً لتتمكن من تقديم طلب سحب الرصيد.'
                  : 'Please save your electronic wallet details below before submitting a withdrawal request.'}
              </div>
            ) : (
              <form onSubmit={submitWithdrawal} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'المبلغ المطلوب سحبه (ج.م)' : 'Withdrawal Amount (EGP)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={financialConfig.minPayoutThreshold}
                    max={Math.max(financialConfig.minPayoutThreshold, balances.available)}
                    required
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder={String(balances.available > 0 ? balances.available.toFixed(2) : financialConfig.minPayoutThreshold)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'المحفظة المستلمة' : 'Destination Wallet'}
                  </label>
                  <div className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F5F7FA] text-xs font-mono-num text-[#173D6A] truncate">
                    {localizeWalletProvider(String(wallet.provider), lang)} · {String(wallet.wallet_number)}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
                  </label>
                  <input
                    type="text"
                    value={withdrawNotes}
                    onChange={(e) => setWithdrawNotes(e.target.value)}
                    placeholder={lang === 'ar' ? 'تحويل أرباح الشهر...' : 'Payout note...'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={balances.available < financialConfig.minPayoutThreshold}
                    onClick={() => setWithdrawAmount(balances.available.toFixed(2))}
                    className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-[#173D6A] hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                  >
                    {lang === 'ar' ? 'سحب الكل' : 'Max'}
                  </button>
                  <button
                    type="submit"
                    disabled={withdrawing || balances.available < financialConfig.minPayoutThreshold}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[#269B69] hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold disabled:opacity-50 whitespace-nowrap"
                  >
                    {withdrawing
                      ? (lang === 'ar' ? 'جاري الإرسال...' : 'Submitting...')
                      : (lang === 'ar' ? 'طلب سحب الرصيد' : 'Request Withdrawal')}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h2 className="text-lg font-bold text-[#173D6A] mb-2">
              {lang === 'ar' ? 'المحفظة الإلكترونية للصرف وسحب الرصيد' : 'Electronic Wallet for Payouts & Withdrawals'}
            </h2>
            <p className="text-xs text-slate-600 mb-4">
              {lang === 'ar'
                ? 'تُراجع طلبات السحب وتُصرف عبر الإدارة المالية إلى محفظتك المعتمدة مع توثيق التحويل.'
                : 'Settlement batches and withdrawal requests are approved by Finance Admin, executed externally to your wallet, and independently verified before marking Paid.'}
            </p>
            <form onSubmit={saveWallet} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'مزود المحفظة' : 'Provider'}
                </label>
                <select
                  value={walletForm.provider}
                  onChange={(e) => setWalletForm({ ...walletForm, provider: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="Vodafone Cash">{lang === 'ar' ? 'فودافون كاش' : 'Vodafone Cash'}</option>
                  <option value="InstaPay">{lang === 'ar' ? 'إنستا باي' : 'InstaPay'}</option>
                  <option value="Orange Cash">{lang === 'ar' ? 'أورنج كاش' : 'Orange Cash'}</option>
                  <option value="Etisalat Cash">{lang === 'ar' ? 'اتصالات كاش' : 'Etisalat Cash'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'رقم المحفظة / الحساب' : 'Wallet Number / IPA'}
                </label>
                <input
                  type="text"
                  required
                  value={walletForm.walletNumber}
                  onChange={(e) => setWalletForm({ ...walletForm, walletNumber: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'اسم صاحب المحفظة' : 'Account Holder'}
                </label>
                <input
                  type="text"
                  required
                  value={walletForm.accountHolder}
                  onChange={(e) => setWalletForm({ ...walletForm, accountHolder: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <button type="submit" className="px-4 py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-semibold">
                {lang === 'ar' ? 'حفظ بيانات المحفظة' : `Save Wallet (${String(wallet?.verification_status || 'pending')})`}
              </button>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 overflow-x-auto">
            <h3 className="text-base font-bold text-[#173D6A] mb-3">
              {lang === 'ar' ? 'دفتر أرباح المعلم' : 'Teacher Earnings Ledger'}
            </h3>
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-start">{lang === 'ar' ? 'رقم الحجز' : 'Booking'}</th>
                  <th className="py-2 text-start">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                  <th className="py-2 text-end">{lang === 'ar' ? 'الإجمالي' : 'Gross'}</th>
                  <th className="py-2 text-end">{lang === 'ar' ? 'العمولة' : 'Commission'}</th>
                  <th className="py-2 text-end">{lang === 'ar' ? 'رسوم الدفع' : 'Gateway Fee'}</th>
                  <th className="py-2 text-end">{lang === 'ar' ? 'صافي الربح' : 'Net Earnings'}</th>
                  <th className="py-2 text-start ps-4">{lang === 'ar' ? 'الحالة' : 'Bucket'}</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((l) => (
                  <tr key={String(l.id)} className="border-b border-slate-100">
                    <td className="py-2.5 font-mono-num font-semibold text-[#173D6A]">{String(l.bookingRef)}</td>
                    <td className="py-2.5">{String(l.studentName)}</td>
                    <td className="py-2.5 text-end font-mono-num">{Number(l.grossAmount).toFixed(2)}</td>
                    <td className="py-2.5 text-end font-mono-num text-slate-500">{Number(l.platformCommission).toFixed(2)}</td>
                    <td className="py-2.5 text-end font-mono-num text-slate-500">{Number(l.paymentFee).toFixed(2)}</td>
                    <td className="py-2.5 text-end font-mono-num font-bold text-[#269B69]">{Number(l.netEarnings).toFixed(2)}</td>
                    <td className="py-2.5 ps-4 font-semibold text-[#3185D8]">
                      {lang === 'ar'
                        ? (l.balanceBucket === 'pending'
                            ? 'معلق'
                            : l.balanceBucket === 'available'
                              ? 'متاح'
                              : l.balanceBucket === 'in_settlement'
                                ? 'قيد السحب'
                                : l.balanceBucket === 'paid'
                                  ? 'مدفوع'
                                  : l.balanceBucket === 'held'
                                    ? 'محتجز'
                                    : 'مسترد')
                        : String(l.balanceBucket).toUpperCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 overflow-x-auto">
            <h3 className="text-base font-bold text-[#173D6A] mb-3">
              {lang === 'ar' ? 'سجل طلبات السحب والتسويات المالية' : 'Withdrawals & Settlement Payout History'}
            </h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-start">{lang === 'ar' ? 'مرجع السحب' : 'Payout Ref'}</th>
                  <th className="py-2 text-start">{lang === 'ar' ? 'الدفعة' : 'Batch'}</th>
                  <th className="py-2 text-start">{lang === 'ar' ? 'المحفظة' : 'Wallet'}</th>
                  <th className="py-2 text-end">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                  <th className="py-2 text-start ps-4">{lang === 'ar' ? 'المرجع الخارجي' : 'External Ref'}</th>
                  <th className="py-2 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={String(p.id)} className="border-b border-slate-100">
                    <td className="py-2.5 font-mono-num font-semibold text-[#173D6A]">{String(p.payout_ref)}</td>
                    <td className="py-2.5 font-mono-num">{String(p.batchCode)}</td>
                    <td className="py-2.5">
                      {localizeWalletProvider(String(p.wallet_provider), lang)} · {String(p.wallet_number)}
                    </td>
                    <td className="py-2.5 text-end font-mono-num font-bold">
                      {Number(p.amount).toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                    </td>
                    <td className="py-2.5 ps-4 font-mono-num">{String(p.transfer_reference || '—')}</td>
                    <td className="py-2.5 font-semibold text-[#269B69]">
                      {lang === 'ar'
                        ? (p.status === 'pending'
                            ? 'قيد المراجعة'
                            : p.status === 'processing'
                              ? 'جاري التنفيذ'
                              : p.status === 'verification_required'
                                ? 'بانتظار التأكيد'
                                : p.status === 'paid'
                                  ? 'تم الصرف'
                                  : p.status === 'rejected'
                                    ? 'مرفوض'
                                    : 'فشل')
                        : String(p.status).toUpperCase()}
                    </td>
                  </tr>
                ))}
                {payouts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-slate-400">
                      {lang === 'ar' ? 'لا توجد طلبات سحب أو صرف حتى الآن.' : 'No withdrawals or payouts processed yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 overflow-x-auto">
            <h3 className="text-base font-bold text-[#173D6A] mb-3">
              {lang === 'ar' ? 'سجل تعديلات الرصيد وحركات المحفظة' : 'Balance Adjustments & Wallet Transactions'}
            </h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-start">{lang === 'ar' ? 'نوع العملية' : 'Type'}</th>
                  <th className="py-2 text-start">{lang === 'ar' ? 'السبب / الملاحظات' : 'Reason'}</th>
                  <th className="py-2 text-end">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                  <th className="py-2 text-end">{lang === 'ar' ? 'الرصيد بعد العملية' : 'Balance After'}</th>
                  <th className="py-2 text-start ps-4">{lang === 'ar' ? 'المرجع' : 'Ref'}</th>
                </tr>
              </thead>
              <tbody>
                {walletTransactions.map((wt) => {
                  const isCredit = wt.txType === 'admin_credit';
                  return (
                    <tr key={String(wt.id)} className="border-b border-slate-100">
                      <td className="py-2.5 font-semibold">
                        <span className={isCredit ? 'text-[#269B69]' : 'text-red-600'}>
                          {wt.txType === 'admin_credit'
                            ? (lang === 'ar' ? 'إضافة رصيد إداري' : 'Admin Credit')
                            : wt.txType === 'admin_debit'
                              ? (lang === 'ar' ? 'خصم رصيد إداري' : 'Admin Debit')
                              : (lang === 'ar' ? 'خصم سحب رصيد' : 'Withdrawal Deduction')}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-600">{String(wt.reason || '—')}</td>
                      <td className={`py-2.5 text-end font-mono-num font-bold ${isCredit ? 'text-[#269B69]' : 'text-red-600'}`}>
                        {isCredit ? '+' : '-'}{Number(wt.amount || 0).toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                      </td>
                      <td className="py-2.5 text-end font-mono-num font-semibold text-[#173D6A]">
                        {Number(wt.balanceAfter || 0).toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                      </td>
                      <td className="py-2.5 ps-4 font-mono-num text-slate-500">{String(wt.relatedRef || '—')}</td>
                    </tr>
                  );
                })}
                {walletTransactions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-slate-400">
                      {lang === 'ar' ? 'لا توجد تعديلات رصيد مسجلة حتى الآن.' : 'No balance adjustments recorded yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'messages' && <MessagesPanel />}
      {tab === 'settings' && <AccountSettingsPanel onProfileUpdated={loadDashboard} />}
    </PortalShell>
  );
}
