import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  CreditCard,
  FileText,
  Folder,
  Gift,
  Globe,
  Heart,
  Home,
  LogOut,
  MessageSquare,
  Play,
  Search,
  Sparkles,
  Star,
  User,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import {
  GraduationBooksGraphic,
  ImageWithFallback,
  NexoraLogo,
  StatusText,
  StudentAvatarGraphic,
  TeacherAvatarGraphic,
} from '../components/NexoraBrand';
import { AccountSettingsPanel, MessagesPanel } from '../components/AccountPanels';
import { useApp } from '../contexts/AppContext';
import { apiFetch } from '../lib/api';
import {
  ensureNotificationAudioUnlocked,
  getUnreadNotificationCount,
  localizeMaterialType,
  markNotificationsReadLocally,
  playNotificationSound,
  shouldPlayNotificationSound,
  type NotificationItem,
} from '../lib/notifications';
import type { Stage, Subject } from '../types/nexora';

interface TeacherDiscoveryItem {
  id: number;
  fullName: string;
  avatarUrl: string;
  bio: string;
  qualifications: string;
  experienceYears: number;
  languages: string;
  avgRating: number;
  reviewCount: number;
  individualRate: number;
  groupRate: number;
  lessonDurationMin: number;
  isFavorite: boolean;
  subjects: Array<{ id: number; nameEn: string; nameAr: string; stageEn: string; stageAr: string }>;
  availability: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
  groupLessons: Array<Record<string, unknown>>;
  reviews: Array<{ id: number; rating: number; comment: string; studentName: string }>;
}

const WEEK_DAYS = [
  { id: 'sat', dayIndex: 6, nameAr: 'السبت', nameEn: 'Sat' },
  { id: 'sun', dayIndex: 0, nameAr: 'الأحد', nameEn: 'Sun' },
  { id: 'mon', dayIndex: 1, nameAr: 'الاثنين', nameEn: 'Mon' },
  { id: 'tue', dayIndex: 2, nameAr: 'الثلاثاء', nameEn: 'Tue' },
  { id: 'wed', dayIndex: 3, nameAr: 'الأربعاء', nameEn: 'Wed' },
  { id: 'thu', dayIndex: 4, nameAr: 'الخميس', nameEn: 'Thu' },
  { id: 'fri', dayIndex: 5, nameAr: 'الجمعة', nameEn: 'Fri' },
];

export function StudentApp() {
  const { user, lang, setLang, logout, navigate } = useApp();
  const [tab, setTab] = useState<'home' | 'discover' | 'lessons' | 'calendar' | 'homework' | 'materials' | 'payments' | 'messages' | 'settings'>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('tab') === 'messages' || sp.has('msg') || sp.has('shareKey')) return 'messages';
      if (sp.get('tab') === 'settings') return 'settings';
      if (sp.get('tab') === 'discover') return 'discover';
    }
    return 'home';
  });
  const [dash, setDash] = useState<Record<string, unknown> | null>(null);
  const [teachers, setTeachers] = useState<TeacherDiscoveryItem[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);

  // Modals & Popovers
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [activeDayIndex, setActiveDayIndex] = useState(0);

  // Discovery filters
  const [filters, setFilters] = useState({ q: '', subjectId: '', stageId: '', maxPrice: '', minRating: '', sort: 'rating' });
  const [selectedTeacher, setSelectedTeacher] = useState<TeacherDiscoveryItem | null>(null);

  // Booking & Paymob Checkout modal state
  const [bookingForm, setBookingForm] = useState({
    subjectId: 1,
    lessonType: 'individual' as 'individual' | 'group',
    groupLessonId: 0,
    lessonDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    startTime: '17:00',
    durationMin: 60,
    discountCode: '',
  });
  const [paymentModal, setPaymentModal] = useState<{
    bookingId: number;
    bookingRef: string;
    teacherName: string;
    subjectLabel: string;
    lessonDate: string;
    startTime: string;
    grossAmount: number;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);
  const [payMethod, setPayMethod] = useState<'card' | 'vodafone_cash' | 'meeza'>('card');
  const [walletPhone, setWalletPhone] = useState('');
  const [gatewaySession, setGatewaySession] = useState<{
    paymobOrderId: string;
    iframeUrl?: string;
    redirectUrl?: string;
    transactionId?: string;
  } | null>(null);
  const [payingNow, setPayingNow] = useState(false);
  const [payingWithWallet, setPayingWithWallet] = useState(false);
  const [verifyingNow, setVerifyingNow] = useState(false);
  const [checkoutMsg, setCheckoutMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lessonFilter, setLessonFilter] = useState<'upcoming' | 'pending_payment' | 'completed' | 'cancelled'>('upcoming');
  const [calendarMode, setCalendarMode] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [hwDrafts, setHwDrafts] = useState<Record<number, string>>({});
  const [hwError, setHwError] = useState<string | null>(null);
  const [reviewForm, setReviewForm] = useState<{ bookingId: number; teacherId: number; rating: number; comment: string } | null>(null);
  const [refundReason, setRefundReason] = useState<{ bookingId: number; reason: string } | null>(null);
  const [redeemPointsInput, setRedeemPointsInput] = useState('');
  const [redeemingPoints, setRedeemingPoints] = useState(false);
  const [referralFeedback, setReferralFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedReferral, setCopiedReferral] = useState(false);

  const prevUnreadRef = useRef<number | null>(null);

  const switchTab = (nextTab: typeof tab) => {
    setTab((current) => {
      if (current === nextTab) return current;
      window.history.pushState({ nexoraStudentTab: nextTab }, '', window.location.pathname + window.location.search);
      return nextTab;
    });
  };

  const loadDashboard = () => {
    apiFetch<Record<string, unknown>>('/api/student/dashboard').then(setDash).catch(() => {});
  };

  const loadTeachers = () => {
    const qs = new URLSearchParams();
    if (filters.q) qs.set('q', filters.q);
    if (filters.subjectId) qs.set('subjectId', filters.subjectId);
    if (filters.stageId) qs.set('stageId', filters.stageId);
    if (filters.maxPrice) qs.set('maxPrice', filters.maxPrice);
    if (filters.minRating) qs.set('minRating', filters.minRating);
    if (filters.sort) qs.set('sort', filters.sort);
    apiFetch<{ teachers: TeacherDiscoveryItem[] }>(`/api/student/teachers?${qs.toString()}`)
      .then((d) => setTeachers(d.teachers))
      .catch(() => {});
  };

  useEffect(() => {
    ensureNotificationAudioUnlocked();
    loadDashboard();
    apiFetch<{ subjects: Subject[]; stages: Stage[] }>('/api/public/bootstrap')
      .then((d) => {
        setSubjects(d.subjects);
        setStages(d.stages);
      })
      .catch(() => {});

    if (!window.history.state?.nexoraStudentTab) {
      window.history.replaceState({ nexoraStudentTab: 'home' }, '', window.location.pathname + window.location.search);
    }
    const onPopState = (ev: PopStateEvent) => {
      const targetTab = ev.state?.nexoraStudentTab;
      if (typeof targetTab === 'string') {
        setTab(targetTab as typeof tab);
      } else {
        setTab('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    const poll = window.setInterval(loadDashboard, 20000);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    loadTeachers();
  }, [filters]);

  const toggleFav = async (teacherId: number, current: boolean) => {
    await apiFetch(`/api/student/favorites/${teacherId}`, { method: current ? 'DELETE' : 'POST' });
    loadTeachers();
    loadDashboard();
  };

  const openPaymentForBooking = (b: {
    bookingId: number;
    bookingRef: string;
    teacherName: string;
    subjectLabel: string;
    lessonDate: string;
    startTime: string;
    grossAmount: number;
    discountAmount: number;
    finalAmount: number;
  }) => {
    setCheckoutMsg(null);
    setGatewaySession(null);
    setWalletPhone('');
    setPaymentModal(b);
  };

  const submitBooking = async (payWithWallet: boolean) => {
    if (!selectedTeacher) return;
    setCheckoutMsg(null);
    if (payWithWallet) setPayingWithWallet(true);
    try {
      const res = await apiFetch<{
        bookingId: number;
        bookingRef: string;
        grossAmount: number;
        discountAmount: number;
        finalAmount: number;
        paidWithWallet?: boolean;
        receiptRef?: string;
      }>('/api/student/bookings', {
        method: 'POST',
        body: JSON.stringify({
          teacherId: selectedTeacher.id,
          subjectId: bookingForm.subjectId || selectedTeacher.subjects[0]?.id || 1,
          lessonType: bookingForm.lessonType,
          groupLessonId: bookingForm.groupLessonId || undefined,
          lessonDate: bookingForm.lessonDate,
          startTime: bookingForm.startTime,
          durationMin: bookingForm.durationMin,
          discountCode: bookingForm.discountCode,
          payWithWallet,
        }),
      });
      const subj = selectedTeacher.subjects.find((s) => s.id === bookingForm.subjectId) || selectedTeacher.subjects[0];
      const subjectLabel = subj ? (lang === 'ar' ? subj.nameAr : subj.nameEn) : (lang === 'ar' ? 'حصة دراسية' : 'Lesson');
      const teacherName = selectedTeacher.fullName;
      setSelectedTeacher(null);
      loadDashboard();
      if (res.paidWithWallet) {
        setCheckoutMsg({
          type: 'ok',
          text: lang === 'ar'
            ? `تم خصم ${res.finalAmount} ج.م من رصيد المحفظة وتأكيد الحجز (${res.bookingRef}) بنجاح! رقم الإيصال ${res.receiptRef}.`
            : `Deducted ${res.finalAmount} EGP from wallet & confirmed booking (${res.bookingRef})! Receipt ${res.receiptRef}.`,
        });
        switchTab('lessons');
        setLessonFilter('upcoming');
      } else {
        openPaymentForBooking({
          ...res,
          teacherName,
          subjectLabel,
          lessonDate: bookingForm.lessonDate,
          startTime: bookingForm.startTime,
        });
      }
    } catch (err) {
      setCheckoutMsg({
        type: 'err',
        text: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر إنشاء الحجز.' : 'Booking failed.',
      });
    } finally {
      setPayingWithWallet(false);
    }
  };

  const createBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitBooking(false);
  };

  const payBookingWithWallet = async () => {
    if (!paymentModal) return;
    setCheckoutMsg(null);
    setPayingWithWallet(true);
    try {
      const res = await apiFetch<{ ok: boolean; confirmed: boolean; receiptRef: string }>(
        '/api/student/wallet/pay',
        {
          method: 'POST',
          body: JSON.stringify({ bookingId: paymentModal.bookingId }),
        }
      );
      setCheckoutMsg({
        type: 'ok',
        text: lang === 'ar'
          ? `تم الدفع من رصيد المحفظة وتأكيد الحجز بنجاح! رقم الإيصال ${res.receiptRef}.`
          : `Paid from wallet balance & booking confirmed! Receipt ${res.receiptRef}.`,
      });
      setGatewaySession(null);
      setPaymentModal(null);
      switchTab('lessons');
      setLessonFilter('upcoming');
      loadDashboard();
    } catch (err) {
      setCheckoutMsg({
        type: 'err',
        text: err instanceof Error ? err.message : (lang === 'ar' ? 'تعذر الدفع من المحفظة.' : 'Wallet payment failed.'),
      });
    } finally {
      setPayingWithWallet(false);
    }
  };

  const initiatePaymobGateway = async () => {
    if (!paymentModal) return;
    setCheckoutMsg(null);

    if (payMethod === 'vodafone_cash') {
      const cleanPhone = walletPhone.replace(/\D/g, '');
      if (!/^01[0125][0-9]{8}$/.test(cleanPhone)) {
        setCheckoutMsg({
          type: 'err',
          text: lang === 'ar'
            ? 'يرجى إدخال رقم محفظة فودافون كاش مصري صحيح (11 رقم يبدأ بـ 01).'
            : 'Please enter a valid 11-digit Egyptian mobile wallet number (starting with 01).',
        });
        return;
      }
    }

    setPayingNow(true);
    try {
      const res = await apiFetch<{
        status: string;
        confirmed?: boolean;
        paymobOrderId: string;
        iframeUrl?: string;
        redirectUrl?: string;
        transactionId?: string;
      }>('/api/student/paymob/checkout', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: paymentModal.bookingId,
          paymentMethod: payMethod,
          walletPhone: payMethod === 'vodafone_cash' ? walletPhone.replace(/\D/g, '') : undefined,
        }),
      });
      setGatewaySession({
        paymobOrderId: res.paymobOrderId,
        iframeUrl: res.iframeUrl,
        redirectUrl: res.redirectUrl,
        transactionId: res.transactionId,
      });
      setCheckoutMsg({
        type: 'ok',
        text: lang === 'ar'
          ? 'تم فتح جلسة الدفع عبر بوابة Paymob. أكمل عملية السداد ثم اضغط "التحقق من إتمام الدفع" لتأكيد الحجز.'
          : 'Paymob gateway session started. Complete payment in the gateway and click "Verify Payment Status" to confirm your booking.',
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const isNotConfigured = raw.includes('not configured');
      setCheckoutMsg({
        type: 'err',
        text: isNotConfigured
          ? (lang === 'ar'
              ? 'بوابة الدفع الفعلي (Paymob) غير مفعّلة بعد بمفاتيح التشغيل الحقيقية على الخادم. لا يمكن تأكيد الدفع أو الحجز بدون عملية سداد فعلية موثّقة.'
              : 'Live Paymob gateway credentials are not configured on the server yet. Payment and booking cannot be confirmed without actual verified payment.')
          : (raw || (lang === 'ar' ? 'تعذر بدء عملية الدفع.' : 'Unable to start payment session.')),
      });
    } finally {
      setPayingNow(false);
    }
  };

  const verifyPaymobStatus = async () => {
    if (!paymentModal) return;
    setCheckoutMsg(null);
    setVerifyingNow(true);
    try {
      const res = await apiFetch<{
        confirmed: boolean;
        status: string;
        receiptRef?: string;
        message?: string;
      }>('/api/student/paymob/verify', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: paymentModal.bookingId,
          transactionId: gatewaySession?.transactionId,
        }),
      });
      if (res.confirmed) {
        setCheckoutMsg({
          type: 'ok',
          text: lang === 'ar'
            ? `تم توثيق الدفع الفعلي وتأكيد الحجز بنجاح! رقم الإيصال ${res.receiptRef}.`
            : `Actual payment verified & booking confirmed! Receipt ${res.receiptRef}.`,
        });
        setGatewaySession(null);
        setPaymentModal(null);
        switchTab('lessons');
        setLessonFilter('upcoming');
        loadDashboard();
      } else {
        setCheckoutMsg({
          type: 'err',
          text: lang === 'ar'
            ? 'لم يكتمل الدفع الفعلي عبر البوابة بعد. يظل الحجز غير مؤكد حتى يتم السداد.'
            : (res.message || 'Payment has not completed on Paymob yet. Booking remains unconfirmed.'),
        });
      }
    } catch (err) {
      setCheckoutMsg({
        type: 'err',
        text: err instanceof Error ? err.message : (lang === 'ar' ? 'لم يتم تأكيد الدفع.' : 'Payment verification failed.'),
      });
    } finally {
      setVerifyingNow(false);
    }
  };

  const cancelPendingBooking = async (bookingId: number) => {
    try {
      await apiFetch(`/api/student/bookings/${bookingId}/cancel`, { method: 'POST' });
      loadDashboard();
    } catch (err) {
      console.error('Cancel booking failed:', err);
    }
  };

  const paymentGatewayStatus = (dash?.paymentGatewayStatus as { cardReady?: boolean; walletReady?: boolean }) || {
    cardReady: false,
    walletReady: false,
  };
  const stats = (dash?.stats as Record<string, number>) || { upcomingCount: 0, completedCount: 0, totalHours: 0, pendingHomeworkCount: 0 };
  const bookings = (dash?.bookings as Array<Record<string, unknown>>) || [];
  const favorites = (dash?.favorites as Array<Record<string, unknown>>) || [];
  const notifications = (dash?.notifications as NotificationItem[]) || [];
  const unreadCount = getUnreadNotificationCount(notifications);
  const homework = (dash?.homework as Array<Record<string, unknown>>) || [];
  const materials = (dash?.materials as Array<Record<string, unknown>>) || [];
  const payments = (dash?.payments as Array<Record<string, unknown>>) || [];
  const refunds = (dash?.refunds as Array<Record<string, unknown>>) || [];
  const walletBalance = Number(dash?.walletBalance || 0);
  const pointsBalance = Number(dash?.pointsBalance || 0);
  const referralCode = String(dash?.referralCode || user?.referralCode || '');
  const referralCount = Number(dash?.referralCount || 0);
  const referralConfig = (dash?.referralConfig as { pointsPerReferral?: number; pointsPerEgp?: number; minRedeemPoints?: number }) || {
    pointsPerReferral: 50,
    pointsPerEgp: 10,
    minRedeemPoints: 10,
  };
  const referralEvents = (dash?.referralEvents as Array<Record<string, unknown>>) || [];
  const walletTransactions = (dash?.walletTransactions as Array<Record<string, unknown>>) || [];
  const referralLink = referralCode ? `${window.location.origin}/register?ref=${referralCode}` : '';

  const copyReferralLink = async () => {
    if (!referralLink) return;
    try {
      await navigator.clipboard?.writeText(referralLink);
    } catch {
      // Clipboard fallback ignored cleanly
    }
    setCopiedReferral(true);
    setTimeout(() => setCopiedReferral(false), 2500);
  };

  const redeemReferralPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    setReferralFeedback(null);
    const pts = Math.floor(Number(redeemPointsInput));
    if (!Number.isFinite(pts) || pts <= 0) {
      setReferralFeedback({
        type: 'err',
        text: lang === 'ar' ? 'أدخل عدد نقاط صحيح للاستبدال.' : 'Please enter a valid number of points.',
      });
      return;
    }
    setRedeemingPoints(true);
    try {
      const res = await apiFetch<{ ok: boolean; pointsUsed: number; egpAmount: number; walletBalance: number }>(
        '/api/student/referral/redeem',
        {
          method: 'POST',
          body: JSON.stringify({ points: pts }),
        }
      );
      setRedeemPointsInput('');
      setReferralFeedback({
        type: 'ok',
        text: lang === 'ar'
          ? `تم استبدال ${res.pointsUsed} نقطة وإضافة ${res.egpAmount.toFixed(2)} ج.م إلى رصيد محفظتك.`
          : `Converted ${res.pointsUsed} points into ${res.egpAmount.toFixed(2)} EGP wallet balance.`,
      });
      loadDashboard();
    } catch (err) {
      setReferralFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : (lang === 'ar' ? 'تعذر استبدال النقاط.' : 'Points redemption failed.'),
      });
    } finally {
      setRedeemingPoints(false);
    }
  };

  useEffect(() => {
    if (!dash) return;
    if (shouldPlayNotificationSound(prevUnreadRef.current, unreadCount)) {
      playNotificationSound();
    }
    prevUnreadRef.current = unreadCount;
  }, [dash, unreadCount]);

  const markAllNotificationsRead = async () => {
    setDash((prev) => {
      if (!prev) return prev;
      const list = (prev.notifications as NotificationItem[]) || [];
      return { ...prev, notifications: markNotificationsReadLocally(list) };
    });
    prevUnreadRef.current = 0;
    try {
      await apiFetch('/api/notifications/read', { method: 'POST' });
    } catch {
      // Ignore network hiccup; local state stays marked read
    }
  };

  const handleOpenNotifications = () => {
    setShowNotificationsModal(true);
    if (unreadCount > 0) {
      void markAllNotificationsRead();
    }
  };

  const pendingPaymentBookings = bookings.filter(
    (b) => b.booking_status !== 'cancelled' && (b.booking_status === 'pending_payment' || b.payment_status !== 'paid')
  );

  const filteredLessons = bookings.filter((b) => {
    if (lessonFilter === 'pending_payment') {
      return b.booking_status !== 'cancelled' && (b.booking_status === 'pending_payment' || b.payment_status !== 'paid');
    }
    if (lessonFilter === 'upcoming') {
      return b.payment_status === 'paid' && (b.booking_status === 'confirmed' || b.booking_status === 'rescheduled');
    }
    if (lessonFilter === 'completed') return b.payment_status === 'paid' && b.booking_status === 'completed';
    return b.booking_status === 'cancelled';
  });

  const upcomingBookings = bookings.filter(
    (b) => b.payment_status === 'paid' && (b.booking_status === 'confirmed' || b.booking_status === 'rescheduled')
  );
  const nextLesson = upcomingBookings[0];
  const activeDay = WEEK_DAYS[activeDayIndex] || WEEK_DAYS[0];
  const activeDayLesson = upcomingBookings.find((b) => {
    const rawDate = String(b.lesson_date || '');
    const parsed = rawDate ? new Date(`${rawDate}T00:00:00`) : null;
    return parsed && !Number.isNaN(parsed.getTime()) && parsed.getDay() === activeDay.dayIndex;
  });

  const studentDisplayName = user?.fullName || '';
  const upcomingCountDisplay = stats.upcomingCount ?? 0;
  const completedCountDisplay = stats.completedCount ?? 0;
  const totalPaidDisplay = payments
    .filter((p) => p.status === 'success' || p.status === 'completed')
    .reduce((acc, p) => acc + Number(p.gross_amount || 0), 0);

  return (
    <div className="min-h-screen bg-[#F4F8FE] text-[#102A4E] font-sans antialiased pb-28 selection:bg-[#2B80EB] selection:text-white" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* Top Ambient Mobile Curves & Dynamic Header */}
      <div className="relative w-full overflow-hidden">
        {/* Soft royal blue curve on top right */}
        <div className="absolute top-0 right-0 w-48 h-32 bg-gradient-to-bl from-[#1855B6]/30 via-[#2B80EB]/15 to-transparent rounded-bl-[80px] pointer-events-none" />
        <div className="absolute top-0 left-0 w-36 h-24 bg-gradient-to-br from-[#00D2FF]/20 via-[#2B80EB]/10 to-transparent rounded-br-[60px] pointer-events-none" />

        {/* Top App Bar Header (Left: Bell, Center: Logo, Right: Avatar) */}
        <header className="relative z-30 max-w-xl mx-auto px-4 sm:px-6 pt-4 pb-3 flex items-center justify-between" dir="ltr">
          {/* Notification Bell (Left) */}
          <div className="relative">
            <button
              type="button"
              onClick={handleOpenNotifications}
              data-testid="student-notifications-bell"
              aria-label={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
              className="relative p-2.5 rounded-full bg-white shadow-[0_2px_12px_rgba(20,60,120,0.06)] border border-blue-50 text-slate-700 hover:text-[#2B80EB] hover:bg-slate-50 transition-colors"
            >
              <Bell className="w-5 h-5 text-slate-700" />
              {unreadCount > 0 && (
                <span
                  data-testid="notifications-unread-badge"
                  className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-[#EF4444] text-white text-[10px] font-extrabold rounded-full flex items-center justify-center border-2 border-white shadow-sm font-mono-num"
                >
                  {unreadCount}
                </span>
              )}
            </button>
          </div>

          {/* Center Brand Ribbon Logo */}
          <div className="flex flex-col items-center cursor-pointer select-none" onClick={() => switchTab('home')}>
            <NexoraLogo showSubtitle={true} subtitle={lang === 'ar' ? 'تعلّم بلا حدود' : 'Learn Without Limits'} />
          </div>

          {/* User Profile Avatar with dropdown arrow (Right) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowUserMenu(!showUserMenu)}
              aria-expanded={showUserMenu}
              aria-label={lang === 'ar' ? 'قائمة الملف الشخصي' : 'User profile menu'}
              className="flex items-center gap-1.5 p-0.5 rounded-full hover:bg-white/60 transition-colors"
            >
              <StudentAvatarGraphic size={44} />
              <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
            </button>

            {/* Quick Profile Dropdown Menu */}
            {showUserMenu && (
              <div
                className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-blue-50 p-2 z-50"
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
              >
                  <div className="px-3 py-2 border-b border-slate-100">
                    <p className="text-sm font-bold text-[#102A4E] truncate">{studentDisplayName}</p>
                    <p className="text-xs text-[#2B80EB] font-mono-num font-semibold">{user?.studentCode || ''}</p>
                  </div>
                  <div className="py-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        switchTab('settings');
                        setShowUserMenu(false);
                      }}
                      className="w-full text-start px-3 py-2 rounded-xl text-slate-700 hover:bg-[#F4F8FE] flex items-center gap-2"
                    >
                      <User className="w-4 h-4 text-slate-400" />
                      <span>{lang === 'ar' ? 'الملف الشخصي والإعدادات' : 'Profile & Settings'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLang(lang === 'ar' ? 'en' : 'ar');
                        setShowUserMenu(false);
                      }}
                      className="w-full text-start px-3 py-2 rounded-xl text-slate-700 hover:bg-[#F4F8FE] flex items-center gap-2"
                    >
                      <Globe className="w-4 h-4 text-slate-400" />
                      <span>{lang === 'ar' ? 'الإنجليزية' : 'Arabic'}</span>
                    </button>
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="w-full text-start px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 flex items-center gap-2 font-semibold"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>
      </div>

      {/* Main Responsive Container */}
      <main className="max-w-xl mx-auto px-4 sm:px-6 pt-1 space-y-4">
        {tab !== 'home' && (
          <div className="flex items-center justify-between pb-1">
            <h1 className="text-sm font-extrabold text-[#102A4E]">
              {tab === 'discover' ? (lang === 'ar' ? 'البحث عن معلمين' : 'Find Teachers') :
               tab === 'lessons' ? (lang === 'ar' ? 'حصصي' : 'My Lessons') :
               tab === 'calendar' ? (lang === 'ar' ? 'الجدول والتقويم' : 'Calendar') :
               tab === 'homework' ? (lang === 'ar' ? 'الواجبات' : 'Homework') :
               tab === 'materials' ? (lang === 'ar' ? 'ملفاتي والمواد' : 'Materials') :
               tab === 'payments' ? (lang === 'ar' ? 'المدفوعات' : 'Payments') :
               tab === 'messages' ? (lang === 'ar' ? 'الرسائل' : 'Messages') : (lang === 'ar' ? 'الملف الشخصي' : 'Profile')}
            </h1>
          </div>
        )}

        {/* ========================================================
            TAB: HOME (EXACT MATCH OF THE USER SCREENSHOT)
        ======================================================== */}
        {tab === 'home' && (
          <>
            {/* 1. Welcome Hero Banner */}
            <section
              className="rounded-[28px] p-5 sm:p-6 text-white shadow-[0_8px_30px_rgba(33,112,227,0.25)] relative overflow-hidden flex items-center justify-between gap-3"
              style={{
                background: 'linear-gradient(270deg, #124EA6 0%, #1E6BEB 55%, #2A84FB 100%)',
              }}
            >
              {/* Decorative radial lighting in background */}
              <div className="absolute -top-10 -right-10 w-36 h-36 rounded-full bg-white/10 blur-xl pointer-events-none" />
              <div className="absolute -bottom-10 -left-10 w-36 h-36 rounded-full bg-[#00D2FF]/20 blur-xl pointer-events-none" />

              {/* Greeting Text Content (Right side in RTL) */}
              <div className="flex-1 text-start space-y-1.5 z-10">
                <h1 className="text-lg sm:text-xl font-black text-white flex items-center gap-1.5">
                  <span>{lang === 'ar' ? `مرحباً ${studentDisplayName}` : `Welcome ${studentDisplayName}`}</span>
                  <span className="text-xl sm:text-2xl">👋</span>
                </h1>
                <p className="text-xs sm:text-[13px] text-blue-100/90 font-medium leading-relaxed max-w-xs">
                  {lang === 'ar'
                    ? 'نتمني لك تجربة تعلم ممتعة ومثمرة مع NEXORA'
                    : 'We wish you an enjoyable and productive learning experience with NEXORA'}
                </p>
              </div>

              {/* 3D Graduation Cap on stacked books graphic (Left side in RTL) */}
              <div className="relative shrink-0 flex items-center justify-center">
                <GraduationBooksGraphic className="w-24 h-20 sm:w-28 sm:h-22 drop-shadow-md" />
              </div>
            </section>

            {/* 2. 4 Stat / KPI Cards (2x2 Grid) */}
            <section className="grid grid-cols-2 gap-3 sm:gap-3.5">
              {/* Card 1 (Top-Right in RTL): Completed Lessons (Blue Play) */}
              <div
                onClick={() => switchTab('lessons')}
                className="bg-white rounded-[22px] p-3.5 sm:p-4 shadow-[0_4px_20px_rgba(20,60,120,0.04)] border border-[#E8EFFB] flex items-center justify-between cursor-pointer hover:shadow-md hover:border-blue-200 transition-all active:scale-[0.99]"
              >
                <div className="w-11 h-11 rounded-[16px] bg-[#2B80EB] text-white flex items-center justify-center shadow-sm shadow-blue-500/20 shrink-0">
                  <Play className="w-5 h-5 fill-current stroke-none ms-0.5" />
                </div>
                <div className="text-end">
                  <p className="text-2xl sm:text-[26px] font-black text-[#102A4E] font-mono-num leading-none">
                    {completedCountDisplay}
                  </p>
                  <p className="text-xs text-slate-500 font-semibold mt-1">
                    {lang === 'ar' ? 'درس مكتمل' : 'Completed'}
                  </p>
                </div>
              </div>

              {/* Card 2 (Top-Left in RTL): Upcoming Lessons (Green Calendar) */}
              <div
                onClick={() => switchTab('lessons')}
                className="bg-white rounded-[22px] p-3.5 sm:p-4 shadow-[0_4px_20px_rgba(20,60,120,0.04)] border border-[#E8EFFB] flex items-center justify-between cursor-pointer hover:shadow-md hover:border-blue-200 transition-all active:scale-[0.99]"
              >
                <div className="w-11 h-11 rounded-[16px] bg-[#10B981] text-white flex items-center justify-center shadow-sm shadow-emerald-500/20 shrink-0">
                  <CalendarIcon className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="text-end">
                  <p className="text-2xl sm:text-[26px] font-black text-[#102A4E] font-mono-num leading-none">
                    {upcomingCountDisplay}
                  </p>
                  <p className="text-xs text-slate-500 font-semibold mt-1">
                    {lang === 'ar' ? 'درس قادم' : 'Upcoming'}
                  </p>
                </div>
              </div>

              {/* Card 3 (Bottom-Right in RTL): Payments / Wallet (Cyan Wallet) */}
              <div
                onClick={() => switchTab('payments')}
                className="bg-white rounded-[22px] p-3.5 sm:p-4 shadow-[0_4px_20px_rgba(20,60,120,0.04)] border border-[#E8EFFB] flex items-center justify-between cursor-pointer hover:shadow-md hover:border-blue-200 transition-all active:scale-[0.99]"
              >
                <div className="w-11 h-11 rounded-[16px] bg-[#0284C7] text-white flex items-center justify-center shadow-sm shadow-sky-500/20 shrink-0">
                  <Wallet className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div className="text-end">
                  <p className="text-xl sm:text-[24px] font-black text-[#102A4E] font-mono-num leading-none">
                    {walletBalance.toFixed(0)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                  </p>
                  <p className="text-xs text-slate-500 font-semibold mt-1">
                    {lang === 'ar' ? 'رصيد المحفظة' : 'Wallet Balance'}
                  </p>
                  <p className="text-[10px] text-[#0284C7] font-mono-num font-bold mt-0.5">
                    {lang === 'ar'
                      ? `${pointsBalance} نقطة · مدفوع: ${totalPaidDisplay.toFixed(0)} ج.م`
                      : `${pointsBalance} pts · Paid: ${totalPaidDisplay.toFixed(0)} EGP`}
                  </p>
                </div>
              </div>

              {/* Card 4 (Bottom-Left in RTL): Study Hours (Amber Star) */}
              <div className="bg-white rounded-[22px] p-3.5 sm:p-4 shadow-[0_4px_20px_rgba(20,60,120,0.04)] border border-[#E8EFFB] flex items-center justify-between">
                <div className="w-11 h-11 rounded-[16px] bg-[#F59E0B] text-white flex items-center justify-center shadow-sm shadow-amber-500/20 shrink-0">
                  <Star className="w-5 h-5 fill-current stroke-none" />
                </div>
                <div className="text-end">
                  <p className="text-2xl sm:text-[26px] font-black text-[#102A4E] font-mono-num leading-none">
                    {stats.totalHours ?? 0}
                  </p>
                  <p className="text-xs text-slate-500 font-semibold mt-1">
                    {lang === 'ar' ? 'ساعات التعلم' : 'Study Hours'}
                  </p>
                </div>
              </div>
            </section>

            {/* 3. "دروسك القادمة" (Upcoming Lessons Section) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-base sm:text-lg font-bold text-[#102A4E] flex items-center gap-2">
                  <CalendarIcon className="w-5 h-5 text-[#2B80EB]" />
                  <span>{lang === 'ar' ? 'دروسك القادمة' : 'Upcoming Lessons'}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => switchTab('lessons')}
                  className="text-xs font-bold text-[#2B80EB] hover:underline flex items-center gap-1"
                >
                  <span>{lang === 'ar' ? 'عرض الكل' : 'View All'}</span>
                  {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              </div>

              {/* Featured Next Lesson Card */}
              <div className="bg-white rounded-[24px] p-4 sm:p-5 shadow-[0_4px_20px_rgba(20,60,120,0.04)] border border-[#E8EFFB] flex items-center justify-between gap-3">
                <TeacherAvatarGraphic size={64} showOnlineDot={Boolean(nextLesson)} />

                {nextLesson ? (
                  <>
                    <div className="flex-1 text-start">
                      <h3 className="text-sm sm:text-base font-bold text-[#102A4E]">
                        {lang === 'ar' ? String(nextLesson.subject_ar || nextLesson.lesson_title || 'حصة دراسية') : String(nextLesson.subject_en || nextLesson.lesson_title || 'Lesson')}
                      </h3>
                      <p className="text-xs text-slate-600 font-medium mt-0.5">
                        {`${lang === 'ar' ? 'مع' : 'with'} ${String(nextLesson.teacher_name)}`}
                      </p>
                      <p className="text-[11px] sm:text-xs text-slate-500 font-medium mt-1 inline-flex items-center gap-1.5 font-mono-num">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>{`${String(nextLesson.lesson_date)} - ${String(nextLesson.start_time)}`}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (nextLesson.room_id) {
                          navigate(`/classroom/${String(nextLesson.room_id)}`);
                        } else {
                          switchTab('lessons');
                        }
                      }}
                      className="px-5 py-2.5 rounded-[16px] bg-gradient-to-r from-[#2170E3] to-[#2B80EB] text-white text-xs sm:text-sm font-bold shadow-md shadow-blue-500/25 inline-flex items-center gap-1 hover:opacity-95 active:scale-95 transition-all shrink-0"
                    >
                      <span>{lang === 'ar' ? 'انضمام' : 'Join'}</span>
                      <ChevronRight className="w-4 h-4 stroke-[2.8]" />
                    </button>
                  </>
                ) : (
                  <>
                    <div className="flex-1 text-start">
                      <h3 className="text-sm sm:text-base font-bold text-[#102A4E]">
                        {lang === 'ar' ? 'لا توجد حصص محجوزة حالياً' : 'No upcoming lessons booked yet'}
                      </h3>
                      <p className="text-xs text-slate-500 font-medium mt-0.5">
                        {lang === 'ar' ? 'اختر معلمك المفضل واحجز حصتك الأولى' : 'Browse verified teachers and book your first lesson'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchTab('discover')}
                      className="px-4 py-2.5 rounded-[16px] bg-gradient-to-r from-[#2170E3] to-[#2B80EB] text-white text-xs sm:text-sm font-bold shadow-md shadow-blue-500/25 inline-flex items-center gap-1 hover:opacity-95 active:scale-95 transition-all shrink-0"
                    >
                      <span>{lang === 'ar' ? 'ابحث واحجز' : 'Find Teacher'}</span>
                    </button>
                  </>
                )}
              </div>
            </section>

            {/* Unpaid Booking Alert Banner on Home (Strict Payment-Before-Confirmation) */}
            {pendingPaymentBookings.length > 0 && (
              <section className="bg-amber-50 rounded-[24px] p-4 border border-amber-200 shadow-xs space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-amber-900">
                      {lang === 'ar'
                        ? `لديك ${pendingPaymentBookings.length} حجز بانتظار الدفع للتأكيد`
                        : `${pendingPaymentBookings.length} Booking Awaiting Payment`}
                    </p>
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      {lang === 'ar'
                        ? 'لا يُعتمد الحجز ولا يُفعّل رابط الحصة قبل إتمام الدفع عبر واجهة الدفع.'
                        : 'Bookings are not confirmed and classroom links remain locked until payment completes.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const b = pendingPaymentBookings[0];
                      openPaymentForBooking({
                        bookingId: Number(b.id),
                        bookingRef: String(b.booking_ref),
                        teacherName: String(b.teacher_name),
                        subjectLabel: lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en),
                        lessonDate: String(b.lesson_date),
                        startTime: String(b.start_time),
                        grossAmount: Number(b.gross_amount),
                        discountAmount: Number(b.discount_amount || 0),
                        finalAmount: Number(b.final_amount),
                      });
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    {lang === 'ar' ? 'ادفع الآن للتأكيد' : 'Pay Now'}
                  </button>
                </div>
              </section>
            )}

            {/* 4. "مواد التعلم" (Learning Materials 4 Pastel Quick Cards) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-start px-1">
                <h2 className="text-base sm:text-lg font-bold text-[#102A4E] flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-[#2B80EB]" />
                  <span>{lang === 'ar' ? 'مواد التعلم' : 'Learning Materials'}</span>
                </h2>
              </div>

              <div className="grid grid-cols-4 gap-2 sm:gap-3">
                {/* 1. الرسائل (Messages - Far Right in RTL) */}
                <button
                  type="button"
                  onClick={() => switchTab('messages')}
                  className="bg-[#F5EFFE] hover:bg-[#EDE3FE] text-[#8B5CF6] rounded-[20px] px-1.5 py-3 sm:p-4 flex flex-col items-center justify-center text-center transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <div className="w-10 h-10 rounded-xl bg-white/80 flex items-center justify-center text-[#8B5CF6] shadow-xs">
                    <MessageSquare className="w-5 h-5 fill-current" />
                  </div>
                  <span className="text-[10.5px] sm:text-xs font-bold text-[#102A4E] mt-2 leading-tight whitespace-nowrap">
                    {lang === 'ar' ? 'الرسائل' : 'Messages'}
                  </span>
                </button>

                {/* 2. المواد الدراسية (Subjects / Discover) */}
                <button
                  type="button"
                  onClick={() => switchTab('discover')}
                  className="bg-[#EBF4FE] hover:bg-[#DFEDFE] text-[#2563EB] rounded-[20px] px-1.5 py-3 sm:p-4 flex flex-col items-center justify-center text-center transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <div className="w-10 h-10 rounded-xl bg-white/80 flex items-center justify-center text-[#2563EB] shadow-xs">
                    <FileText className="w-5 h-5" />
                  </div>
                  <span className="text-[10.5px] sm:text-xs font-bold text-[#102A4E] mt-2 leading-tight whitespace-nowrap">
                    {lang === 'ar' ? 'المواد الدراسية' : 'Subjects'}
                  </span>
                </button>

                {/* 3. الواجبات (Homework) */}
                <button
                  type="button"
                  onClick={() => switchTab('homework')}
                  className="bg-[#EAF8F1] hover:bg-[#DEF4E7] text-[#059669] rounded-[20px] px-1.5 py-3 sm:p-4 flex flex-col items-center justify-center text-center transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <div className="w-10 h-10 rounded-xl bg-white/80 flex items-center justify-center text-[#059669] shadow-xs">
                    <ClipboardCheck className="w-5 h-5" />
                  </div>
                  <span className="text-[10.5px] sm:text-xs font-bold text-[#102A4E] mt-2 leading-tight whitespace-nowrap">
                    {lang === 'ar' ? 'الواجبات' : 'Homework'}
                  </span>
                </button>

                {/* 4. ملفاتي (My Files - Far Left in RTL) */}
                <button
                  type="button"
                  onClick={() => switchTab('materials')}
                  className="bg-[#F1EFFE] hover:bg-[#E8E4FE] text-[#7C3AED] rounded-[20px] px-1.5 py-3 sm:p-4 flex flex-col items-center justify-center text-center transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  <div className="w-10 h-10 rounded-xl bg-white/80 flex items-center justify-center text-[#7C3AED] shadow-xs">
                    <Folder className="w-5 h-5 fill-current" />
                  </div>
                  <span className="text-[10.5px] sm:text-xs font-bold text-[#102A4E] mt-2 leading-tight whitespace-nowrap">
                    {lang === 'ar' ? 'ملفاتي' : 'My Files'}
                  </span>
                </button>
              </div>
            </section>

            {/* 5. "جدولك الأسبوعي" (Weekly Schedule with Horizontal Day Pills) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-base sm:text-lg font-bold text-[#102A4E] flex items-center gap-2">
                  <CalendarIcon className="w-5 h-5 text-[#2B80EB]" />
                  <span>{lang === 'ar' ? 'جدولك الأسبوعي' : 'Weekly Schedule'}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => switchTab('calendar')}
                  className="text-xs font-bold text-[#2B80EB] hover:underline flex items-center gap-1"
                >
                  <span>{lang === 'ar' ? 'عرض الجدول' : 'View Schedule'}</span>
                  {lang === 'ar' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>
              </div>

              {/* Horizontal Day Pills */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {WEEK_DAYS.map((day, idx) => {
                  const isActive = idx === activeDayIndex;
                  return (
                    <button
                      key={day.id}
                      type="button"
                      onClick={() => setActiveDayIndex(idx)}
                      className={`px-4 sm:px-5 py-2 rounded-2xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all ${
                        isActive
                          ? 'bg-[#2B80EB] text-white shadow-md shadow-blue-500/25'
                          : 'bg-white text-slate-600 hover:bg-slate-50 border border-[#E8EFFB]'
                      }`}
                    >
                      {lang === 'ar' ? day.nameAr : day.nameEn}
                    </button>
                  );
                })}
              </div>

              {/* Scheduled Item for the Active Day */}
              <div
                onClick={() => switchTab(activeDayLesson ? 'calendar' : 'discover')}
                className="bg-white rounded-[22px] p-3.5 sm:p-4 shadow-[0_4px_20px_rgba(20,60,120,0.04)] border border-[#E8EFFB] flex items-center justify-between cursor-pointer hover:border-blue-200 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-blue-50 text-[#2B80EB] flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  {activeDayLesson ? (
                    <>
                      <span className="text-xs sm:text-sm font-bold text-[#102A4E] font-mono-num">
                        {String(activeDayLesson.start_time || '')}
                      </span>
                      <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                      <span className="text-xs sm:text-sm font-bold text-[#102A4E]">
                        {lang === 'ar'
                          ? String(activeDayLesson.subject_ar || activeDayLesson.subject_en)
                          : String(activeDayLesson.subject_en)}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs sm:text-sm font-semibold text-slate-500">
                      {lang === 'ar'
                        ? `لا توجد حصص مجدولة يوم ${activeDay.nameAr}`
                        : `No lessons scheduled for ${activeDay.nameEn}`}
                    </span>
                  )}
                </div>
                <div className="text-slate-400">
                  {lang === 'ar' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </div>
              </div>
            </section>
          </>
        )}

        {/* ========================================================
            TAB: DISCOVER / FIND TEACHERS & PAYMOB BOOKING
        ======================================================== */}
        {tab === 'discover' && (
          <div className="space-y-4">
            <div className="bg-white rounded-[24px] p-5 border border-[#E8EFFB] shadow-sm space-y-3">
              <h1 className="text-lg font-bold text-[#102A4E]">
                {lang === 'ar' ? 'اكتشاف المعلمين المعتمدين' : 'Discover Approved Teachers'}
              </h1>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="relative sm:col-span-2">
                  <Search className="w-4 h-4 text-slate-400 absolute start-3 top-3" />
                  <input
                    type="text"
                    value={filters.q}
                    onChange={(e) => setFilters({ ...filters, q: e.target.value })}
                    placeholder={lang === 'ar' ? 'ابحث باسم المعلم أو التخصص...' : 'Search teachers or subjects...'}
                    className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white"
                  />
                </div>
                <select
                  aria-label={lang === 'ar' ? 'تصفية حسب المادة' : 'Filter by subject'}
                  value={filters.subjectId}
                  onChange={(e) => setFilters({ ...filters, subjectId: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white"
                >
                  <option value="">{lang === 'ar' ? 'كل المواد' : 'All Subjects'}</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {lang === 'ar' ? s.nameAr : s.nameEn}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={lang === 'ar' ? 'ترتيب المعلمين' : 'Sort teachers'}
                  value={filters.sort}
                  onChange={(e) => setFilters({ ...filters, sort: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white"
                >
                  <option value="rating">{lang === 'ar' ? 'الأعلى تقييماً' : 'Highest Rated'}</option>
                  <option value="price_asc">{lang === 'ar' ? 'الأقل سعراً' : 'Price: Low to High'}</option>
                  <option value="price_desc">{lang === 'ar' ? 'الأعلى سعراً' : 'Price: High to Low'}</option>
                  <option value="experience">{lang === 'ar' ? 'الأكثر خبرة' : 'Most Experienced'}</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              {teachers.map((t) => (
                <div key={t.id} className="bg-white rounded-[24px] border border-[#E8EFFB] p-4 sm:p-5 shadow-sm space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div
                      onClick={() => navigate(`/profile/${t.id}`)}
                      className="flex items-center gap-3 cursor-pointer group"
                    >
                      <ImageWithFallback src={t.avatarUrl} alt={t.fullName} className="w-14 h-14 rounded-[18px] object-cover shrink-0 ring-2 ring-transparent group-hover:ring-[#2B80EB] transition-all" />
                      <div>
                        <h2 className="text-base font-bold text-[#102A4E] group-hover:text-[#2B80EB] group-hover:underline">{t.fullName}</h2>
                        <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                          ★ {t.avgRating} ({t.reviewCount}) · {t.experienceYears} {lang === 'ar' ? 'سنوات خبرة' : 'yrs exp'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={lang === 'ar' ? `تفضيل ${t.fullName}` : `Favorite ${t.fullName}`}
                      onClick={() => void toggleFav(t.id, t.isFavorite)}
                      className={`p-2 rounded-xl border ${t.isFavorite ? 'border-red-200 text-red-600 bg-red-50' : 'border-slate-200 text-slate-400'}`}
                    >
                      <Heart className="w-4 h-4" fill={t.isFavorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <p className="text-xs font-semibold text-[#10B981]">{t.qualifications}</p>
                  <p className="text-xs text-slate-600 line-clamp-2">{t.bio}</p>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="text-xs font-mono-num">
                      <span className="font-extrabold text-[#102A4E] text-base">{t.individualRate} {lang === 'ar' ? 'ج.م' : 'EGP'}</span>
                      <span className="text-slate-500"> / {lang === 'ar' ? `${t.lessonDurationMin} دقيقة` : `${t.lessonDurationMin}m`}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/profile/${t.id}`)}
                        className="px-3 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
                      >
                        {lang === 'ar' ? 'الملف الشخصي' : 'Profile'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTeacher(t);
                          setCheckoutMsg(null);
                          setBookingForm((f) => ({ ...f, subjectId: t.subjects[0]?.id || 1 }));
                        }}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2170E3] to-[#2B80EB] text-white text-xs font-bold shadow-sm hover:opacity-95"
                      >
                        {lang === 'ar' ? 'عرض وحجز' : 'View & Book'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Step 1: Booking Details Modal (moves straight into Payment UI before confirmation) */}
            {selectedTeacher && (
              <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto backdrop-blur-xs">
                <div className="bg-white rounded-[28px] border border-slate-200 max-w-lg w-full p-6 my-8 max-h-[90vh] overflow-y-auto shadow-2xl">
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                      <ImageWithFallback src={selectedTeacher.avatarUrl} alt={selectedTeacher.fullName} className="w-12 h-12 rounded-[16px] object-cover" />
                      <div>
                        <h2 className="text-base font-bold text-[#102A4E]">{selectedTeacher.fullName}</h2>
                        <p className="text-xs text-slate-500">{selectedTeacher.qualifications}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedTeacher(null)}
                      className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="mt-3 p-3 rounded-2xl bg-blue-50/70 border border-blue-100 text-[11px] font-semibold text-[#102A4E]">
                    {lang === 'ar'
                      ? 'الخطوة 1 من 2: اختر تفاصيل الحصة للانتقال إلى واجهة الدفع. لن يتم تأكيد الحجز قبل إتمام الدفع.'
                      : 'Step 1 of 2: Choose lesson details to open the Payment Gateway. Booking will only be confirmed after payment succeeds.'}
                  </div>

                  <form onSubmit={createBooking} className="mt-4 space-y-3 text-xs sm:text-sm">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'المادة الدراسية' : 'Subject'}
                        </label>
                        <select
                          value={bookingForm.subjectId}
                          onChange={(e) => setBookingForm({ ...bookingForm, subjectId: Number(e.target.value) })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                        >
                          {selectedTeacher.subjects.map((s) => (
                            <option key={`${s.id}-${s.stageEn}`} value={s.id}>
                              {lang === 'ar' ? `${s.nameAr} (${s.stageAr})` : `${s.nameEn} (${s.stageEn})`}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'نوع الحصة' : 'Lesson Format'}
                        </label>
                        <select
                          value={bookingForm.lessonType}
                          onChange={(e) => setBookingForm({ ...bookingForm, lessonType: e.target.value as 'individual' | 'group' })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                        >
                          <option value="individual">
                            {lang === 'ar' ? `حصة فردية خاصة (${selectedTeacher.individualRate} ج.م)` : `Individual 1-on-1 (${selectedTeacher.individualRate} EGP)`}
                          </option>
                          {selectedTeacher.groupLessons.length > 0 && (
                            <option value="group">
                              {lang === 'ar' ? `حصة جماعية (${selectedTeacher.groupRate} ج.م)` : `Group Session (${selectedTeacher.groupRate} EGP)`}
                            </option>
                          )}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'تاريخ الحصة' : 'Date'}
                        </label>
                        <input
                          type="date"
                          required
                          value={bookingForm.lessonDate}
                          onChange={(e) => setBookingForm({ ...bookingForm, lessonDate: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'وقت البدء' : 'Start Time'}
                        </label>
                        <input
                          type="time"
                          required
                          value={bookingForm.startTime}
                          onChange={(e) => setBookingForm({ ...bookingForm, startTime: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'ar' ? 'كود الخصم' : 'Discount Code'}
                        </label>
                        <input
                          type="text"
                          value={bookingForm.discountCode}
                          onChange={(e) => setBookingForm({ ...bookingForm, discountCode: e.target.value })}
                          placeholder="NEXORA10"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num uppercase"
                        />
                      </div>
                    </div>

                    {(() => {
                      const rawPrice = bookingForm.lessonType === 'group' ? selectedTeacher.groupRate : selectedTeacher.individualRate;
                      const estDiscount = bookingForm.discountCode.trim().toUpperCase() === 'NEXORA10' ? Math.round(rawPrice * 0.1 * 100) / 100 : 0;
                      const estFinal = Math.max(0, Math.round((rawPrice - estDiscount) * 100) / 100);
                      const walletCovers = walletBalance >= estFinal;
                      return (
                        <div className="p-3 rounded-2xl bg-[#F4F8FE] border border-blue-100 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-600">
                              {lang === 'ar' ? 'التكلفة المتوقعة للحصة:' : 'Estimated Lesson Total:'}
                            </span>
                            <span className="font-mono-num font-extrabold text-[#102A4E]">
                              {estFinal.toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-600">
                              {lang === 'ar' ? 'رصيد محفظتك المتاح:' : 'Your Wallet Balance:'}
                            </span>
                            <span className={`font-mono-num font-bold ${walletCovers ? 'text-[#059669]' : 'text-amber-700'}`}>
                              {walletBalance.toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    {checkoutMsg && (
                      <p className={`text-xs p-3 rounded-xl font-medium ${checkoutMsg.type === 'ok' ? 'bg-[#10B981]/10 text-[#10B981]' : 'bg-red-50 text-red-700'}`}>
                        {checkoutMsg.text}
                      </p>
                    )}

                    <div className="space-y-2">
                      {(() => {
                        const rawPrice = bookingForm.lessonType === 'group' ? selectedTeacher.groupRate : selectedTeacher.individualRate;
                        const estDiscount = bookingForm.discountCode.trim().toUpperCase() === 'NEXORA10' ? Math.round(rawPrice * 0.1 * 100) / 100 : 0;
                        const estFinal = Math.max(0, Math.round((rawPrice - estDiscount) * 100) / 100);
                        if (walletBalance >= estFinal) {
                          return (
                            <button
                              type="button"
                              disabled={payingWithWallet}
                              onClick={() => void submitBooking(true)}
                              data-testid="book-with-wallet-btn"
                              className="w-full py-3 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-sm font-bold shadow-md disabled:opacity-50"
                            >
                              {payingWithWallet
                                ? (lang === 'ar' ? 'جاري الدفع والتأكيد...' : 'Confirming with Wallet...')
                                : (lang === 'ar' ? 'حجز وتأكيد فوري من رصيد المحفظة' : 'Book & Confirm Instantly via Wallet')}
                            </button>
                          );
                        }
                        return null;
                      })()}
                      <button
                        type="submit"
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2170E3] to-[#2B80EB] text-white text-sm font-bold shadow-md hover:opacity-95"
                      >
                        {lang === 'ar' ? 'المتابعة إلى واجهة الدفع' : 'Proceed to Payment Interface'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================
            TAB: LESSONS & CLASSROOM
        ======================================================== */}
        {tab === 'lessons' && (
          <div className="space-y-4">
            {checkoutMsg && checkoutMsg.type === 'ok' && (
              <div className="p-3.5 rounded-2xl bg-[#10B981]/10 border border-[#10B981]/30 text-[#059669] text-xs font-bold">
                {checkoutMsg.text}
              </div>
            )}

            <div className="flex gap-1.5 p-1 bg-white rounded-2xl border border-[#E8EFFB] shadow-xs overflow-x-auto">
              {([
                { id: 'upcoming', ar: 'المؤكدة القادمة', en: 'Confirmed' },
                { id: 'pending_payment', ar: `بانتظار الدفع (${pendingPaymentBookings.length})`, en: `Pending Payment (${pendingPaymentBookings.length})` },
                { id: 'completed', ar: 'المكتملة', en: 'Completed' },
                { id: 'cancelled', ar: 'الملغاة', en: 'Cancelled' },
              ] as const).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setLessonFilter(st.id)}
                  className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                    lessonFilter === st.id ? 'bg-[#2B80EB] text-white shadow-sm' : 'text-slate-600 hover:text-[#102A4E]'
                  }`}
                >
                  {lang === 'ar' ? st.ar : st.en}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {filteredLessons.map((b) => {
                const isPaid = b.payment_status === 'paid';
                const isConfirmed = isPaid && (b.booking_status === 'confirmed' || b.booking_status === 'rescheduled');
                const isUnpaid = b.booking_status !== 'cancelled' && !isPaid;
                return (
                  <div key={String(b.id)} className="bg-white rounded-[24px] border border-[#E8EFFB] p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-mono-num text-slate-400">
                          {String(b.booking_ref)} · {b.lesson_type === 'group' ? (lang === 'ar' ? 'جماعية' : 'Group') : (lang === 'ar' ? 'فردية' : '1-on-1')}
                        </p>
                        {isUnpaid && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            {lang === 'ar' ? 'غير مؤكد — بانتظار الدفع' : 'Unconfirmed — Payment Required'}
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-[#102A4E] mt-0.5">
                        {lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en)} — {String(b.teacher_name)}
                      </h3>
                      <p className="text-xs text-slate-500 font-mono-num mt-1">
                        {String(b.lesson_date)} · {String(b.start_time)} ({String(b.duration_min)} {lang === 'ar' ? 'د' : 'm'}) · {Number(b.final_amount).toFixed(0)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isUnpaid && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              openPaymentForBooking({
                                bookingId: Number(b.id),
                                bookingRef: String(b.booking_ref),
                                teacherName: String(b.teacher_name),
                                subjectLabel: lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en),
                                lessonDate: String(b.lesson_date),
                                startTime: String(b.start_time),
                                grossAmount: Number(b.gross_amount),
                                discountAmount: Number(b.discount_amount || 0),
                                finalAmount: Number(b.final_amount),
                              })
                            }
                            className="px-4 py-2 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'إتمام الدفع لتأكيد الحجز' : 'Pay Now to Confirm'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void cancelPendingBooking(Number(b.id))}
                            className="px-3 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold"
                          >
                            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                          </button>
                        </>
                      )}
                      {Boolean(b.room_id) && isConfirmed && (
                        <button
                          type="button"
                          onClick={() => navigate(`/classroom/${String(b.room_id)}`)}
                          className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2170E3] to-[#2B80EB] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'دخول الفصل' : 'Join Classroom'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {filteredLessons.length === 0 && (
                <div className="p-8 text-center bg-white rounded-[24px] border border-[#E8EFFB] text-slate-400 text-xs">
                  {lang === 'ar' ? 'لا توجد حصص في هذا القسم.' : 'No lessons found in this section.'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========================================================
            TAB: CALENDAR
        ======================================================== */}
        {tab === 'calendar' && (
          <div className="bg-white rounded-[24px] p-5 border border-[#E8EFFB] shadow-sm space-y-4">
            <h2 className="text-base font-bold text-[#102A4E]">{lang === 'ar' ? 'الجدول الأسبوعي والشهري' : 'Calendar & Schedules'}</h2>
            {upcomingBookings.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#F4F8FE] border border-blue-50 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-600">
                  {lang === 'ar' ? 'لا توجد حصص مجدولة في تقويمك حتى الآن.' : 'You have no scheduled lessons in your calendar yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => switchTab('discover')}
                  className="px-4 py-2 rounded-xl bg-[#2B80EB] text-white text-xs font-bold"
                >
                  {lang === 'ar' ? 'اكتشف المعلمين واحجز حصتك الأولى' : 'Find Teachers & Book Lesson'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {upcomingBookings.map((b, i) => (
                  <div key={String(b.id)} className="p-3.5 rounded-2xl bg-[#F4F8FE] border border-blue-50 flex items-center justify-between text-xs sm:text-sm">
                    <div className="flex items-center gap-2.5">
                      <span className="w-8 h-8 rounded-xl bg-white text-[#2B80EB] flex items-center justify-center font-bold font-mono-num text-xs shadow-xs">
                        {i + 1}
                      </span>
                      <div>
                        <p className="font-bold text-[#102A4E]">
                          {lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en)}
                        </p>
                        <p className="text-xs text-slate-500 font-mono-num">
                          {String(b.lesson_date)} · {String(b.start_time)} · {String(b.teacher_name)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/classroom/${String(b.room_id)}`)}
                      className="px-3 py-1.5 rounded-xl bg-[#2B80EB] text-white text-xs font-bold"
                    >
                      {lang === 'ar' ? 'انضمام' : 'Join'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ========================================================
            TAB: HOMEWORK
        ======================================================== */}
        {tab === 'homework' && (
          <div className="space-y-3">
            <h2 className="text-base font-bold text-[#102A4E] px-1">{lang === 'ar' ? 'الواجبات والمهام المدرسية' : 'Homework & Assignments'}</h2>
            {hwError && (
              <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                {hwError}
              </div>
            )}
            {homework.map((h) => {
              const id = Number(h.id);
              const submitted = h.submission_status === 'submitted' || h.submission_status === 'graded';
              return (
                <div key={id} className="bg-white rounded-[24px] border border-[#E8EFFB] p-4 sm:p-5 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-[#2B80EB]">
                        {lang === 'ar' ? String(h.subject_ar || h.subject_en) : String(h.subject_en)}
                      </p>
                      <h3 className="text-sm sm:text-base font-bold text-[#102A4E]">{String(h.title)}</h3>
                    </div>
                    <StatusText
                      status={h.submission_status === 'graded' ? 'success' : submitted ? 'info' : 'warning'}
                      label={
                        h.submission_status === 'graded'
                          ? (lang === 'ar' ? `تم التقييم: ${h.score}/${h.max_score}` : `Graded: ${h.score}/${h.max_score}`)
                          : submitted
                          ? (lang === 'ar' ? 'تم التسليم' : 'Submitted')
                          : (lang === 'ar' ? `موعد التسليم: ${String(h.due_date)}` : `Due ${String(h.due_date)}`)
                      }
                    />
                  </div>
                  <p className="text-xs text-slate-600">{String(h.description)}</p>
                  {Boolean(h.feedback) && (
                    <p className="text-xs bg-[#10B981]/10 text-[#059669] p-2.5 rounded-xl font-medium">
                      {lang === 'ar' ? `ملاحظات المعلم: ${String(h.feedback)}` : `Teacher Feedback: ${String(h.feedback)}`}
                    </p>
                  )}
                  {!submitted && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setHwError(null);
                        try {
                          await apiFetch(`/api/student/homework/${id}/submit`, {
                            method: 'POST',
                            body: JSON.stringify({
                              answerText: hwDrafts[id] || (lang === 'ar' ? 'تم تسليم الواجب' : 'Completed assignment submission'),
                            }),
                          });
                          loadDashboard();
                        } catch (err) {
                          setHwError(
                            err instanceof Error
                              ? err.message
                              : (lang === 'ar' ? 'تعذر تسليم الواجب.' : 'Failed to submit homework.')
                          );
                        }
                      }}
                      className="pt-2 flex gap-2"
                    >
                      <input
                        type="text"
                        required
                        placeholder={lang === 'ar' ? 'اكتب إجابتك أو رابط الواجب...' : 'Enter your submission notes or drive link...'}
                        value={hwDrafts[id] || ''}
                        onChange={(e) => setHwDrafts({ ...hwDrafts, [id]: e.target.value })}
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
                      />
                      <button type="submit" className="px-4 py-2 rounded-xl bg-[#2B80EB] text-white text-xs font-bold">
                        {lang === 'ar' ? 'تسليم الواجب' : 'Submit'}
                      </button>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ========================================================
            TAB: MATERIALS
        ======================================================== */}
        {tab === 'materials' && (
          <div className="space-y-3">
            <h2 className="text-base font-bold text-[#102A4E] px-1">{lang === 'ar' ? 'المواد والملفات التعليمية' : 'Learning Files & Materials'}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {materials.map((m) => (
                <div key={String(m.id)} className="bg-white rounded-[24px] border border-[#E8EFFB] p-4 shadow-sm flex flex-col justify-between space-y-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-[#2B80EB] bg-blue-50 px-2 py-0.5 rounded-md">
                      {localizeMaterialType(String(m.material_type || ''), lang)}
                    </span>
                    <h3 className="text-sm font-bold text-[#102A4E] mt-1.5">{String(m.title)}</h3>
                    <p className="text-xs text-slate-500">{lang === 'ar' ? String(m.subject_ar || m.subject_en || 'المادة الدراسية') : String(m.subject_en || 'Subject')} · {String(m.teacher_name)}</p>
                  </div>
                  <a
                    href={String(m.file_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#F4F8FE] text-[#2B80EB] text-xs font-bold hover:bg-blue-100/60"
                  >
                    <span>{lang === 'ar' ? 'عرض وتحميل' : 'Open / Download'}</span>
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ========================================================
            TAB: PAYMENTS & RECEIPTS
        ======================================================== */}
        {tab === 'payments' && (
          <div className="space-y-4">
            {/* Student Wallet & Points Overview Cards */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-[24px] border border-[#E8EFFB] p-4 shadow-sm">
                <div className="flex items-center gap-2 text-[#0284C7]">
                  <Wallet className="w-4 h-4" />
                  <span className="text-xs font-bold">{lang === 'ar' ? 'رصيد المحفظة' : 'Wallet Balance'}</span>
                </div>
                <p data-testid="student-wallet-balance" className="text-2xl font-black text-[#102A4E] font-mono-num mt-2">
                  {walletBalance.toFixed(2)} <span className="text-xs font-bold">{lang === 'ar' ? 'ج.م' : 'EGP'}</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {lang === 'ar' ? 'متاح لحجز الحصص مباشرة' : 'Available for direct lesson booking'}
                </p>
              </div>
              <div className="bg-white rounded-[24px] border border-[#E8EFFB] p-4 shadow-sm">
                <div className="flex items-center gap-2 text-[#10B981]">
                  <Sparkles className="w-4 h-4" />
                  <span className="text-xs font-bold">{lang === 'ar' ? 'نقاط الدعوة' : 'Referral Points'}</span>
                </div>
                <p data-testid="student-points-balance" className="text-2xl font-black text-[#102A4E] font-mono-num mt-2">
                  {pointsBalance} <span className="text-xs font-bold">{lang === 'ar' ? 'نقطة' : 'pts'}</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {lang === 'ar'
                    ? `${referralCount} إحالة ناجحة`
                    : `${referralCount} invited students`}
                </p>
              </div>
            </div>

            {/* Student Referral Link & Points Redemption */}
            <div className="bg-white rounded-[24px] border border-[#E8EFFB] p-5 shadow-sm space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#10B981] flex items-center justify-center shrink-0">
                    <Gift className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-[#102A4E]">
                      {lang === 'ar' ? 'رابطك الترويجي واستبدال النقاط' : 'Your Promo Link & Points Redemption'}
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {lang === 'ar'
                        ? `كل طالب يسجل برابطك يمنحك ${referralConfig.pointsPerReferral ?? 50} نقطة · كل ${referralConfig.pointsPerEgp ?? 10} نقاط = 1 ج.م`
                        : `Earn ${referralConfig.pointsPerReferral ?? 50} pts per student signup · ${referralConfig.pointsPerEgp ?? 10} pts = 1 EGP`}
                    </p>
                  </div>
                </div>
                {referralCode && (
                  <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-[#2B80EB] font-mono-num text-xs font-bold">
                    {referralCode}
                  </span>
                )}
              </div>

              {referralLink && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#F4F8FE] border border-blue-100">
                  <input
                    type="text"
                    readOnly
                    value={referralLink}
                    data-testid="student-referral-link"
                    dir="ltr"
                    className="flex-1 bg-transparent text-xs font-mono-num text-[#102A4E] outline-none truncate"
                  />
                  <button
                    type="button"
                    onClick={() => void copyReferralLink()}
                    className="px-3 py-1.5 rounded-lg bg-[#2B80EB] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedReferral ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedReferral ? (lang === 'ar' ? 'تم النسخ' : 'Copied') : (lang === 'ar' ? 'نسخ الرابط' : 'Copy Link')}</span>
                  </button>
                </div>
              )}

              <form onSubmit={redeemReferralPoints} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  type="number"
                  min={referralConfig.minRedeemPoints ?? 10}
                  max={Math.max(referralConfig.minRedeemPoints ?? 10, pointsBalance)}
                  required
                  value={redeemPointsInput}
                  onChange={(e) => setRedeemPointsInput(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? `عدد النقاط للاستبدال (الحد الأدنى ${referralConfig.minRedeemPoints ?? 10})`
                      : `Points to convert (min ${referralConfig.minRedeemPoints ?? 10})`
                  }
                  className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono-num"
                />
                <button
                  type="submit"
                  disabled={redeemingPoints || pointsBalance < (referralConfig.minRedeemPoints ?? 10)}
                  data-testid="redeem-points-btn"
                  className="px-4 py-2 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 whitespace-nowrap"
                >
                  {redeemingPoints
                    ? (lang === 'ar' ? 'جاري التحويل...' : 'Converting...')
                    : (lang === 'ar' ? 'تحويل النقاط إلى رصيد' : 'Convert Points to Balance')}
                </button>
              </form>

              {referralFeedback && (
                <p className={`text-xs p-2.5 rounded-xl font-medium ${referralFeedback.type === 'ok' ? 'bg-[#10B981]/10 text-[#059669]' : 'bg-red-50 text-red-700'}`}>
                  {referralFeedback.text}
                </p>
              )}

              {referralEvents.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-500">
                    {lang === 'ar' ? 'أحدث الإحالات المكتسبة' : 'Recent Earned Referrals'}
                  </p>
                  {referralEvents.slice(0, 5).map((ev) => (
                    <div key={String(ev.id)} className="flex items-center justify-between text-xs py-1">
                      <span className="font-semibold text-[#102A4E]">{String(ev.referredName)}</span>
                      <span className="font-mono-num font-bold text-[#10B981]">
                        +{Number(ev.pointsAwarded)} {lang === 'ar' ? 'نقطة' : 'pts'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {pendingPaymentBookings.length > 0 && (
              <div className="bg-white rounded-[24px] border border-amber-200 p-4 shadow-sm space-y-3">
                <h2 className="text-sm font-bold text-amber-900">
                  {lang === 'ar' ? 'حجوزات بانتظار الدفع لتأكيدها' : 'Bookings Awaiting Payment Confirmation'}
                </h2>
                <div className="space-y-2">
                  {pendingPaymentBookings.map((b) => (
                    <div key={String(b.id)} className="p-3 rounded-2xl bg-amber-50 border border-amber-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs">
                        <p className="font-bold text-[#102A4E]">
                          {String(b.booking_ref)} · {lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en)} ({String(b.teacher_name)})
                        </p>
                        <p className="text-slate-600 font-mono-num mt-0.5">
                          {String(b.lesson_date)} · {String(b.start_time)} · {Number(b.final_amount).toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openPaymentForBooking({
                            bookingId: Number(b.id),
                            bookingRef: String(b.booking_ref),
                            teacherName: String(b.teacher_name),
                            subjectLabel: lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en),
                            lessonDate: String(b.lesson_date),
                            startTime: String(b.start_time),
                            grossAmount: Number(b.gross_amount),
                            discountAmount: Number(b.discount_amount || 0),
                            finalAmount: Number(b.final_amount),
                          })
                        }
                        className="px-4 py-2 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'فتح واجهة الدفع' : 'Open Payment UI'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <h2 className="text-base font-bold text-[#102A4E] px-1">{lang === 'ar' ? 'سجل المدفوعات والإيصالات' : 'Payments & Paymob Receipts'}</h2>
            <div className="bg-white rounded-[24px] border border-[#E8EFFB] p-4 overflow-x-auto shadow-sm">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-400">
                    <th className="py-2 text-start">{lang === 'ar' ? 'رقم الإيصال' : 'Receipt'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'المادة' : 'Subject'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'وسيلة الدفع' : 'Method'}</th>
                    <th className="py-2 text-end">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                    <th className="py-2 text-end">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={String(p.id)} className="border-b border-slate-50">
                      <td className="py-2.5 font-mono-num font-bold text-[#2B80EB]">{String(p.receipt_ref || p.paymob_tx_id)}</td>
                      <td className="py-2.5 font-medium">{lang === 'ar' ? String(p.subject_ar || p.subject_en || 'حصة دراسية') : String(p.subject_en || 'Class Lesson')}</td>
                      <td className="py-2.5 text-slate-500">{
                        p.payment_method === 'wallet' ? (lang === 'ar' ? 'محفظة المنصة' : 'Platform Wallet') :
                        p.payment_method === 'card' ? (lang === 'ar' ? 'بطاقة بنكية' : 'Bank Card') :
                        p.payment_method === 'vodafone_cash' ? (lang === 'ar' ? 'فودافون كاش' : 'Vodafone Cash') :
                        p.payment_method === 'meeza' ? (lang === 'ar' ? 'كارت ميزة' : 'Meeza') :
                        String(p.payment_method)
                      }</td>
                      <td className="py-2.5 text-end font-mono-num font-bold">{Number(p.gross_amount).toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}</td>
                      <td className="py-2.5 text-end font-bold text-[#10B981]">{
                        p.status === 'success' || p.status === 'completed' ? (lang === 'ar' ? 'مكتمل' : 'Completed') :
                        p.status === 'failed' ? (lang === 'ar' ? 'فشل' : 'Failed') :
                        (lang === 'ar' ? 'قيد الانتظار' : 'Pending')
                      }</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {walletTransactions.length > 0 && (
              <>
                <h2 className="text-base font-bold text-[#102A4E] px-1">
                  {lang === 'ar' ? 'سجل حركات المحفظة' : 'Wallet Activity History'}
                </h2>
                <div className="bg-white rounded-[24px] border border-[#E8EFFB] p-4 overflow-x-auto shadow-sm">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-400">
                        <th className="py-2 text-start">{lang === 'ar' ? 'العملية' : 'Activity'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'البيان' : 'Details'}</th>
                        <th className="py-2 text-end">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                        <th className="py-2 text-end">{lang === 'ar' ? 'الرصيد بعد' : 'Balance After'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {walletTransactions.map((wt) => {
                        const isCredit = wt.txType === 'admin_credit' || wt.txType === 'points_redeem';
                        return (
                          <tr key={String(wt.id)} className="border-b border-slate-50">
                            <td className="py-2.5 font-semibold text-[#102A4E]">
                              {wt.txType === 'admin_credit'
                                ? (lang === 'ar' ? 'إضافة إدارية' : 'Admin Credit')
                                : wt.txType === 'admin_debit'
                                  ? (lang === 'ar' ? 'خصم إداري' : 'Admin Debit')
                                  : wt.txType === 'points_redeem'
                                    ? (lang === 'ar' ? 'تحويل نقاط' : 'Points Redeem')
                                    : (lang === 'ar' ? 'دفع حصة' : 'Lesson Payment')}
                            </td>
                            <td className="py-2.5 text-slate-500">{String(wt.reason || '—')}</td>
                            <td className={`py-2.5 text-end font-mono-num font-bold ${isCredit ? 'text-[#10B981]' : 'text-red-600'}`}>
                              {isCredit ? '+' : '-'}{Number(wt.amount || 0).toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                            </td>
                            <td className="py-2.5 text-end font-mono-num font-bold text-[#102A4E]">
                              {Number(wt.balanceAfter || 0).toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ========================================================
            TAB: MESSAGES
        ======================================================== */}
        {tab === 'messages' && <MessagesPanel />}

        {/* ========================================================
            TAB: PROFILE & SETTINGS
        ======================================================== */}
        {tab === 'settings' && <AccountSettingsPanel showSupportTickets={false} onProfileUpdated={loadDashboard} />}
      </main>

      {/* ========================================================
          BOTTOM TAB BAR
      ======================================================== */}
      <nav
        aria-label={lang === 'ar' ? 'التنقل السفلي للطالب' : 'Student Mobile Navigation'}
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E8EFFB] shadow-[0_-6px_28px_rgba(15,44,89,0.08)] rounded-t-[32px] h-[74px] px-2 flex items-center justify-around max-w-xl mx-auto"
      >
        {/* 1. الرئيسية (Home) */}
        <button
          type="button"
          onClick={() => switchTab('home')}
          className={`flex flex-col items-center justify-center py-1 px-3 transition-colors relative ${
            tab === 'home' ? 'text-[#2B80EB] font-bold' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <Home className={`w-5 h-5 ${tab === 'home' ? 'fill-current stroke-none' : ''}`} />
          <span className="text-[11px] font-semibold mt-1">
            {lang === 'ar' ? 'الرئيسية' : 'Home'}
          </span>
          {tab === 'home' && <span className="w-7 h-1 rounded-full bg-[#2B80EB] absolute -bottom-1" />}
        </button>

        {/* 2. الرسائل (Messages) */}
        <button
          type="button"
          onClick={() => switchTab('messages')}
          className={`relative flex flex-col items-center justify-center py-1 px-3 transition-colors ${
            tab === 'messages' ? 'text-[#2B80EB] font-bold' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <div className="relative">
            <MessageSquare className={`w-5 h-5 ${tab === 'messages' ? 'fill-current' : ''}`} />
          </div>
          <span className="text-[11px] font-semibold mt-1">
            {lang === 'ar' ? 'الرسائل' : 'Messages'}
          </span>
          {tab === 'messages' && <span className="w-7 h-1 rounded-full bg-[#2B80EB] absolute -bottom-1" />}
        </button>

        {/* 3. البحث (Search / Discover Teachers) */}
        <button
          type="button"
          onClick={() => switchTab('discover')}
          className={`flex flex-col items-center justify-center py-1 px-3 transition-colors relative ${
            tab === 'discover' ? 'text-[#2B80EB] font-bold' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <Search className="w-5 h-5 stroke-[2.2]" />
          <span className="text-[11px] font-semibold mt-1">
            {lang === 'ar' ? 'البحث' : 'Search'}
          </span>
          {tab === 'discover' && <span className="w-7 h-1 rounded-full bg-[#2B80EB] absolute -bottom-1" />}
        </button>

        {/* 4. الجدول (Schedule / Calendar) */}
        <button
          type="button"
          onClick={() => switchTab('calendar')}
          className={`flex flex-col items-center justify-center py-1 px-3 transition-colors relative ${
            tab === 'calendar' ? 'text-[#2B80EB] font-bold' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <CalendarIcon className="w-5 h-5 stroke-[2]" />
          <span className="text-[11px] font-semibold mt-1">
            {lang === 'ar' ? 'الجدول' : 'Schedule'}
          </span>
          {tab === 'calendar' && <span className="w-7 h-1 rounded-full bg-[#2B80EB] absolute -bottom-1" />}
        </button>

        {/* 5. ملفي (Profile / Settings) */}
        <button
          type="button"
          onClick={() => switchTab('settings')}
          className={`flex flex-col items-center justify-center py-1 px-3 transition-colors relative ${
            tab === 'settings' ? 'text-[#2B80EB] font-bold' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <User className="w-5 h-5 stroke-[2]" />
          <span className="text-[11px] font-semibold mt-1">
            {lang === 'ar' ? 'ملفي' : 'Profile'}
          </span>
          {tab === 'settings' && <span className="w-7 h-1 rounded-full bg-[#2B80EB] absolute -bottom-1" />}
        </button>
      </nav>

      {/* Notifications Drawer Modal */}
      {showNotificationsModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-[26px] max-w-sm w-full p-5 shadow-2xl border border-blue-50 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-base font-bold text-[#102A4E]">
                {lang === 'ar' ? 'الإشعارات' : 'Notifications'}
              </h3>
              <button
                type="button"
                onClick={() => setShowNotificationsModal(false)}
                aria-label={lang === 'ar' ? 'إغلاق الإشعارات' : 'Close notifications'}
                className="p-1 rounded-full text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {notifications.map((n, idx) => (
                <div
                  key={String(n.id ?? idx)}
                  className={`p-3 rounded-2xl text-slate-700 space-y-0.5 ${
                    Number(n.is_read ?? 0) === 0 ? 'bg-blue-50 border border-blue-100' : 'bg-[#F4F8FE]'
                  }`}
                >
                  <p className="font-bold text-[#102A4E]">
                    {lang === 'ar' ? String(n.title_ar || n.title_en || '') : String(n.title_en || n.title_ar || '')}
                  </p>
                  <p className="text-slate-500">
                    {lang === 'ar' ? String(n.body_ar || n.body_en || '') : String(n.body_en || n.body_ar || '')}
                  </p>
                </div>
              ))}
              {notifications.length === 0 && (
                <div className="p-5 rounded-2xl bg-[#F4F8FE] text-slate-500 text-center">
                  {lang === 'ar' ? 'لا توجد إشعارات حتى الآن.' : 'No notifications yet.'}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                void markAllNotificationsRead();
                setShowNotificationsModal(false);
              }}
              className="w-full py-2.5 rounded-xl bg-[#2B80EB] text-white text-xs font-bold"
            >
              {lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark All as Read'}
            </button>
          </div>
        </div>
      )}
      {/* Standalone Paymob Payment Interface Modal (Required before Booking Confirmation) */}
      {paymentModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto backdrop-blur-xs">
          <div className="bg-white rounded-[28px] border border-slate-200 max-w-lg w-full p-6 my-8 max-h-[92vh] overflow-y-auto shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#10B981]/10 text-[#10B981] flex items-center justify-center shrink-0">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#102A4E]">
                    {lang === 'ar' ? 'واجهة الدفع وتأكيد الحجز' : 'Payment Gateway & Booking Confirmation'}
                  </h2>
                  <p className="text-xs text-slate-500 font-mono-num">
                    {paymentModal.bookingRef} · {paymentModal.subjectLabel} ({paymentModal.teacherName})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModal(null)}
                aria-label={lang === 'ar' ? 'إغلاق نافذة الدفع' : 'Close payment modal'}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
              {lang === 'ar'
                ? 'تنبيه: الحجز غير مؤكد حالياً. يجب إتمام الدفع بنجاح لتأكيد الحجز وتفعيل رابط الفصل الافتراضي.'
                : 'Notice: Your booking is NOT confirmed yet. Complete payment below to confirm your lesson and unlock classroom access.'}
            </div>

            <div className="p-3.5 rounded-2xl bg-[#F4F8FE] border border-blue-100 text-xs sm:text-sm space-y-1">
              <p className="text-slate-600 font-mono-num">
                {paymentModal.lessonDate} · {paymentModal.startTime}
              </p>
              <p className="text-slate-600 font-mono-num">
                {lang === 'ar'
                  ? `الإجمالي: ${paymentModal.grossAmount} ج.م · الخصم: -${paymentModal.discountAmount} ج.م · المطلوب للدفع: `
                  : `Gross: ${paymentModal.grossAmount} EGP · Discount: -${paymentModal.discountAmount} EGP · Total Payable: `}
                <strong className="text-[#102A4E] font-black">
                  {paymentModal.finalAmount} {lang === 'ar' ? 'ج.م' : 'EGP'}
                </strong>
              </p>
            </div>

            {/* Direct Student Wallet Payment Option (No Gateway Needed When Balance Is Sufficient) */}
            <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#102A4E] inline-flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-[#10B981]" />
                  <span>{lang === 'ar' ? 'الدفع من رصيد المحفظة' : 'Pay from Student Wallet'}</span>
                </span>
                <span className="font-mono-num font-extrabold text-[#059669]">
                  {walletBalance.toFixed(2)} {lang === 'ar' ? 'ج.م' : 'EGP'}
                </span>
              </div>
              {walletBalance >= paymentModal.finalAmount ? (
                <button
                  type="button"
                  disabled={payingWithWallet}
                  onClick={() => void payBookingWithWallet()}
                  data-testid="pay-with-wallet-btn"
                  className="w-full py-2.5 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50"
                >
                  {payingWithWallet
                    ? (lang === 'ar' ? 'جاري خصم الرصيد وتأكيد الحجز...' : 'Processing Wallet Payment...')
                    : (lang === 'ar'
                      ? `الدفع وتأكيد الحجز من المحفظة (${paymentModal.finalAmount} ج.م)`
                      : `Pay & Confirm via Wallet (${paymentModal.finalAmount} EGP)`)}
                </button>
              ) : (
                <p className="text-[11px] text-amber-800 font-medium">
                  {lang === 'ar'
                    ? `رصيد محفظتك الحالي لا يكفي لهذا الحجز (تحتاج ${(paymentModal.finalAmount - walletBalance).toFixed(2)} ج.م إضافية)، يمكنك السداد عبر بوابة Paymob أدناه.`
                    : `Wallet balance is short by ${(paymentModal.finalAmount - walletBalance).toFixed(2)} EGP for this lesson. You can pay via Paymob below.`}
                </p>
              )}
            </div>

            {!(payMethod === 'vodafone_cash' ? paymentGatewayStatus.walletReady : paymentGatewayStatus.cardReady) && (
              <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
                {lang === 'ar'
                  ? 'بوابة الدفع الفعلي (Paymob) غير مفعّلة بعد على الخادم. يمكنك السداد من رصيد المحفظة عند توفره، أو استكمال الدفع عند تفعيل البوابة.'
                  : 'Live Paymob gateway is not configured on the server yet. You can pay directly from your wallet when balance is sufficient.'}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-bold text-[#102A4E]">
                {lang === 'ar' ? 'اختر وسيلة الدفع عبر باي موب' : 'Select Paymob Payment Method'}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['card', lang === 'ar' ? 'بطاقة بنكية' : 'Bank Card'],
                  ['vodafone_cash', lang === 'ar' ? 'فودافون كاش' : 'Vodafone Cash'],
                  ['meeza', lang === 'ar' ? 'كارت ميزة' : 'Meeza Card'],
                ].map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setPayMethod(m as 'card' | 'vodafone_cash' | 'meeza');
                      setGatewaySession(null);
                      setCheckoutMsg(null);
                    }}
                    className={`p-2.5 rounded-xl border text-xs font-semibold ${
                      payMethod === m ? 'border-[#2B80EB] bg-[#2B80EB]/10 text-[#102A4E]' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {payMethod === 'vodafone_cash' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'رقم محفظة فودافون كاش الفعلي' : 'Your Vodafone Cash Wallet Number'}
                </label>
                <input
                  type="tel"
                  required
                  value={walletPhone}
                  onChange={(e) => setWalletPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono-num text-sm"
                />
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <p className="font-bold text-[#102A4E]">
                  {lang === 'ar' ? 'الدفع المشفّر عبر صفحة Paymob الرسمية (3D Secure)' : 'Encrypted Paymob 3D-Secure Hosted Checkout'}
                </p>
                <p>
                  {lang === 'ar'
                    ? 'لضمان الأمان وعدم تأكيد الحجز دون سداد فعلي، يتم إدخال بيانات البطاقة داخل بوابة Paymob الرسمية المشفرة فقط، ولا يتم تأكيد الحجز إلا بعد التحقق الفعلي من المعاملة.'
                    : 'Card details are entered strictly inside Paymob’s official 3DS checkout frame. Your booking is only confirmed once Paymob verifies an actual completed charge.'}
                </p>
              </div>
            )}

            {gatewaySession?.iframeUrl && (
              <div className="rounded-2xl overflow-hidden border border-slate-200 bg-white">
                <iframe
                  title="Paymob Secure Checkout"
                  src={gatewaySession.iframeUrl}
                  className="w-full h-[380px] border-0"
                />
              </div>
            )}

            {gatewaySession?.redirectUrl && (
              <div className="p-3 rounded-2xl bg-blue-50 border border-blue-200 text-xs space-y-2">
                <p className="font-bold text-[#102A4E]">
                  {lang === 'ar'
                    ? 'أكمل تأكيد السداد من محفظتك عبر رابط Paymob الرسمي:'
                    : 'Complete wallet authorization via official Paymob link:'}
                </p>
                <a
                  href={gatewaySession.redirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block px-4 py-2 rounded-xl bg-[#2B80EB] text-white font-bold"
                >
                  {lang === 'ar' ? 'فتح صفحة تأكيد فودافون كاش' : 'Open Wallet Authorization Page'}
                </a>
              </div>
            )}

            {checkoutMsg && (
              <p className={`text-xs p-3 rounded-xl font-medium ${checkoutMsg.type === 'ok' ? 'bg-[#10B981]/10 text-[#10B981]' : 'bg-red-50 text-red-700'}`}>
                {checkoutMsg.text}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {gatewaySession ? (
                <button
                  type="button"
                  disabled={verifyingNow}
                  onClick={() => void verifyPaymobStatus()}
                  className="flex-1 py-3 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-xs sm:text-sm font-bold shadow-md disabled:opacity-50"
                >
                  {verifyingNow
                    ? (lang === 'ar' ? 'جاري التحقق من البوابة...' : 'Verifying with Paymob...')
                    : (lang === 'ar' ? 'التحقق من إتمام الدفع وتأكيد الحجز' : 'Verify Payment & Confirm Booking')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={payingNow}
                  onClick={() => void initiatePaymobGateway()}
                  className="flex-1 py-3 rounded-xl bg-[#2B80EB] hover:bg-[#1E6CD6] text-white text-xs sm:text-sm font-bold shadow-md disabled:opacity-50"
                >
                  {payingNow
                    ? (lang === 'ar' ? 'جاري الاتصال ببوابة الدفع...' : 'Connecting to Paymob...')
                    : (lang === 'ar'
                      ? `الانتقال لبوابة الدفع (${paymentModal.finalAmount} ج.م)`
                      : `Proceed to Paymob Gateway (${paymentModal.finalAmount} EGP)`)}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setGatewaySession(null);
                  setPaymentModal(null);
                }}
                className="px-4 py-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                {lang === 'ar' ? 'لاحقاً' : 'Later'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
