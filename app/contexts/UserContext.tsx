"use client";

import { createContext, useContext } from 'react';

export interface AppUser {
  _id?: string;
  username: string;
  email: string;
  level: number;
  avatar_url?: string;
  current_hp: number;
  max_hp: number;
  current_mp: number;
  max_mp: number;
  current_exp?: number;
  created_at?: string;
  overdueCount?: number;
  theme_color?: string;
  font_scale?: 'normal' | 'large' | 'xlarge';
  yui_nickname?: string;
  custom_wallpapers?: {
    desktop?: string;
    mobile?: string;
    overlay_dim?: number;
  };
}

interface UserContextType {
  user: AppUser | null;
  isInitializing: boolean;
  refreshUser: (force?: boolean) => Promise<void>;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

export const UserContextProvider = UserContext.Provider;

export function useUser() {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error('useUser must be used within DashboardLayout');
  }
  return context;
}
