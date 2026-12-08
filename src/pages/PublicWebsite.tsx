import React from 'react';
import { IntroLanding } from '../components/IntroLanding';
import { StudentApp } from './StudentApp';
import { useApp } from '../contexts/AppContext';

export function PublicWebsite() {
  const { user, loadingAuth, lang } = useApp();

  if (loadingAuth) {
    return (
      <div
        className="min-h-screen bg-[#F5F7FA] flex items-center justify-center text-sm font-semibold text-[#173D6A]"
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
      >
        {lang === 'ar' ? 'جارٍ تحميل منصة نيكسورا...' : 'Loading NEXORA...'}
      </div>
    );
  }

  if (user?.role === 'student') {
    return <StudentApp />;
  }

  return <IntroLanding />;
}
