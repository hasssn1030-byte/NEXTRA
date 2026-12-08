import React, { useEffect } from 'react';
import { AppProvider, useApp } from './contexts/AppContext';
import { PublicWebsite } from './pages/PublicWebsite';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { StudentApp } from './pages/StudentApp';
import { TeacherApp } from './pages/TeacherApp';
import { ParentApp } from './pages/ParentApp';
import { LiveClassroom } from './pages/LiveClassroom';
import { AdminPanel } from './pages/AdminPanel';
import { SocialProfilePage } from './pages/SocialProfilePage';
import { SupportChatWidget } from './components/SupportChatWidget';

function roleHome(role: string): string {
  if (role === 'student') return '/student';
  if (role === 'teacher') return '/teacher';
  if (role === 'parent') return '/parent';
  if (role === 'admin') return '/secure-control';
  return '/';
}

function RouterView() {
  const { user, loadingAuth, lang, route, navigate } = useApp();

  const normalizedRoute = route.split('?')[0] || '/';
  const hideSupportWidget =
    normalizedRoute === '/secure-control' ||
    normalizedRoute.startsWith('/secure-control/') ||
    normalizedRoute.startsWith('/classroom/') ||
    user?.role === 'admin';

  useEffect(() => {
    if (loadingAuth) return;

    if (normalizedRoute === '/login' || normalizedRoute === '/register') {
      if (user) navigate(roleHome(user.role));
      return;
    }

    if (normalizedRoute === '/messages' || normalizedRoute.startsWith('/messages')) {
      if (!user) {
        navigate('/login');
      } else {
        const qs = window.location.search ? '&' + window.location.search.replace(/^\?/, '') : '';
        navigate(`/${user.role}?tab=messages${qs}`);
      }
      return;
    }

    if (normalizedRoute.startsWith('/student')) {
      if (!user) navigate('/login');
      else if (user.role !== 'student') navigate(roleHome(user.role));
      return;
    }

    if (normalizedRoute.startsWith('/teacher')) {
      if (!user) navigate('/login');
      else if (user.role !== 'teacher') navigate(roleHome(user.role));
      return;
    }

    if (normalizedRoute.startsWith('/parent')) {
      if (!user) navigate('/login');
      else if (user.role !== 'parent') navigate(roleHome(user.role));
      return;
    }

    if (normalizedRoute === '/friends' || normalizedRoute.startsWith('/friends')) {
      if (!user) {
        navigate('/login');
      } else {
        navigate(`/${user.role}?tab=messages&subTab=friends`);
      }
      return;
    }

    if (normalizedRoute === '/profile' || normalizedRoute.startsWith('/profile/')) {
      if (!user) {
        navigate('/login');
      }
      return;
    }

    if (normalizedRoute.startsWith('/classroom/')) {
      if (!user) navigate('/login');
    }
  }, [loadingAuth, user, normalizedRoute, navigate]);

  const renderPage = () => {
    if (normalizedRoute === '/secure-control' || normalizedRoute.startsWith('/secure-control/')) {
      return <AdminPanel />;
    }

    if (loadingAuth && (normalizedRoute.startsWith('/student') || normalizedRoute.startsWith('/teacher') || normalizedRoute.startsWith('/parent') || normalizedRoute.startsWith('/classroom/') || normalizedRoute.startsWith('/profile'))) {
      return (
        <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center text-sm font-medium text-[#173D6A]">
          {lang === 'ar' ? 'جاري تحميل مساحة العمل...' : 'Loading NEXORA workspace...'}
        </div>
      );
    }

    if (normalizedRoute === '/login') return <LoginPage />;
    if (normalizedRoute === '/register') return <RegisterPage />;

    if (normalizedRoute.startsWith('/classroom/') && user) {
      const roomId = normalizedRoute.replace('/classroom/', '').trim();
      return <LiveClassroom roomId={roomId} />;
    }

    if (normalizedRoute === '/profile' || normalizedRoute.startsWith('/profile/')) {
      return <SocialProfilePage />;
    }

    if (normalizedRoute.startsWith('/student') && user?.role === 'student') {
      return <StudentApp />;
    }

    if (normalizedRoute.startsWith('/teacher') && user?.role === 'teacher') {
      return <TeacherApp />;
    }

    if (normalizedRoute.startsWith('/parent') && user?.role === 'parent') {
      return <ParentApp />;
    }

    return <PublicWebsite />;
  };

  return (
    <>
      {renderPage()}
      {!hideSupportWidget && <SupportChatWidget />}
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <RouterView />
    </AppProvider>
  );
}
