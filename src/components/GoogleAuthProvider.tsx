'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, UserRole } from '@/lib/types';
import { auth, googleProvider, signInWithPopup, signOut, onAuthStateChanged } from '@/lib/firebase';

export const ADMIN_EMAILS = ['elcortelini@gmail.com'];

export function isAuthorizedAdmin(email?: string | null): boolean {
  return Boolean(email && ADMIN_EMAILS.includes(email.trim().toLowerCase()));
}

interface AuthContextType {
  user: User | null;
  authLoading: boolean;
  isAdminAccount: boolean;
  loginGoogle: () => Promise<void>;
  logout: () => void;
  switchRole: (role: UserRole) => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  authLoading: true,
  isAdminAccount: false,
  loginGoogle: async () => {},
  logout: () => {},
  switchRole: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [isAdminAccount, setIsAdminAccount] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser && firebaseUser.email) {
        const email = firebaseUser.email.trim().toLowerCase();
        const name = firebaseUser.displayName || email.split('@')[0] || 'Usuário Google';
        const avatar = firebaseUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${email}`;
        const isAdmin = isAuthorizedAdmin(email);

        const newUser: User = {
          id: firebaseUser.uid,
          name,
          email,
          avatar,
          role: isAdmin ? 'admin' : 'professor',
        };

        setUser(newUser);
        setIsAdminAccount(isAdmin);
        localStorage.setItem('cepr_user', JSON.stringify(newUser));
      } else {
        setUser(null);
        setIsAdminAccount(false);
        localStorage.removeItem('cepr_user');
      }
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const loginGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const logout = () => {
    signOut(auth).catch(() => {});
    setUser(null);
    setIsAdminAccount(false);
    localStorage.removeItem('cepr_user');
  };

  const switchRole = (role: UserRole) => {
    if (!user) return;
    if (role === 'admin' && !isAdminAccount) return;
    const updated = { ...user, role };
    setUser(updated);
    localStorage.setItem('cepr_user', JSON.stringify(updated));
  };

  return (
    <AuthContext.Provider value={{ user, authLoading, isAdminAccount, loginGoogle, logout, switchRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
