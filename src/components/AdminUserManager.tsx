import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { StatusText } from './NexoraBrand';
import { apiFetch } from '../lib/api';

export interface StageOption {
  id: number;
  nameEn: string;
  nameAr: string;
}

export interface GradeOption {
  id: number;
  stageId: number;
  nameEn: string;
  nameAr: string;
}

interface AdminUserManagerProps {
  mode: 'students' | 'teachers' | 'parents' | 'staff';
  lang: 'ar' | 'en';
  users: Array<Record<string, unknown>>;
  parentLinks: Array<Record<string, unknown>>;
  stages: StageOption[];
  grades: GradeOption[];
  adminRoles: string[];
  onReload: () => void;
  flash: (type: 'ok' | 'err', text: string) => void;
}

export function AdminUserManager({
  mode,
  lang,
  users,
  parentLinks,
  stages,
  grades,
  adminRoles,
  onReload,
  flash,
}: AdminUserManagerProps) {
  const isAr = lang === 'ar';
  const targetRole = mode === 'students' ? 'student' : mode === 'teachers' ? 'teacher' : mode === 'parents' ? 'parent' : 'admin';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending' | 'suspended'>('all');
  const [teacherVerFilter, setTeacherVerFilter] = useState<'all' | 'pending' | 'approved' | 'docs_requested' | 'rejected'>('all');

  // Create modal state
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    email: '',
    phone: '+2010',
    password: '',
    preferredLang: 'ar',
    subRole: adminRoles[0] || 'Super Admin',
    stageId: stages[0]?.id || 1,
    gradeId: grades[0]?.id || 1,
    studentCode: '',
    qualifications: '',
    experienceYears: 3,
    individualRate: 250,
    groupRate: 120,
    minRateLimit: 100,
    maxRateLimit: 1500,
    verificationStatus: 'approved',
    address: '',
  });
  const [creating, setCreating] = useState(false);

  // Edit user modal state
  const [editingUser, setEditingUser] = useState<Record<string, unknown> | null>(null);
  const [editForm, setEditForm] = useState<Record<string, unknown>>({});
  const [savingEdit, setSavingEdit] = useState(false);

  // Password modal state
  const [pwUser, setPwUser] = useState<Record<string, unknown> | null>(null);
  const [pwMode, setPwMode] = useState<'custom' | 'temp'>('custom');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeSessions, setRevokeSessions] = useState(true);
  const [generatedTempPw, setGeneratedTempPw] = useState<string | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  // Delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Balance credit/debit modal state
  const [balanceUser, setBalanceUser] = useState<Record<string, unknown> | null>(null);
  const [balanceDirection, setBalanceDirection] = useState<'credit' | 'debit'>('credit');
  const [balanceAmount, setBalanceAmount] = useState('');
  const [balanceReason, setBalanceReason] = useState('');
  const [savingBalance, setSavingBalance] = useState(false);

  // Parent-Student link state
  const [linkForm, setLinkForm] = useState({ parentId: '', studentId: '' });

  const roleUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => u.role === targetRole)
      .filter((u) => {
        if (statusFilter !== 'all' && u.status !== statusFilter) return false;
        if (mode === 'teachers' && teacherVerFilter !== 'all' && u.verificationStatus !== teacherVerFilter) return false;
        if (!q) return true;
        return (
          String(u.fullName || '').toLowerCase().includes(q) ||
          String(u.email || '').toLowerCase().includes(q) ||
          String(u.phone || '').toLowerCase().includes(q) ||
          String(u.studentCode || '').toLowerCase().includes(q) ||
          String(u.subRole || '').toLowerCase().includes(q)
        );
      });
  }, [users, targetRole, search, statusFilter, teacherVerFilter, mode]);

  const studentsList = useMemo(() => users.filter((u) => u.role === 'student'), [users]);
  const parentsList = useMemo(() => users.filter((u) => u.role === 'parent'), [users]);

  const openEditModal = (u: Record<string, unknown>) => {
    setEditingUser(u);
    setEditForm({
      fullName: String(u.fullName || ''),
      email: String(u.email || ''),
      phone: String(u.phone || ''),
      status: String(u.status || 'active'),
      preferredLang: String(u.preferredLang || 'ar'),
      whatsappConsent: Boolean(u.whatsappConsent),
      subRole: String(u.subRole || 'Super Admin'),
      // Student
      studentCode: String(u.studentCode || ''),
      stageId: Number(u.stageId || stages[0]?.id || 1),
      gradeId: Number(u.gradeId || grades[0]?.id || 1),
      bio: targetRole === 'student' ? String(u.studentBio || '') : String(u.teacherBio || ''),
      // Teacher
      qualifications: String(u.qualifications || ''),
      experienceYears: Number(u.experienceYears ?? 1),
      languages: String(u.teacherLanguages || 'Arabic, English'),
      individualRate: Number(u.individualRate ?? 250),
      groupRate: Number(u.groupRate ?? 120),
      lessonDurationMin: Number(u.lessonDurationMin ?? 60),
      minRateLimit: Number(u.minRateLimit ?? 100),
      maxRateLimit: Number(u.maxRateLimit ?? 1500),
      verificationStatus: String(u.verificationStatus || 'pending'),
      verificationNotes: String(u.verificationNotes || ''),
      // Parent
      address: String(u.parentAddress || ''),
    });
  };

  const openPasswordModal = (u: Record<string, unknown>) => {
    setPwUser(u);
    setPwMode('custom');
    setNewPassword('');
    setConfirmPassword('');
    setRevokeSessions(true);
    setGeneratedTempPw(null);
    setCopiedTemp(false);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          ...createForm,
          role: targetRole,
        }),
      });
      flash('ok', isAr ? 'تم إنشاء الحساب بنجاح.' : 'Account created successfully.');
      setShowCreate(false);
      setCreateForm((p) => ({ ...p, fullName: '', email: '', password: '', studentCode: '' }));
      onReload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر إنشاء الحساب.' : 'Failed to create account.');
    } finally {
      setCreating(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    try {
      await apiFetch(`/api/admin/users/${Number(editingUser.id)}`, {
        method: 'PUT',
        body: JSON.stringify(editForm),
      });
      flash('ok', isAr ? `تم تحديث بيانات ${String(editForm.fullName)} بنجاح.` : `Updated ${String(editForm.fullName)} successfully.`);
      setEditingUser(null);
      onReload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'فشل تحديث البيانات.' : 'Failed to update user.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwUser) return;
    if (pwMode === 'custom') {
      if (newPassword.length < 8) {
        flash('err', isAr ? 'كلمة المرور يجب أن لا تقل عن 8 أحرف.' : 'Password must be at least 8 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        flash('err', isAr ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
        return;
      }
    }
    setSavingPw(true);
    try {
      const res = await apiFetch<{ ok: boolean; temporaryPassword: string | null }>(`/api/admin/users/${Number(pwUser.id)}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({
          newPassword: pwMode === 'custom' ? newPassword : undefined,
          generateTemporary: pwMode === 'temp',
          revokeSessions,
        }),
      });
      if (pwMode === 'temp' && res.temporaryPassword) {
        setGeneratedTempPw(res.temporaryPassword);
        flash('ok', isAr ? 'تم توليد كلمة مرور مؤقتة وإعادة تعيين الحساب.' : 'Temporary password generated and saved.');
      } else {
        flash('ok', isAr ? 'تم تغيير كلمة المرور بنجاح.' : 'Password updated successfully.');
        setPwUser(null);
      }
      onReload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر تحديث كلمة المرور.' : 'Password reset failed.');
    } finally {
      setSavingPw(false);
    }
  };

  const handleToggleStatus = async (u: Record<string, unknown>) => {
    const nextStatus = u.status === 'suspended' ? 'active' : 'suspended';
    try {
      await apiFetch(`/api/admin/users/${Number(u.id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      flash('ok', isAr ? 'تم تحديث حالة الحساب.' : `User status updated to ${nextStatus}.`);
      onReload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleQuickTeacherVerify = async (teacherId: number, decision: 'approved' | 'docs_requested' | 'rejected') => {
    try {
      await apiFetch(`/api/admin/teachers/${teacherId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      flash('ok', isAr ? 'تم تحديث اعتماد المعلم.' : `Teacher marked ${decision}.`);
      onReload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  const handleDeleteUser = async (userId: number) => {
    try {
      await apiFetch(`/api/admin/users/${userId}`, { method: 'DELETE' });
      flash('ok', isAr ? 'تم حذف الحساب بنجاح.' : 'Account deleted.');
      setConfirmDeleteId(null);
      onReload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر حذف الحساب.' : 'Unable to delete user.');
      setConfirmDeleteId(null);
    }
  };

  const openBalanceModal = (u: Record<string, unknown>) => {
    setBalanceUser(u);
    setBalanceDirection('credit');
    setBalanceAmount('');
    setBalanceReason('');
  };

  const handleBalanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!balanceUser) return;
    const numericAmount = Number(balanceAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      flash('err', isAr ? 'يرجى إدخال مبلغ صحيح أكبر من صفر.' : 'Please enter a valid positive amount.');
      return;
    }
    setSavingBalance(true);
    try {
      const res = await apiFetch<{ ok: boolean; balanceBefore: number; balanceAfter: number }>(
        `/api/admin/users/${Number(balanceUser.id)}/balance`,
        {
          method: 'POST',
          body: JSON.stringify({
            direction: balanceDirection,
            amount: numericAmount,
            reason: balanceReason.trim(),
          }),
        }
      );
      flash(
        'ok',
        isAr
          ? `تم ${balanceDirection === 'credit' ? 'إضافة' : 'خصم'} ${numericAmount.toFixed(2)} ج.م بنجاح. الرصيد الحالي: ${res.balanceAfter.toFixed(2)} ج.م.`
          : `Successfully ${balanceDirection === 'credit' ? 'credited' : 'deducted'} ${numericAmount.toFixed(2)} EGP. New balance: ${res.balanceAfter.toFixed(2)} EGP.`
      );
      setBalanceUser(null);
      onReload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : isAr ? 'تعذر تعديل الرصيد.' : 'Balance adjustment failed.');
    } finally {
      setSavingBalance(false);
    }
  };

  const handleCreateParentLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkForm.parentId || !linkForm.studentId) return;
    try {
      await apiFetch('/api/admin/parent-links', {
        method: 'POST',
        body: JSON.stringify({ parentId: Number(linkForm.parentId), studentId: Number(linkForm.studentId) }),
      });
      flash('ok', isAr ? 'تم ربط ولي الأمر بالطالب بنجاح.' : 'Parent linked to student.');
      setLinkForm({ parentId: '', studentId: '' });
      onReload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to create link.');
    }
  };

  const sectionTitle =
    mode === 'students'
      ? isAr
        ? 'إدارة حسابات الطلاب'
        : 'Students Management'
      : mode === 'teachers'
        ? isAr
          ? 'إدارة واعتماد المعلمين'
          : 'Teachers Management & Verification'
        : mode === 'parents'
          ? isAr
            ? 'إدارة أولياء الأمور وربط الأبناء'
            : 'Parents & Family Links Management'
          : isAr
            ? 'إدارة الموظفين وصلاحيات الإدارة'
            : 'Admin Staff & Passwords';

  const filteredCreateGrades = grades.filter((g) => g.stageId === Number(createForm.stageId));
  const filteredEditGrades = grades.filter((g) => g.stageId === Number(editForm.stageId));

  return (
    <div className="space-y-6">
      {/* Section Header & Search Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#173D6A]">{sectionTitle}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAr
                ? `إجمالي الحسابات في هذا القسم: ${roleUsers.length} — تحكم كامل في تعديل البيانات، تغيير/إعادة تعيين كلمات المرور، والحالة.`
                : `Showing ${roleUsers.length} accounts — full independent control over profiles, passwords, resets, and account status.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-4 py-2.5 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102c4d] inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>
              {mode === 'students'
                ? isAr
                  ? 'إضافة طالب جديد'
                  : 'Add Student'
                : mode === 'teachers'
                  ? isAr
                    ? 'إضافة معلم جديد'
                    : 'Add Teacher'
                  : mode === 'parents'
                    ? isAr
                      ? 'إضافة ولي أمر جديد'
                      : 'Add Parent'
                    : isAr
                      ? 'إضافة مشرف إداري'
                      : 'Add Admin Staff'}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isAr
                  ? 'ابحث بالاسم أو البريد أو الهاتف أو كود الطالب...'
                  : 'Search by name, email, phone, or student code...'
              }
              className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#3185D8]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-semibold"
          >
            <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
            <option value="active">{isAr ? 'نشط' : 'Active'}</option>
            <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
            <option value="suspended">{isAr ? 'موقوف' : 'Suspended'}</option>
          </select>

          {mode === 'teachers' && (
            <select
              value={teacherVerFilter}
              onChange={(e) => setTeacherVerFilter(e.target.value as typeof teacherVerFilter)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white font-semibold"
            >
              <option value="all">{isAr ? 'كل حالات الاعتماد' : 'All Verifications'}</option>
              <option value="pending">{isAr ? 'بانتظار الاعتماد' : 'Pending Verification'}</option>
              <option value="approved">{isAr ? 'معتمد' : 'Approved'}</option>
              <option value="docs_requested">{isAr ? 'مطلوب مستندات' : 'Docs Requested'}</option>
              <option value="rejected">{isAr ? 'مرفوض' : 'Rejected'}</option>
            </select>
          )}
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 overflow-x-auto">
        {roleUsers.length === 0 ? (
          <p className="text-center py-8 text-xs text-slate-500">
            {isAr ? 'لا توجد حسابات مطابقة للبحث الحالي.' : 'No accounts match the current filter.'}
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 text-start">{isAr ? 'الاسم والبريد' : 'Name & Email'}</th>
                <th className="py-2.5 text-start">{isAr ? 'الهاتف' : 'Phone'}</th>
                {mode === 'students' && <th className="py-2.5 text-start">{isAr ? 'كود الطالب والمرحلة' : 'Code & Stage'}</th>}
                {mode === 'teachers' && <th className="py-2.5 text-start">{isAr ? 'المؤهل والأسعار والاعتماد' : 'Profile, Rates & Verification'}</th>}
                {mode === 'parents' && <th className="py-2.5 text-start">{isAr ? 'العنوان' : 'Address'}</th>}
                {mode === 'staff' && <th className="py-2.5 text-start">{isAr ? 'الدور الإداري' : 'RBAC Sub-Role'}</th>}
                <th className="py-2.5 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                <th className="py-2.5 text-end">{isAr ? 'التحكم الكامل' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {roleUsers.map((u) => {
                const uid = Number(u.id);
                const isSuspended = u.status === 'suspended';
                return (
                  <tr key={uid} className="border-b border-slate-100 hover:bg-[#F8FAFC]">
                    <td className="py-3 pe-3">
                      <p className="font-bold text-[#173D6A]">{String(u.fullName)}</p>
                      <p className="text-[11px] text-slate-500">{String(u.email)}</p>
                    </td>
                    <td className="py-3 pe-3 font-mono-num text-slate-600">
                      <span dir="ltr" className="inline-block">
                        {String(u.phone || '—')}
                      </span>
                    </td>

                    {mode === 'students' && (
                      <td className="py-3 pe-3">
                        <p className="font-mono-num font-bold text-[#3185D8]">{String(u.studentCode || '—')}</p>
                        <p className="text-[11px] text-slate-500">
                          {isAr
                            ? `${String(u.stageNameAr || '')} · ${String(u.gradeNameAr || '')}`
                            : `${String(u.stageNameEn || '')} · ${String(u.gradeNameEn || '')}`}
                        </p>
                        <p className="text-[11px] font-mono-num font-bold text-[#269B69] mt-0.5">
                          {isAr
                            ? `المحفظة: ${Number(u.studentWalletBalance || 0).toFixed(2)} ج.م · ${Number(u.pointsBalance || 0)} نقطة`
                            : `Wallet: ${Number(u.studentWalletBalance || 0).toFixed(2)} EGP · ${Number(u.pointsBalance || 0)} pts`}
                        </p>
                      </td>
                    )}

                    {mode === 'teachers' && (
                      <td className="py-3 pe-3 space-y-1">
                        <p className="font-semibold text-[#173D6A]">{String(u.qualifications || '—')}</p>
                        <p className="text-[11px] text-slate-500 font-mono-num">
                          {Number(u.individualRate || 0)} / {Number(u.groupRate || 0)} {isAr ? 'ج.م' : 'EGP'} ·{' '}
                          {Number(u.experienceYears || 0)} {isAr ? 'سنوات' : 'yrs'}
                        </p>
                        <p className="text-[11px] font-mono-num font-bold text-[#269B69]">
                          {isAr
                            ? `الرصيد المتاح: ${Number(u.teacherAvailableBalance || 0).toFixed(2)} ج.م`
                            : `Available: ${Number(u.teacherAvailableBalance || 0).toFixed(2)} EGP`}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <StatusText
                            status={
                              u.verificationStatus === 'approved'
                                ? 'success'
                                : u.verificationStatus === 'rejected'
                                  ? 'danger'
                                  : 'warning'
                            }
                            label={String(u.verificationStatus || 'pending').toUpperCase()}
                          />
                          {u.verificationStatus !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => void handleQuickTeacherVerify(uid, 'approved')}
                              className="px-2 py-0.5 rounded bg-[#269B69] text-white text-[10px] font-bold"
                            >
                              {isAr ? 'اعتماد فوري' : 'Approve'}
                            </button>
                          )}
                        </div>
                      </td>
                    )}

                    {mode === 'parents' && (
                      <td className="py-3 pe-3 text-slate-600">{String(u.parentAddress || '—')}</td>
                    )}

                    {mode === 'staff' && (
                      <td className="py-3 pe-3">
                        <span className="px-2 py-0.5 rounded bg-[#173D6A]/10 text-[#173D6A] font-bold">
                          {String(u.subRole || 'Super Admin')}
                        </span>
                      </td>
                    )}

                    <td className="py-3 pe-3">
                      <StatusText
                        status={u.status === 'active' ? 'success' : u.status === 'suspended' ? 'danger' : 'warning'}
                        label={
                          isAr
                            ? u.status === 'active'
                              ? 'نشط'
                              : u.status === 'suspended'
                                ? 'موقوف'
                                : 'قيد المراجعة'
                            : String(u.status).toUpperCase()
                        }
                      />
                    </td>

                    <td className="py-3 text-end">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {(mode === 'students' || mode === 'teachers') && (
                          <button
                            type="button"
                            data-testid={`balance-btn-${uid}`}
                            onClick={() => openBalanceModal(u)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold hover:bg-emerald-100 inline-flex items-center gap-1"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            <span>{isAr ? 'الرصيد' : 'Balance'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#F4F8FE] border border-blue-100 text-[#173D6A] font-semibold hover:bg-blue-100/60 inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isAr ? 'تعديل' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openPasswordModal(u)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold hover:bg-amber-100 inline-flex items-center gap-1"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{isAr ? 'كلمة المرور' : 'Password'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(u)}
                          className={`px-2.5 py-1.5 rounded-lg border font-semibold inline-flex items-center gap-1 ${
                            isSuspended
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {isSuspended ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                          <span>{isSuspended ? (isAr ? 'تفعيل' : 'Activate') : isAr ? 'تعليق' : 'Suspend'}</span>
                        </button>

                        {confirmDeleteId === uid ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteUser(uid)}
                              className="px-2 py-1.5 rounded-lg bg-red-600 text-white font-bold"
                            >
                              {isAr ? 'تأكيد الحذف' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 rounded-lg border border-slate-200 text-slate-600"
                            >
                              {isAr ? 'إلغاء' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(uid)}
                            aria-label={isAr ? `حذف ${String(u.fullName)}` : `Delete ${String(u.fullName)}`}
                            className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Parent-Student Link Management (Parents tab only) */}
      {mode === 'parents' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#3185D8]" />
            <h3 className="text-base font-bold text-[#173D6A]">
              {isAr ? 'إدارة ربط أولياء الأمور بالطلاب' : 'Parent–Student Relationship Links'}
            </h3>
          </div>

          <form onSubmit={handleCreateParentLink} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <select
              required
              value={linkForm.parentId}
              onChange={(e) => setLinkForm({ ...linkForm, parentId: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
            >
              <option value="">{isAr ? 'اختر ولي الأمر...' : 'Select Parent...'}</option>
              {parentsList.map((p) => (
                <option key={String(p.id)} value={String(p.id)}>
                  {String(p.fullName)} ({String(p.email)})
                </option>
              ))}
            </select>
            <select
              required
              value={linkForm.studentId}
              onChange={(e) => setLinkForm({ ...linkForm, studentId: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
            >
              <option value="">{isAr ? 'اختر الطالب...' : 'Select Student...'}</option>
              {studentsList.map((s) => (
                <option key={String(s.id)} value={String(s.id)}>
                  {String(s.fullName)} ({String(s.studentCode || s.email)})
                </option>
              ))}
            </select>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#269B69] text-white font-bold">
              {isAr ? 'ربط مباشر ومعتمد' : 'Create Verified Link'}
            </button>
          </form>

          <div className="space-y-2 text-xs">
            {parentLinks.map((lnk) => {
              const lid = Number(lnk.id);
              return (
                <div key={lid} className="p-3 rounded-xl bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#173D6A]">
                      {String(lnk.parent_name)} ⇄ {String(lnk.student_name)} ({String(lnk.student_code)})
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {String(lnk.parent_email || '')} · {String(lnk.status).toUpperCase()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {lnk.status !== 'verified' && (
                      <button
                        type="button"
                        onClick={() =>
                          void apiFetch(`/api/admin/parent-links/${lid}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'verified' }),
                          }).then(() => {
                            flash('ok', isAr ? 'تم توثيق الرابط.' : 'Link verified.');
                            onReload();
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#269B69] text-white font-semibold"
                      >
                        {isAr ? 'اعتماد الربط' : 'Verify'}
                      </button>
                    )}
                    {lnk.status !== 'unlinked' && (
                      <button
                        type="button"
                        onClick={() =>
                          void apiFetch(`/api/admin/parent-links/${lid}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'unlinked' }),
                          }).then(() => {
                            flash('ok', isAr ? 'تم فك الربط.' : 'Link removed.');
                            onReload();
                          })
                        }
                        className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold"
                      >
                        {isAr ? 'فك الربط' : 'Unlink'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CREATE MODAL */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-2xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-[#173D6A]">
                {mode === 'students'
                  ? isAr
                    ? 'إضافة حساب طالب جديد'
                    : 'Create New Student'
                  : mode === 'teachers'
                    ? isAr
                      ? 'إضافة حساب معلم جديد'
                      : 'Create New Teacher'
                    : mode === 'parents'
                      ? isAr
                        ? 'إضافة حساب ولي أمر جديد'
                        : 'Create New Parent'
                      : isAr
                        ? 'إضافة مشرف إداري جديد'
                        : 'Create Admin Staff'}
              </h3>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الاسم الكامل' : 'Full Name'}</label>
                  <input
                    type="text"
                    required
                    value={createForm.fullName}
                    onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'البريد الإلكتروني' : 'Email'}</label>
                  <input
                    type="email"
                    required
                    value={createForm.email}
                    onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'رقم الهاتف' : 'Phone'}</label>
                  <input
                    type="tel"
                    value={createForm.phone}
                    onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isAr ? 'كلمة المرور (8 أحرف فأكثر)' : 'Password (min 8 chars)'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={createForm.password}
                    onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              {mode === 'students' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#F5F7FA]">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'المرحلة الدراسية' : 'Stage'}</label>
                    <select
                      value={createForm.stageId}
                      onChange={(e) => {
                        const nextStageId = Number(e.target.value);
                        const firstGrade = grades.find((g) => g.stageId === nextStageId);
                        setCreateForm({
                          ...createForm,
                          stageId: nextStageId,
                          gradeId: firstGrade ? firstGrade.id : createForm.gradeId,
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      {stages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {isAr ? st.nameAr : st.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الصف الدراسي' : 'Grade'}</label>
                    <select
                      value={createForm.gradeId}
                      onChange={(e) => setCreateForm({ ...createForm, gradeId: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      {filteredCreateGrades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {isAr ? g.nameAr : g.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {mode === 'teachers' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#F5F7FA]">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'المؤهلات العلمية' : 'Qualifications'}</label>
                    <input
                      type="text"
                      value={createForm.qualifications}
                      onChange={(e) => setCreateForm({ ...createForm, qualifications: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'سعر الحصة الفردية (ج.م)' : 'Individual Rate (EGP)'}</label>
                    <input
                      type="number"
                      value={createForm.individualRate}
                      onChange={(e) => setCreateForm({ ...createForm, individualRate: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'سعر الحصة الجماعية (ج.م)' : 'Group Rate (EGP)'}</label>
                    <input
                      type="number"
                      value={createForm.groupRate}
                      onChange={(e) => setCreateForm({ ...createForm, groupRate: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-num"
                    />
                  </div>
                </div>
              )}

              {mode === 'parents' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'العنوان / المدينة' : 'Address'}</label>
                  <input
                    type="text"
                    value={createForm.address}
                    onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              )}

              {mode === 'staff' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الصلاحية / الدور الإداري' : 'Admin Sub-Role'}</label>
                  <select
                    value={createForm.subRole}
                    onChange={(e) => setCreateForm({ ...createForm, subRole: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {adminRoles.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-600"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-xl bg-[#173D6A] text-white font-bold disabled:opacity-60"
                >
                  {creating ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : isAr ? 'إنشاء الحساب' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FULL EDIT USER MODAL */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-6 space-y-4 shadow-2xl my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-[#173D6A]">
                  {isAr ? `تعديل بيانات: ${String(editingUser.fullName)}` : `Edit Account: ${String(editingUser.fullName)}`}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {String(editingUser.role).toUpperCase()} · #{String(editingUser.id)}
                </p>
              </div>
              <button type="button" onClick={() => setEditingUser(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الاسم الكامل' : 'Full Name'}</label>
                  <input
                    type="text"
                    required
                    value={String(editForm.fullName || '')}
                    onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'البريد الإلكتروني' : 'Email'}</label>
                  <input
                    type="email"
                    required
                    value={String(editForm.email || '')}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'رقم الهاتف / واتساب' : 'Phone'}</label>
                  <input
                    type="tel"
                    value={String(editForm.phone || '')}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'حالة الحساب' : 'Account Status'}</label>
                    <select
                      value={String(editForm.status || 'active')}
                      onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="active">{isAr ? 'نشط' : 'Active'}</option>
                      <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
                      <option value="suspended">{isAr ? 'موقوف' : 'Suspended'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'اللغة المفضلة' : 'Language'}</label>
                    <select
                      value={String(editForm.preferredLang || 'ar')}
                      onChange={(e) => setEditForm({ ...editForm, preferredLang: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="ar">{isAr ? 'العربية' : 'Arabic'}</option>
                      <option value="en">{isAr ? 'الإنجليزية' : 'English'}</option>
                    </select>
                  </div>
                </div>
              </div>

              {editingUser.role === 'student' && (
                <div className="p-4 rounded-xl bg-[#F5F7FA] border border-slate-200 space-y-3">
                  <p className="font-bold text-[#173D6A]">{isAr ? 'بيانات الطالب الدراسية' : 'Student Academic Details'}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'كود الطالب' : 'Student Code'}</label>
                      <input
                        type="text"
                        required
                        value={String(editForm.studentCode || '')}
                        onChange={(e) => setEditForm({ ...editForm, studentCode: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'المرحلة الدراسية' : 'Stage'}</label>
                      <select
                        value={Number(editForm.stageId || 1)}
                        onChange={(e) => {
                          const nextStageId = Number(e.target.value);
                          const firstGrade = grades.find((g) => g.stageId === nextStageId);
                          setEditForm({
                            ...editForm,
                            stageId: nextStageId,
                            gradeId: firstGrade ? firstGrade.id : editForm.gradeId,
                          });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      >
                        {stages.map((st) => (
                          <option key={st.id} value={st.id}>
                            {isAr ? st.nameAr : st.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الصف الدراسي' : 'Grade'}</label>
                      <select
                        value={Number(editForm.gradeId || 1)}
                        onChange={(e) => setEditForm({ ...editForm, gradeId: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      >
                        {filteredEditGrades.map((g) => (
                          <option key={g.id} value={g.id}>
                            {isAr ? g.nameAr : g.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'ملاحظات / نبذة الطالب' : 'Student Bio / Notes'}</label>
                    <textarea
                      rows={2}
                      value={String(editForm.bio || '')}
                      onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                  </div>
                </div>
              )}

              {editingUser.role === 'teacher' && (
                <div className="p-4 rounded-xl bg-[#F5F7FA] border border-slate-200 space-y-3">
                  <p className="font-bold text-[#173D6A]">{isAr ? 'بيانات المعلم والأسعار والاعتماد' : 'Teacher Profile, Rates & Verification'}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'المؤهلات العلمية' : 'Qualifications'}</label>
                      <input
                        type="text"
                        value={String(editForm.qualifications || '')}
                        onChange={(e) => setEditForm({ ...editForm, qualifications: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'حالة الاعتماد' : 'Verification Status'}</label>
                      <select
                        value={String(editForm.verificationStatus || 'pending')}
                        onChange={(e) => setEditForm({ ...editForm, verificationStatus: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      >
                        <option value="approved">{isAr ? 'معتمد' : 'Approved'}</option>
                        <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
                        <option value="docs_requested">{isAr ? 'مطلوب مستندات' : 'Docs Requested'}</option>
                        <option value="rejected">{isAr ? 'مرفوض' : 'Rejected'}</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الحصة الفردية' : 'Individual Rate'}</label>
                      <input
                        type="number"
                        value={Number(editForm.individualRate ?? 250)}
                        onChange={(e) => setEditForm({ ...editForm, individualRate: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الحصة الجماعية' : 'Group Rate'}</label>
                      <input
                        type="number"
                        value={Number(editForm.groupRate ?? 120)}
                        onChange={(e) => setEditForm({ ...editForm, groupRate: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الحد الأدنى' : 'Min Cap'}</label>
                      <input
                        type="number"
                        value={Number(editForm.minRateLimit ?? 100)}
                        onChange={(e) => setEditForm({ ...editForm, minRateLimit: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الحد الأقصى' : 'Max Cap'}</label>
                      <input
                        type="number"
                        value={Number(editForm.maxRateLimit ?? 1500)}
                        onChange={(e) => setEditForm({ ...editForm, maxRateLimit: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-num"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'سنوات الخبرة' : 'Experience Years'}</label>
                      <input
                        type="number"
                        min={0}
                        value={Number(editForm.experienceYears ?? 1)}
                        onChange={(e) => setEditForm({ ...editForm, experienceYears: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'لغات التدريس' : 'Languages'}</label>
                      <input
                        type="text"
                        value={String(editForm.languages || '')}
                        onChange={(e) => setEditForm({ ...editForm, languages: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'النبذة التعريفية' : 'Biography'}</label>
                    <textarea
                      rows={2}
                      value={String(editForm.bio || '')}
                      onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'ملاحظات المراجعة الإدارية' : 'Verification Notes'}</label>
                    <input
                      type="text"
                      value={String(editForm.verificationNotes || '')}
                      onChange={(e) => setEditForm({ ...editForm, verificationNotes: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                  </div>
                </div>
              )}

              {editingUser.role === 'parent' && (
                <div className="p-4 rounded-xl bg-[#F5F7FA] border border-slate-200">
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'العنوان / المدينة' : 'Address'}</label>
                  <input
                    type="text"
                    value={String(editForm.address || '')}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
              )}

              {editingUser.role === 'admin' && (
                <div className="p-4 rounded-xl bg-[#F5F7FA] border border-slate-200">
                  <label className="block font-semibold text-slate-700 mb-1">{isAr ? 'الدور الإداري (RBAC)' : 'Admin Sub-Role'}</label>
                  <select
                    value={String(editForm.subRole || 'Super Admin')}
                    onChange={(e) => setEditForm({ ...editForm, subRole: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {adminRoles.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-600"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-xl bg-[#269B69] text-white font-bold disabled:opacity-60"
                >
                  {savingEdit ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : isAr ? 'حفظ التعديلات' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PASSWORD CHANGE & RESET MODAL */}
      {pwUser && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-600" />
                <div>
                  <h3 className="text-base font-bold text-[#173D6A]">
                    {isAr ? 'إدارة كلمة المرور وإعادة التعيين' : 'Password & Reset Controls'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {String(pwUser.fullName)} ({String(pwUser.email)})
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setPwUser(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setPwMode('custom');
                  setGeneratedTempPw(null);
                }}
                className={`py-2 px-3 rounded-xl border font-bold ${
                  pwMode === 'custom' ? 'bg-[#173D6A] text-white border-[#173D6A]' : 'bg-[#F5F7FA] text-slate-700 border-slate-200'
                }`}
              >
                {isAr ? 'تعيين كلمة مرور محددة' : 'Set Custom Password'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPwMode('temp');
                  setGeneratedTempPw(null);
                }}
                className={`py-2 px-3 rounded-xl border font-bold ${
                  pwMode === 'temp' ? 'bg-[#173D6A] text-white border-[#173D6A]' : 'bg-[#F5F7FA] text-slate-700 border-slate-200'
                }`}
              >
                {isAr ? 'توليد كلمة مرور مؤقتة' : 'Generate Temp Password'}
              </button>
            </div>

            <form onSubmit={handlePasswordSubmit} className="space-y-3 text-xs">
              {pwMode === 'custom' ? (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {isAr ? 'كلمة المرور الجديدة (8 أحرف فأكثر)' : 'New Password (min 8 chars)'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {isAr ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                </>
              ) : (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-amber-900">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <p>
                      {isAr
                        ? 'سيتم توليد كلمة مرور عشوائية آمنة وحفظها مشفرة فوراً، وستظهر لك لمرة واحدة لنسخها وإرسالها للمستخدم.'
                        : 'A cryptographically random temporary password will be saved (hashed) and displayed once for you to share.'}
                    </p>
                  </div>
                  {generatedTempPw && (
                    <div className="mt-2 p-2.5 rounded-lg bg-white border border-amber-300 flex items-center justify-between gap-2">
                      <code className="font-mono-num text-sm font-black text-[#173D6A] select-all">{generatedTempPw}</code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(generatedTempPw);
                          setCopiedTemp(true);
                        }}
                        className="px-2.5 py-1 rounded bg-[#173D6A] text-white font-semibold inline-flex items-center gap-1"
                      >
                        {copiedTemp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedTemp ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <label className="flex items-center gap-2 text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={revokeSessions}
                  onChange={(e) => setRevokeSessions(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>
                  {isAr
                    ? 'تسجيل خروج جميع الجلسات النشطة لهذا الحساب فوراً'
                    : 'Revoke all active login sessions for this user immediately'}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPwUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-600"
                >
                  {generatedTempPw ? (isAr ? 'إغلاق' : 'Close') : isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingPw}
                  className="px-5 py-2 rounded-xl bg-amber-600 text-white font-bold hover:bg-amber-700 disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {savingPw
                      ? isAr
                        ? 'جارٍ التنفيذ...'
                        : 'Applying...'
                      : pwMode === 'temp'
                        ? isAr
                          ? 'توليد كلمة مرور مؤقتة'
                          : 'Reset & Generate Temp Password'
                        : isAr
                          ? 'حفظ كلمة المرور الجديدة'
                          : 'Update Password'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BALANCE CREDIT / DEDUCT MODAL */}
      {balanceUser && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-[#269B69]" />
                <div>
                  <h3 className="text-base font-bold text-[#173D6A]">
                    {isAr ? 'إضافة أو خصم رصيد المحفظة' : 'Credit or Deduct Account Balance'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {String(balanceUser.fullName)} ({balanceUser.role === 'student' ? (isAr ? 'طالب' : 'Student') : (isAr ? 'معلم' : 'Teacher')})
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setBalanceUser(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200 text-xs flex items-center justify-between">
              <span className="font-semibold text-slate-600">
                {isAr ? 'الرصيد الحالي:' : 'Current Balance:'}
              </span>
              <span className="font-mono-num text-sm font-extrabold text-[#173D6A]">
                {balanceUser.role === 'student'
                  ? Number(balanceUser.studentWalletBalance || 0).toFixed(2)
                  : Number(balanceUser.teacherAvailableBalance || 0).toFixed(2)}{' '}
                {isAr ? 'ج.م' : 'EGP'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setBalanceDirection('credit')}
                className={`py-2 px-3 rounded-xl border font-bold ${
                  balanceDirection === 'credit'
                    ? 'bg-[#269B69] text-white border-[#269B69]'
                    : 'bg-[#F5F7FA] text-slate-700 border-slate-200'
                }`}
              >
                {isAr ? 'إضافة رصيد (+)' : 'Add Credit (+)'}
              </button>
              <button
                type="button"
                onClick={() => setBalanceDirection('debit')}
                className={`py-2 px-3 rounded-xl border font-bold ${
                  balanceDirection === 'debit'
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-[#F5F7FA] text-slate-700 border-slate-200'
                }`}
              >
                {isAr ? 'خصم رصيد (-)' : 'Deduct Balance (-)'}
              </button>
            </div>

            <form onSubmit={handleBalanceSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isAr ? 'المبلغ (ج.م)' : 'Amount (EGP)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={balanceAmount}
                  onChange={(e) => setBalanceAmount(e.target.value)}
                  placeholder="100.00"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isAr ? 'السبب / الملاحظة الإدارية' : 'Adjustment Reason'}
                </label>
                <input
                  type="text"
                  required
                  value={balanceReason}
                  onChange={(e) => setBalanceReason(e.target.value)}
                  placeholder={isAr ? 'مكافأة أو تسوية رصيد...' : 'Bonus credit or balance settlement...'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBalanceUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-600"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingBalance}
                  className={`px-5 py-2 rounded-xl text-white font-bold disabled:opacity-60 ${
                    balanceDirection === 'credit' ? 'bg-[#269B69] hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {savingBalance
                    ? isAr ? 'جارٍ التنفيذ...' : 'Applying...'
                    : balanceDirection === 'credit'
                      ? isAr ? 'تأكيد الإضافة' : 'Confirm Credit'
                      : isAr ? 'تأكيد الخصم' : 'Confirm Deduction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
