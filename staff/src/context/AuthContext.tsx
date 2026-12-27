import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  apiRequest,
  clearTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  storeTokens,
} from '../lib/api';
import type { AuthTokensResponse, StaffUser } from '../types/auth';

interface EmailLoginInput {
  email: string;
  password: string;
  restaurantSlug?: string;
}

interface PinLoginInput {
  email: string;
  pin: string;
  restaurantSlug?: string;
}

interface AuthContextValue {
  user: StaffUser | null;
  isLoading: boolean;
  loginWithEmail: (input: EmailLoginInput) => Promise<StaffUser>;
  loginWithPin: (input: PinLoginInput) => Promise<StaffUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<StaffUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      const token = getStoredAccessToken();
      if (!token) {
        if (active) setIsLoading(false);
        return;
      }

      try {
        const me = await apiRequest<StaffUser>('/auth/me');
        if (active) setUser(me);
      } catch {
        clearTokens();
        if (active) setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const loginWithEmail = useCallback(async (input: EmailLoginInput): Promise<StaffUser> => {
    const data = await apiRequest<AuthTokensResponse>('/auth/login', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify(input),
    });
    storeTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  }, []);

  const loginWithPin = useCallback(async (input: PinLoginInput): Promise<StaffUser> => {
    const data = await apiRequest<AuthTokensResponse>('/auth/pin-login', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify(input),
    });
    storeTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = getStoredRefreshToken();
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        retryOnUnauthorized: false,
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      });
    } catch {
      // Clear local session regardless of network errors
    } finally {
      clearTokens();
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, isLoading, loginWithEmail, loginWithPin, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
