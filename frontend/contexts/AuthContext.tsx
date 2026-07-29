'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  apiFetch,
  AuthUser,
  clearAuth,
  loadStoredAuth,
  saveAuth,
  type Gender,
  type MemberCategory,
  type Role,
} from '@/lib/api';
import {
  canAccessMemberPortal,
  getDefaultDashboardPath,
  dashboardPathForRoleOnly,
} from '@/lib/dashboardRouting';
import { setInactivityLogoutFlag } from '@/lib/inactivityLogout';
import { useInactivityLogout } from '@/hooks/useInactivityLogout';

type RegisterInput = {
  email: string;
  password: string;
  churchId: string;
  conferenceIds: string[];
  /** At least one council required on self-signup. */
  councilIds: string[];
  councilRegionIds?: string[];
  isDiaspora?: boolean;
  memberCategory?: MemberCategory;
  firstName: string;
  surname: string;
  contactPhone: string;
  /** Remaining profile fields are optional — filled by admin on approval. */
  idNumber?: string;
  dateOfBirth?: string;
  gender?: Gender;
  membershipDate?: string;
  baptismDate?: string;
  memberBadgeType?: 'BADGED' | 'NON_BADGED';
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    stateOrProvince?: string;
    postalCode?: string;
    country?: string;
  };
  /** Required for self-registration — must accept Privacy Policy. */
  privacyConsent: true;
};

type RegisterResponse = {
  message: string;
  requiresApproval: boolean;
  userId?: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (input: RegisterInput) => Promise<RegisterResponse>;
  logout: () => void;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Global session provider: restores JWT from sessionStorage (tab session only — not
 * after the browser is fully closed), exposes `user` / `token`, and implements
 * `login`, `register`, `logout`, `refreshUser`.
 * Mount once in `app/layout.tsx`. Use `ProtectedRoute` for route guards.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const stored = loadStoredAuth();
    if (!stored?.token) {
      setUser(null);
      setToken(null);
      return;
    }
    const me = await apiFetch<AuthUser>('/api/auth/me', {
      token: stored.token,
      timeoutMs: 5000,
    });
    setUser(me);
    setToken(stored.token);
    saveAuth(stored.token, me);
  }, []);

  useEffect(() => {
    const stored = loadStoredAuth();
    if (!stored) {
      setLoading(false);
      return;
    }
    setToken(stored.token);
    setUser(stored.user);
    refreshUser()
      .catch(() => {
        clearAuth();
        setUser(null);
        setToken(null);
      })
      .finally(() => setLoading(false));
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    saveAuth(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const res = await apiFetch<RegisterResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res;
  }, []);

  const logout = useCallback(() => {
    clearAuth();
    setToken(null);
    setUser(null);
  }, []);

  const logoutForInactivity = useCallback(() => {
    setInactivityLogoutFlag();
    clearAuth();
    setToken(null);
    setUser(null);
    if (typeof window !== 'undefined') {
      window.location.href = '/login';
    }
  }, []);

  useInactivityLogout(Boolean(token && user && !loading), logoutForInactivity);

  const value = useMemo(
    () => ({ user, token, loading, login, register, logout, refreshUser }),
    [user, token, loading, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

/** Alias for apps that prefer “user” naming; same provider and context as `AuthProvider`. */
export const UserProvider = AuthProvider;

/** Alias for `useAuth` — same session, user, token, and actions. */
export function useUser(): AuthContextValue {
  return useAuth();
}

export { canAccessMemberPortal, getDefaultDashboardPath };

/**
 * @deprecated For redirects when you have a full user, prefer getDefaultDashboardPath(user).
 * Role-only (no “dual portal” rule).
 */
export function dashboardPathForRole(role: Role): string {
  return dashboardPathForRoleOnly(role);
}
