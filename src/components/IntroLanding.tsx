import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronUp,
  Globe,
  GraduationCap,
  Layers,
  ShieldCheck,
  Users,
  Video,
} from 'lucide-react';
import { ImageWithFallback, NexoraLogo } from './NexoraBrand';
import { useApp } from '../contexts/AppContext';
import { apiFetch } from '../lib/api';
import type { Stage } from '../types/nexora';

function roleHome(role: string): string {
  if (role === 'student') return '/student';
  if (role === 'teacher') return '/teacher';
  if (role === 'parent') return '/parent';
  return '/';
}

export function IntroLanding() {
  const { user, lang, setLang, navigate, logout } = useApp();
  const [stages, setStages] = useState<Stage[]>([]);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    apiFetch<{ stages: Stage[] }>('/api/public/bootstrap')
      .then((d) => setStages(d.stages || []))
      .catch(() => {});
  }, []);

  const faqItems =
    lang === 'ar'
      ? [
          {
            q: 'كيف أبدأ الدراسة على منصة نيكسورا؟',
            a: 'أنشئ حساباً جديداً واختر نوع الحساب (طالب أو معلم أو ولي أمر)، وبعد تسجيل الدخول ستتمكن من تصفح المعلمين المعتمدين وحجز حصتك الأولى مباشرة.',
          },
          {
            q: 'هل تظهر بياناتي أو جدولي الدراسي قبل تسجيل الدخول؟',
            a: 'لا، تحمي المنصة خصوصية جميع المستخدمين؛ ولا تظهر الجداول أو الحصص أو بيانات الحساب إلا بعد تسجيل الدخول بحسابك المسجل.',
          },
          {
            q: 'كيف تتم الفصول المباشرة ومتابعة الواجبات؟',
            a: 'بعد الحجز يدخل الطالب والمعلم إلى الفصل الافتراضي المباشر مع سبورة تفاعلية ورفع الملفات وتسليم الواجبات وتقييمها إلكترونياً.',
          },
          {
            q: 'كيف يتابع ولي الأمر تقدم الأبناء؟',
            a: 'يوفر حساب ولي الأمر ربطاً مباشراً برقم الطالب لمتابعة جدول الحصص والحضور والواجبات وتقارير الأداء الدورية.',
          },
        ]
      : [
          {
            q: 'How do I get started on NEXORA?',
            a: 'Create an account by choosing Student, Teacher, or Parent. Once signed in, you can browse verified teachers and book your first lesson.',
          },
          {
            q: 'Are any student schedules or account details visible before signing in?',
            a: 'No. Your privacy is strictly protected—schedules, bookings, lessons, and personal balances are only accessible after signing into your account.',
          },
          {
            q: 'How do live classes and homework tracking work?',
            a: 'Once a lesson is booked, students and teachers join an interactive live classroom with a shared whiteboard, downloadable materials, and graded assignments.',
          },
          {
            q: 'How can parents monitor their children’s progress?',
            a: 'Parents can link their account using their child’s unique Student ID to follow upcoming lessons, attendance, and performance reports.',
          },
        ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F5F7FA] text-[#102A4E] antialiased selection:bg-[#2B80EB] selection:text-white" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* Clean 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="shrink-0 cursor-pointer"
            aria-label="NEXORA"
          >
            <NexoraLogo showSubtitle={false} />
          </button>

          {/* Zone 2: Concise Navigation Links */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-semibold text-slate-600">
            <a href="#about" className="hover:text-[#2B80EB] transition-colors whitespace-nowrap shrink-0">
              {lang === 'ar' ? 'عن المنصة' : 'Overview'}
            </a>
            <a href="#roles" className="hover:text-[#2B80EB] transition-colors whitespace-nowrap shrink-0">
              {lang === 'ar' ? 'المميزات' : 'Capabilities'}
            </a>
            <a href="#stages" className="hover:text-[#2B80EB] transition-colors whitespace-nowrap shrink-0">
              {lang === 'ar' ? 'المراحل الدراسية' : 'Stages'}
            </a>
            <a href="#faq" className="hover:text-[#2B80EB] transition-colors whitespace-nowrap shrink-0">
              {lang === 'ar' ? 'الأسئلة الشائعة' : 'FAQ'}
            </a>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('nexora:open-support-chat'))}
              className="hover:text-[#2B80EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'ar' ? 'تواصل معنا' : 'Support'}
            </button>
          </nav>

          {/* Zone 3: Language & Primary Auth Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-xl border border-slate-200 text-[11px] sm:text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              aria-label={lang === 'ar' ? 'تغيير اللغة' : 'Switch Language'}
            >
              <Globe className="hidden sm:inline w-3.5 h-3.5 text-[#2B80EB]" />
              <span>{lang === 'ar' ? 'الإنجليزية' : 'Arabic'}</span>
            </button>

            {user ? (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => navigate(roleHome(user.role))}
                  className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-[#2B80EB] text-white text-[11px] sm:text-sm font-bold hover:bg-[#1E6BEB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {lang === 'ar' ? 'لوحتي' : 'Dashboard'}
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border border-slate-200 text-[11px] sm:text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {lang === 'ar' ? 'خروج' : 'Sign Out'}
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border border-slate-200 text-[11px] sm:text-sm font-bold text-[#102A4E] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {lang === 'ar' ? 'دخول' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/register')}
                  className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-[#2B80EB] text-white text-[11px] sm:text-sm font-bold hover:bg-[#1E6BEB] transition-colors shadow-sm shadow-blue-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {lang === 'ar' ? 'إنشاء حساب' : 'Register'}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Introductory Content */}
      <main>
        {/* Hero Proposition Section */}
        <section id="about" className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="space-y-4">
                <p className="text-xs sm:text-sm font-bold text-[#2B80EB]">
                  {lang === 'ar' ? 'منصة نيكسورا التعليمية · تعلّم بلا حدود' : 'NEXORA Learning Platform · Learn Without Borders'}
                </p>
                <h1 className="text-3xl sm:text-4xl lg:text-[44px] font-black text-[#102A4E] leading-[1.2] text-balance">
                  {lang === 'ar'
                    ? 'بيئة تعليمية متكاملة تربط الطالب بالمعلم وولي الأمر في تجربة واحدة'
                    : 'A complete educational platform connecting students, teachers, and parents'}
                </h1>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                  {lang === 'ar'
                    ? 'احصل على حصص مباشرة مع نخبة من المعلمين المعتمدين، وتابع جدولك الأسبوعي وواجباتك وملفاتك الدراسية في بيئة آمنة ومخصصة لكل مستخدم بعد تسجيل الدخول.'
                    : 'Join live interactive classes with verified teachers, organize your weekly schedule, submit assignments, and track progress inside your private account after signing in.'}
                </p>
              </div>

              {/* Primary Auth Action Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {user ? (
                  <button
                    type="button"
                    onClick={() => navigate(roleHome(user.role))}
                    className="px-7 py-3.5 rounded-2xl bg-[#2B80EB] text-white text-sm sm:text-base font-bold hover:bg-[#1E6BEB] transition-colors shadow-md shadow-blue-500/25 inline-flex items-center gap-2 cursor-pointer"
                  >
                    <span>{lang === 'ar' ? 'الانتقال إلى لوحة الحساب' : 'Go to My Dashboard'}</span>
                    {lang === 'ar' ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => navigate('/register')}
                      className="px-7 py-3.5 rounded-2xl bg-[#2B80EB] text-white text-sm sm:text-base font-bold hover:bg-[#1E6BEB] transition-colors shadow-md shadow-blue-500/25 inline-flex items-center gap-2 cursor-pointer"
                    >
                      <span>{lang === 'ar' ? 'إنشاء حساب جديد' : 'Create an Account'}</span>
                      {lang === 'ar' ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/login')}
                      className="px-6 py-3.5 rounded-2xl bg-white border border-slate-200 text-[#102A4E] text-sm sm:text-base font-bold hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      {lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
                    </button>
                  </>
                )}
              </div>

              {/* Clean unboxed trust strip */}
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                  {lang === 'ar' ? 'معلمون معتمدون ومراجعون' : 'Verified Academic Teachers'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Video className="w-4 h-4 text-[#2B80EB]" />
                  {lang === 'ar' ? 'فصول مباشرة وسبورة تفاعلية' : 'Live Interactive Classrooms'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#0284C7]" />
                  {lang === 'ar' ? 'جداول دراسية وتقارير متابعة' : 'Structured Schedules & Reports'}
                </span>
              </div>
            </div>

            {/* Hero Visual Container */}
            <div className="lg:col-span-6 flex">
              <div className="w-full rounded-[28px] overflow-hidden border border-slate-200 bg-white p-2.5 shadow-sm">
                <div className="w-full h-full min-h-[280px] sm:min-h-[360px] rounded-[20px] overflow-hidden bg-slate-100">
                  <ImageWithFallback
                    src="/assets/images/nexora_hero_learning_1796174542907.jpg"
                    alt={lang === 'ar' ? 'طالب يتابع درساً تفاعلياً عبر منصة نيكسورا' : 'Student attending a live online lesson on NEXORA'}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 01. Three Independent Portals (Capabilities) */}
        <section id="roles" className="bg-white border-y border-slate-200/80 py-14 sm:py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-bold text-[#2B80EB]">
                {lang === 'ar' ? 'تجربة مخصصة لكل دور' : 'Dedicated Experiences'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-black text-[#102A4E]">
                {lang === 'ar' ? 'ماذا تقدم المنصة بعد تسجيل الدخول؟' : 'What awaits inside your account?'}
              </h2>
              <p className="text-sm text-slate-600">
                {lang === 'ar'
                  ? 'كل حساب مستقل يوفر الأدوات المناسبة لصاحبه مع الحفاظ الكامل على خصوصية البيانات.'
                  : 'Each independent account provides dedicated tools tailored to your learning or teaching workflow.'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-6 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold font-mono-num text-[#2B80EB]">01.</span>
                  <GraduationCap className="w-5 h-5 text-[#2B80EB]" />
                </div>
                <h3 className="text-lg font-bold text-[#102A4E]">
                  {lang === 'ar' ? 'بوابة الطالب' : 'Student Portal'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {lang === 'ar'
                    ? 'استعرض المعلمين المعتمدين، احجز الحصص الفردية أو الجماعية، انضم للفصل المباشر، وتابع واجباتك وجدولك الأسبوعي.'
                    : 'Discover approved teachers, book individual or group sessions, join live classrooms, and track weekly schedules and homework.'}
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold font-mono-num text-[#10B981]">02.</span>
                  <BookOpen className="w-5 h-5 text-[#10B981]" />
                </div>
                <h3 className="text-lg font-bold text-[#102A4E]">
                  {lang === 'ar' ? 'بوابة المعلم' : 'Teacher Portal'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {lang === 'ar'
                    ? 'أدِر أوقات التفرغ، أنشئ الحصص والمواد الدراسية، صحح الواجبات، وتواصل مع طلابك داخل الفصول الافتراضية.'
                    : 'Manage teaching availability, publish lessons and study materials, grade homework, and host live virtual classrooms.'}
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold font-mono-num text-[#0284C7]">03.</span>
                  <Users className="w-5 h-5 text-[#0284C7]" />
                </div>
                <h3 className="text-lg font-bold text-[#102A4E]">
                  {lang === 'ar' ? 'بوابة ولي الأمر' : 'Parent Portal'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {lang === 'ar'
                    ? 'اربط حسابك بأبنائك عبر رقم الطالب الفريد لمتابعة الحضور والحصص القادمة ونتائج الواجبات أولاً بأول.'
                    : 'Link children via their Student ID to monitor lesson attendance, upcoming schedules, and assignment results.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 02. Educational Stages & Interactive Classroom Showcase */}
        <section id="stages" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-5 flex">
              <div className="w-full rounded-[24px] overflow-hidden border border-slate-200 bg-white p-2 shadow-sm">
                <div className="w-full h-full min-h-[260px] rounded-[18px] overflow-hidden bg-slate-100">
                  <ImageWithFallback
                    src="/assets/images/nexora_classroom_preview_1796174544239.jpg"
                    alt={lang === 'ar' ? 'معاينة أدوات الشرح التفاعلية في الفصول الافتراضية' : 'Interactive whiteboard and lesson materials preview'}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#2B80EB]">
                  {lang === 'ar' ? 'المراحل التعليمية المتاحة' : 'Supported Academic Stages'}
                </p>
                <h2 className="text-2xl sm:text-3xl font-black text-[#102A4E]">
                  {lang === 'ar' ? 'محتوى منظم يناسب كل مرحلة دراسية' : 'Structured support across every educational stage'}
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {lang === 'ar'
                    ? 'بعد إنشاء حسابك واختيار مرحلتك الدراسية، تظهر لك المواد والمعلمون المناسبون لصفك الدراسي مباشرة.'
                    : 'After registering and choosing your stage and grade, your workspace automatically tailors available subjects and teachers.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {stages.length > 0 ? (
                  stages.map((st) => (
                    <div key={st.id} className="p-4 rounded-2xl bg-white border border-slate-200 flex items-start gap-3">
                      <Layers className="w-5 h-5 text-[#2B80EB] shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-sm font-bold text-[#102A4E]">
                          {lang === 'ar' ? st.nameAr : st.nameEn}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                          {lang === 'ar' ? st.descriptionAr : st.descriptionEn}
                        </p>
                      </div>
                    </div>
                  ))
                ) : (
                  <>
                    <div className="p-4 rounded-2xl bg-white border border-slate-200 flex items-start gap-3">
                      <Layers className="w-5 h-5 text-[#2B80EB] shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-sm font-bold text-[#102A4E]">
                          {lang === 'ar' ? 'المرحلة الابتدائية' : 'Primary Stage'}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {lang === 'ar' ? 'تأسيس شامل في المواد الأساسية بطريقة تفاعلية.' : 'Core foundational learning with interactive guidance.'}
                        </p>
                      </div>
                    </div>
                    <div className="p-4 rounded-2xl bg-white border border-slate-200 flex items-start gap-3">
                      <Layers className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-sm font-bold text-[#102A4E]">
                          {lang === 'ar' ? 'المرحلة الإعدادية والثانوية' : 'Preparatory & Secondary'}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {lang === 'ar' ? 'شروحات متقدمة ومراجعات منظمة مع اختبارات دورية.' : 'Advanced subject mastery and structured exam preparation.'}
                        </p>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {!user && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => navigate('/register')}
                    className="inline-flex items-center gap-2 text-sm font-bold text-[#2B80EB] hover:underline cursor-pointer"
                  >
                    <span>{lang === 'ar' ? 'سجّل الآن لاختيار مرحلتك الدراسية' : 'Register now to choose your academic stage'}</span>
                    {lang === 'ar' ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 03. FAQ Section */}
        <section id="faq" className="bg-white border-t border-slate-200/80 py-14 sm:py-16">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="space-y-1 text-center">
              <p className="text-xs font-bold text-[#2B80EB]">
                {lang === 'ar' ? 'إجابات سريعة' : 'Quick Answers'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-black text-[#102A4E]">
                {lang === 'ar' ? 'الأسئلة الشائعة' : 'Frequently Asked Questions'}
              </h2>
            </div>

            <div className="space-y-3">
              {faqItems.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={idx} className="rounded-2xl border border-slate-200 bg-[#F8FAFC] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full px-5 py-4 flex items-center justify-between text-start text-xs sm:text-sm font-bold text-[#102A4E] cursor-pointer"
                    >
                      <span>{item.q}</span>
                      {isOpen ? <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />}
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-200/70 pt-3 bg-white">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer (Strictly no admin links) */}
      <footer className="bg-[#F5F7FA] border-t border-slate-200 py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <NexoraLogo showSubtitle={false} />
            <span className="font-medium">
              {lang === 'ar' ? '© 2026 نيكسورا للتعليم الإلكتروني. جميع الحقوق محفوظة.' : '© 2026 NEXORA Learning. All rights reserved.'}
            </span>
          </div>
          {!user && (
            <div className="flex items-center gap-4 font-bold text-[#102A4E]">
              <button type="button" onClick={() => navigate('/login')} className="hover:text-[#2B80EB] cursor-pointer">
                {lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
              </button>
              <button type="button" onClick={() => navigate('/register')} className="hover:text-[#2B80EB] cursor-pointer">
                {lang === 'ar' ? 'إنشاء حساب' : 'Create Account'}
              </button>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}
