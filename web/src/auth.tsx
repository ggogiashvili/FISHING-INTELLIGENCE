import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type User } from './api';
import { useI18n } from './i18n';

interface AuthCtx {
  user: User | null;
  ready: boolean;
  favorites: Set<string>;
  unread: number;
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
  toggleFavorite: (id: string) => Promise<void>;
  logout: () => Promise<void>;
  isRole: (min: User['role']) => boolean;
}

const RANK = { user: 0, trusted: 1, moderator: 2, admin: 3 } as const;
const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { lang } = useI18n();
  const [user, setUserState] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const r = await api.me();
      setUserState(r.user);
      setUnread(r.unreadNotifications ?? 0);
      setFavorites(new Set(r.user ? await api.favorites() : []));
    } catch { /* offline: stay signed out */ }
    setReady(true);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  // Keep the account's language (used for notifications) in sync with the UI.
  useEffect(() => { if (user && user.lang !== lang) api.updateMe({ lang }).then((r) => setUserState(r.user)).catch(() => {}); }, [lang, user?.id]);

  const value = useMemo<AuthCtx>(() => ({
    user, ready, favorites, unread, refresh,
    setUser: (u) => { setUserState(u); if (u) refresh(); else { setFavorites(new Set()); setUnread(0); } },
    toggleFavorite: async (id) => {
      const has = favorites.has(id);
      const next = new Set(favorites);
      has ? next.delete(id) : next.add(id);
      setFavorites(next);
      try { await (has ? api.removeFavorite(id) : api.addFavorite(id)); } catch { setFavorites(favorites); }
    },
    logout: async () => { await api.logout(); setUserState(null); setFavorites(new Set()); setUnread(0); },
    isRole: (min) => !!user && RANK[user.role] >= RANK[min],
  }), [user, ready, favorites, unread, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
