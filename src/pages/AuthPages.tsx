import React, { useEffect, useState } from 'react';
import { BookOpen, GraduationCap, Shield, Sparkles, Users } from 'lucide-react';
import { NexoraLogo } from '../components/NexoraBrand';
import { useApp } from '../contexts/AppContext';
import { apiFetch, setAuthToken } from '../lib/api';
import type { Grade, Stage, Subject, UserRole } from '../types/nexora';

export function LoginPage() {
  const { lang, setLang, navigate, refreshUser } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [recoverMode, setRecoverMode] = useState(false);
  const [recoverMsg, setRecoverMsg] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; role: UserRole; redirectTo: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      await refreshUser();
      navigate(res.redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : (lang === 'ar' ? 'تعذر تسجيل الدخول.' : 'Login failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoverMsg('');
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/recover', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setRecoverMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : (lang === 'ar' ? 'فشل طلب الاستعادة.' : 'Recovery request failed.'));
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center py-12 px-4 sm:px-6" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="max-w-md w-full mx-auto">
        <div className="flex items-center justify-end mb-6">
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
            className="text-xs font-semibold text-[#173D6A] border border-slate-200 bg-white rounded-lg px-2.5 py-1.5"
          >
            {lang === 'ar' ? 'الإنجليزية' : 'Arabic'}
          </button>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
          <div className="mb-6">
            <NexoraLogo />
            <h1 className="text-2xl font-bold text-[#173D6A] mt-4">
              {recoverMode
                ? lang === 'ar'
                  ? 'استعادة كلمة المرور'
                  : 'Password Recovery'
                : lang === 'ar'
                  ? 'تسجيل الدخول إلى نيكسورا'
                  : 'Sign In to NEXORA'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {lang === 'ar'
                ? 'سيتم توجيهك تلقائياً إلى تطبيقك الخاص (طالب / معلم / ولي أمر).'
                : 'You will be redirected to your dedicated Student, Teacher, or Parent application.'}
            </p>
          </div>

          {recoverMode ? (
            <form onSubmit={handleRecover} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'البريد الإلكتروني' : 'Registered Email'}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              {recoverMsg && <p className="text-xs font-medium text-[#269B69] bg-[#269B69]/10 p-3 rounded-xl">{recoverMsg}</p>}
              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-[#173D6A] text-white text-sm font-semibold hover:bg-[#102c4d]"
              >
                {lang === 'ar' ? 'إرسال رابط الاستعادة' : 'Send Recovery Instructions'}
              </button>
              <button
                type="button"
                onClick={() => setRecoverMode(false)}
                className="w-full py-2 text-xs font-semibold text-[#3185D8]"
              >
                {lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
              </button>
            </form>
          ) : (
            <>
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@nexora.edu"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8]"
                  />
                </div>
                {error && <p className="text-xs font-medium text-red-700 bg-red-50 p-3 rounded-xl">{error}</p>}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-xl bg-[#173D6A] text-white text-sm font-semibold hover:bg-[#102c4d] transition-colors disabled:opacity-60"
                >
                  {submitting
                    ? lang === 'ar'
                      ? 'جارٍ التحقق...'
                      : 'Signing In...'
                    : lang === 'ar'
                      ? 'تسجيل الدخول'
                      : 'Sign In'}
                </button>
              </form>

              <div className="mt-4 flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => setRecoverMode(true)}
                  className="text-slate-600 hover:text-[#173D6A] font-medium"
                >
                  {lang === 'ar' ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/register')}
                  className="text-[#3185D8] font-semibold hover:underline"
                >
                  {lang === 'ar' ? 'إنشاء حساب جديد' : 'Create an account'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { lang, setLang, navigate, refreshUser } = useApp();
  const [role, setRole] = useState<'student' | 'teacher' | 'parent'>('student');
  const [stages, setStages] = useState<Stage[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const [form, setForm] = useState(() => {
    const initialRef =
      typeof window !== 'undefined'
        ? (new URLSearchParams(window.location.search).get('ref') || '').trim().toUpperCase()
        : '';
    return {
      fullName: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: '',
      stageId: 3,
      gradeId: 8,
      qualifications: '',
      experienceYears: 3,
      bio: '',
      certificateName: 'University_Degree_Certificate.pdf',
      selectedSubjectIds: [] as number[],
      address: '',
      referralCode: initialRef,
      termsAccepted: false,
      whatsappConsent: true,
    };
  });

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch<{ stages: Stage[]; grades: Grade[]; subjects: Subject[] }>('/api/public/bootstrap')
      .then((d) => {
        setStages(d.stages);
        setGrades(d.grades);
        setSubjects(d.subjects);
      })
      .catch(() => {});
  }, []);

  const filteredGrades = grades.filter((g) => g.stageId === Number(form.stageId));

  const toggleSubject = (id: number) => {
    setForm((prev) => ({
      ...prev,
      selectedSubjectIds: prev.selectedSubjectIds.includes(id)
        ? prev.selectedSubjectIds.filter((s) => s !== id)
        : [...prev.selectedSubjectIds, id],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirmPassword) {
      setError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
      return;
    }
    if (!form.termsAccepted) {
      setError(lang === 'ar' ? 'يجب الموافقة على الشروط والأحكام.' : 'You must accept the terms and conditions.');
      return;
    }
    if (role === 'teacher' && !form.qualifications.trim()) {
      setError(lang === 'ar' ? 'المؤهلات العلمية مطلوبة لحساب المعلم.' : 'Qualifications are required for teacher accounts.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; redirectTo: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          role,
          fullName: form.fullName,
          email: form.email,
          phone: form.phone,
          password: form.password,
          stageId: form.stageId,
          gradeId: form.gradeId,
          qualifications: form.qualifications,
          experienceYears: form.experienceYears,
          bio: form.bio,
          certificateName: form.certificateName,
          subjectIds: form.selectedSubjectIds,
          address: form.address,
          referralCode: form.referralCode.trim() || undefined,
          whatsappConsent: form.whatsappConsent,
          preferredLang: lang,
        }),
      });
      setAuthToken(res.token);
      await refreshUser();
      navigate(res.redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : (lang === 'ar' ? 'تعذر إنشاء الحساب.' : 'Registration failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] py-10 px-4 sm:px-6" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-end mb-6">
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
            className="text-xs font-semibold text-[#173D6A] border border-slate-200 bg-white rounded-lg px-2.5 py-1.5"
          >
            {lang === 'ar' ? 'الإنجليزية' : 'Arabic'}
          </button>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
          <NexoraLogo />
          <h1 className="text-2xl font-bold text-[#173D6A] mt-4">
            {lang === 'ar' ? 'إنشاء حساب جديد في نيكسورا' : 'Create Your NEXORA Account'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {lang === 'ar'
              ? 'اختر نوع الحساب المستقل المناسب لك لإتمام التسجيل.'
              : 'Select one of the three independent account types below.'}
          </p>

          {form.referralCode && (
            <div className="mt-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-900 font-semibold shadow-xs">
              <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  {lang === 'ar'
                    ? `تم تفعيل كود الإحالة الترويجي تلقائياً: ${form.referralCode}`
                    : `Referral promo code auto-applied: ${form.referralCode}`}
                </p>
                <p className="text-[11px] text-emerald-700 font-normal mt-0.5">
                  {lang === 'ar'
                    ? 'ستحصل على مكافآت ترحيبية ونقاط فور إتمام إنشاء حسابك، مع إضافة نقاط للشخص الداعي.'
                    : 'Welcome bonus reward points will be credited to your account upon registration.'}
                </p>
              </div>
            </div>
          )}

          {/* 3 Independent Account Types */}
          <div className="mt-6 grid grid-cols-3 gap-3" role="tablist" aria-label={lang === 'ar' ? 'نوع الحساب' : 'Account type'}>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'student'}
              onClick={() => setRole('student')}
              className={`p-3 rounded-xl border text-center transition-colors ${
                role === 'student'
                  ? 'border-[#3185D8] bg-[#3185D8]/10 text-[#173D6A]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-[#F5F7FA]'
              }`}
            >
              <GraduationCap className="w-5 h-5 mx-auto mb-1 text-[#3185D8]" />
              <span className="text-xs font-bold block">{lang === 'ar' ? 'طالب' : 'Student'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'teacher'}
              onClick={() => setRole('teacher')}
              className={`p-3 rounded-xl border text-center transition-colors ${
                role === 'teacher'
                  ? 'border-[#269B69] bg-[#269B69]/10 text-[#173D6A]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-[#F5F7FA]'
              }`}
            >
              <BookOpen className="w-5 h-5 mx-auto mb-1 text-[#269B69]" />
              <span className="text-xs font-bold block">{lang === 'ar' ? 'معلم' : 'Teacher'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'parent'}
              onClick={() => setRole('parent')}
              className={`p-3 rounded-xl border text-center transition-colors ${
                role === 'parent'
                  ? 'border-[#173D6A] bg-[#173D6A]/10 text-[#173D6A]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-[#F5F7FA]'
              }`}
            >
              <Users className="w-5 h-5 mx-auto mb-1 text-[#173D6A]" />
              <span className="text-xs font-bold block">{lang === 'ar' ? 'ولي أمر' : 'Parent'}</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                </label>
                <input
                  type="text"
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                </label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'رقم الهاتف / واتساب' : 'Phone / WhatsApp'}
                </label>
                <input
                  type="tel"
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+2010..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'كلمة المرور' : 'Password (min 8)'}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'تأكيد كلمة المرور' : 'Confirm Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={form.confirmPassword}
                  onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            {role === 'student' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F5F7FA] border border-slate-200">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'المرحلة التعليمية' : 'Educational Stage'}
                  </label>
                  <select
                    value={form.stageId}
                    onChange={(e) => setForm({ ...form, stageId: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm"
                  >
                    {stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {lang === 'ar' ? s.nameAr : s.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'الصف الدراسي' : 'Grade'}
                  </label>
                  <select
                    value={form.gradeId}
                    onChange={(e) => setForm({ ...form, gradeId: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm"
                  >
                    {filteredGrades.map((g) => (
                      <option key={g.id} value={g.id}>
                        {lang === 'ar' ? g.nameAr : g.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'كود الإحالة / الدعوة (اختياري)' : 'Referral / Promo Code (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={form.referralCode}
                    onChange={(e) => setForm({ ...form, referralCode: e.target.value.toUpperCase() })}
                    placeholder="NXREF0001"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-mono-num uppercase"
                  />
                  <p className="mt-1.5 text-xs text-slate-600">
                    {form.referralCode.trim()
                      ? lang === 'ar'
                        ? 'سيتم احتساب نقاط المكافأة للطالب الداعي فور إتمام تسجيلك.'
                        : 'Bonus reward points will be credited to your inviter upon registration.'
                      : lang === 'ar'
                        ? 'سيتم إصدار رقم طالب ورابط إحالة خاص بك تلقائياً فور التسجيل.'
                        : 'A unique Student ID and personal referral link will be generated automatically.'}
                  </p>
                </div>
              </div>
            )}

            {role === 'teacher' && (
              <div className="space-y-4 p-4 rounded-xl bg-[#F5F7FA] border border-slate-200">
                <div className="flex items-start gap-2 text-xs text-[#173D6A] bg-white p-3 rounded-lg border border-slate-200">
                  <Shield className="w-4 h-4 text-[#269B69] shrink-0 mt-0.5" />
                  <span>
                    {lang === 'ar'
                      ? 'تخضع حسابات المعلمين لمراجعة واعتماد الإدارة قبل الظهور في نتائج البحث للطلاب.'
                      : 'Teacher accounts require administrative credential verification before appearing in Student discovery.'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'المؤهلات العلمية' : 'Academic Qualifications'}
                    </label>
                    <input
                      type="text"
                      value={form.qualifications}
                      onChange={(e) => setForm({ ...form, qualifications: e.target.value })}
                      placeholder={lang === 'ar' ? 'مثال: بكالوريوس علوم وتربية' : 'M.Sc. Mathematics, Teaching Diploma'}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'سنوات الخبرة' : 'Years of Experience'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={form.experienceYears}
                      onChange={(e) => setForm({ ...form, experienceYears: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'الشهادات المرفقة' : 'Verification Certificate File Reference'}
                  </label>
                  <input
                    type="text"
                    value={form.certificateName}
                    onChange={(e) => setForm({ ...form, certificateName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {lang === 'ar' ? 'المواد الدراسية' : 'Subjects Taught'}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {subjects.map((sub) => {
                      const active = form.selectedSubjectIds.includes(sub.id);
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => toggleSubject(sub.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            active
                              ? 'bg-[#269B69] text-white border-[#269B69]'
                              : 'bg-white text-slate-700 border-slate-200'
                          }`}
                        >
                          {lang === 'ar' ? sub.nameAr : sub.nameEn}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'نبذة مهنية' : 'Professional Biography'}
                  </label>
                  <textarea
                    rows={2}
                    value={form.bio}
                    onChange={(e) => setForm({ ...form, bio: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                  />
                </div>
              </div>
            )}

            {role === 'parent' && (
              <div className="p-4 rounded-xl bg-[#F5F7FA] border border-slate-200">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المدينة / العنوان' : 'City / Residence'}
                </label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder={lang === 'ar' ? 'القاهرة، مصر' : 'Cairo, Egypt'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                />
                <p className="mt-2 text-xs text-slate-600">
                  {lang === 'ar'
                    ? 'بعد إنشاء الحساب يمكنك ربط أبنائك عبر رقم الطالب والتحقق الأمني.'
                    : 'After creating your Parent account, link children securely using their Student ID.'}
                </p>
              </div>
            )}

            {role !== 'student' && (
              <div className="p-3.5 rounded-xl bg-[#F5F7FA] border border-slate-200">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'كود الإحالة / الدعوة (اختياري)' : 'Referral / Promo Code (Optional)'}
                </label>
                <input
                  type="text"
                  value={form.referralCode}
                  onChange={(e) => setForm({ ...form, referralCode: e.target.value.toUpperCase() })}
                  placeholder="NXREF0001"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-mono-num uppercase"
                />
              </div>
            )}

            <div className="space-y-2 pt-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.whatsappConsent}
                  onChange={(e) => setForm({ ...form, whatsappConsent: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <span>
                  {lang === 'ar'
                    ? 'أوافق على استلام إشعارات الحصص والتذكيرات عبر واتساب.'
                    : 'Opt-in to NEXORA WhatsApp booking confirmations & lesson reminders.'}
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.termsAccepted}
                  onChange={(e) => setForm({ ...form, termsAccepted: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <span>
                  {lang === 'ar'
                    ? 'أوافق على الشروط والأحكام وسياسة الخصوصية.'
                    : 'I accept the NEXORA Terms & Conditions and Privacy Policy.'}
                </span>
              </label>
            </div>

            {error && <p className="text-xs font-medium text-red-700 bg-red-50 p-3 rounded-xl">{error}</p>}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#3185D8] text-white text-sm font-semibold hover:bg-[#256db6] transition-colors disabled:opacity-60"
            >
              {submitting
                ? lang === 'ar'
                  ? 'جارٍ إنشاء الحساب...'
                  : 'Creating Account...'
                : lang === 'ar'
                  ? 'إنشاء الحساب والدخول'
                  : 'Create Account & Continue'}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-slate-600">
            {lang === 'ar' ? 'لديك حساب بالفعل؟ ' : 'Already have an account? '}
            <button type="button" onClick={() => navigate('/login')} className="text-[#3185D8] font-semibold hover:underline">
              {lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
