"use client";

import { useState, useEffect } from 'react';
import { getThemePalette, ThemePalette } from '@/lib/themePalettes';

/**
 * Hook nhẹ (0 lag) lắng nghe sự kiện đổi chủ đề màu từ /settings
 * để đồng bộ màu biểu đồ (Recharts) và inline styles theo đúng palette hài hòa của chủ đề hiện tại.
 */
export function useThemePalette(): ThemePalette {
  const [themeId, setThemeId] = useState<string>('cyan');

  useEffect(() => {
    const saved = localStorage.getItem('sao-theme');
    if (saved) setThemeId(saved);

    const handleThemeChange = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (typeof detail === 'string') setThemeId(detail);
    };

    window.addEventListener('sao-theme-changed', handleThemeChange);
    return () => window.removeEventListener('sao-theme-changed', handleThemeChange);
  }, []);

  return getThemePalette(themeId);
}
