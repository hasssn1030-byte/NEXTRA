import React from 'react';
import { Bell, Globe, LogOut, Menu, X } from 'lucide-react';
import { NexoraLogo } from './NexoraBrand';
import { useApp } from '../contexts/AppContext';
import { getUnreadNotificationCount, type NotificationItem } from '../lib/notifications';

export interface NavItem {
  id: string;
  labelEn: string;
  labelAr: string;
  icon: React.ReactNode;
}

interface PortalShellProps {
  portalTitleEn: string;
  portalTitleAr: string;
  navItems: NavItem[];
  mobilePrimaryIds: string[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  notifications?: NotificationItem[];
  onMarkNotificationsRead?: () => Promise<void> | void;
  children: React.ReactNode;
}

export function PortalShell({
  portalTitleEn,
  portalTitleAr,
  navItems,
  mobilePrimaryIds,
  activeTab,
  onSelectTab,
  notifications,
  onMarkNotificationsRead,
  children,
}: PortalShellProps) {
  const { user, lang, setLang, logout } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [notificationsOpen, setNotificationsOpen] = React.useState(false);

  const mobileTabs = navItems.filter((i) => mobilePrimaryIds.includes(i.id)).slice(0, 4);
  const portalTitle = lang === 'ar' ? portalTitleAr : portalTitleEn;
  const hasNotifications = Array.isArray(notifications);
  const unreadCount = getUnreadNotificationCount(notifications);

  const openNotificationsDrawer = () => {
    setNotificationsOpen(true);
    if (unreadCount > 0 && onMarkNotificationsRead) {
      void onMarkNotificationsRead();
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#173D6A] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-e border-slate-200 z-30">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
          <NexoraLogo />
          {hasNotifications && (
            <button
              type="button"
              onClick={openNotificationsDrawer}
              data-testid="portal-notifications-bell"
              aria-label={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
              className="relative w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-[#173D6A] hover:bg-[#F5F7FA] transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span
                  data-testid="notifications-unread-badge"
                  className="absolute -top-1.5 -end-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs"
                >
                  {unreadCount}
                </span>
              )}
            </button>
          )}
        </div>
        <div className="px-5 py-3 border-b border-slate-100">
          <p className="text-xs font-medium text-slate-500">{portalTitle}</p>
          <p className="text-sm font-semibold text-[#173D6A] truncate mt-0.5">{user?.fullName}</p>
          {user?.studentCode && (
            <p className="text-xs font-mono-num text-[#3185D8] mt-0.5">{user.studentCode}</p>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label={portalTitle}>
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap ${
                  active
                    ? 'bg-[#173D6A] text-white'
                    : 'text-slate-700 hover:bg-[#F5F7FA] hover:text-[#173D6A]'
                }`}
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{lang === 'ar' ? item.labelAr : item.labelEn}</span>
              </button>
            );
          })}
        </nav>
        <div className="p-3 border-t border-slate-200 space-y-1.5">
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#173D6A] hover:bg-[#F5F7FA] transition-colors"
          >
            <Globe className="w-4 h-4" />
            <span>{lang === 'ar' ? 'الإنجليزية' : 'Arabic'}</span>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Header (< 56px, respects 15% sticky cap) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 flex items-center justify-between">
        <NexoraLogo />
        <div className="flex items-center gap-2">
          {hasNotifications && (
            <button
              type="button"
              onClick={openNotificationsDrawer}
              data-testid="portal-notifications-bell-mobile"
              aria-label={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 text-[#173D6A]"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span
                  data-testid="notifications-unread-badge-mobile"
                  className="absolute -top-1 -end-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center"
                >
                  {unreadCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
            aria-label={lang === 'ar' ? 'تغيير اللغة' : 'Toggle language'}
            className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-[#173D6A]"
          >
            {lang === 'ar' ? 'الإنجليزية' : 'العربية'}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label={lang === 'ar' ? 'فتح القائمة' : 'Open navigation menu'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 text-[#173D6A]"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Mobile Full Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-72 max-w-[85vw] bg-white h-full flex flex-col p-4 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <NexoraLogo />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={lang === 'ar' ? 'إغلاق القائمة' : 'Close navigation menu'}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="py-3 border-b border-slate-100">
              <p className="text-xs text-slate-500">{portalTitle}</p>
              <p className="text-sm font-semibold text-[#173D6A]">{user?.fullName}</p>
            </div>
            <nav className="flex-1 overflow-y-auto py-3 space-y-1">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium ${
                      active ? 'bg-[#173D6A] text-white' : 'text-slate-700'
                    }`}
                  >
                    {item.icon}
                    <span>{lang === 'ar' ? item.labelAr : item.labelEn}</span>
                  </button>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={() => void logout()}
              className="mt-2 w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-red-200 text-sm font-semibold text-red-700"
            >
              <LogOut className="w-4 h-4" />
              <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Notifications Drawer/Modal */}
      {notificationsOpen && hasNotifications && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#173D6A]">
                {lang === 'ar' ? 'الإشعارات' : 'Notifications'}
              </h3>
              <button
                type="button"
                onClick={() => setNotificationsOpen(false)}
                aria-label={lang === 'ar' ? 'إغلاق الإشعارات' : 'Close notifications'}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {(notifications || []).map((n, idx) => (
                <div
                  key={String(n.id ?? idx)}
                  className={`p-3.5 rounded-2xl border text-xs ${
                    Number(n.is_read ?? 0) === 0
                      ? 'bg-blue-50/70 border-blue-200'
                      : 'bg-[#F5F7FA] border-slate-100'
                  }`}
                >
                  <p className="font-bold text-[#173D6A]">
                    {lang === 'ar' ? String(n.title_ar || n.title_en || '') : String(n.title_en || n.title_ar || '')}
                  </p>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    {lang === 'ar' ? String(n.body_ar || n.body_en || '') : String(n.body_en || n.body_ar || '')}
                  </p>
                  {n.created_at && (
                    <p className="text-[10px] text-slate-400 mt-1.5 font-mono-num">
                      {String(n.created_at).slice(0, 16)}
                    </p>
                  )}
                </div>
              ))}
              {(!notifications || notifications.length === 0) && (
                <p className="text-xs text-slate-400 text-center py-8">
                  {lang === 'ar' ? 'لا توجد إشعارات حتى الآن.' : 'No notifications yet.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 lg:ps-64 pb-20 lg:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">{children}</div>
      </main>

      {/* Mobile Bottom Tab Bar (Thumb-zone navigation, 64px height) */}
      <nav
        aria-label={lang === 'ar' ? 'التنقل السفلي' : 'Mobile bottom navigation'}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 items-center px-1"
      >
        {mobileTabs.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center justify-center h-full px-1 transition-colors ${
                active ? 'text-[#3185D8] font-semibold' : 'text-slate-500'
              }`}
            >
              {item.icon}
              <span className="text-[11px] leading-tight mt-1 truncate max-w-full">
                {lang === 'ar' ? item.labelAr : item.labelEn}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
