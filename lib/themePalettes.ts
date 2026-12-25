/**
 * Hệ thống phối màu đa chủ đề Dark-Mode hài hòa (lấy cảm hứng từ Radix Colors & Catppuccin):
 * - Tinted Neutrals: Bề mặt tối pha nhẹ sắc độ chủ đề (không đặt cam/đỏ/tím lên nền xanh dương lạnh).
 * - Semantic Separation: Màu ngữ nghĩa (Thành công / Cảnh báo / Nguy hiểm / Thông tin) được tinh chỉnh
 *   riêng cho từng chủ đề để không bao giờ hòa lẫn vào màu chính (Primary) hay chói gắt trên nền tối.
 * - Zero-Lag: 100% áp dụng qua CSS Custom Properties trên :root, không tạo thêm GPU layer.
 */

export type ThemeId =
  | 'cyan'
  | 'yellow'
  | 'red'
  | 'green'
  | 'purple'
  | 'magenta'
  | 'orange'
  | 'white';

export interface ThemePalette {
  id: ThemeId;
  primaryHex: string;
  primaryRgb: string;
  onPrimary: string;
  secondaryHex: string;
  secondaryRgb: string;
  /** Tinted dark surface RGB (60% canvas/card base) */
  surfaceRgb: string;
  surfaceElevatedRgb: string;
  /** Harmonized text hierarchy (30%) */
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  /** Theme-aware semantic tokens (10% — tách biệt rõ với Primary) */
  successHex: string;
  successRgb: string;
  dangerHex: string;
  dangerRgb: string;
  warningHex: string;
  warningRgb: string;
  infoHex: string;
  infoRgb: string;
  /** Chart palette (5 hài hòa cho biểu đồ thu/chi & dinh dưỡng) */
  chartIncome: string;
  chartExpense: string;
  chartAccent1: string;
  chartAccent2: string;
  chartAccent3: string;
  chartAccent4: string;
  /** Thang màu đơn sắc-tương đồng 7 bậc (OKLCH Analogous Ramp) cho biểu đồ danh mục & đa chuỗi — tuyệt đối không cầu vồng */
  chartRamp: string[];
}

export const THEME_PALETTES: Record<ThemeId, ThemePalette> = {
  cyan: {
    id: 'cyan',
    primaryHex: '#00e5ff',
    primaryRgb: '0, 229, 255',
    onPrimary: '#031320',
    // Soft Periwinkle-Violet tách biệt hoàn toàn với cả Cyan (Primary) lẫn Gold (Warning)
    secondaryHex: '#a78bfa',
    secondaryRgb: '167, 139, 250',
    surfaceRgb: '6, 18, 36',
    surfaceElevatedRgb: '10, 28, 52',
    textPrimary: '#f1f7ff',
    textSecondary: '#9ec5fe',
    textMuted: '#7a98be',
    successHex: '#2ee59d',
    successRgb: '46, 229, 157',
    dangerHex: '#ff5c72',
    dangerRgb: '255, 92, 114',
    warningHex: '#ffb84d',
    warningRgb: '255, 184, 77',
    infoHex: '#60a5fa',
    infoRgb: '96, 165, 250',
    chartIncome: '#00e5ff',
    chartExpense: '#ff5c72',
    chartAccent1: '#00e5ff',
    chartAccent2: '#2ee59d',
    chartAccent3: '#ffb84d',
    chartAccent4: '#ff5c72',
    chartRamp: ['#00e5ff', '#3b82f6', '#818cf8', '#2dd4bf', '#c084fc', '#e5b869', '#889bb8'],
  },
  yellow: {
    id: 'yellow',
    primaryHex: '#f5b82e',
    primaryRgb: '245, 184, 46',
    onPrimary: '#1c1404',
    // Cool Sky Cyan tương phản ấm-lạnh với Vàng Hoàng Kim (không bao giờ trùng màu chủ đề)
    secondaryHex: '#38bdf8',
    secondaryRgb: '56, 189, 248',
    surfaceRgb: '24, 18, 9',
    surfaceElevatedRgb: '36, 27, 14',
    textPrimary: '#fdf8ee',
    textSecondary: '#e8d2a6',
    textMuted: '#a99776',
    successHex: '#34d399',
    successRgb: '52, 211, 153',
    dangerHex: '#fb5660',
    dangerRgb: '251, 86, 96',
    // Cam đậm (Tangerine) tách biệt rõ với Primary Gold (#f5b82e)
    warningHex: '#fb923c',
    warningRgb: '251, 146, 60',
    infoHex: '#818cf8',
    infoRgb: '129, 140, 248',
    chartIncome: '#34d399',
    chartExpense: '#fb5660',
    chartAccent1: '#f5b82e',
    chartAccent2: '#34d399',
    chartAccent3: '#7dd3fc',
    chartAccent4: '#fb5660',
    chartRamp: ['#f5b82e', '#e87a48', '#68b88e', '#c99768', '#d47c99', '#67a9cf', '#9c8e78'],
  },
  red: {
    id: 'red',
    primaryHex: '#f43f5e',
    primaryRgb: '244, 63, 94',
    onPrimary: '#ffffff',
    // Steel Cyan lạnh đối trọng với Crimson nóng
    secondaryHex: '#38bdf8',
    secondaryRgb: '56, 189, 248',
    surfaceRgb: '26, 11, 17',
    surfaceElevatedRgb: '40, 17, 26',
    textPrimary: '#fff2f5',
    textSecondary: '#f2b8c6',
    textMuted: '#b58492',
    successHex: '#2dd4bf',
    successRgb: '45, 212, 191',
    // Tách biệt rõ với Primary Crimson bằng cam đỏ rực (Vermilion)
    dangerHex: '#ff6b35',
    dangerRgb: '255, 107, 53',
    warningHex: '#fbbf24',
    warningRgb: '251, 191, 36',
    infoHex: '#93c5fd',
    infoRgb: '147, 197, 253',
    chartIncome: '#2dd4bf',
    chartExpense: '#ff6b35',
    chartAccent1: '#f43f5e',
    chartAccent2: '#2dd4bf',
    chartAccent3: '#fbbf24',
    chartAccent4: '#ff6b35',
    chartRamp: ['#f43f5e', '#f97352', '#e8b86d', '#d977a6', '#9d7cd8', '#6b93c9', '#8c7a84'],
  },
  green: {
    id: 'green',
    primaryHex: '#10b981',
    primaryRgb: '16, 185, 129',
    onPrimary: '#031c14',
    // Soft Lavender-Violet tách biệt hoàn toàn với Emerald (Primary), Lime (Success) & Amber (Warning)
    secondaryHex: '#a78bfa',
    secondaryRgb: '167, 139, 250',
    surfaceRgb: '7, 24, 20',
    surfaceElevatedRgb: '12, 36, 30',
    textPrimary: '#eefcf6',
    textSecondary: '#a7dfc8',
    textMuted: '#78a694',
    // Tách biệt rõ với Primary Emerald bằng xanh lá sáng (Lime)
    successHex: '#84cc16',
    successRgb: '132, 204, 22',
    dangerHex: '#fb7185',
    dangerRgb: '251, 113, 133',
    warningHex: '#f59e0b',
    warningRgb: '245, 158, 11',
    infoHex: '#38bdf8',
    infoRgb: '56, 189, 248',
    chartIncome: '#84cc16',
    chartExpense: '#fb7185',
    chartAccent1: '#10b981',
    chartAccent2: '#38bdf8',
    chartAccent3: '#f59e0b',
    chartAccent4: '#fb7185',
    chartRamp: ['#10b981', '#2dd4bf', '#a3c95b', '#5da9e9', '#e0a458', '#a78bfa', '#7c968c'],
  },
  purple: {
    id: 'purple',
    primaryHex: '#a855f7',
    primaryRgb: '168, 85, 247',
    onPrimary: '#ffffff',
    // Jade Teal tươi mát đối trọng với Tử Tinh Violet
    secondaryHex: '#2dd4bf',
    secondaryRgb: '45, 212, 191',
    surfaceRgb: '19, 11, 32',
    surfaceElevatedRgb: '30, 18, 48',
    textPrimary: '#f7f2ff',
    textSecondary: '#d4bbf9',
    textMuted: '#9982bc',
    successHex: '#34d399',
    successRgb: '52, 211, 153',
    dangerHex: '#fb6f92',
    dangerRgb: '251, 111, 146',
    warningHex: '#fbbf24',
    warningRgb: '251, 191, 36',
    infoHex: '#60a5fa',
    infoRgb: '96, 165, 250',
    chartIncome: '#34d399',
    chartExpense: '#fb6f92',
    chartAccent1: '#a855f7',
    chartAccent2: '#34d399',
    chartAccent3: '#fbbf24',
    chartAccent4: '#fb6f92',
    chartRamp: ['#a855f7', '#e879b9', '#6c9bf2', '#4fd1b5', '#e5b869', '#eb7a7a', '#8c80a6'],
  },
  magenta: {
    id: 'magenta',
    primaryHex: '#ec4899',
    primaryRgb: '236, 72, 153',
    onPrimary: '#ffffff',
    // Glacial Sky Blue đối trọng với Hồng Anh Đào
    secondaryHex: '#38bdf8',
    secondaryRgb: '56, 189, 248',
    surfaceRgb: '26, 11, 24',
    surfaceElevatedRgb: '40, 18, 36',
    textPrimary: '#fff2f9',
    textSecondary: '#f5bdd8',
    textMuted: '#b3829c',
    successHex: '#2dd4bf',
    successRgb: '45, 212, 191',
    dangerHex: '#ff5757',
    dangerRgb: '255, 87, 87',
    warningHex: '#facc15',
    warningRgb: '250, 204, 21',
    infoHex: '#818cf8',
    infoRgb: '129, 140, 248',
    chartIncome: '#2dd4bf',
    chartExpense: '#ff5757',
    chartAccent1: '#ec4899',
    chartAccent2: '#2dd4bf',
    chartAccent3: '#facc15',
    chartAccent4: '#ff5757',
    chartRamp: ['#ec4899', '#a78bfa', '#f29e74', '#67b7dc', '#f47280', '#dfc076', '#967c8c'],
  },
  orange: {
    id: 'orange',
    primaryHex: '#fb7a28',
    primaryRgb: '251, 122, 40',
    onPrimary: '#1f0d03',
    // Cool Cyan (Fire & Ice) đối trọng với Cam Liệt Hỏa
    secondaryHex: '#38bdf8',
    secondaryRgb: '56, 189, 248',
    surfaceRgb: '26, 15, 9',
    surfaceElevatedRgb: '40, 23, 14',
    textPrimary: '#fff6ef',
    textSecondary: '#f5cba7',
    textMuted: '#b58f72',
    successHex: '#2dd4bf',
    successRgb: '45, 212, 191',
    dangerHex: '#f43f5e',
    dangerRgb: '244, 63, 94',
    warningHex: '#fde047',
    warningRgb: '253, 224, 71',
    infoHex: '#818cf8',
    infoRgb: '129, 140, 248',
    chartIncome: '#2dd4bf',
    chartExpense: '#f43f5e',
    chartAccent1: '#fb7a28',
    chartAccent2: '#2dd4bf',
    chartAccent3: '#fde047',
    chartAccent4: '#f43f5e',
    chartRamp: ['#fb7a28', '#eab348', '#e85d75', '#4db8a8', '#c98863', '#6b9ac4', '#948278'],
  },
  white: {
    id: 'white',
    primaryHex: '#e2e8f0',
    primaryRgb: '226, 232, 240',
    onPrimary: '#0f172a',
    // Champagne Gold nhẹ nhàng tạo điểm nhấn sang trọng trên nền Bạch Kim
    secondaryHex: '#f5b841',
    secondaryRgb: '245, 184, 65',
    surfaceRgb: '15, 18, 24',
    surfaceElevatedRgb: '24, 29, 38',
    textPrimary: '#f8fafc',
    textSecondary: '#cbd5e1',
    textMuted: '#8b9ab0',
    successHex: '#4ade80',
    successRgb: '74, 222, 128',
    dangerHex: '#f87171',
    dangerRgb: '248, 113, 113',
    warningHex: '#fb923c',
    warningRgb: '251, 146, 60',
    infoHex: '#7dd3fc',
    infoRgb: '125, 211, 252',
    chartIncome: '#4ade80',
    chartExpense: '#f87171',
    chartAccent1: '#e2e8f0',
    chartAccent2: '#4ade80',
    chartAccent3: '#fbbf24',
    chartAccent4: '#f87171',
    chartRamp: ['#f1f5f9', '#7db3d9', '#dfc07a', '#6fc49b', '#a896d6', '#d98686', '#8896a8'],
  },
};

export function getThemePalette(themeId?: string | null): ThemePalette {
  if (themeId && themeId in THEME_PALETTES) {
    return THEME_PALETTES[themeId as ThemeId];
  }
  return THEME_PALETTES.cyan;
}

export function getThemeCssVars(themeId?: string | null): Record<string, string> {
  const p = getThemePalette(themeId);
  return {
    '--sao-primary-hex': p.primaryHex,
    '--sao-primary-rgb': p.primaryRgb,
    '--sao-on-primary': p.onPrimary,
    '--sao-secondary-hex': p.secondaryHex,
    '--sao-secondary-rgb': p.secondaryRgb,
    '--sao-surface-rgb': p.surfaceRgb,
    '--sao-surface-elevated-rgb': p.surfaceElevatedRgb,
    '--sao-surface-card': `rgba(${p.surfaceRgb}, 0.86)`,
    '--sao-surface-panel': `rgba(${p.surfaceRgb}, 0.78)`,
    '--sao-surface-modal': `rgba(${p.surfaceRgb}, 0.96)`,
    '--sao-text-primary': p.textPrimary,
    '--sao-text-secondary': p.textSecondary,
    '--sao-text-muted': p.textMuted,
    '--sao-success-hex': p.successHex,
    '--sao-success-rgb': p.successRgb,
    '--sao-danger-hex': p.dangerHex,
    '--sao-danger-rgb': p.dangerRgb,
    '--sao-warning-hex': p.warningHex,
    '--sao-warning-rgb': p.warningRgb,
    '--sao-info-hex': p.infoHex,
    '--sao-info-rgb': p.infoRgb,
  };
}
