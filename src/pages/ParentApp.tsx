import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Home,
  Link2,
  MessageSquare,
  Printer,
  Settings,
  Unlink,
  Users,
} from 'lucide-react';
import { PortalShell, type NavItem } from '../components/PortalShell';
import { ImageWithFallback, StatusText } from '../components/NexoraBrand';
import { AccountSettingsPanel, MessagesPanel } from '../components/AccountPanels';
import { useApp } from '../contexts/AppContext';
import { apiFetch } from '../lib/api';
import {
  ensureNotificationAudioUnlocked,
  getUnreadNotificationCount,
  localizeStatusLabel,
  markNotificationsReadLocally,
  playNotificationSound,
  shouldPlayNotificationSound,
  type NotificationItem,
} from '../lib/notifications';

export function ParentApp() {
  const { user, lang } = useApp();
  const [tab, setTab] = useState(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('tab') === 'messages' || sp.has('msg') || sp.has('shareKey')) return 'messages';
      if (sp.get('tab') === 'settings') return 'settings';
    }
    return 'home';
  });
  const [links, setLinks] = useState<Array<Record<string, unknown>>>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [dashLoaded, setDashLoaded] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<number>(0);
  const [childOverview, setChildOverview] = useState<Record<string, unknown> | null>(null);
  const [scheduleFilter, setScheduleFilter] = useState<'daily' | 'weekly' | 'monthly'>('weekly');

  const [studentCodeInput, setStudentCodeInput] = useState('');
  const [verifyCodes, setVerifyCodes] = useState<Record<number, string>>({});
  const [codeHint, setCodeHint] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const prevUnreadRef = useRef<number | null>(null);

  const switchTab = (nextTab: string) => {
    setTab((current) => {
      if (current === nextTab) return current;
      window.history.pushState({ nexoraParentTab: nextTab }, '', window.location.pathname + window.location.search);
      return nextTab;
    });
  };

  const flash = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 5000);
  };

  const loadDashboard = () => {
    apiFetch<{ links: Array<Record<string, unknown>>; notifications: NotificationItem[] }>('/api/parent/dashboard')
      .then((d) => {
        setLinks(d.links);
        setNotifications(d.notifications);
        setDashLoaded(true);
        const firstVerified = d.links.find((l) => l.status === 'verified');
        if (firstVerified && !selectedStudentId) {
          setSelectedStudentId(Number(firstVerified.student_id));
        }
      })
      .catch(() => {});
  };

  const unreadCount = getUnreadNotificationCount(notifications);

  useEffect(() => {
    ensureNotificationAudioUnlocked();
    loadDashboard();
    if (!window.history.state?.nexoraParentTab) {
      window.history.replaceState({ nexoraParentTab: 'home' }, '', window.location.pathname + window.location.search);
    }
    const onPopState = (ev: PopStateEvent) => {
      const targetTab = ev.state?.nexoraParentTab;
      setTab(typeof targetTab === 'string' ? targetTab : 'home');
    };
    window.addEventListener('popstate', onPopState);
    const poll = window.setInterval(loadDashboard, 20000);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    if (!dashLoaded) return;
    if (shouldPlayNotificationSound(prevUnreadRef.current, unreadCount)) {
      playNotificationSound();
    }
    prevUnreadRef.current = unreadCount;
  }, [dashLoaded, unreadCount]);

  const markNotificationsRead = async () => {
    setNotifications((prev) => markNotificationsReadLocally(prev));
    prevUnreadRef.current = 0;
    try {
      await apiFetch('/api/notifications/read', { method: 'POST' });
    } catch {
      // Keep local read state
    }
  };

  useEffect(() => {
    if (!selectedStudentId) {
      setChildOverview(null);
      return;
    }
    apiFetch<Record<string, unknown>>(`/api/parent/children/${selectedStudentId}/overview`)
      .then(setChildOverview)
      .catch(() => setChildOverview(null));
  }, [selectedStudentId]);

  const requestLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeHint(null);
    try {
      const res = await apiFetch<{ studentName: string; studentCode: string; verificationCodeHint?: string }>('/api/parent/link-child', {
        method: 'POST',
        body: JSON.stringify({ studentCode: studentCodeInput.trim() }),
      });
      setStudentCodeInput('');
      if (res.verificationCodeHint) {
        setCodeHint(
          lang === 'ar'
            ? `رمز التحقق للطالب ${res.studentName} (${res.studentCode}): ${res.verificationCodeHint}`
            : `${res.studentName} (${res.studentCode}) verification code: ${res.verificationCodeHint}`
        );
      }
      flash('ok', lang === 'ar' ? 'تم إرسال طلب الربط للطالب.' : `Linking request created for ${res.studentName}.`);
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : lang === 'ar' ? 'تعذر ربط حساب الطالب.' : 'Failed to link student.');
    }
  };

  const verifyLink = async (linkId: number) => {
    const code = verifyCodes[linkId] || '';
    try {
      await apiFetch(`/api/parent/link-child/${linkId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setCodeHint(null);
      flash('ok', lang === 'ar' ? 'تم التحقق وربط حساب الابن بنجاح.' : 'Child verified and linked.');
      loadDashboard();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : lang === 'ar' ? 'رمز التحقق غير صحيح.' : 'Invalid verification code.');
    }
  };

  const unlinkChild = async (linkId: number) => {
    await apiFetch(`/api/parent/link-child/${linkId}`, { method: 'DELETE' });
    flash('ok', lang === 'ar' ? 'تم إلغاء الربط.' : 'Child unlinked.');
    setSelectedStudentId(0);
    loadDashboard();
  };

  const verifiedLinks = links.filter((l) => l.status === 'verified');
  const child = (childOverview?.child || null) as Record<string, unknown> | null;
  const bookings = (childOverview?.bookings || []) as Array<Record<string, unknown>>;
  const homework = (childOverview?.homework || []) as Array<Record<string, unknown>>;
  const teachers = (childOverview?.teachers || []) as Array<Record<string, unknown>>;

  const presentCount = bookings.filter((b) => b.attendance_status === 'present').length;
  const absentCount = bookings.filter((b) => b.attendance_status === 'absent').length;
  const lateCount = bookings.filter((b) => b.attendance_status === 'late').length;
  const gradedHw = homework.filter((h) => h.score != null);
  const avgScore =
    gradedHw.length > 0 ? Math.round(gradedHw.reduce((s, h) => s + Number(h.score || 0), 0) / gradedHw.length) : 0;

  const filteredBookings = bookings.filter((b) => {
    const d = new Date(String(b.lesson_date));
    const diffDays = Math.abs((d.getTime() - Date.now()) / 86400000);
    if (scheduleFilter === 'daily') return diffDays <= 1.5;
    if (scheduleFilter === 'weekly') return diffDays <= 14;
    return true;
  });

  const downloadChildReport = () => {
    if (!child) return;
    const lines =
      lang === 'ar'
        ? [
            'منصة NEXORA — التقرير الأكاديمي للطالب',
            '========================================',
            `اسم الطالب: ${String(child.fullName)}`,
            `المعرف الفريد: ${String(child.studentCode)}`,
            `المرحلة / الصف: ${String(child.stageAr || child.stageEn || '')} · ${String(child.gradeAr || child.gradeEn || '')}`,
            `تاريخ الإصدار: ${new Date().toISOString().slice(0, 16)}`,
            '',
            'ملخص الحضور والدروس',
            `إجمالي الدروس: ${bookings.length} | الحضور: ${presentCount} | التأخير: ${lateCount} | الغياب: ${absentCount}`,
            `متوسط درجات الواجبات: ${gradedHw.length ? `${avgScore}%` : 'لا يوجد بعد'}`,
            '',
            'سجل الحصص الأخيرة',
            ...bookings.map(
              (b) =>
                `- ${String(b.lesson_date)} ${String(b.start_time)} | ${String(b.subject_ar || b.subject_en)} مع ${String(b.teacher_name)} | الحالة: ${localizeStatusLabel(String(b.booking_status), 'ar')} | الحضور: ${localizeStatusLabel(String(b.attendance_status), 'ar')}`
            ),
            '',
            'الواجبات والتقييمات',
            ...homework.map(
              (h) =>
                `- ${String(h.title)} (${String(h.subject_ar || h.subject_en)}) | التسليم: ${String(h.due_date)} | الحالة: ${localizeStatusLabel(String(h.submission_status), 'ar')} | الدرجة: ${h.score != null ? String(h.score) : 'قيد الانتظار'}`
            ),
          ]
        : [
            'NEXORA — ACADEMIC PROGRESS REPORT',
            '=================================',
            `Student Name: ${String(child.fullName)}`,
            `Student ID: ${String(child.studentCode)}`,
            `Stage / Grade: ${String(child.stageEn || '')} · ${String(child.gradeEn || '')}`,
            `Generated At: ${new Date().toISOString().slice(0, 16)}`,
            '',
            'ATTENDANCE & LESSONS SUMMARY',
            `Total Lessons: ${bookings.length} | Present: ${presentCount} | Late: ${lateCount} | Absent: ${absentCount}`,
            `Graded Homework Average: ${gradedHw.length ? `${avgScore}%` : 'N/A'}`,
            '',
            'RECENT LESSONS',
            ...bookings.map(
              (b) =>
                `- ${String(b.lesson_date)} ${String(b.start_time)} | ${String(b.subject_en)} with ${String(b.teacher_name)} | Status: ${String(b.booking_status)} | Attendance: ${String(b.attendance_status)}`
            ),
            '',
            'HOMEWORK & ASSIGNMENTS',
            ...homework.map(
              (h) =>
                `- ${String(h.title)} (${String(h.subject_en)}) | Due: ${String(h.due_date)} | Status: ${String(h.submission_status)} | Score: ${h.score != null ? String(h.score) : 'Pending'}`
            ),
          ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexora-report-${String(child.studentCode)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const navItems: NavItem[] = [
    { id: 'home', labelEn: 'Parent Home', labelAr: 'الرئيسية', icon: <Home className="w-4 h-4" /> },
    { id: 'children', labelEn: 'Children Monitoring', labelAr: 'متابعة الأبناء', icon: <Users className="w-4 h-4" /> },
    { id: 'reports', labelEn: 'Academic Reports', labelAr: 'التقارير الأكاديمية', icon: <FileText className="w-4 h-4" /> },
    { id: 'messages', labelEn: 'Messages', labelAr: 'الرسائل', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'settings', labelEn: 'Profile & Settings', labelAr: 'ملفي والإعدادات', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <PortalShell
      portalTitleEn="Parent Application"
      portalTitleAr="تطبيق ولي الأمر"
      navItems={navItems}
      mobilePrimaryIds={['home', 'children', 'reports', 'settings']}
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

      {/* PARENT HOME */}
      {tab === 'home' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#3185D8]">
                {lang === 'ar' ? 'بوابة متابعة ولي الأمر' : 'Parental Oversight Portal'}
              </p>
              <h1 className="text-2xl font-bold text-[#173D6A] mt-1">
                {lang === 'ar' ? `أهلاً، ${user?.fullName}` : `Welcome, ${user?.fullName}`}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                {lang === 'ar'
                  ? `الأبناء المرتبطون: ${verifiedLinks.length}`
                  : `Verified Linked Children: ${verifiedLinks.length}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {verifiedLinks.length > 0 && (
                <button
                  type="button"
                  onClick={() => switchTab('children')}
                  className="px-4 py-2.5 rounded-xl bg-[#3185D8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
                >
                  {lang === 'ar' ? 'عرض تقدم الأبناء' : 'Monitor Child Progress'}
                </button>
              )}
              <button
                type="button"
                onClick={() => switchTab('settings')}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-[#173D6A] hover:bg-slate-50 text-sm font-semibold whitespace-nowrap shrink-0"
              >
                {lang === 'ar' ? 'الملف الشخصي' : 'My Profile'}
              </button>
            </div>
          </div>

          {/* Link Child by Student ID */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#3185D8]" />
              <span>{lang === 'ar' ? 'ربط طالب عبر المعرف الفريد' : 'Link a Child via Unique Student ID'}</span>
            </h2>
            <p className="text-xs text-slate-600">
              {lang === 'ar'
                ? 'أدخل معرف الطالب (مثل NX-2026-0001) ثم أدخل رمز التحقق المرسل للطالب.'
                : 'Enter the student ID (e.g., NX-2026-0001), then verify with the confirmation code sent to the student.'}
            </p>
            <form onSubmit={requestLink} className="flex flex-wrap gap-3">
              <input
                type="text"
                required
                placeholder="NX-2026-0001"
                value={studentCodeInput}
                onChange={(e) => setStudentCodeInput(e.target.value)}
                className="flex-1 min-w-[220px] px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono-num uppercase"
              />
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-semibold whitespace-nowrap shrink-0"
              >
                {lang === 'ar' ? 'طلب الربط' : 'Send Linking Request'}
              </button>
            </form>

            {codeHint && (
              <div className="p-3 rounded-xl bg-[#3185D8]/10 text-[#173D6A] text-xs font-mono-num">{codeHint}</div>
            )}

            <div className="space-y-3 pt-2">
              {links.map((l) => (
                <div key={String(l.id)} className="p-4 rounded-xl bg-[#F5F7FA] border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[#173D6A]">
                      {String(l.child_name)} · <span className="font-mono-num text-[#3185D8]">{String(l.student_code)}</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {lang === 'ar' ? String(l.stage_ar || '') : String(l.stage_en || '')} ·{' '}
                      {lang === 'ar' ? String(l.grade_ar || '') : String(l.grade_en || '')}
                    </p>
                    <StatusText
                      status={l.status === 'verified' ? 'success' : 'warning'}
                      label={localizeStatusLabel(String(l.status), lang)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {l.status === 'pending' && (
                      <>
                        <input
                          type="text"
                          placeholder={lang === 'ar' ? 'رمز من 6 أرقام' : '6-digit code'}
                          value={verifyCodes[Number(l.id)] || ''}
                          onChange={(e) => setVerifyCodes({ ...verifyCodes, [Number(l.id)]: e.target.value })}
                          className="w-32 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() => void verifyLink(Number(l.id))}
                          className="px-3 py-1.5 rounded-lg bg-[#269B69] text-white text-xs font-semibold"
                        >
                          {lang === 'ar' ? 'تأكيد' : 'Verify'}
                        </button>
                      </>
                    )}
                    {l.status === 'verified' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStudentId(Number(l.student_id));
                          switchTab('children');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#3185D8] text-white text-xs font-semibold"
                      >
                        {lang === 'ar' ? 'عرض التفاصيل' : 'View Overview'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void unlinkChild(Number(l.id))}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-red-700 inline-flex items-center gap-1"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'إلغاء الربط' : 'Unlink'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="text-base font-bold text-[#173D6A] mb-3">{lang === 'ar' ? 'الإشعارات' : 'Notifications'}</h3>
            <div className="space-y-2">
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
                <p className="text-xs text-slate-400 text-center py-4">
                  {lang === 'ar' ? 'لا توجد إشعارات حتى الآن.' : 'No notifications yet.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CHILDREN MONITORING */}
      {tab === 'children' && (
        <div className="space-y-6">
          {verifiedLinks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {verifiedLinks.map((l) => (
                <button
                  key={String(l.student_id)}
                  type="button"
                  onClick={() => setSelectedStudentId(Number(l.student_id))}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold ${
                    selectedStudentId === Number(l.student_id)
                      ? 'bg-[#173D6A] text-white'
                      : 'bg-white border border-slate-200 text-[#173D6A]'
                  }`}
                >
                  {String(l.child_name)} ({String(l.student_code)})
                </button>
              ))}
            </div>
          )}

          {!child ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              {lang === 'ar'
                ? 'يرجى ربط حساب طالب موثق من الصفحة الرئيسية لمتابعة أدائه.'
                : 'Please link and verify a child from Parent Home to view their monitoring dashboard.'}
            </div>
          ) : (
            <>
              <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <ImageWithFallback
                    src={String(child.avatarUrl || '')}
                    alt={String(child.fullName)}
                    className="w-16 h-16 rounded-2xl object-cover"
                  />
                  <div>
                    <h2 className="text-xl font-bold text-[#173D6A]">{String(child.fullName)}</h2>
                    <p className="text-xs font-mono-num text-[#3185D8] mt-0.5">{String(child.studentCode)}</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {lang === 'ar' ? String(child.stageAr || '') : String(child.stageEn || '')} ·{' '}
                      {lang === 'ar' ? String(child.gradeAr || '') : String(child.gradeEn || '')}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 text-center">
                  <div className="px-4 py-2 rounded-xl bg-[#F5F7FA]">
                    <p className="text-xs text-slate-500">{lang === 'ar' ? 'الحضور' : 'Present'}</p>
                    <p className="text-lg font-bold font-mono-num text-[#269B69]">{presentCount}</p>
                  </div>
                  <div className="px-4 py-2 rounded-xl bg-[#F5F7FA]">
                    <p className="text-xs text-slate-500">{lang === 'ar' ? 'تأخير / غياب' : 'Late / Absent'}</p>
                    <p className="text-lg font-bold font-mono-num text-amber-700">
                      {lateCount} / {absentCount}
                    </p>
                  </div>
                  <div className="px-4 py-2 rounded-xl bg-[#F5F7FA]">
                    <p className="text-xs text-slate-500">{lang === 'ar' ? 'متوسط الدرجات' : 'Avg Score'}</p>
                    <p className="text-lg font-bold font-mono-num text-[#173D6A]">
                      {gradedHw.length ? `${avgScore}%` : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Schedules */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#3185D8]" />
                    <span>{lang === 'ar' ? 'جدول الحصص وسجل الحضور' : 'Lesson Schedules & Attendance'}</span>
                  </h3>
                  <div className="flex gap-1.5">
                    {(['daily', 'weekly', 'monthly'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setScheduleFilter(m)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                          scheduleFilter === m ? 'bg-[#173D6A] text-white' : 'bg-[#F5F7FA] text-slate-600'
                        }`}
                      >
                        {m === 'daily'
                          ? (lang === 'ar' ? 'يومي' : 'Daily')
                          : m === 'weekly'
                            ? (lang === 'ar' ? 'أسبوعي' : 'Weekly')
                            : (lang === 'ar' ? 'شهري' : 'Monthly')}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2.5">
                  {filteredBookings.map((b) => (
                    <div key={String(b.id)} className="p-3.5 rounded-xl bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-bold text-[#173D6A] text-sm">
                          {lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en)} · {String(b.teacher_name)}
                        </p>
                        <p className="text-slate-600 font-mono-num mt-0.5">
                          {String(b.lesson_date)} · {String(b.start_time)} ({String(b.duration_min)} {lang === 'ar' ? 'د' : 'min'})
                        </p>
                      </div>
                      <div className="flex items-center gap-4">
                        <StatusText
                          status={b.booking_status === 'completed' ? 'success' : b.booking_status === 'cancelled' ? 'danger' : 'info'}
                          label={localizeStatusLabel(String(b.booking_status), lang)}
                        />
                        <span className="font-semibold text-slate-700">
                          {lang === 'ar' ? 'الحضور:' : 'Att:'} {localizeStatusLabel(String(b.attendance_status || 'pending'), lang)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Homework & Teachers */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                  <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-[#3185D8]" />
                    <span>{lang === 'ar' ? 'متابعة الواجبات والدرجات' : 'Homework & Grades Tracking'}</span>
                  </h3>
                  {homework.map((h) => (
                    <div key={String(h.id)} className="p-3.5 rounded-xl bg-[#F5F7FA] text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <p className="font-bold text-[#173D6A] text-sm">{String(h.title)}</p>
                        <StatusText
                          status={h.submission_status === 'graded' ? 'success' : h.submission_status === 'submitted' ? 'info' : 'warning'}
                          label={localizeStatusLabel(String(h.submission_status), lang)}
                        />
                      </div>
                      <p className="text-slate-600">
                        {lang === 'ar' ? String(h.subject_ar || h.subject_en) : String(h.subject_en)} · {String(h.teacher_name)} · {lang === 'ar' ? 'التسليم:' : 'Due'} {String(h.due_date)}
                      </p>
                      {h.score != null && (
                        <p className="font-bold text-[#269B69] font-mono-num">
                          {lang === 'ar' ? 'الدرجة:' : 'Score:'} {String(h.score)}/{String(h.max_score)} — {String(h.feedback || '')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                  <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#3185D8]" />
                    <span>{lang === 'ar' ? 'المعلمون المتصلون بالابن' : 'Connected Teachers'}</span>
                  </h3>
                  {teachers.map((t) => (
                    <div key={String(t.id)} className="p-3.5 rounded-xl bg-[#F5F7FA] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <ImageWithFallback
                          src={String(t.avatarUrl || '')}
                          alt={String(t.fullName)}
                          className="w-11 h-11 rounded-xl object-cover"
                        />
                        <div>
                          <p className="text-sm font-bold text-[#173D6A]">{String(t.fullName)}</p>
                          <p className="text-xs text-slate-600">{String(t.qualifications)}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => switchTab('messages')}
                        className="px-3 py-1.5 rounded-lg bg-[#173D6A] text-white text-xs font-semibold"
                      >
                        {lang === 'ar' ? 'مراسلة' : 'Message'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* INDEPENDENT ACADEMIC REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-3 no-print">
            <div>
              <h2 className="text-lg font-bold text-[#173D6A]">
                {lang === 'ar' ? 'التقرير الأكاديمي القابل للطباعة والتحميل' : 'Printable & Downloadable Academic Report'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {lang === 'ar'
                  ? 'تقرير مستقل لكل طالب شامل الحضور والدرجات وسجل الدروس.'
                  : 'Independent per-child report summarizing attendance, lesson history, and homework performance.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {verifiedLinks.length > 1 && (
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  {verifiedLinks.map((l) => (
                    <option key={String(l.student_id)} value={String(l.student_id)}>
                      {String(l.child_name)}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={!child}
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-[#173D6A] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Printer className="w-4 h-4" />
                <span>{lang === 'ar' ? 'طباعة / PDF' : 'Print / Save PDF'}</span>
              </button>
              <button
                type="button"
                disabled={!child}
                onClick={downloadChildReport}
                className="px-4 py-2 rounded-xl bg-[#3185D8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>{lang === 'ar' ? 'تحميل التقرير' : 'Download Report'}</span>
              </button>
            </div>
          </div>

          {child ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-6">
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-bold text-[#3185D8] uppercase tracking-wider">
                    {lang === 'ar' ? 'التقرير الأكاديمي الرسمي — NEXORA' : 'NEXORA Official Academic Report'}
                  </p>
                  <h3 className="text-2xl font-bold text-[#173D6A] mt-1">{String(child.fullName)}</h3>
                  <p className="text-xs font-mono-num text-slate-600 mt-1">
                    {String(child.studentCode)} · {lang === 'ar' ? String(child.stageAr || child.stageEn || '') : String(child.stageEn || '')} · {lang === 'ar' ? String(child.gradeAr || child.gradeEn || '') : String(child.gradeEn || '')}
                  </p>
                </div>
                <p className="text-xs font-mono-num text-slate-500">{new Date().toISOString().slice(0, 10)}</p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl bg-[#F5F7FA]">
                  <p className="text-xs text-slate-500">{lang === 'ar' ? 'إجمالي الحصص' : 'Total Lessons'}</p>
                  <p className="text-xl font-bold text-[#173D6A] font-mono-num">{bookings.length}</p>
                </div>
                <div className="p-4 rounded-xl bg-[#F5F7FA]">
                  <p className="text-xs text-slate-500">{lang === 'ar' ? 'الحضور' : 'Present'}</p>
                  <p className="text-xl font-bold text-[#269B69] font-mono-num">{presentCount}</p>
                </div>
                <div className="p-4 rounded-xl bg-[#F5F7FA]">
                  <p className="text-xs text-slate-500">{lang === 'ar' ? 'الواجبات المصححة' : 'Homework Graded'}</p>
                  <p className="text-xl font-bold text-[#173D6A] font-mono-num">
                    {gradedHw.length}/{homework.length}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-[#F5F7FA]">
                  <p className="text-xs text-slate-500">{lang === 'ar' ? 'متوسط الدرجات' : 'Average Score'}</p>
                  <p className="text-xl font-bold text-[#3185D8] font-mono-num">{gradedHw.length ? `${avgScore}%` : '—'}</p>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-bold text-[#173D6A] mb-2">
                  {lang === 'ar' ? 'سجل الحصص والحضور' : 'Lesson & Attendance Log'}
                </h4>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 text-start">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                      <th className="py-2 text-start">{lang === 'ar' ? 'المادة' : 'Subject'}</th>
                      <th className="py-2 text-start">{lang === 'ar' ? 'المعلم' : 'Teacher'}</th>
                      <th className="py-2 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                      <th className="py-2 text-start">{lang === 'ar' ? 'الحضور' : 'Attendance'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookings.map((b) => (
                      <tr key={String(b.id)} className="border-b border-slate-100">
                        <td className="py-2 font-mono-num">
                          {String(b.lesson_date)} {String(b.start_time)}
                        </td>
                        <td className="py-2">{lang === 'ar' ? String(b.subject_ar || b.subject_en) : String(b.subject_en)}</td>
                        <td className="py-2">{String(b.teacher_name)}</td>
                        <td className="py-2">{localizeStatusLabel(String(b.booking_status), lang)}</td>
                        <td className="py-2">{localizeStatusLabel(String(b.attendance_status), lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              {lang === 'ar' ? 'لم يتم اختيار طالب موثق بعد.' : 'No verified linked student selected.'}
            </div>
          )}
        </div>
      )}

      {tab === 'messages' && <MessagesPanel />}
      {tab === 'settings' && <AccountSettingsPanel onProfileUpdated={loadDashboard} />}
    </PortalShell>
  );
}
