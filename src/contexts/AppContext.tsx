import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { AuthUser, FeatureFlag, Language } from '../types/nexora';
import { apiFetch, setAuthToken } from '../lib/api';

const LANG_STORAGE_KEY = 'nexora_lang';

function getInitialLanguage(): Language {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'ar') return saved;
  }
  return 'ar';
}

interface AppContextValue {
  user: AuthUser | null;
  loadingAuth: boolean;
  lang: Language;
  setLang: (l: Language) => void;
  route: string;
  navigate: (to: string) => void;
  refreshUser: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;
  featureFlags: FeatureFlag[];
  appCms: Record<string, unknown> | null;
  isFlagEnabled: (key: string) => boolean;
  getFlagMaintenanceMsg: (key: string) => string;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [lang, setLangState] = useState<Language>(getInitialLanguage);
  const [route, setRoute] = useState<string>(() => window.location.pathname || '/');
  const [featureFlags, setFeatureFlags] = useState<FeatureFlag[]>([]);
  const [appCms, setAppCms] = useState<Record<string, unknown> | null>(null);

  const applyLanguage = useCallback((l: Language) => {
    setLangState(l);
    document.documentElement.lang = l;
    document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, l);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setLang = useCallback(
    (l: Language) => {
      applyLanguage(l);
      setUser((prev) => {
        if (!prev || prev.preferredLang === l) return prev;
        apiFetch('/api/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({ preferredLang: l }),
        }).catch(() => {});
        return { ...prev, preferredLang: l };
      });
    },
    [applyLanguage]
  );

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const navigate = useCallback((to: string) => {
    if (to !== window.location.pathname) {
      window.history.pushState({}, '', to);
    }
    setRoute(to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => {
      setRoute(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const data = await apiFetch<{ user: AuthUser | null; appCms: Record<string, unknown> | null; featureFlags: FeatureFlag[] }>(
        '/api/auth/me'
      );
      setUser(data.user ?? null);
      setAppCms(data.appCms ?? null);
      setFeatureFlags(data.featureFlags ?? []);
      if (data.user) {
        const userLang: Language = data.user.preferredLang === 'en' ? 'en' : 'ar';
        applyLanguage(userLang);
      }
      return data.user ?? null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoadingAuth(false);
    }
  }, [applyLanguage]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    navigate('/');
  }, [navigate]);

  const isFlagEnabled = useCallback(
    (key: string) => {
      const f = featureFlags.find((x) => x.key === key);
      return f ? f.enabled : true;
    },
    [featureFlags]
  );

  const getFlagMaintenanceMsg = useCallback(
    (key: string) => {
      const f = featureFlags.find((x) => x.key === key);
      if (!f) return '';
      return lang === 'ar' ? f.maintenanceMsgAr : f.maintenanceMsgEn;
    },
    [featureFlags, lang]
  );

  return (
    <AppContext.Provider
      value={{
        user,
        loadingAuth,
        lang,
        setLang,
        route,
        navigate,
        refreshUser,
        logout,
        featureFlags,
        appCms,
        isFlagEnabled,
        getFlagMaintenanceMsg,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
