import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Bot,
  CheckCircle2,
  Eye,
  FileCheck2,
  Flag,
  Globe,
  GraduationCap,
  Headset,
  HeartHandshake,
  Image as ImageIcon,
  Layers,
  Lock,
  LogOut,
  Menu,
  MessageCircleHeart,
  Monitor,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserCog,
  Users,
  Volume2,
  Wallet,
  X,
  MessageSquare,
  Link2,
  Play,
} from 'lucide-react';
import { NexoraLogo, StatusText } from '../components/NexoraBrand';
import { AdminUserManager, type GradeOption, type StageOption } from '../components/AdminUserManager';
import { AdminAcademicsManager } from '../components/AdminAcademicsManager';
import { useApp } from '../contexts/AppContext';
import { apiFetch, getAuthToken, setAuthToken } from '../lib/api';
import {
  getSupportChatStatusLabel,
  type SupportChatMessageRecord,
  type SupportChatSessionRecord,
} from '../lib/supportChat';

type AdminSupportSessionSummary = SupportChatSessionRecord & {
  lastMessage?: string | null;
  messageCount?: number;
};

const ADMIN_ROLES = [
  'Super Admin',
  'Website Manager',
  'Student App Manager',
  'Teacher App Manager',
  'Parent App Manager',
  'User Manager',
  'Teacher Verification Officer',
  'Booking Manager',
  'Content Manager',
  'Support Manager',
  'Finance Viewer',
  'Finance Operator',
  'Settlement Approver',
  'Payout Reviewer',
  'Auditor',
];

export function AdminPanel() {
  const { user, lang, setLang, refreshUser, logout, navigate } = useApp();
  const isAr = lang === 'ar';

  const [statusLoading, setStatusLoading] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);

  const [bootstrapForm, setBootstrapForm] = useState({ fullName: '', email: '', password: '' });
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [authError, setAuthError] = useState('');

  const [tab, setTab] = useState('overview');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [usersData, setUsersData] = useState<{
    users: Array<Record<string, unknown>>;
    parentLinks: Array<Record<string, unknown>>;
    stages: StageOption[];
    grades: GradeOption[];
  }>({
    users: [],
    parentLinks: [],
    stages: [],
    grades: [],
  });
  const [opsData, setOpsData] = useState<Record<string, unknown> | null>(null);
  const [cmsData, setCmsData] = useState<Record<string, unknown> | null>(null);
  const [financeData, setFinanceData] = useState<Record<string, unknown> | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [waData, setWaData] = useState<Record<string, unknown> | null>(null);

  // Role permissions editor state
  const [editingRoleId, setEditingRoleId] = useState<number | null>(null);
  const [rolePermsDraft, setRolePermsDraft] = useState('');

  // CMS Builder state
  const [cmsTarget, setCmsTarget] = useState<'public_website' | 'student_app' | 'teacher_app' | 'parent_app'>('public_website');
  const [cmsDraft, setCmsDraft] = useState<Record<string, unknown> | null>(null);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewLang, setPreviewLang] = useState<'en' | 'ar'>('ar');
  const [newMedia, setNewMedia] = useState({ title: '', category: 'banner', url: '' });
  const [settingsDraft, setSettingsDraft] = useState<Record<string, unknown>>({});

  // Finance state
  const [batchForm, setBatchForm] = useState({
    periodStart: new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10),
    periodEnd: new Date().toISOString().slice(0, 10),
    notes: 'Weekly Thursday Settlement',
  });
  const [execDraft, setExecDraft] = useState<Record<number, { ref: string; evidence: string }>>({});
  const [verifyDraft, setVerifyDraft] = useState<Record<number, { notes: string; override: boolean }>>({});
  const [finConfigDraft, setFinConfigDraft] = useState({
    commissionRatePct: 15,
    processingFeePct: 2.5,
    minPayoutThreshold: 50,
    holdingPeriodHours: 24,
    reason: '',
  });
  const [referralConfigDraft, setReferralConfigDraft] = useState({
    pointsPerReferral: 50,
    pointsPerEgp: 10,
    minRedeemPoints: 10,
  });

  // WhatsApp AI state
  const [waSim, setWaSim] = useState({ phone: '+201011223344', message: 'When is my next lesson?' });
  const [waSimReply, setWaSimReply] = useState<Record<string, unknown> | null>(null);
  const [waSimBusy, setWaSimBusy] = useState(false);
  const [waKbForm, setWaKbForm] = useState({ category: 'Policy', titleEn: '', titleAr: '', contentEn: '', contentAr: '' });
  const [waPromptDraft, setWaPromptDraft] = useState('');

  // Security & Anti-Circumvention state
  const [securityData, setSecurityData] = useState<{
    config: { enabled: boolean; autoRestrictThreshold: number };
    stats: { total: number; open: number; critical: number; restrictedUsers: number };
    violations: Array<Record<string, unknown>>;
    restrictedUsers: Array<Record<string, unknown>>;
  } | null>(null);
  const [secConfigDraft, setSecConfigDraft] = useState<{ enabled: boolean; autoRestrictThreshold: number }>({
    enabled: true,
    autoRestrictThreshold: 3,
  });

  // Live AI & Human Support Desk state
  const [supportSessions, setSupportSessions] = useState<AdminSupportSessionSummary[]>([]);
  const [supportWaitingCount, setSupportWaitingCount] = useState(0);
  const [selectedSupportId, setSelectedSupportId] = useState<number | null>(null);
  const [selectedSupportThread, setSelectedSupportThread] = useState<{
    session: SupportChatSessionRecord;
    messages: SupportChatMessageRecord[];
  } | null>(null);
  const [supportReplyInput, setSupportReplyInput] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);
  const [liveHandoffAlert, setLiveHandoffAlert] = useState<{
    sessionId: number;
    visitorName: string;
    reason: string;
  } | null>(null);
  const [liveSecurityAlert, setLiveSecurityAlert] = useState<{
    id: number;
    userName: string;
    userRole: string;
    surface: string;
    maskedExcerpt: string;
    actionTaken: string;
  } | null>(null);
  const selectedSupportIdRef = useRef<number | null>(null);
  selectedSupportIdRef.current = selectedSupportId;
  const supportEndRef = useRef<HTMLDivElement | null>(null);

  // Chat Moderation State
  const [chatLogs, setChatLogs] = useState<Array<Record<string, unknown>>>([]);
  const [chatChannelFilter, setChatChannelFilter] = useState<'all' | 'global' | 'direct'>('all');
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [loadingChatLogs, setLoadingChatLogs] = useState(false);
  const [chatActionNotice, setChatActionNotice] = useState<string | null>(null);

  const loadChatLogs = () => {
    setLoadingChatLogs(true);
    apiFetch<{ messages: Array<Record<string, unknown>> }>(
      `/api/admin/chat-logs?channel=${chatChannelFilter}&q=${encodeURIComponent(chatSearchQuery)}`
    )
      .then((d) => setChatLogs(d.messages || []))
      .catch(() => {})
      .finally(() => setLoadingChatLogs(false));
  };

  const deleteChatMessage = async (msgId: number) => {
    if (!confirm(isAr ? 'هل أنت متأكد من رغبتك في حذف هذه الرسالة؟' : 'Delete this message?')) return;
    try {
      await apiFetch(`/api/admin/messages/${msgId}`, { method: 'DELETE' });
      setChatActionNotice(isAr ? 'تم حذف الرسالة بنجاح وبث الحذف لجميع المستخدمين فورياً.' : 'Message deleted successfully.');
      loadChatLogs();
      setTimeout(() => setChatActionNotice(null), 3000);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete message');
    }
  };

  const flash = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 5500);
  };

  useEffect(() => {
    apiFetch<{ needsFirstRunSetup: boolean; envPasscodeConfigured: boolean }>('/api/admin/status')
      .then((d) => {
        setNeedsBootstrap(d.needsFirstRunSetup);
        setEnvPasscodeConfigured(d.envPasscodeConfigured);
      })
      .catch(() => {})
      .finally(() => setStatusLoading(false));
  }, []);

  const loadAllAdmin = () => {
    apiFetch<Record<string, unknown>>('/api/admin/overview').then(setOverview).catch(() => {});
    apiFetch<{
      users: Array<Record<string, unknown>>;
      parentLinks: Array<Record<string, unknown>>;
      stages: StageOption[];
      grades: GradeOption[];
    }>('/api/admin/users')
      .then((d) =>
        setUsersData({
          users: d.users || [],
          parentLinks: d.parentLinks || [],
          stages: d.stages || [],
          grades: d.grades || [],
        })
      )
      .catch(() => {});
    apiFetch<Record<string, unknown>>('/api/admin/operations').then(setOpsData).catch(() => {});
    apiFetch<Record<string, unknown>>('/api/admin/cms')
      .then((d) => {
        setCmsData(d);
        setSettingsDraft((d.settings || {}) as Record<string, unknown>);
        const pages = (d.pages || []) as Array<Record<string, unknown>>;
        const p = pages.find((x) => x.target === cmsTarget);
        if (p) setCmsDraft(p.draft as Record<string, unknown>);
      })
      .catch(() => {});
    apiFetch<Record<string, unknown>>('/api/admin/finance/overview')
      .then((d) => {
        setFinanceData(d);
        const c = d.config as Record<string, unknown> | undefined;
        if (c) {
          setFinConfigDraft({
            commissionRatePct: Number(c.commission_rate_pct ?? 15),
            processingFeePct: Number(c.processing_fee_pct ?? 2.5),
            minPayoutThreshold: Number(c.min_payout_threshold ?? 50),
            holdingPeriodHours: Number(c.holding_period_hours ?? 24),
            reason: '',
          });
        }
        const rc = d.referralConfig as Record<string, unknown> | undefined;
        if (rc) {
          setReferralConfigDraft({
            pointsPerReferral: Number(rc.pointsPerReferral ?? 50),
            pointsPerEgp: Number(rc.pointsPerEgp ?? 10),
            minRedeemPoints: Number(rc.minRedeemPoints ?? 10),
          });
        }
      })
      .catch(() => {});
    apiFetch<{ logs: Array<Record<string, unknown>> }>('/api/admin/audit-logs')
      .then((d) => setAuditLogs(d.logs))
      .catch(() => {});
    apiFetch<Record<string, unknown>>('/api/admin/whatsapp/overview')
      .then((d) => {
        setWaData(d);
        const cfg = d.config as Record<string, unknown> | undefined;
        if (cfg) setWaPromptDraft(String(cfg.system_prompt || ''));
      })
      .catch(() => {});
    apiFetch<{
      config: { enabled: boolean; autoRestrictThreshold: number };
      stats: { total: number; open: number; critical: number; restrictedUsers: number };
      violations: Array<Record<string, unknown>>;
      restrictedUsers: Array<Record<string, unknown>>;
    }>('/api/admin/security/overview')
      .then((d) => {
        setSecurityData(d);
        if (d.config) setSecConfigDraft(d.config);
      })
      .catch(() => {});
    loadSupportSessions();
    loadChatLogs();
  };

  const loadSupportSessions = () => {
    apiFetch<{
      sessions: AdminSupportSessionSummary[];
      waitingCount: number;
      activeHumanCount: number;
    }>('/api/admin/support-chat/sessions')
      .then((d) => {
        setSupportSessions(d.sessions || []);
        setSupportWaitingCount(Number(d.waitingCount || 0));
      })
      .catch(() => {});
  };

  const loadSupportThread = (sessionId: number) => {
    setSelectedSupportId(sessionId);
    apiFetch<{ session: SupportChatSessionRecord; messages: SupportChatMessageRecord[] }>(
      `/api/admin/support-chat/sessions/${sessionId}`
    )
      .then((d) => {
        setSelectedSupportThread({ session: d.session, messages: d.messages || [] });
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (user?.role === 'admin') {
      loadAllAdmin();
    }
  }, [user]);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getAuthToken() || '';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/support?mode=admin&token=${encodeURIComponent(token)}`);

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(String(ev.data)) as {
          type: string;
          waitingCount?: number;
          sessionId?: number;
          visitorName?: string;
          reason?: string;
          session?: SupportChatSessionRecord;
          message?: SupportChatMessageRecord;
        };

        if (typeof data.waitingCount === 'number') {
          setSupportWaitingCount(data.waitingCount);
        }

        if (data.type === 'support:admin_alert' && data.sessionId) {
          setLiveHandoffAlert({
            sessionId: Number(data.sessionId),
            visitorName: String(data.visitorName || data.session?.visitorName || ''),
            reason: String(data.reason || ''),
          });
          loadSupportSessions();
          if (selectedSupportIdRef.current === Number(data.sessionId)) {
            loadSupportThread(Number(data.sessionId));
          }
        } else if (data.type === 'support:admin_sync') {
          loadSupportSessions();
          if (data.session && selectedSupportIdRef.current === Number(data.sessionId)) {
            const nextSession = data.session;
            setSelectedSupportThread((prev) => (prev ? { ...prev, session: nextSession } : prev));
          }
        } else if (data.type === 'support:status' && data.session) {
          loadSupportSessions();
          if (selectedSupportIdRef.current === Number(data.sessionId)) {
            const nextSession = data.session;
            setSelectedSupportThread((prev) => (prev ? { ...prev, session: nextSession } : prev));
          }
        } else if (data.type === 'security:violation_alert' && (data as Record<string, unknown>).violation) {
          const v = (data as Record<string, unknown>).violation as {
            id: number;
            userName: string;
            userRole: string;
            surface: string;
            maskedExcerpt: string;
            actionTaken: string;
          };
          setLiveSecurityAlert(v);
          apiFetch<{
            config: { enabled: boolean; autoRestrictThreshold: number };
            stats: { total: number; open: number; critical: number; restrictedUsers: number };
            violations: Array<Record<string, unknown>>;
            restrictedUsers: Array<Record<string, unknown>>;
          }>('/api/admin/security')
            .then((sec) => setSecurityData(sec))
            .catch(() => {});
        } else if (data.type === 'support:message' && data.message) {
          const incoming = data.message;
          loadSupportSessions();
          if (selectedSupportIdRef.current === Number(data.sessionId)) {
            setSelectedSupportThread((prev) => {
              if (!prev) return prev;
              if (prev.messages.some((m) => m.id === incoming.id)) return prev;
              return {
                session: data.session ?? prev.session,
                messages: [...prev.messages, incoming],
              };
            });
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    };

    return () => {
      ws.close();
    };
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (tab === 'support_chat' && !selectedSupportId && supportSessions.length > 0) {
      loadSupportThread(supportSessions[0].id);
    }
  }, [tab, selectedSupportId, supportSessions.length]);

  useEffect(() => {
    if (tab === 'support_chat') {
      supportEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    if (tab === 'chat_moderation') {
      loadChatLogs();
    }
  }, [tab, selectedSupportThread?.messages.length, chatChannelFilter]);

  useEffect(() => {
    if (cmsData) {
      const pages = (cmsData.pages || []) as Array<Record<string, unknown>>;
      const p = pages.find((x) => x.target === cmsTarget);
      if (p) setCmsDraft(p.draft as Record<string, unknown>);
    }
  }, [cmsTarget, cmsData]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await apiFetch<{ token: string }>('/api/admin/bootstrap', {
        method: 'POST',
        body: JSON.stringify(bootstrapForm),
      });
      setAuthToken(res.token);
      setNeedsBootstrap(false);
      await refreshUser();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : isAr ? 'تعذر إنشاء حساب المشرف العام.' : 'Failed to claim Super Admin.');
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await apiFetch<{ token: string }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify(loginForm),
      });
      setAuthToken(res.token);
      await refreshUser();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : isAr ? 'بيانات الدخول غير صحيحة.' : 'Invalid administrative credentials.');
    }
  };

  const handleJoinSupportChat = async (sessionId: number) => {
    setSupportBusy(true);
    try {
      const res = await apiFetch<{ session: SupportChatSessionRecord; messages: SupportChatMessageRecord[] }>(
        `/api/admin/support-chat/sessions/${sessionId}/join`,
        { method: 'POST' }
      );
      setSelectedSupportId(sessionId);
      setSelectedSupportThread({ session: res.session, messages: res.messages || [] });
      if (liveHandoffAlert?.sessionId === sessionId) {
        setLiveHandoffAlert(null);
      }
      loadSupportSessions();
      flash('ok', isAr ? 'تم دخولك إلى المحادثة كمسؤول خدمة العملاء.' : 'Joined live support conversation.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر الدخول إلى المحادثة.' : 'Unable to join conversation.');
    } finally {
      setSupportBusy(false);
    }
  };

  const handleSendAdminSupportMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupportId || !supportReplyInput.trim() || supportBusy) return;
    setSupportBusy(true);
    try {
      const res = await apiFetch<{ session: SupportChatSessionRecord; messages: SupportChatMessageRecord[] }>(
        `/api/admin/support-chat/sessions/${selectedSupportId}/message`,
        {
          method: 'POST',
          body: JSON.stringify({ message: supportReplyInput.trim() }),
        }
      );
      setSupportReplyInput('');
      setSelectedSupportThread({ session: res.session, messages: res.messages || [] });
      if (liveHandoffAlert?.sessionId === selectedSupportId) {
        setLiveHandoffAlert(null);
      }
      loadSupportSessions();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر إرسال الرد.' : 'Failed to send reply.');
    } finally {
      setSupportBusy(false);
    }
  };

  const handleUpdateSupportStatus = async (sessionId: number, status: 'ai_active' | 'closed') => {
    setSupportBusy(true);
    try {
      const res = await apiFetch<{ session: SupportChatSessionRecord; messages: SupportChatMessageRecord[] }>(
        `/api/admin/support-chat/sessions/${sessionId}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ status }),
        }
      );
      setSelectedSupportThread({ session: res.session, messages: res.messages || [] });
      loadSupportSessions();
      flash(
        'ok',
        status === 'closed'
          ? (isAr ? 'تم إغلاق محادثة الدعم.' : 'Support conversation closed.')
          : (isAr ? 'تمت إعادة المحادثة إلى المساعد الذكي.' : 'Conversation returned to AI assistant.')
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر تحديث حالة المحادثة.' : 'Failed to update status.');
    } finally {
      setSupportBusy(false);
    }
  };

  if (statusLoading) {
    return (
      <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#0F233F] text-white flex items-center justify-center text-sm">
        {isAr ? 'جارٍ التحقق من جلسة الإدارة...' : 'Checking administrative security context...'}
      </div>
    );
  }

  // PRE-AUTH ISOLATED ADMIN GATE
  if (!user || user.role !== 'admin') {
    return (
      <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#0F233F] flex flex-col justify-center py-12 px-4 sm:px-6">
        <div className="sm:mx-auto sm:w-full sm:max-w-md bg-white rounded-2xl p-8 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <NexoraLogo />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLang(isAr ? 'en' : 'ar')}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-[#173D6A] hover:bg-slate-50"
              >
                {isAr ? 'EN' : 'العربية'}
              </button>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#173D6A]">
                <Lock className="w-3.5 h-3.5 text-[#269B69]" />
                {isAr ? 'بوابة الإدارة' : 'Isolated Control'}
              </span>
            </div>
          </div>

          {user && user.role !== 'admin' && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>
                {isAr
                  ? `أنت مسجل دخول حالياً بحساب (${user.role}). يرجى تسجيل الدخول بحساب إداري.`
                  : `Signed in as ${user.role}. Admin authentication required.`}
              </span>
              <button type="button" onClick={() => void logout()} className="font-bold underline">
                {isAr ? 'تسجيل الخروج' : 'Sign Out'}
              </button>
            </div>
          )}

          {authError && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
              {authError}
            </div>
          )}

          {needsBootstrap ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div>
                <h1 className="text-xl font-bold text-[#173D6A]">
                  {isAr ? 'إعداد حساب المشرف العام لأول مرة' : 'First-Run Super Admin Claim'}
                </h1>
                <p className="text-xs text-slate-600 mt-1">
                  {isAr
                    ? 'لا يوجد أي حساب إداري بعد. أنشئ حساب المشرف العام الآن لتأمين لوحة التحكم.'
                    : 'No administrator exists yet. Claim the primary Super Admin account once to lock administrative access.'}
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{isAr ? 'الاسم الكامل' : 'Full Name'}</label>
                <input
                  type="text"
                  required
                  value={bootstrapForm.fullName}
                  onChange={(e) => setBootstrapForm({ ...bootstrapForm, fullName: e.target.value })}
                  placeholder={isAr ? 'مدير المنصة' : 'Platform Owner'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{isAr ? 'البريد الإداري' : 'Admin Email'}</label>
                <input
                  type="email"
                  required
                  value={bootstrapForm.email}
                  onChange={(e) => setBootstrapForm({ ...bootstrapForm, email: e.target.value })}
                  placeholder="owner@nexora.edu"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isAr ? 'كلمة المرور (8 أحرف فأكثر)' : 'Password (min 8 chars)'}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={bootstrapForm.password}
                  onChange={(e) => setBootstrapForm({ ...bootstrapForm, password: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-semibold hover:bg-[#102c4d]"
              >
                {isAr ? 'إنشاء وتفعيل حساب المشرف العام' : 'Claim Super Admin Account'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleAdminLogin} className="space-y-4">
              <div>
                <h1 className="text-xl font-bold text-[#173D6A]">
                  {isAr ? 'تسجيل دخول لوحة الإدارة' : 'NEXORA Administration Sign In'}
                </h1>
                <p className="text-xs text-slate-600 mt-1">
                  {envPasscodeConfigured
                    ? isAr
                      ? 'أدخل البريد الإداري وكلمة المرور أو رمز المرور البيئي.'
                      : 'Enter administrator email & password, or configured environment passcode.'
                    : isAr
                      ? 'قم بتسجيل الدخول باستخدام بيانات المشرف أو الموظف الإداري.'
                      : 'Authenticate with your Super Admin or RBAC staff credentials.'}
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{isAr ? 'البريد الإلكتروني للمشرف' : 'Administrator Email'}</label>
                <input
                  type="email"
                  value={loginForm.email}
                  onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                  placeholder="admin@nexora.edu"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{isAr ? 'كلمة المرور' : 'Password / Passcode'}</label>
                <input
                  type="password"
                  required
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-semibold hover:bg-[#102c4d]"
              >
                {isAr ? 'دخول إلى مركز التحكم' : 'Authenticate to Control Center'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // AUTHENTICATED ADMIN CONTROL CENTER — INDEPENDENT MODULAR NAVIGATION
  const navItems = [
    { id: 'overview', label: isAr ? 'نظرة عامة والإحصائيات' : 'Overview & KPIs', icon: <Activity className="w-4 h-4" /> },
    { id: 'students', label: isAr ? 'إدارة الطلاب' : 'Students', icon: <GraduationCap className="w-4 h-4" /> },
    { id: 'teachers', label: isAr ? 'إدارة المعلمين' : 'Teachers', icon: <Users className="w-4 h-4" /> },
    { id: 'parents', label: isAr ? 'أولياء الأمور والربط' : 'Parents & Links', icon: <HeartHandshake className="w-4 h-4" /> },
    { id: 'staff', label: isAr ? 'الموظفون والصلاحيات' : 'Admin Staff & RBAC', icon: <UserCog className="w-4 h-4" /> },
    { id: 'academics', label: isAr ? 'المناهج والحجوزات والدعم' : 'Academics, Bookings & Ops', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'cms', label: isAr ? 'المحتوى والميزات والإعدادات' : 'CMS, Flags & Settings', icon: <Layers className="w-4 h-4" /> },
    { id: 'finance', label: isAr ? 'المالية والتسويات' : 'Finance & Settlements', icon: <Wallet className="w-4 h-4" /> },
    { id: 'security', label: isAr ? 'الأمان ومنع التواصل الخارجي' : 'Security & Monitoring', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'chat_moderation', label: isAr ? 'سجل المحادثات والرقابة' : 'Chat Logs & Moderation', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'support_chat', label: isAr ? 'دردشة فريق الدعم الذكي' : 'AI & Live Support', icon: <MessageCircleHeart className="w-4 h-4" /> },
    { id: 'whatsapp', label: isAr ? 'مركز واتساب والذكاء' : 'WhatsApp AI Center', icon: <Bot className="w-4 h-4" /> },
  ];

  const counts = (overview?.counts || {}) as Record<string, number>;
  const payStats = (overview?.payStats || {}) as Record<string, number>;
  const ledgerStats = (overview?.ledgerStats || {}) as Record<string, number>;
  const recentAudit = (overview?.recentAudit || []) as Array<Record<string, unknown>>;

  // CMS Builder helpers
  const cmsSections = ((cmsDraft?.sections || []) as Array<Record<string, unknown>>);
  const moveSection = (index: number, dir: -1 | 1) => {
    const next = [...cmsSections];
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= next.length) return;
    [next[index], next[targetIdx]] = [next[targetIdx], next[index]];
    setCmsDraft({ ...cmsDraft, sections: next });
  };

  const updateSectionField = (index: number, field: string, value: unknown) => {
    const next = cmsSections.map((s, idx) => (idx === index ? { ...s, [field]: value } : s));
    setCmsDraft({ ...cmsDraft, sections: next });
  };

  const saveCmsDraft = async () => {
    await apiFetch(`/api/admin/cms/${cmsTarget}/draft`, {
      method: 'PUT',
      body: JSON.stringify({ draft: cmsDraft }),
    });
    flash('ok', isAr ? `تم حفظ المسودة لقسم ${cmsTarget}.` : `Draft saved for ${cmsTarget}.`);
    loadAllAdmin();
  };

  const publishCms = async () => {
    const res = await apiFetch<{ version: number }>(`/api/admin/cms/${cmsTarget}/publish`, {
      method: 'POST',
      body: JSON.stringify({ draft: cmsDraft, note: 'Published via Visual CMS Builder' }),
    });
    flash('ok', isAr ? `تم النشر المباشر للإصدار v${res.version}` : `Published ${cmsTarget} (v${res.version}) live!`);
    loadAllAdmin();
  };

  const restoreCmsVersion = async (versionId: number) => {
    await apiFetch(`/api/admin/cms/${cmsTarget}/restore/${versionId}`, { method: 'POST' });
    flash('ok', isAr ? 'تمت استعادة الإصدار بنجاح.' : 'CMS version restored.');
    loadAllAdmin();
  };

  // Finance handlers
  const createSettlementBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ batchCode: string }>('/api/admin/finance/settlements/create', {
        method: 'POST',
        body: JSON.stringify(batchForm),
      });
      flash('ok', isAr ? `تم إنشاء دفعة التسوية ${res.batchCode}.` : `Weekly Settlement Batch ${res.batchCode} created.`);
      loadAllAdmin();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر إنشاء دفعة التسوية.' : 'Unable to create settlement batch.');
    }
  };

  const approveBatch = async (batchId: number) => {
    try {
      await apiFetch(`/api/admin/finance/settlements/${batchId}/approve`, { method: 'POST' });
      flash('ok', isAr ? `تم اعتماد الدفعة #${batchId}.` : `Settlement Batch #${batchId} approved.`);
      loadAllAdmin();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تم رفض الاعتماد.' : 'Approval denied.');
    }
  };

  const executeExternalPayout = async (payoutId: number) => {
    const d = execDraft[payoutId] || { ref: '', evidence: '' };
    try {
      await apiFetch(`/api/admin/finance/payouts/${payoutId}/execute`, {
        method: 'POST',
        body: JSON.stringify({
          transferReference: d.ref,
          evidenceUrl: d.evidence || 'wallet-transfer-receipt.pdf',
        }),
      });
      flash('ok', isAr ? 'تم تسجيل التحويل الخارجي وبانتظار المراجعة المستقلة.' : 'External transfer recorded pending verification.');
      loadAllAdmin();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'فشل تسجيل التحويل.' : 'Execution failed.');
    }
  };

  const verifyPayout = async (payoutId: number, nextStatus: 'paid' | 'rejected') => {
    const d = verifyDraft[payoutId] || { notes: '', override: false };
    try {
      await apiFetch(`/api/admin/finance/payouts/${payoutId}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          nextStatus,
          notes: d.notes || `Verified as ${nextStatus}`,
          allowSuperAdminOverride: d.override,
        }),
      });
      flash('ok', isAr ? `تم تحديث حالة الدفعة #${payoutId}.` : `Payout #${payoutId} marked ${nextStatus.toUpperCase()}.`);
      loadAllAdmin();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر التحقق من الدفعة.' : 'Verification failed.');
    }
  };

  const simulateWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaSimBusy(true);
    setWaSimReply(null);
    try {
      const res = await apiFetch<Record<string, unknown>>('/api/admin/whatsapp/simulate-inbound', {
        method: 'POST',
        body: JSON.stringify(waSim),
      });
      setWaSimReply(res);
      loadAllAdmin();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'WhatsApp AI simulation failed.');
    } finally {
      setWaSimBusy(false);
    }
  };

  const renderFinance = () => {
    const payments = (financeData?.payments || []) as Array<Record<string, unknown>>;
    const ledger = (financeData?.ledger || []) as Array<Record<string, unknown>>;
    const batches = (financeData?.batches || []) as Array<Record<string, unknown>>;
    const payouts = (financeData?.payouts || []) as Array<Record<string, unknown>>;
    const wallets = (financeData?.wallets || []) as Array<Record<string, unknown>>;
    const refunds = (financeData?.refunds || []) as Array<Record<string, unknown>>;
    const unmatched = (financeData?.unmatchedPayments || []) as Array<Record<string, unknown>>;
    const walletTransactions = (financeData?.walletTransactions || []) as Array<Record<string, unknown>>;

    return (
      <div className="space-y-6">
        {/* Financial Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: isAr ? 'إجمالي مدفوعات الطلاب' : 'Total Student Payments', val: `${Number(payStats.totalStudentPayments || 0).toFixed(0)} EGP` },
            { label: isAr ? 'عمولة المنصة' : 'Platform Commission', val: `${Number(ledgerStats.totalCommission || 0).toFixed(0)} EGP` },
            { label: isAr ? 'أرصدة معلقة للمعلمين' : 'Pending Teacher Balances', val: `${Number(ledgerStats.pendingTeacherBalances || 0).toFixed(0)} EGP` },
            { label: isAr ? 'متاح للتسوية' : 'Available for Settlement', val: `${Number(ledgerStats.availableTeacherBalances || 0).toFixed(0)} EGP` },
            { label: isAr ? 'تم صرفه للمعلمين' : 'Paid to Teachers', val: `${Number(ledgerStats.paidTeacherBalances || 0).toFixed(0)} EGP` },
          ].map((k) => (
            <div key={k.label} className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-xs text-slate-500">{k.label}</p>
              <p className="text-xl font-bold text-[#173D6A] font-mono-num mt-1">{k.val}</p>
            </div>
          ))}
        </div>

        {/* Reconciliation Health */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#173D6A]">
              {isAr ? 'المطابقة المالية (المدفوعات مقابل دفتر المعلمين)' : 'Paymob-to-Ledger Reconciliation'}
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              {isAr
                ? 'مقارنة كل عملية دفع ناجحة للطلاب مع قيود أرباح المعلمين المسجلة.'
                : 'Compares every successful Paymob student payment against recorded teacher earnings ledger entries.'}
            </p>
          </div>
          <StatusText
            status={unmatched.length === 0 ? 'success' : 'danger'}
            label={
              unmatched.length === 0
                ? isAr
                  ? 'متطابق · 0 فروقات'
                  : 'RECONCILED · 0 UNMATCHED'
                : `${unmatched.length} ${isAr ? 'مدفوعات غير مطابقة' : 'UNMATCHED PAYMENTS'}`
            }
          />
        </div>

        {/* Weekly Settlement Batch Creator & Batches */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-[#173D6A]">
              {isAr ? 'دفعات التسوية الأسبوعية والتحقق المزدوج' : 'Weekly Settlement Batches & Dual-Control Payout Verification'}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {isAr
                ? 'إنشاء الدفعة ← اعتماد التسوية ← تسجيل التحويل الخارجي ← مراجعة مستقلة واعتماد الصرف.'
                : 'Create Batch → Settlement Approval → Manual External Transfer → Independent Reviewer Verification → Paid.'}
            </p>
          </div>

          <form onSubmit={createSettlementBatch} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end bg-[#F5F7FA] p-4 rounded-xl">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{isAr ? 'من تاريخ' : 'Period Start'}</label>
              <input
                type="date"
                value={batchForm.periodStart}
                onChange={(e) => setBatchForm({ ...batchForm, periodStart: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{isAr ? 'إلى تاريخ' : 'Period End'}</label>
              <input
                type="date"
                value={batchForm.periodEnd}
                onChange={(e) => setBatchForm({ ...batchForm, periodEnd: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{isAr ? 'ملاحظات الدفعة' : 'Batch Notes'}</label>
              <input
                type="text"
                value={batchForm.notes}
                onChange={(e) => setBatchForm({ ...batchForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
              />
            </div>
            <button type="submit" className="px-4 py-2.5 rounded-lg bg-[#173D6A] text-white text-xs font-semibold">
              {isAr ? 'إنشاء دفعة تسوية' : 'Create Settlement Batch'}
            </button>
          </form>

          <div className="space-y-3">
            {batches.map((b) => (
              <div key={String(b.id)} className="p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-[#173D6A] font-mono-num">
                    {String(b.batch_code)} · {Number(b.total_net).toFixed(2)} EGP ({String(b.item_count)})
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {String(b.period_start)} → {String(b.period_end)} · {String(b.prepared_by_name || 'System')}
                    {b.approved_by_name ? ` · ${String(b.approved_by_name)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusText
                    status={b.status === 'completed' || b.status === 'approved' ? 'success' : 'warning'}
                    label={String(b.status).toUpperCase()}
                  />
                  {(b.status === 'under_review' || b.status === 'draft') && (
                    <button
                      type="button"
                      onClick={() => void approveBatch(Number(b.id))}
                      className="px-3 py-1.5 rounded-lg bg-[#269B69] text-white text-xs font-semibold"
                    >
                      {isAr ? 'اعتماد الدفعة' : 'Approve Settlement Batch'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Payouts Queue */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h3 className="text-base font-bold text-[#173D6A]">
            {isAr ? 'طلبات الصرف والتحقق المستقل للمعلمين' : 'Teacher Payouts & Independent Verification'}
          </h3>
          <div className="space-y-3">
            {payouts.map((po) => {
              const id = Number(po.id);
              const ex = execDraft[id] || { ref: '', evidence: '' };
              const vf = verifyDraft[id] || { notes: '', override: false };
              return (
                <div key={id} className="p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#173D6A]">
                        <span className="font-mono-num">{String(po.payout_ref)}</span> · {String(po.teacher_name)} ·{' '}
                        <span className="font-mono-num text-[#269B69]">{Number(po.amount).toFixed(2)} EGP</span>
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {String(po.batch_code)} · {String(po.wallet_provider)} ({String(po.wallet_number)})
                        {po.transfer_reference ? ` · Ref: ${String(po.transfer_reference)}` : ''}
                      </p>
                    </div>
                    <StatusText
                      status={po.status === 'paid' ? 'success' : po.status === 'verification_required' ? 'info' : 'warning'}
                      label={String(po.status).toUpperCase()}
                    />
                  </div>

                  {po.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2 bg-[#F5F7FA] p-3 rounded-lg">
                      <input
                        type="text"
                        placeholder={isAr ? 'مرجع التحويل الخارجي' : 'External transfer reference'}
                        value={ex.ref}
                        onChange={(e) => setExecDraft({ ...execDraft, [id]: { ...ex, ref: e.target.value } })}
                        className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono-num"
                      />
                      <input
                        type="text"
                        placeholder={isAr ? 'رابط الإيصال / الإثبات' : 'Receipt / Evidence URL'}
                        value={ex.evidence}
                        onChange={(e) => setExecDraft({ ...execDraft, [id]: { ...ex, evidence: e.target.value } })}
                        className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void executeExternalPayout(id)}
                        className="px-3.5 py-1.5 rounded-lg bg-[#3185D8] text-white text-xs font-semibold"
                      >
                        {isAr ? 'تسجيل التحويل الخارجي' : 'Record Manual External Transfer'}
                      </button>
                    </div>
                  )}

                  {po.status === 'verification_required' && (
                    <div className="flex flex-wrap items-center gap-2 bg-blue-50 p-3 rounded-lg">
                      <input
                        type="text"
                        placeholder={isAr ? 'ملاحظات المراجع المستقل' : 'Independent reviewer verification notes'}
                        value={vf.notes}
                        onChange={(e) => setVerifyDraft({ ...verifyDraft, [id]: { ...vf, notes: e.target.value } })}
                        className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      {user.subRole === 'Super Admin' && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700">
                          <input
                            type="checkbox"
                            checked={vf.override}
                            onChange={(e) => setVerifyDraft({ ...verifyDraft, [id]: { ...vf, override: e.target.checked } })}
                          />
                          <span>{isAr ? 'تجاوز المشرف العام' : 'Super Admin Override'}</span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => void verifyPayout(id, 'paid')}
                        className="px-3.5 py-1.5 rounded-lg bg-[#269B69] text-white text-xs font-semibold"
                      >
                        {isAr ? 'اعتماد كمدفوع' : 'Verify & Mark Paid'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void verifyPayout(id, 'rejected')}
                        className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold"
                      >
                        {isAr ? 'رفض' : 'Reject'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Wallets & Financial Config */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
            <h3 className="text-base font-bold text-[#173D6A]">
              {isAr ? 'مراجعة محافظ المعلمين' : 'Teacher Wallets Verification'}
            </h3>
            {wallets.map((w) => (
              <div key={String(w.id)} className="p-3 rounded-xl bg-[#F5F7FA] flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold text-[#173D6A]">{String(w.teacher_name)}</p>
                  <p className="font-mono-num text-slate-600">
                    {String(w.provider)} · {String(w.wallet_number)} ({String(w.account_holder)})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusText status={w.verification_status === 'verified' ? 'success' : 'warning'} label={String(w.verification_status).toUpperCase()} />
                  {w.verification_status !== 'verified' && (
                    <button
                      type="button"
                      onClick={() =>
                        void apiFetch(`/api/admin/finance/wallets/${String(w.teacher_id)}/verify`, {
                          method: 'PATCH',
                          body: JSON.stringify({ verificationStatus: 'verified' }),
                        }).then(loadAllAdmin)
                      }
                      className="px-2.5 py-1 rounded-lg bg-[#269B69] text-white font-semibold"
                    >
                      {isAr ? 'توثيق' : 'Verify'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
            <h3 className="text-base font-bold text-[#173D6A]">
              {isAr ? 'سياسة العمولة والرسوم (للمعاملات القادمة)' : 'Commission & Fee Policy (Prospective Only)'}
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">{isAr ? 'نسبة العمولة %' : 'Commission %'}</label>
                <input
                  type="number"
                  step="0.5"
                  value={finConfigDraft.commissionRatePct}
                  onChange={(e) => setFinConfigDraft({ ...finConfigDraft, commissionRatePct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">{isAr ? 'رسوم البوابة %' : 'Gateway Fee %'}</label>
                <input
                  type="number"
                  step="0.1"
                  value={finConfigDraft.processingFeePct}
                  onChange={(e) => setFinConfigDraft({ ...finConfigDraft, processingFeePct: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">{isAr ? 'الحد الأدنى للسحب' : 'Min Payout Threshold (EGP)'}</label>
                <input
                  type="number"
                  value={finConfigDraft.minPayoutThreshold}
                  onChange={(e) => setFinConfigDraft({ ...finConfigDraft, minPayoutThreshold: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">{isAr ? 'ساعات الانتظار' : 'Holding Hours'}</label>
                <input
                  type="number"
                  value={finConfigDraft.holdingPeriodHours}
                  onChange={(e) => setFinConfigDraft({ ...finConfigDraft, holdingPeriodHours: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-num"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void apiFetch('/api/admin/finance/config', {
                  method: 'PATCH',
                  body: JSON.stringify(finConfigDraft),
                }).then(() => {
                  flash('ok', isAr ? 'تم تحديث السياسة المالية بنجاح.' : 'Financial policy updated prospectively.');
                  loadAllAdmin();
                })
              }
              className="px-4 py-2 rounded-lg bg-[#173D6A] text-white text-xs font-semibold"
            >
              {isAr ? 'حفظ الإعدادات المالية' : 'Save Financial Config'}
            </button>
          </div>
        </div>

        {/* Referral Points Settings */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold text-[#173D6A]">
              {isAr ? 'إعدادات نقاط الإحالة وتحويلها إلى رصيد' : 'Student Referral Points & Redemption Settings'}
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              {isAr
                ? 'حدد عدد النقاط التي يحصل عليها الطالب عند كل إحالة ناجحة وسعر تحويل النقاط إلى رصيد محفظة.'
                : 'Configure points awarded per referred student signup and points-to-EGP wallet conversion rates.'}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                {isAr ? 'النقاط لكل إحالة ناجحة' : 'Points per Referral'}
              </label>
              <input
                type="number"
                min="0"
                value={referralConfigDraft.pointsPerReferral}
                onChange={(e) =>
                  setReferralConfigDraft({ ...referralConfigDraft, pointsPerReferral: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                {isAr ? 'عدد النقاط مقابل كل 1 ج.م' : 'Points per 1 EGP'}
              </label>
              <input
                type="number"
                min="1"
                value={referralConfigDraft.pointsPerEgp}
                onChange={(e) =>
                  setReferralConfigDraft({ ...referralConfigDraft, pointsPerEgp: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                {isAr ? 'الحد الأدنى للاستبدال (نقطة)' : 'Minimum Redeemable Points'}
              </label>
              <input
                type="number"
                min="1"
                value={referralConfigDraft.minRedeemPoints}
                onChange={(e) =>
                  setReferralConfigDraft({ ...referralConfigDraft, minRedeemPoints: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-num"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void apiFetch('/api/admin/referral/config', {
                method: 'PUT',
                body: JSON.stringify(referralConfigDraft),
              })
                .then(() => {
                  flash('ok', isAr ? 'تم حفظ إعدادات نقاط الإحالة بنجاح.' : 'Referral points configuration saved.');
                  loadAllAdmin();
                })
                .catch((err) => {
                  flash('err', err instanceof Error ? err.message : isAr ? 'تعذر حفظ الإعدادات.' : 'Failed to save config.');
                })
            }
            className="px-4 py-2 rounded-lg bg-[#269B69] text-white text-xs font-semibold"
          >
            {isAr ? 'حفظ إعدادات الإحالة' : 'Save Referral Settings'}
          </button>
        </div>

        {/* Refunds Queue */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
          <h3 className="text-base font-bold text-[#173D6A]">
            {isAr ? `طلبات استرداد الطلاب (${refunds.length})` : `Student Refunds Queue (${refunds.length})`}
          </h3>
          {refunds.map((r) => (
            <div key={String(r.id)} className="p-3 rounded-xl bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold text-[#173D6A]">
                  {String(r.refund_ref)} · {String(r.student_name)} · {Number(r.requested_amount).toFixed(2)} EGP
                </p>
                <p className="text-slate-600">{String(r.reason)}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusText status={r.status === 'executed' ? 'success' : 'warning'} label={String(r.status).toUpperCase()} />
                {r.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void apiFetch(`/api/admin/finance/refunds/${String(r.id)}/process`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'executed' }),
                        }).then(loadAllAdmin)
                      }
                      className="px-3 py-1 rounded-lg bg-[#269B69] text-white font-semibold"
                    >
                      {isAr ? 'اعتماد الاسترداد' : 'Approve & Reverse'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void apiFetch(`/api/admin/finance/refunds/${String(r.id)}/process`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'rejected' }),
                        }).then(loadAllAdmin)
                      }
                      className="px-3 py-1 rounded-lg border border-red-300 text-red-700 font-semibold"
                    >
                      {isAr ? 'رفض' : 'Reject'}
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Paymob Transactions */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 overflow-x-auto space-y-3">
          <h3 className="text-base font-bold text-[#173D6A]">
            {isAr
              ? `سجل مدفوعات الطلاب ودفتر المعلمين (${payments.length} / ${ledger.length})`
              : `Paymob Student Payments & Teacher Ledger (${payments.length} tx / ${ledger.length} ledger)`}
          </h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 text-start">{isAr ? 'رقم المعاملة' : 'Paymob Tx'}</th>
                <th className="py-2 text-start">{isAr ? 'الحجز' : 'Booking'}</th>
                <th className="py-2 text-start">{isAr ? 'الطالب' : 'Student'}</th>
                <th className="py-2 text-start">{isAr ? 'المعلم' : 'Teacher'}</th>
                <th className="py-2 text-start">{isAr ? 'الطريقة' : 'Method'}</th>
                <th className="py-2 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                <th className="py-2 text-start ps-3">{isAr ? 'الحالة' : 'Status'}</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={String(p.id)} className="border-b border-slate-100">
                  <td className="py-2 font-mono-num">{String(p.paymob_tx_id || p.paymob_order_id)}</td>
                  <td className="py-2 font-mono-num">{String(p.booking_ref)}</td>
                  <td className="py-2">{String(p.student_name)}</td>
                  <td className="py-2">{String(p.teacher_name)}</td>
                  <td className="py-2 uppercase">{String(p.payment_method)}</td>
                  <td className="py-2 text-end font-mono-num font-bold">{Number(p.gross_amount).toFixed(2)} EGP</td>
                  <td className="py-2 ps-3 uppercase font-semibold">{String(p.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Wallet Adjustments & Referral Ledger */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 overflow-x-auto space-y-3">
          <h3 className="text-base font-bold text-[#173D6A]">
            {isAr
              ? `سجل حركات المحافظ وتعديلات الأرصدة (${walletTransactions.length})`
              : `Wallet Adjustments & Redemption Log (${walletTransactions.length})`}
          </h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 text-start">{isAr ? 'المستخدم' : 'User'}</th>
                <th className="py-2 text-start">{isAr ? 'الفئة' : 'Role'}</th>
                <th className="py-2 text-start">{isAr ? 'العملية' : 'Type'}</th>
                <th className="py-2 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                <th className="py-2 text-end">{isAr ? 'الرصيد بعد' : 'After'}</th>
                <th className="py-2 text-start ps-3">{isAr ? 'السبب / المرجع' : 'Reason / Ref'}</th>
              </tr>
            </thead>
            <tbody>
              {walletTransactions.map((wt) => (
                <tr key={String(wt.id)} className="border-b border-slate-100">
                  <td className="py-2 font-semibold text-[#173D6A]">{String(wt.user_name)}</td>
                  <td className="py-2">
                    {wt.wallet_scope === 'student'
                      ? (isAr ? 'طالب' : 'Student')
                      : (isAr ? 'معلم' : 'Teacher')}
                  </td>
                  <td className="py-2 font-semibold">{String(wt.tx_type)}</td>
                  <td className="py-2 text-end font-mono-num font-bold">{Number(wt.amount || 0).toFixed(2)} EGP</td>
                  <td className="py-2 text-end font-mono-num">{Number(wt.balance_after || 0).toFixed(2)} EGP</td>
                  <td className="py-2 ps-3 text-slate-600">
                    {String(wt.reason || '—')} {wt.related_ref ? `(${String(wt.related_ref)})` : ''}
                  </td>
                </tr>
              ))}
              {walletTransactions.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-slate-400">
                    {isAr ? 'لا توجد حركات محفظة مسجلة بعد.' : 'No wallet transactions recorded yet.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#F5F7FA] text-[#173D6A] flex flex-col lg:flex-row">
      {/* Admin Dark Navy Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:start-0 bg-[#173D6A] text-white z-30">
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
          <NexoraLogo light />
          <button
            type="button"
            onClick={() => setLang(isAr ? 'en' : 'ar')}
            className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold"
          >
            {isAr ? 'EN' : 'عربي'}
          </button>
        </div>
        <div className="px-5 py-3 border-b border-white/10">
          <p className="text-[11px] uppercase tracking-wider text-blue-200">{isAr ? 'مركز التحكم الكامل' : 'Control Center'}</p>
          <p className="text-sm font-semibold truncate mt-0.5">{user.fullName}</p>
          <p className="text-xs text-[#269B69] font-semibold mt-0.5">{user.subRole || 'Admin'}</p>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => setTab(n.id)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === n.id ? 'bg-[#3185D8] text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                {n.icon}
                <span className="truncate">{n.label}</span>
              </span>
              {n.id === 'support_chat' && supportWaitingCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-400 text-[#0F233F] text-[10px] font-extrabold">
                  {supportWaitingCount}
                </span>
              )}
              {n.id === 'security' && (securityData?.stats?.open || 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-red-500 text-white text-[10px] font-extrabold">
                  {securityData?.stats?.open}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="p-3 border-t border-white/10 space-y-1.5">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full py-2 rounded-xl border border-white/20 text-xs font-semibold text-white hover:bg-white/10"
          >
            {isAr ? 'عرض الموقع العام' : 'View Public Site'}
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full py-2 rounded-xl text-xs font-semibold text-red-200 hover:bg-red-500/20 flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-[#173D6A] text-white px-4 flex items-center justify-between">
        <NexoraLogo light />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(isAr ? 'en' : 'ar')}
            className="px-2.5 py-1 rounded-lg bg-white/10 text-xs font-bold"
          >
            {isAr ? 'الإنجليزية' : 'Arabic'}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenu(!mobileMenu)}
            className="p-2 rounded-lg border border-white/20"
            aria-label={isAr ? 'تبديل قائمة الإدارة' : 'Toggle admin menu'}
          >
            {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>
      {mobileMenu && (
        <div className="lg:hidden bg-[#173D6A] text-white px-4 py-3 space-y-1">
          {navItems.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                setTab(n.id);
                setMobileMenu(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-semibold ${
                tab === n.id ? 'bg-[#3185D8]' : ''
              }`}
            >
              <span className="flex items-center gap-2">
                {n.icon}
                <span>{n.label}</span>
              </span>
              {n.id === 'support_chat' && supportWaitingCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-400 text-[#0F233F] text-[10px] font-extrabold">
                  {supportWaitingCount}
                </span>
              )}
              {n.id === 'security' && (securityData?.stats?.open || 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-red-500 text-white text-[10px] font-extrabold">
                  {securityData?.stats?.open}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 lg:ps-64 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
        {liveSecurityAlert && (
          <div
            data-testid="admin-security-violation-banner"
            className="mb-5 px-4 py-3 rounded-2xl bg-red-50 border border-red-300 text-red-950 flex flex-wrap items-center justify-between gap-3 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </span>
              <div className="text-xs">
                <p className="font-bold">
                  {isAr
                    ? `تنبيه أمني عاجل: محاولة تواصل خارج المنصة من ${liveSecurityAlert.userName}`
                    : `Security Alert: Off-platform contact attempt by ${liveSecurityAlert.userName}`}
                </p>
                <p className="text-[11px] text-red-800 mt-0.5">
                  {liveSecurityAlert.surface} · {liveSecurityAlert.maskedExcerpt}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTab('security');
                  setLiveSecurityAlert(null);
                  loadAllAdmin();
                }}
                className="px-3.5 py-2 rounded-xl bg-red-700 text-white text-xs font-bold hover:bg-red-800"
              >
                {isAr ? 'مراجعة المخالفة' : 'Review Violation'}
              </button>
              <button
                type="button"
                onClick={() => setLiveSecurityAlert(null)}
                className="p-1.5 rounded-lg text-red-800 hover:bg-red-200/50"
                aria-label={isAr ? 'إخفاء التنبيه' : 'Dismiss alert'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {(liveHandoffAlert || (supportWaitingCount > 0 && tab !== 'support_chat')) && (
          <div
            data-testid="admin-support-handoff-banner"
            className="mb-5 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex flex-wrap items-center justify-between gap-3 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                <Headset className="w-4 h-4" />
              </span>
              <div className="text-xs">
                <p className="font-bold">
                  {isAr
                    ? liveHandoffAlert
                      ? `طلب تدخل خدمة عملاء بشرية من: ${liveHandoffAlert.visitorName || 'مستخدم'}`
                      : `يوجد ${supportWaitingCount} محادثات دعم بانتظار دخول مسؤول خدمة العملاء`
                    : liveHandoffAlert
                      ? `Human customer service requested by ${liveHandoffAlert.visitorName || 'Visitor'}`
                      : `${supportWaitingCount} support chat(s) waiting for human agent`}
                </p>
                {liveHandoffAlert?.reason && (
                  <p className="text-[11px] text-amber-800 mt-0.5 line-clamp-1">{liveHandoffAlert.reason}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="admin-banner-join-support"
                onClick={() => {
                  const targetId = liveHandoffAlert?.sessionId ?? supportSessions.find((s) => s.status === 'waiting_human')?.id;
                  setTab('support_chat');
                  if (targetId) {
                    loadSupportThread(targetId);
                  } else {
                    loadSupportSessions();
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102c4d]"
              >
                {isAr ? 'دخول إلى المحادثة' : 'Open Support Chat'}
              </button>
              {liveHandoffAlert && (
                <button
                  type="button"
                  onClick={() => setLiveHandoffAlert(null)}
                  className="p-1.5 rounded-lg text-amber-800 hover:bg-amber-200/50"
                  aria-label={isAr ? 'إخفاء التنبيه' : 'Dismiss alert'}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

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

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#3185D8]">
                  {isAr ? 'لوحة الإدارة المستقلة لمنصة NEXORA' : 'NEXORA Operations & Financial Intelligence'}
                </p>
                <h1 className="text-2xl font-bold text-[#173D6A] mt-1">
                  {isAr ? 'نظرة عامة والتحكم السريع' : 'Administrative Overview'}
                </h1>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setTab('students')}
                  className="px-3.5 py-2 rounded-xl bg-[#F4F8FE] border border-blue-200 text-[#173D6A] text-xs font-bold"
                >
                  {isAr ? `الطلاب (${counts.students ?? 0})` : `Students (${counts.students ?? 0})`}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('teachers')}
                  className="px-3.5 py-2 rounded-xl bg-amber-100 text-amber-900 text-xs font-bold"
                >
                  {isAr ? `معلمون بانتظار الاعتماد: ${counts.pendingTeachers ?? 0}` : `Pending Teachers: ${counts.pendingTeachers ?? 0}`}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('staff')}
                  className="px-3.5 py-2 rounded-xl bg-[#173D6A] text-white text-xs font-bold"
                >
                  {isAr ? 'إدارة كلمات المرور والموظفين' : 'Staff & Passwords'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: isAr ? 'الطلاب' : 'Students', val: counts.students ?? 0, target: 'students' },
                { label: isAr ? 'المعلمون' : 'Teachers', val: counts.teachers ?? 0, target: 'teachers' },
                { label: isAr ? 'أولياء الأمور' : 'Parents', val: counts.parents ?? 0, target: 'parents' },
                { label: isAr ? 'الحجوزات' : 'Bookings', val: counts.bookings ?? 0, target: 'academics' },
                { label: isAr ? 'مدفوعات الطلاب' : 'Student Payments', val: `${Number(payStats.totalStudentPayments || 0).toFixed(0)} EGP`, target: 'finance' },
                { label: isAr ? 'إجمالي العمولات' : 'Commission Earned', val: `${Number(ledgerStats.totalCommission || 0).toFixed(0)} EGP`, target: 'finance' },
                { label: isAr ? 'أرصدة متاحة للصرف' : 'Available Balances', val: `${Number(ledgerStats.availableTeacherBalances || 0).toFixed(0)} EGP`, target: 'finance' },
                { label: isAr ? 'تذاكر دعم مفتوحة' : 'Open Support Tickets', val: counts.openTickets ?? 0, target: 'academics' },
              ].map((k) => (
                <button
                  key={k.label}
                  type="button"
                  onClick={() => setTab(k.target)}
                  className="bg-white rounded-2xl border border-slate-200 p-4 text-start hover:border-[#3185D8] transition-colors"
                >
                  <p className="text-xs text-slate-500">{k.label}</p>
                  <p className="text-2xl font-bold text-[#173D6A] font-mono-num mt-1">{k.val}</p>
                </button>
              ))}
            </div>

            {/* Balance Allocation SVG Chart + Audit Feed */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-6">
                <h2 className="text-base font-bold text-[#173D6A] mb-4">
                  {isAr ? 'توزيع الأرصدة المالية (ج.م)' : 'Platform Ledger Distribution (EGP)'}
                </h2>
                {(() => {
                  const bars = [
                    { label: isAr ? 'العمولة' : 'Commission', val: Number(ledgerStats.totalCommission || 0), color: '#173D6A' },
                    { label: isAr ? 'معلق' : 'Pending', val: Number(ledgerStats.pendingTeacherBalances || 0), color: '#D97706' },
                    { label: isAr ? 'متاح' : 'Available', val: Number(ledgerStats.availableTeacherBalances || 0), color: '#269B69' },
                    { label: isAr ? 'تسوية' : 'Settlement', val: Number(ledgerStats.inSettlementBalances || 0), color: '#3185D8' },
                    { label: isAr ? 'مدفوع' : 'Paid', val: Number(ledgerStats.paidTeacherBalances || 0), color: '#0F766E' },
                  ];
                  const maxVal = Math.max(100, ...bars.map((b) => b.val));
                  return (
                    <svg viewBox="0 0 420 180" className="w-full h-44" role="img" aria-label="Financial ledger distribution chart">
                      {bars.map((b, i) => {
                        const h = Math.max(8, Math.round((b.val / maxVal) * 120));
                        const x = 18 + i * 80;
                        return (
                          <g key={b.label}>
                            <rect x={x} y={140 - h} width={48} height={h} rx={6} fill={b.color} />
                            <text x={x + 24} y={132 - h} textAnchor="middle" fontSize="10" fill="#173D6A" fontWeight="bold">
                              {b.val.toFixed(0)}
                            </text>
                            <text x={x + 24} y={160} textAnchor="middle" fontSize="10" fill="#475569">
                              {b.label}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  );
                })()}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-6">
                <h2 className="text-base font-bold text-[#173D6A] mb-3">
                  {isAr ? 'آخر العمليات الموثقة في سجل التدقيق' : 'Recent Immutable Audit Trail'}
                </h2>
                <div className="space-y-2 max-h-52 overflow-y-auto text-xs">
                  {recentAudit.map((a) => (
                    <div key={String(a.id)} className="p-2.5 rounded-lg bg-[#F5F7FA] flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-[#173D6A]">{String(a.action)}</p>
                        <p className="text-slate-500">
                          {String(a.actor_name)} ({String(a.actor_role)}) · {String(a.entity_type)} #{String(a.entity_id)}
                        </p>
                      </div>
                      <span className="font-mono-num text-[10px] text-slate-400">{String(a.integrity_hash).slice(0, 10)}…</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* INDEPENDENT STUDENTS MODULE */}
        {tab === 'students' && (
          <AdminUserManager
            mode="students"
            lang={lang}
            users={usersData.users}
            parentLinks={usersData.parentLinks}
            stages={usersData.stages}
            grades={usersData.grades}
            adminRoles={ADMIN_ROLES}
            onReload={loadAllAdmin}
            flash={flash}
          />
        )}

        {/* INDEPENDENT TEACHERS MODULE */}
        {tab === 'teachers' && (
          <AdminUserManager
            mode="teachers"
            lang={lang}
            users={usersData.users}
            parentLinks={usersData.parentLinks}
            stages={usersData.stages}
            grades={usersData.grades}
            adminRoles={ADMIN_ROLES}
            onReload={loadAllAdmin}
            flash={flash}
          />
        )}

        {/* INDEPENDENT PARENTS & LINKS MODULE */}
        {tab === 'parents' && (
          <AdminUserManager
            mode="parents"
            lang={lang}
            users={usersData.users}
            parentLinks={usersData.parentLinks}
            stages={usersData.stages}
            grades={usersData.grades}
            adminRoles={ADMIN_ROLES}
            onReload={loadAllAdmin}
            flash={flash}
          />
        )}

        {/* INDEPENDENT ADMIN STAFF, RBAC ROLES & AUDIT LOGS */}
        {tab === 'staff' && (
          <div className="space-y-6">
            <AdminUserManager
              mode="staff"
              lang={lang}
              users={usersData.users}
              parentLinks={usersData.parentLinks}
              stages={usersData.stages}
              grades={usersData.grades}
              adminRoles={ADMIN_ROLES}
              onReload={loadAllAdmin}
              flash={flash}
            />

            {/* Interactive RBAC Roles & Permissions Editor */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-[#3185D8]" />
                <div>
                  <h3 className="text-base font-bold text-[#173D6A]">
                    {isAr ? 'الأدوار الإدارية وتخصيص الصلاحيات (15 دوراً)' : 'Administrative RBAC Roles & Permissions'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isAr
                      ? 'يمكنك تعديل مصفوفة الصلاحيات لأي دور إداري بشكل مستقل.'
                      : 'Edit permission lists for each administrative sub-role independently.'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {((cmsData?.roles || []) as Array<Record<string, unknown>>).map((r) => {
                  const rid = Number(r.id);
                  const isEditing = editingRoleId === rid;
                  return (
                    <div key={rid} className="p-3.5 rounded-xl bg-[#F5F7FA] border border-slate-200 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-[#173D6A]">{String(r.name)}</p>
                          <p className="text-slate-500 mt-0.5">{String(r.description)}</p>
                        </div>
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRoleId(rid);
                              try {
                                const parsed = JSON.parse(String(r.permissions_json || '[]'));
                                setRolePermsDraft(Array.isArray(parsed) ? parsed.join(', ') : String(r.permissions_json));
                              } catch {
                                setRolePermsDraft(String(r.permissions_json || ''));
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#173D6A] font-semibold shrink-0"
                          >
                            {isAr ? 'تعديل' : 'Edit'}
                          </button>
                        )}
                      </div>
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            value={rolePermsDraft}
                            onChange={(e) => setRolePermsDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono-num text-[11px]"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingRoleId(null)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600"
                            >
                              {isAr ? 'إلغاء' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const permissions = rolePermsDraft
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean);
                                void apiFetch(`/api/admin/roles/${rid}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ permissions }),
                                })
                                  .then(() => {
                                    setEditingRoleId(null);
                                    flash('ok', isAr ? 'تم تحديث صلاحيات الدور.' : 'Role permissions updated.');
                                    loadAllAdmin();
                                  })
                                  .catch((err) => flash('err', err instanceof Error ? err.message : 'Permission update failed.'));
                              }}
                              className="px-3 py-1 rounded-lg bg-[#269B69] text-white font-bold"
                            >
                              {isAr ? 'حفظ الصلاحيات' : 'Save'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="font-mono-num text-[10px] text-[#3185D8] break-all">{String(r.permissions_json)}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Audit Logs */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 overflow-x-auto">
              <h3 className="text-base font-bold text-[#173D6A] mb-3 flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-[#269B69]" />
                <span>
                  {isAr ? `سجل التدقيق المشفر غير القابل للتعديل (${auditLogs.length})` : `Immutable Cryptographic Audit Log (${auditLogs.length})`}
                </span>
              </h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 text-start">{isAr ? 'الوقت' : 'Time'}</th>
                    <th className="py-2 text-start">{isAr ? 'المنفذ' : 'Actor'}</th>
                    <th className="py-2 text-start">{isAr ? 'الإجراء' : 'Action'}</th>
                    <th className="py-2 text-start">{isAr ? 'الهدف' : 'Target'}</th>
                    <th className="py-2 text-start">{isAr ? 'التفاصيل' : 'Details'}</th>
                    <th className="py-2 text-start">SHA-256</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((l) => (
                    <tr key={String(l.id)} className="border-b border-slate-100">
                      <td className="py-2 font-mono-num text-[11px]">{String(l.created_at).slice(0, 19)}</td>
                      <td className="py-2">
                        {String(l.actor_name)} ({String(l.actor_role)})
                      </td>
                      <td className="py-2 font-bold text-[#173D6A]">{String(l.action)}</td>
                      <td className="py-2 font-mono-num">
                        {String(l.entity_type)}:{String(l.entity_id)}
                      </td>
                      <td className="py-2 text-slate-600">{String(l.new_value || l.reason || '—')}</td>
                      <td className="py-2 font-mono-num text-[10px] text-slate-400">{String(l.integrity_hash).slice(0, 14)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* INDEPENDENT ACADEMICS, BOOKINGS, PLANS, REVIEWS & SUPPORT */}
        {tab === 'academics' && (
          <AdminAcademicsManager lang={lang} opsData={opsData} onReload={loadAllAdmin} flash={flash} />
        )}

        {/* VISUAL CMS, FEATURE FLAGS, MEDIA & SETTINGS */}
        {tab === 'cms' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#173D6A]">
                    {isAr ? 'محرر الصفحات والمحتوى المرئي (CMS)' : 'Visual CMS & Page Builder'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {isAr
                      ? 'إعادة ترتيب الأقسام، تعديل النصوص العربية والإنجليزية، المعاينة المباشرة، الحفظ والنشر.'
                      : 'Reorder sections, edit bilingual EN/AR copy, preview Desktop/Mobile & LTR/RTL, save drafts, publish, or restore versions.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(['public_website', 'student_app', 'teacher_app', 'parent_app'] as const).map((tgt) => (
                    <button
                      key={tgt}
                      type="button"
                      onClick={() => setCmsTarget(tgt)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        cmsTarget === tgt ? 'bg-[#173D6A] text-white' : 'bg-[#F5F7FA] text-slate-700'
                      }`}
                    >
                      {tgt.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                <div className="xl:col-span-6 space-y-3 max-h-[540px] overflow-y-auto pe-1">
                  {cmsSections.map((sec, idx) => (
                    <div key={String(sec.id)} className="p-4 rounded-xl border border-slate-200 bg-[#F5F7FA] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase text-[#173D6A]">
                          #{idx + 1} · {String(sec.type)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <label className="text-[11px] flex items-center gap-1 me-2">
                            <input
                              type="checkbox"
                              checked={Boolean(sec.visible)}
                              onChange={(e) => updateSectionField(idx, 'visible', e.target.checked)}
                            />
                            {isAr ? 'ظاهر' : 'Visible'}
                          </label>
                          <button
                            type="button"
                            onClick={() => moveSection(idx, -1)}
                            className="p-1 rounded border border-slate-200 bg-white"
                            aria-label="Move section up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveSection(idx, 1)}
                            className="p-1 rounded border border-slate-200 bg-white"
                            aria-label="Move section down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <input
                          type="text"
                          value={String(sec.titleEn || '')}
                          onChange={(e) => updateSectionField(idx, 'titleEn', e.target.value)}
                          placeholder="English Title"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          dir="rtl"
                          value={String(sec.titleAr || '')}
                          onChange={(e) => updateSectionField(idx, 'titleAr', e.target.value)}
                          placeholder="العنوان بالعربية"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          value={String(sec.subtitleEn || '')}
                          onChange={(e) => updateSectionField(idx, 'subtitleEn', e.target.value)}
                          placeholder="English Subtitle"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          dir="rtl"
                          value={String(sec.subtitleAr || '')}
                          onChange={(e) => updateSectionField(idx, 'subtitleAr', e.target.value)}
                          placeholder="الوصف بالعربية"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => void saveCmsDraft()}
                      className="px-4 py-2 rounded-xl border border-[#173D6A] text-[#173D6A] text-xs font-semibold"
                    >
                      {isAr ? 'حفظ المسودة' : 'Save Draft'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void publishCms()}
                      className="px-4 py-2 rounded-xl bg-[#269B69] text-white text-xs font-semibold"
                    >
                      {isAr ? 'نشر التعديلات مباشرة' : 'Publish Changes Live'}
                    </button>
                  </div>
                </div>

                {/* Live Preview Frame */}
                <div className="xl:col-span-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F5F7FA] p-2.5 rounded-xl">
                    <span className="text-xs font-bold text-[#173D6A] inline-flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5" /> {isAr ? 'المعاينة الحية' : 'Live CMS Preview'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('desktop')}
                        className={`px-2.5 py-1 rounded text-xs font-semibold inline-flex items-center gap-1 ${
                          previewDevice === 'desktop' ? 'bg-[#173D6A] text-white' : 'bg-white text-slate-600'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" /> {isAr ? 'كمبيوتر' : 'Desktop'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('mobile')}
                        className={`px-2.5 py-1 rounded text-xs font-semibold inline-flex items-center gap-1 ${
                          previewDevice === 'mobile' ? 'bg-[#173D6A] text-white' : 'bg-white text-slate-600'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" /> {isAr ? 'جوال' : 'Mobile'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewLang(previewLang === 'en' ? 'ar' : 'en')}
                        className="px-2.5 py-1 rounded bg-white border border-slate-200 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Globe className="w-3.5 h-3.5" /> {previewLang.toUpperCase()}
                      </button>
                    </div>
                  </div>

                  <div className="bg-slate-100 p-4 rounded-xl flex justify-center overflow-x-auto">
                    <div
                      dir={previewLang === 'ar' ? 'rtl' : 'ltr'}
                      className={`bg-white rounded-xl border border-slate-200 p-4 space-y-3 transition-all ${
                        previewDevice === 'mobile' ? 'w-[340px]' : 'w-full'
                      }`}
                    >
                      {cmsSections
                        .filter((s) => Boolean(s.visible))
                        .map((s) => (
                          <div key={String(s.id)} className="p-3 rounded-lg bg-[#F5F7FA] border border-slate-200">
                            <p className="text-[10px] font-bold uppercase text-[#3185D8]">{String(s.type)}</p>
                            <p className="text-sm font-bold text-[#173D6A]">
                              {previewLang === 'ar' ? String(s.titleAr || '') : String(s.titleEn || '')}
                            </p>
                            <p className="text-xs text-slate-600 mt-0.5">
                              {previewLang === 'ar' ? String(s.subtitleAr || '') : String(s.subtitleEn || '')}
                            </p>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Version History */}
              <div className="pt-4 border-t border-slate-100">
                <h3 className="text-sm font-bold text-[#173D6A] mb-2">
                  {isAr ? 'سجل الإصدارات والاستعادة بنقرة واحدة' : 'Version History & One-Click Restore'}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {((cmsData?.versions || []) as Array<Record<string, unknown>>).slice(0, 8).map((v) => (
                    <button
                      key={String(v.id)}
                      type="button"
                      onClick={() => void restoreCmsVersion(Number(v.id))}
                      className="px-3 py-1.5 rounded-lg bg-[#F5F7FA] border border-slate-200 text-xs font-semibold hover:border-[#3185D8]"
                    >
                      v{String(v.version)} · {String(v.note)} ({isAr ? 'استعادة' : 'Restore'})
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Feature Flags */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
              <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
                <Flag className="w-4 h-4 text-[#3185D8]" />
                <span>{isAr ? 'مفاتيح تفعيل وتعطيل خصائص المنصة' : 'Module Feature Flags (14 Modules)'}</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {((cmsData?.flags || []) as Array<Record<string, unknown>>).map((f) => (
                  <div key={String(f.key)} className="p-3 rounded-xl bg-[#F5F7FA] flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-[#173D6A]">{isAr ? String(f.label_ar || f.label_en) : String(f.label_en)}</p>
                      <p className="font-mono-num text-slate-400">{String(f.key)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void apiFetch(`/api/admin/feature-flags/${String(f.key)}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ enabled: !Boolean(f.enabled) }),
                        }).then(loadAllAdmin)
                      }
                      className={`px-3 py-1 rounded-lg font-semibold ${
                        f.enabled ? 'bg-[#269B69] text-white' : 'bg-slate-300 text-slate-700'
                      }`}
                    >
                      {f.enabled ? (isAr ? 'مفعل' : 'ON') : isAr ? 'معطل' : 'OFF'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Media Library + Settings */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-[#3185D8]" />
                  <span>{isAr ? 'مكتبة الوسائط' : 'Media Library (Reference Protected)'}</span>
                </h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void apiFetch('/api/admin/media', { method: 'POST', body: JSON.stringify(newMedia) }).then(() => {
                      setNewMedia({ title: '', category: 'banner', url: '' });
                      loadAllAdmin();
                    });
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    required
                    placeholder={isAr ? 'العنوان' : 'Title'}
                    value={newMedia.title}
                    onChange={(e) => setNewMedia({ ...newMedia, title: e.target.value })}
                    className="w-1/3 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                  <input
                    type="text"
                    required
                    placeholder={isAr ? 'رابط الملف' : 'URL'}
                    value={newMedia.url}
                    onChange={(e) => setNewMedia({ ...newMedia, url: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#173D6A] text-white text-xs font-semibold">
                    {isAr ? 'إضافة' : 'Add'}
                  </button>
                </form>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {((cmsData?.media || []) as Array<Record<string, unknown>>).map((m) => (
                    <div key={String(m.id)} className="p-2.5 rounded-lg bg-[#F5F7FA] flex items-center justify-between text-xs">
                      <div className="truncate">
                        <p className="font-semibold text-[#173D6A]">{String(m.title)}</p>
                        <p className="text-[10px] text-slate-500">{String(m.referenced_by || (isAr ? 'غير مستخدم' : 'Unreferenced'))}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void apiFetch(`/api/admin/media/${String(m.id)}`, { method: 'DELETE' })
                            .then(() => {
                              flash('ok', isAr ? 'تم حذف الملف.' : 'Media deleted.');
                              loadAllAdmin();
                            })
                            .catch((err) => flash('err', err instanceof Error ? err.message : 'Cannot delete referenced asset.'))
                        }
                        className="text-red-700 font-semibold"
                      >
                        {isAr ? 'حذف' : 'Delete'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
                  <Settings className="w-4 h-4 text-[#3185D8]" />
                  <span>{isAr ? 'الإعدادات العامة للمنصة' : 'General Platform Settings'}</span>
                </h3>
                <div className="space-y-2 text-xs">
                  <input
                    type="text"
                    value={String(settingsDraft.platformName || 'NEXORA')}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, platformName: e.target.value })}
                    placeholder={isAr ? 'اسم المنصة' : 'Platform Name'}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                  <input
                    type="text"
                    value={String(settingsDraft.supportEmail || 'support@nexora.edu')}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, supportEmail: e.target.value })}
                    placeholder={isAr ? 'بريد الدعم الفني' : 'Support Email'}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                  <input
                    type="text"
                    value={String(settingsDraft.supportPhone || '')}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, supportPhone: e.target.value })}
                    placeholder={isAr ? 'رقم الدعم الفني' : 'Support Phone'}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void apiFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify(settingsDraft) }).then(() =>
                        flash('ok', isAr ? 'تم حفظ الإعدادات العامة.' : 'General platform settings saved.')
                      )
                    }
                    className="px-4 py-2 rounded-lg bg-[#173D6A] text-white font-semibold"
                  >
                    {isAr ? 'حفظ الإعدادات' : 'Save Settings'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FINANCE & SETTLEMENTS */}
        {tab === 'finance' && renderFinance()}

        {/* WHATSAPP AI CONTROL CENTER */}
        {tab === 'whatsapp' && (
          <div className="space-y-6">
            {(() => {
              const cfg = (waData?.config || {}) as Record<string, unknown>;
              const templates = (waData?.templates || []) as Array<Record<string, unknown>>;
              const kb = (waData?.kb || []) as Array<Record<string, unknown>>;
              const messages = (waData?.messages || []) as Array<Record<string, unknown>>;
              const reminders = (waData?.reminders || []) as Array<Record<string, unknown>>;

              const toggleCfg = (field: string, current: unknown) =>
                void apiFetch('/api/admin/whatsapp/config', {
                  method: 'PATCH',
                  body: JSON.stringify({ [field]: !Boolean(current) }),
                }).then(loadAllAdmin);

              return (
                <>
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-bold text-[#173D6A]">
                          {isAr ? 'مركز واتساب الرسمي والرد الذكي' : 'NEXORA Official WhatsApp Cloud API & Gemini AI Center'}
                        </h2>
                        <p className="text-xs text-slate-600">
                          {isAr
                            ? 'إدارة التنبيهات الآلية للدروس، القوالب الثنائية، قاعدة المعرفة واختبار الردود.'
                            : 'Manage automated lesson reminders (24h, 60m, daily summary), templates, knowledge base, and test AI responses.'}
                        </p>
                      </div>
                      <StatusText status="info" label="META GRAPH API + GEMINI" />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
                      {[
                        { key: 'aiEnabled', db: 'ai_enabled', label: isAr ? 'المساعد الذكي' : 'AI Assistant' },
                        { key: 'autoBooking', db: 'auto_booking', label: isAr ? 'إشعار الحجز' : 'Booking Alerts' },
                        { key: 'autoDailySummary', db: 'auto_daily_summary', label: isAr ? 'الملخص اليومي' : 'Daily Summary' },
                        { key: 'auto24h', db: 'auto_24h', label: isAr ? 'تذكير 24س' : '24h Reminder' },
                        { key: 'auto60m', db: 'auto_60m', label: isAr ? 'تذكير 60د' : '60m Reminder' },
                        { key: 'autoCancel', db: 'auto_cancel', label: isAr ? 'تنبيه الإلغاء' : 'Cancel Alert' },
                        { key: 'autoReschedule', db: 'auto_reschedule', label: isAr ? 'إعادة الجدولة' : 'Reschedule' },
                      ].map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => toggleCfg(t.key, cfg[t.db])}
                          className={`p-2.5 rounded-xl border text-center font-semibold ${
                            cfg[t.db]
                              ? 'bg-[#269B69]/10 border-[#269B69] text-[#269B69]'
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                          }`}
                        >
                          <p>{t.label}</p>
                          <p className="text-[10px] mt-0.5">{cfg[t.db] ? (isAr ? 'مفعل' : 'ENABLED') : isAr ? 'متوقف' : 'OFF'}</p>
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        {isAr ? 'توجيه وضوابط المساعد الذكي' : 'AI System Prompt & Guardrails'}
                      </label>
                      <textarea
                        rows={2}
                        value={waPromptDraft}
                        onChange={(e) => setWaPromptDraft(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void apiFetch('/api/admin/whatsapp/config', {
                            method: 'PATCH',
                            body: JSON.stringify({ systemPrompt: waPromptDraft }),
                          }).then(() => flash('ok', isAr ? 'تم تحديث التوجيه الذكي.' : 'AI system prompt updated.'))
                        }
                        className="px-4 py-2 rounded-lg bg-[#173D6A] text-white text-xs font-semibold"
                      >
                        {isAr ? 'حفظ التوجيه' : 'Save System Prompt'}
                      </button>
                    </div>
                  </div>

                  {/* Live Gemini WhatsApp Inbound Simulator */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                    <h3 className="text-base font-bold text-[#173D6A]">
                      {isAr ? 'اختبار رسالة واتساب واردة' : 'Test Inbound WhatsApp AI Query (Gemini)'}
                    </h3>
                    <form onSubmit={simulateWhatsApp} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <input
                        type="text"
                        required
                        value={waSim.phone}
                        onChange={(e) => setWaSim({ ...waSim, phone: e.target.value })}
                        placeholder="+201011223344"
                        className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono-num"
                      />
                      <input
                        type="text"
                        required
                        value={waSim.message}
                        onChange={(e) => setWaSim({ ...waSim, message: e.target.value })}
                        placeholder={isAr ? 'اكتب سؤالاً عن الجدول أو الواجب أو السياسات...' : 'Ask about schedule, homework, or policies...'}
                        className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={waSimBusy}
                        className="px-4 py-2 rounded-xl bg-[#3185D8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{waSimBusy ? (isAr ? 'جارٍ المعالجة…' : 'Processing…') : isAr ? 'محاكاة الرد' : 'Simulate Inbound'}</span>
                      </button>
                    </form>
                    {waSimReply && (
                      <div className="p-4 rounded-xl bg-[#F5F7FA] border border-slate-200 text-xs space-y-1">
                        <p className="font-bold text-[#173D6A]">
                          {isAr ? 'الرد التلقائي' : 'AI Reply'} ({String(waSimReply.escalated ? 'ESCALATED TO STAFF' : 'ANSWERED')})
                        </p>
                        <p className="text-slate-700 whitespace-pre-wrap">{String(waSimReply.reply)}</p>
                      </div>
                    )}
                  </div>

                  {/* Templates & Knowledge Base */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 max-h-[420px] overflow-y-auto">
                      <h3 className="text-base font-bold text-[#173D6A]">
                        {isAr ? 'قوالب رسائل واتساب' : 'Bilingual WhatsApp Templates'}
                      </h3>
                      {templates.map((tpl) => (
                        <div key={String(tpl.id)} className="p-3 rounded-xl bg-[#F5F7FA] text-xs space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-bold font-mono-num text-[#173D6A]">{String(tpl.template_key)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                void apiFetch(`/api/admin/whatsapp/templates/${String(tpl.id)}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ enabled: !Boolean(tpl.enabled) }),
                                }).then(loadAllAdmin)
                              }
                              className={`px-2 py-0.5 rounded font-semibold ${
                                tpl.enabled ? 'bg-[#269B69] text-white' : 'bg-slate-300 text-slate-700'
                              }`}
                            >
                              {tpl.enabled ? (isAr ? 'مفعل' : 'Active') : isAr ? 'معطل' : 'Disabled'}
                            </button>
                          </div>
                          <p className="text-slate-600">{String(tpl.body_en)}</p>
                          <p className="text-slate-600" dir="rtl">
                            {String(tpl.body_ar)}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                      <h3 className="text-base font-bold text-[#173D6A]">
                        {isAr ? 'قاعدة المعرفة للرد الآلي' : 'AI Knowledge Base'}
                      </h3>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void apiFetch('/api/admin/whatsapp/kb', { method: 'POST', body: JSON.stringify(waKbForm) }).then(() => {
                            setWaKbForm({ category: 'Policy', titleEn: '', titleAr: '', contentEn: '', contentAr: '' });
                            loadAllAdmin();
                          });
                        }}
                        className="space-y-2 text-xs"
                      >
                        <input
                          type="text"
                          required
                          placeholder={isAr ? 'عنوان المقالة' : 'KB Title (EN)'}
                          value={waKbForm.titleEn}
                          onChange={(e) => setWaKbForm({ ...waKbForm, titleEn: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200"
                        />
                        <textarea
                          required
                          rows={2}
                          placeholder={isAr ? 'المحتوى / السياسة' : 'Policy / FAQ content (EN)'}
                          value={waKbForm.contentEn}
                          onChange={(e) => setWaKbForm({ ...waKbForm, contentEn: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200"
                        />
                        <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#173D6A] text-white font-semibold">
                          {isAr ? 'إضافة لقاعدة المعرفة' : 'Add KB Article'}
                        </button>
                      </form>
                      <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                        {kb.map((k) => (
                          <div key={String(k.id)} className="p-2.5 rounded-lg bg-[#F5F7FA] flex items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-[#173D6A]">{String(k.title_en)}</p>
                              <p className="text-slate-600">{String(k.content_en)}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void apiFetch(`/api/admin/whatsapp/kb/${String(k.id)}`, { method: 'DELETE' }).then(loadAllAdmin)}
                              className="text-red-700 font-semibold"
                            >
                              {isAr ? 'حذف' : 'Remove'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Delivery Logs */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 overflow-x-auto space-y-3">
                    <h3 className="text-base font-bold text-[#173D6A]">
                      {isAr
                        ? `سجل رسائل واتساب (${messages.length}) والتذكيرات (${reminders.length})`
                        : `WhatsApp Message Logs (${messages.length}) & Scheduled Reminders (${reminders.length})`}
                    </h3>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 text-start">{isAr ? 'الاتجاه' : 'Dir'}</th>
                          <th className="py-2 text-start">{isAr ? 'الهاتف' : 'Phone'}</th>
                          <th className="py-2 text-start">{isAr ? 'القالب' : 'Template'}</th>
                          <th className="py-2 text-start">{isAr ? 'النص' : 'Body'}</th>
                          <th className="py-2 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                          <th className="py-2 text-end">{isAr ? 'إجراء' : 'Action'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {messages.slice(0, 15).map((m) => (
                          <tr key={String(m.id)} className="border-b border-slate-100">
                            <td className="py-2 uppercase font-semibold">{String(m.direction)}</td>
                            <td className="py-2 font-mono-num">{String(m.phone)}</td>
                            <td className="py-2 font-mono-num">{String(m.template_key || '—')}</td>
                            <td className="py-2 max-w-xs truncate">{String(m.body)}</td>
                            <td className="py-2 uppercase font-semibold">{String(m.status)}</td>
                            <td className="py-2 text-end">
                              {m.direction === 'outbound' && (
                                <button
                                  type="button"
                                  onClick={() => void apiFetch(`/api/admin/whatsapp/retry/${String(m.id)}`, { method: 'POST' }).then(loadAllAdmin)}
                                  className="text-[#3185D8] font-semibold hover:underline"
                                >
                                  {isAr ? 'إعادة إرسال' : 'Retry'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              );
            })()}
          </div>
        )}
        {tab === 'security' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">{isAr ? 'إجمالي المحاولات المحظورة' : 'Total Blocked Attempts'}</p>
                <p className="text-2xl font-bold text-[#173D6A] font-mono-num mt-1">{securityData?.stats?.total ?? 0}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">{isAr ? 'بلاغات قيد المراجعة' : 'Pending Review'}</p>
                <p className="text-2xl font-bold text-amber-600 font-mono-num mt-1">{securityData?.stats?.open ?? 0}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">{isAr ? 'مخالفات عالية الخطورة' : 'High / Critical Violations'}</p>
                <p className="text-2xl font-bold text-red-600 font-mono-num mt-1">{securityData?.stats?.critical ?? 0}</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">{isAr ? 'حسابات مقيدة المراسلة' : 'Restricted Accounts'}</p>
                <p className="text-2xl font-bold text-[#173D6A] font-mono-num mt-1">{securityData?.stats?.restrictedUsers ?? 0}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Policy Configuration */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#269B69]" />
                  <h2 className="text-base font-bold text-[#173D6A]">
                    {isAr ? 'سياسة منع التواصل خارج المنصة' : 'Anti-Circumvention Policy Controls'}
                  </h2>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {isAr
                    ? 'يقوم نظام المراقبة بفحص الرسائل المباشرة، محادثات الفصل، السبورة التفاعلية، الواجبات، الملفات الشخصية، والمواد التعليمية لحظياً ومنع مشاركة أرقام الهواتف أو البريد أو الروابط الخارجية.'
                    : 'Monitors direct messages, live classroom chat, whiteboard text, homework, profiles, and materials in real time to block phone numbers, emails, social handles, and external contact links.'}
                </p>
                <div className="space-y-3 pt-1">
                  <label className="flex items-center gap-2.5 text-sm font-semibold text-[#173D6A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={secConfigDraft.enabled}
                      onChange={(e) => setSecConfigDraft({ ...secConfigDraft, enabled: e.target.checked })}
                    />
                    <span>{isAr ? 'تفعيل الحظر والمراقبة التلقائية في جميع الموقع' : 'Enable site-wide automatic monitoring & blocking'}</span>
                  </label>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isAr ? 'عدد المخالفات قبل التقييد التلقائي للمراسلة' : 'Violations before automatic messaging restriction'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={secConfigDraft.autoRestrictThreshold}
                      onChange={(e) =>
                        setSecConfigDraft({
                          ...secConfigDraft,
                          autoRestrictThreshold: Math.max(1, Math.min(20, Number(e.target.value) || 3)),
                        })
                      }
                      className="w-32 px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono-num"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void apiFetch('/api/admin/security/config', {
                        method: 'PATCH',
                        body: JSON.stringify(secConfigDraft),
                      })
                        .then(() => {
                          flash('ok', isAr ? 'تم تحديث إعدادات نظام الأمان والمراقبة.' : 'Security monitoring configuration updated.');
                          loadAllAdmin();
                        })
                        .catch((err) => flash('err', err instanceof Error ? err.message : 'Error'));
                    }}
                    className="px-4 py-2 rounded-xl bg-[#173D6A] text-white text-xs font-semibold hover:bg-[#102c4d]"
                  >
                    {isAr ? 'حفظ سياسة الأمان' : 'Save Security Policy'}
                  </button>
                </div>
              </div>

              {/* Restricted Accounts */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h2 className="text-base font-bold text-[#173D6A]">
                  {isAr ? 'الحسابات المقيدة من المراسلة' : 'Messaging-Restricted Accounts'}
                </h2>
                {(securityData?.restrictedUsers || []).length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    {isAr ? 'لا توجد حسابات مقيدة حالياً.' : 'No restricted accounts at the moment.'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {(securityData?.restrictedUsers || []).map((ru) => (
                      <div key={String(ru.id)} className="p-3 rounded-xl bg-red-50/60 border border-red-100 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#173D6A] truncate">
                            {String(ru.fullName)} ({String(ru.role)})
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono-num truncate">
                            {String(ru.email)} · {isAr ? `مخالفات: ${String(ru.violationCount)}` : `Violations: ${String(ru.violationCount)}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void apiFetch(`/api/admin/security/users/${String(ru.id)}/restriction`, {
                              method: 'PATCH',
                              body: JSON.stringify({ restricted: false }),
                            })
                              .then(() => {
                                flash('ok', isAr ? 'تمت إعادة تفعيل المراسلة للحساب.' : 'Messaging privileges restored.');
                                loadAllAdmin();
                              })
                              .catch((err) => flash('err', err instanceof Error ? err.message : 'Error'));
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#269B69] text-white text-xs font-semibold shrink-0"
                        >
                          {isAr ? 'رفع التقييد' : 'Restore Access'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Security Violation Audit Table */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h2 className="text-base font-bold text-[#173D6A] mb-4">
                {isAr ? 'سجل محاولات التواصل الخارجي المحظورة' : 'Blocked Off-Platform Communication Log'}
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 px-2 text-start">{isAr ? 'التاريخ' : 'Timestamp'}</th>
                      <th className="py-2 px-2 text-start">{isAr ? 'المستخدم' : 'User'}</th>
                      <th className="py-2 px-2 text-start">{isAr ? 'الموضع' : 'Surface'}</th>
                      <th className="py-2 px-2 text-start">{isAr ? 'التصنيف والخطورة' : 'Category & Severity'}</th>
                      <th className="py-2 px-2 text-start">{isAr ? 'المقتطف المحجوب' : 'Masked Excerpt'}</th>
                      <th className="py-2 px-2 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                      <th className="py-2 px-2 text-end">{isAr ? 'إجراءات الإدارة' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(securityData?.violations || []).map((v) => {
                      let cats: string[] = [];
                      try {
                        cats = JSON.parse(String(v.categoriesJson || '[]')) as string[];
                      } catch {
                        cats = [];
                      }
                      const surfaceLabelsAr: Record<string, string> = {
                        direct_message: 'الرسائل المباشرة',
                        classroom_chat: 'محادثة الفصل',
                        classroom_whiteboard: 'السبورة التفاعلية',
                        classroom_file: 'ملفات الفصل',
                        teacher_profile: 'ملف المعلم',
                        lesson_details: 'بيانات الحصة',
                        homework: 'الواجبات',
                        material: 'المواد التعليمية',
                        review: 'التقييمات',
                        profile_name: 'اسم الحساب',
                      };
                      const severityLabelsAr: Record<string, string> = {
                        low: 'منخفضة',
                        medium: 'متوسطة',
                        high: 'عالية',
                        critical: 'حرجة',
                      };
                      const categoryLabelsAr: Record<string, string> = {
                        phone_number: 'رقم هاتف',
                        email_address: 'بريد إلكتروني',
                        social_app_handle: 'تطبيق تواصل',
                        external_link: 'رابط خارجي',
                        off_platform_solicitation: 'طلب تواصل خارجي',
                      };
                      const roleLabelsAr: Record<string, string> = {
                        student: 'طالب',
                        teacher: 'معلم',
                        parent: 'ولي أمر',
                        admin: 'إدارة',
                      };
                      const surfaceLabel = isAr ? (surfaceLabelsAr[String(v.surface)] || String(v.surface)) : String(v.surface);
                      const severityLabel = isAr ? (severityLabelsAr[String(v.severity)] || String(v.severity)) : String(v.severity);
                      const catsDisplay = (isAr ? cats.map((c) => categoryLabelsAr[c] || c) : cats).join('، ');
                      const userIsRestricted = Boolean(v.messagingRestricted);
                      return (
                        <tr key={String(v.id)} className="border-b border-slate-100 hover:bg-slate-50/70">
                          <td className="py-2.5 px-2 font-mono-num whitespace-nowrap text-slate-500">
                            {String(v.createdAt).slice(0, 16)}
                          </td>
                          <td className="py-2.5 px-2">
                            <p className="font-semibold text-[#173D6A]">{String(v.userName)}</p>
                            <p className="text-[11px] text-slate-500 font-mono-num">
                              {isAr ? (roleLabelsAr[String(v.userRole)] || String(v.userRole)) : String(v.userRole)} · {String(v.userEmail || '')}
                            </p>
                          </td>
                          <td className="py-2.5 px-2 font-medium whitespace-nowrap">{surfaceLabel}</td>
                          <td className="py-2.5 px-2">
                            <span
                              className={`inline-block px-2 py-0.5 rounded font-semibold me-1.5 ${
                                v.severity === 'critical' || v.severity === 'high'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {severityLabel}
                            </span>
                            <span className="text-[11px] text-slate-600">{catsDisplay}</span>
                          </td>
                          <td className="py-2.5 px-2 font-mono-num text-slate-700 max-w-[220px] truncate" title={String(v.maskedExcerpt)}>
                            {String(v.maskedExcerpt)}
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <StatusText
                              status={
                                v.reviewStatus === 'restricted'
                                  ? 'danger'
                                  : v.reviewStatus === 'reviewed'
                                    ? 'success'
                                    : v.reviewStatus === 'dismissed'
                                      ? 'neutral'
                                      : 'warning'
                              }
                              label={
                                isAr
                                  ? v.reviewStatus === 'restricted'
                                    ? 'مقيد'
                                    : v.reviewStatus === 'reviewed'
                                      ? 'تمت المراجعة'
                                      : v.reviewStatus === 'dismissed'
                                        ? 'تم التجاهل'
                                        : 'قيد المراجعة'
                                  : String(v.reviewStatus)
                              }
                            />
                          </td>
                          <td className="py-2.5 px-2 text-end min-w-[175px]">
                            <div className="flex flex-wrap items-center justify-end gap-2.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  void apiFetch(`/api/admin/security/violations/${String(v.id)}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ reviewStatus: 'reviewed' }),
                                  }).then(() => {
                                    flash('ok', isAr ? 'تمت مراجعة البلاغ.' : 'Violation marked reviewed.');
                                    loadAllAdmin();
                                  });
                                }}
                                className="text-[#3185D8] font-semibold hover:underline"
                              >
                                {isAr ? 'مراجعة' : 'Review'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void apiFetch(`/api/admin/security/violations/${String(v.id)}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ reviewStatus: 'dismissed' }),
                                  }).then(() => {
                                    flash('ok', isAr ? 'تم تجاهل المخالفة.' : 'Violation dismissed.');
                                    loadAllAdmin();
                                  });
                                }}
                                className="text-slate-500 font-semibold hover:underline"
                              >
                                {isAr ? 'تجاهل' : 'Dismiss'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void apiFetch(`/api/admin/security/users/${String(v.userId)}/restriction`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ restricted: !userIsRestricted }),
                                  }).then(() => {
                                    flash(
                                      'ok',
                                      !userIsRestricted
                                        ? (isAr ? 'تم تقييد مراسلة المستخدم.' : 'User messaging restricted.')
                                        : (isAr ? 'تم رفع التقييد عن المستخدم.' : 'User messaging restored.')
                                    );
                                    loadAllAdmin();
                                  });
                                }}
                                className={`font-semibold hover:underline ${userIsRestricted ? 'text-[#269B69]' : 'text-red-600'}`}
                              >
                                {userIsRestricted ? (isAr ? 'فك التقييد' : 'Unrestrict') : (isAr ? 'تقييد' : 'Restrict')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {(securityData?.violations || []).length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          {isAr ? 'لا توجد محاولات مخالفة مسجلة حتى الآن.' : 'No blocked off-platform contact attempts recorded yet.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* CHAT LOGS & MESSAGE MODERATION */}
        {tab === 'chat_moderation' && (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
              <div>
                <h2 className="text-lg font-extrabold text-[#173D6A] flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-[#3185D8]" />
                  <span>{isAr ? 'سجل المحادثات والرقابة الذكية' : 'Chat Logs & Content Moderation'}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  {isAr
                    ? 'مراجعة كافة الرسائل المنشورة في المجموعة العامة والمحادثات الخاصة بين المستخدمين، مع إمكانية التدخل وحذف أي رسالة مخالفة فورياً.'
                    : 'Audit all platform messages across global group and private threads with instant moderation removal.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadChatLogs()}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-[#173D6A] hover:bg-slate-50 shadow-xs"
                >
                  {isAr ? 'تحديث السجل' : 'Refresh Logs'}
                </button>
              </div>
            </div>

            {chatActionNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{chatActionNotice}</span>
              </div>
            )}

            {/* Filter and Search Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setChatChannelFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    chatChannelFilter === 'all'
                      ? 'bg-[#173D6A] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {isAr ? 'الكل' : 'All'}
                </button>
                <button
                  type="button"
                  onClick={() => setChatChannelFilter('global')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    chatChannelFilter === 'global'
                      ? 'bg-[#173D6A] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {isAr ? 'المجموعة العامة' : 'Global Group'}
                </button>
                <button
                  type="button"
                  onClick={() => setChatChannelFilter('direct')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    chatChannelFilter === 'direct'
                      ? 'bg-[#173D6A] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {isAr ? 'المحادثات الخاصة' : 'Direct Messages'}
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadChatLogs();
                }}
                className="flex items-center gap-2 max-w-sm w-full"
              >
                <input
                  type="text"
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder={isAr ? 'ابحث بنص الرسالة أو اسم المرسل...' : 'Search by content or sender...'}
                  className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#3185D8]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-xl bg-[#3185D8] text-white text-xs font-bold hover:bg-[#256db6]"
                >
                  {isAr ? 'بحث' : 'Search'}
                </button>
              </form>
            </div>

            {/* Chat Logs Table */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-semibold border-b border-slate-100">
                    <tr>
                      <th className="px-4 py-3">{isAr ? 'القناة والنوع' : 'Channel & Type'}</th>
                      <th className="px-4 py-3">{isAr ? 'المرسل' : 'Sender'}</th>
                      <th className="px-4 py-3">{isAr ? 'المستقبل' : 'Recipient'}</th>
                      <th className="px-4 py-3">{isAr ? 'محتوى الرسالة' : 'Content Preview'}</th>
                      <th className="px-4 py-3">{isAr ? 'التاريخ والوقت' : 'Timestamp'}</th>
                      <th className="px-4 py-3">{isAr ? 'الحالة' : 'Status'}</th>
                      <th className="px-4 py-3 text-end">{isAr ? 'الإجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {chatLogs.map((m) => {
                      const id = Number(m.id);
                      const isDeleted = Number(m.deleted_by_admin) === 1;
                      const isGlobal = m.channel_type === 'global_group';

                      return (
                        <tr key={id} className={`hover:bg-slate-50/80 ${isDeleted ? 'bg-red-50/40 opacity-70' : ''}`}>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="space-y-1">
                              <span
                                className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                                  isGlobal ? 'bg-blue-50 text-[#3185D8] border border-blue-200' : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {isGlobal ? (isAr ? 'المجموعة العامة' : 'Global Group') : (isAr ? 'محادثة خاصة' : 'Direct')}
                              </span>
                              <p className="text-[10px] text-slate-400 uppercase font-mono-num">
                                {String(m.message_type || 'text')}
                              </p>
                            </div>
                          </td>

                          <td className="px-4 py-3">
                            <p className="font-bold text-[#173D6A]">{String(m.sender_name || 'User')}</p>
                            <p className="text-[10px] text-slate-400">{String(m.sender_email || '')}</p>
                            <span className="text-[9px] px-1.5 py-0.2 rounded-md bg-slate-100 text-slate-500">
                              {String(m.sender_role || '')}
                            </span>
                          </td>

                          <td className="px-4 py-3">
                            {isGlobal ? (
                              <span className="font-bold text-slate-500">
                                {isAr ? 'جميع مستخدمي المنصة' : 'All Platform Users'}
                              </span>
                            ) : (
                              <div>
                                <p className="font-bold text-[#173D6A]">{String(m.receiver_name || 'Recipient')}</p>
                                <p className="text-[10px] text-slate-400">{String(m.receiver_email || '')}</p>
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3 max-w-xs">
                            {m.message_type === 'image' && m.media_url ? (
                              <div className="flex items-center gap-2">
                                <img
                                  src={String(m.media_url)}
                                  alt="media"
                                  className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                                />
                                <span className="text-slate-500 text-[11px] truncate">{String(m.body || '[صورة]')}</span>
                              </div>
                            ) : m.message_type === 'voice' ? (
                              <div className="flex items-center gap-1.5 text-blue-700 font-semibold text-[11px]">
                                <Volume2 className="w-3.5 h-3.5" />
                                <span>
                                  {isAr
                                    ? `رسالة صوتية (${String(m.media_duration || 0)} ثانية)`
                                    : `Voice Note (${String(m.media_duration || 0)}s)`}
                                </span>
                              </div>
                            ) : (
                              <p className="text-slate-800 line-clamp-2 leading-relaxed">{String(m.body || '')}</p>
                            )}
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap text-slate-500 font-mono-num text-[11px]">
                            {String(m.created_at || '').slice(0, 16)}
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            {isDeleted ? (
                              <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-[10px]">
                                {isAr ? 'محذوفة بواسطة الإدارة' : 'Deleted by Admin'}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[10px]">
                                {isAr ? 'نشطة ومتاحة' : 'Active'}
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3 text-end whitespace-nowrap">
                            {!isDeleted && (
                              <button
                                type="button"
                                onClick={() => deleteChatMessage(id)}
                                className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{isAr ? 'حذف الرسالة' : 'Delete'}</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}

                    {chatLogs.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-center py-12 text-slate-400">
                          {isAr ? 'لا توجد رسائل مطابقة للبحث' : 'No messages matching the filter.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* LIVE AI & HUMAN CUSTOMER SUPPORT DESK */}
        {tab === 'support_chat' && (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-extrabold text-[#173D6A] flex items-center gap-2">
                  <MessageCircleHeart className="w-5 h-5 text-[#3185D8]" />
                  <span>{isAr ? 'دردشة فريق المنصة والدعم المباشر' : 'Platform AI & Live Human Support Desk'}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  {isAr
                    ? 'متابعة محادثات المساعد الذكي واستلام طلبات التحويل لخدمة العملاء البشرية والدخول المباشر للمحادثة.'
                    : 'Monitor AI assistant conversations, receive real-time human handoff alerts, and join live chats.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                  {isAr ? `بانتظار مسؤول: ${supportWaitingCount}` : `Waiting Human: ${supportWaitingCount}`}
                </span>
                <button
                  type="button"
                  onClick={() => loadSupportSessions()}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-[#173D6A] hover:bg-slate-50"
                >
                  {isAr ? 'تحديث القائمة' : 'Refresh'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left Pane: Sessions List */}
              <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[620px]">
                <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#173D6A]">
                    {isAr ? 'المحادثات النشطة' : 'Active Conversations'}
                  </span>
                  <span className="text-[11px] font-bold text-slate-500">{supportSessions.length}</span>
                </div>
                <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
                  {supportSessions.map((s) => {
                    const isSelected = selectedSupportId === s.id;
                    const roleLabel = isAr
                      ? s.visitorRole === 'student'
                        ? 'طالب'
                        : s.visitorRole === 'teacher'
                          ? 'معلم'
                          : s.visitorRole === 'parent'
                            ? 'ولي أمر'
                            : 'زائر'
                      : s.visitorRole;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        data-testid={`admin-support-session-${s.id}`}
                        onClick={() => loadSupportThread(s.id)}
                        className={`w-full text-start p-3.5 transition-colors space-y-1.5 ${
                          isSelected ? 'bg-[#3185D8]/10 border-s-4 border-[#3185D8]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-[#173D6A] truncate">
                            {s.visitorName || (isAr ? 'زائر المنصة' : 'Platform Visitor')}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                              s.status === 'waiting_human'
                                ? 'bg-amber-100 text-amber-800'
                                : s.status === 'human_active'
                                  ? 'bg-[#269B69]/15 text-[#269B69]'
                                  : s.status === 'closed'
                                    ? 'bg-slate-100 text-slate-500'
                                    : 'bg-[#3185D8]/10 text-[#3185D8]'
                            }`}
                          >
                            {getSupportChatStatusLabel(s.status, lang)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>{roleLabel}</span>
                          <span>
                            {isAr ? `${s.messageCount ?? 0} رسائل` : `${s.messageCount ?? 0} msgs`}
                          </span>
                        </div>
                        {s.handoffReason && (
                          <p className="text-[11px] text-amber-700 font-semibold truncate">{s.handoffReason}</p>
                        )}
                        {s.lastMessage && (
                          <p className="text-[11px] text-slate-600 line-clamp-1">{s.lastMessage}</p>
                        )}
                      </button>
                    );
                  })}
                  {supportSessions.length === 0 && (
                    <div className="p-8 text-center text-xs text-slate-400">
                      {isAr ? 'لا توجد محادثات دعم مسجلة حتى الآن.' : 'No support chat sessions yet.'}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Pane: Live Conversation Thread */}
              <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 flex flex-col h-[620px]">
                {!selectedSupportThread ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                    <Headset className="w-10 h-10 mb-2 text-slate-300" />
                    <p className="text-xs font-semibold">
                      {isAr ? 'اختر محادثة من القائمة لمتابعتها أو الدخول إليها.' : 'Select a conversation from the list to view or join.'}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-extrabold text-[#173D6A]">
                            {selectedSupportThread.session.visitorName}
                          </h3>
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold text-slate-600">
                            {getSupportChatStatusLabel(selectedSupportThread.session.status, lang)}
                          </span>
                        </div>
                        {selectedSupportThread.session.handoffReason && (
                          <p className="text-[11px] text-amber-700 font-semibold mt-0.5">
                            {selectedSupportThread.session.handoffReason}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedSupportThread.session.status !== 'human_active' &&
                          selectedSupportThread.session.status !== 'closed' && (
                            <button
                              type="button"
                              disabled={supportBusy}
                              data-testid="admin-join-support-btn"
                              onClick={() => void handleJoinSupportChat(selectedSupportThread.session.id)}
                              className="px-3.5 py-2 rounded-xl bg-[#269B69] text-white text-xs font-bold hover:bg-[#1f8358] disabled:opacity-50 flex items-center gap-1.5"
                            >
                              <Headset className="w-3.5 h-3.5" />
                              <span>{isAr ? 'انضمام للمحادثة كمسؤول' : 'Join Conversation as Human Agent'}</span>
                            </button>
                          )}
                        {selectedSupportThread.session.status === 'human_active' && (
                          <button
                            type="button"
                            disabled={supportBusy}
                            data-testid="admin-return-ai-btn"
                            onClick={() => void handleUpdateSupportStatus(selectedSupportThread.session.id, 'ai_active')}
                            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-[#173D6A] hover:bg-white disabled:opacity-50 flex items-center gap-1.5"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[#3185D8]" />
                            <span>{isAr ? 'إرجاع للذكاء الاصطناعي' : 'Return to AI'}</span>
                          </button>
                        )}
                        {selectedSupportThread.session.status !== 'closed' && (
                          <button
                            type="button"
                            disabled={supportBusy}
                            data-testid="admin-close-support-btn"
                            onClick={() => void handleUpdateSupportStatus(selectedSupportThread.session.id, 'closed')}
                            className="px-3 py-2 rounded-xl border border-red-200 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            {isAr ? 'إنهاء المحادثة' : 'Close'}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC]">
                      {(Array.isArray(selectedSupportThread.messages) ? selectedSupportThread.messages : []).map((m) => {
                        if (m.senderType === 'system') {
                          return (
                            <div key={m.id} className="text-center">
                              <span className="inline-block px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900">
                                {m.body}
                              </span>
                            </div>
                          );
                        }
                        const isStaffOrAi = m.senderType === 'admin' || m.senderType === 'ai';
                        return (
                          <div
                            key={m.id}
                            className={`flex flex-col ${isStaffOrAi ? 'items-end' : 'items-start'}`}
                          >
                            <span className="text-[10px] font-bold text-slate-500 mb-1 px-1">
                              {m.senderName}
                              {m.senderType === 'ai'
                                ? isAr
                                  ? ' • المساعد الذكي'
                                  : ' • AI Assistant'
                                : m.senderType === 'admin'
                                  ? isAr
                                    ? ' • خدمة العملاء'
                                    : ' • Human Support'
                                  : ''}
                            </span>
                            <div
                              className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                                m.senderType === 'admin'
                                  ? 'bg-[#173D6A] text-white'
                                  : m.senderType === 'ai'
                                    ? 'bg-[#3185D8] text-white'
                                    : 'bg-white border border-slate-200 text-[#173D6A]'
                              }`}
                            >
                              {m.body}
                            </div>
                          </div>
                        );
                      })}
                      <div ref={supportEndRef} />
                    </div>

                    <form
                      onSubmit={(e) => void handleSendAdminSupportMessage(e)}
                      className="p-3.5 border-t border-slate-100 bg-white flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={supportReplyInput}
                        onChange={(e) => setSupportReplyInput(e.target.value)}
                        data-testid="admin-support-reply-input"
                        placeholder={
                          isAr
                            ? 'اكتب ردك المباشر للمستخدم كمسؤول خدمة العملاء...'
                            : 'Type your direct human support reply...'
                        }
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#3185D8]/30"
                      />
                      <button
                        type="submit"
                        disabled={supportBusy || !supportReplyInput.trim()}
                        data-testid="admin-support-reply-send"
                        className="px-4 py-2.5 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102c4d] disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isAr ? 'إرسال' : 'Send'}</span>
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
