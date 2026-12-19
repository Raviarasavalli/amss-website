import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { fetchSession, loginAdmin, logoutAdmin, clearCsrfToken } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const checkAuth = useCallback(async () => {
    try {
      const data = await fetchSession();
      if (data?.authenticated && data?.admin) {
        setAdmin(data.admin);
      } else {
        setAdmin(null);
        clearCsrfToken();
      }
    } catch {
      // Fail closed when session cannot be verified
      setAdmin(null);
      clearCsrfToken();
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const login = useCallback(async (email, password) => {
    const data = await loginAdmin(email, password);
    if (data?.admin) {
      setAdmin(data.admin);
    }
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutAdmin();
    } finally {
      setAdmin(null);
      clearCsrfToken();
    }
  }, []);

  const value = {
    admin,
    isAuthenticated: Boolean(admin),
    isLoading,
    login,
    logout,
    checkAuth,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
