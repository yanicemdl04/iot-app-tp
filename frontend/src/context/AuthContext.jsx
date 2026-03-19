/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useState } from 'react';
import {
  api,
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  storeTokenPair,
  clearStoredTokens,
} from '../services/api';

const AuthContext = createContext(null);
const hasStoredSession = () =>
  typeof window !== 'undefined' &&
  Boolean(localStorage.getItem(ACCESS_TOKEN_KEY) || localStorage.getItem(REFRESH_TOKEN_KEY));

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => hasStoredSession());

  const clearSession = () => {
    clearStoredTokens();
    setUser(null);
  };

  const loadProfile = async () => {
    const profileResponse = await api.getProfile();
    setUser(profileResponse.data);
    return profileResponse.data;
  };

  useEffect(() => {
    const token = localStorage.getItem(ACCESS_TOKEN_KEY);
    const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
    if (!token && !refreshToken) {
      return;
    }

    const hydrateSession = async () => {
      if (!token && refreshToken) {
        const refreshResponse = await api.refreshSession(refreshToken);
        storeTokenPair(refreshResponse?.data);
      }
      await loadProfile();
    };

    hydrateSession()
      .catch(() => {
        clearSession();
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email, password) => {
    const result = await api.login(email, password);
    storeTokenPair(result?.data);

    try {
      await loadProfile();
    } catch {
      setUser(result.data.user);
    }

    return result;
  };

  const register = async (payload) => {
    const result = await api.register(payload);
    storeTokenPair(result?.data);

    try {
      await loadProfile();
    } catch {
      setUser(result.data.user);
    }

    return result;
  };

  const logout = () => {
    const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
    if (refreshToken) {
      api.logout(refreshToken).catch(() => {});
    }
    clearSession();
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshProfile: loadProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth doit etre utilise dans un AuthProvider');
  }
  return ctx;
};
