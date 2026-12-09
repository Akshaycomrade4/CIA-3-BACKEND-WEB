import React, { useCallback, useEffect, useState } from 'react';
import { AuthContext } from './AuthContext';
import {
  formatAuthError,
  getIdToken,
  loginWithEmail,
  loginWithGoogle,
  logout,
  registerWithEmail,
  resetPassword,
  subscribeToAuthState,
} from '../services/firebaseAuth';
import { ensureUserProfile, getUserProfile } from '../services/firestoreService';
import { api } from '../services/api';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [backendUser, setBackendUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const syncUserSession = useCallback(async (firebaseUser) => {
    if (!firebaseUser) {
      setProfile(null);
      setBackendUser(null);
      return;
    }

    try {
      const fsProfile = await ensureUserProfile(firebaseUser);
      setProfile(fsProfile);
    } catch {
      // Firestore may not be enabled or reachable yet; keep auth state usable
      setProfile(null);
    }

    try {
      const verified = await api.getAuthMe();
      setBackendUser(verified);
    } catch {
      // Backend Admin SDK might not have serviceAccountKey.json configured locally yet
      setBackendUser(null);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToAuthState((firebaseUser) => {
      setUser(firebaseUser);
      setLoading(false);
      void syncUserSession(firebaseUser);
    });
    return () => unsubscribe();
  }, [syncUserSession]);

  const register = useCallback(async (email, password, displayName) => {
    setAuthError('');
    try {
      const createdUser = await registerWithEmail(email, password, displayName);
      await syncUserSession(createdUser);
      return createdUser;
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, [syncUserSession]);

  const login = useCallback(async (email, password) => {
    setAuthError('');
    try {
      const signedIn = await loginWithEmail(email, password);
      await syncUserSession(signedIn);
      return signedIn;
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, [syncUserSession]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError('');
    try {
      const signedIn = await loginWithGoogle();
      await syncUserSession(signedIn);
      return signedIn;
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, [syncUserSession]);

  const signOutUser = useCallback(async () => {
    setAuthError('');
    try {
      await logout();
      setProfile(null);
      setBackendUser(null);
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email) => {
    setAuthError('');
    try {
      await resetPassword(email);
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user) return null;
    try {
      const latest = await getUserProfile(user.uid);
      setProfile(latest);
      return latest;
    } catch {
      return null;
    }
  }, [user]);

  const value = {
    user,
    profile,
    backendUser,
    loading,
    authError,
    clearError: () => setAuthError(''),
    register,
    login,
    signInWithGoogle,
    logout: signOutUser,
    resetPassword: sendPasswordReset,
    getToken: getIdToken,
    refreshProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
