"use client";

import React, { useState, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Link as LinkIcon,
  RotateCcw,
  Check,
  Eye,
  Sliders,
  Image as ImageIcon,
  Laptop,
  Smartphone,
  Copy,
  AlertTriangle,
  Loader2,
  Trash2
} from 'lucide-react';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import SaoImageUpload from '@/app/components/SaoImageUpload';
import { useI18n } from '@/lib/i18n';
import styles from './WallpaperPicker.module.css';

interface WallpaperPreset {
  id: string;
  nameKey: string;
  descKey: string;
  url: string;
  previewUrl: string;
}

const DESKTOP_PRESETS: WallpaperPreset[] = [
  {
    id: 'aincrad',
    nameKey: 'settings.presets.aincrad.name',
    descKey: 'settings.presets.aincrad.desc',
    url: '/image.png',
    previewUrl: '/image.png'
  },
  {
    id: 'cybersao',
    nameKey: 'settings.presets.cybersao.name',
    descKey: 'settings.presets.cybersao.desc',
    url: '/wallpapers/cyber_sao.jpg',
    previewUrl: '/wallpapers/cyber_sao.jpg'
  },
  {
    id: 'yggdrasil',
    nameKey: 'settings.presets.yggdrasil.name',
    descKey: 'settings.presets.yggdrasil.desc',
    url: '/wallpapers/yggdrasil.jpg',
    previewUrl: '/wallpapers/yggdrasil.jpg'
  },
  {
    id: 'underworld',
    nameKey: 'settings.presets.underworld.name',
    descKey: 'settings.presets.underworld.desc',
    url: '/wallpapers/underworld.jpg',
    previewUrl: '/wallpapers/underworld.jpg'
  },
  {
    id: 'nebula',
    nameKey: 'settings.presets.nebula.name',
    descKey: 'settings.presets.nebula.desc',
    url: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=1920&auto=format&fit=crop',
    previewUrl: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=480&auto=format&fit=crop'
  }
];

const MOBILE_PRESETS: WallpaperPreset[] = [
  {
    id: 'aincrad_mobile',
    nameKey: 'settings.presets.aincrad_mobile.name',
    descKey: 'settings.presets.aincrad_mobile.desc',
    url: '/wallpapers/aincrad_mobile.jpg',
    previewUrl: '/wallpapers/aincrad_mobile.jpg'
  },
  {
    id: 'underworld_mobile',
    nameKey: 'settings.presets.underworld_mobile.name',
    descKey: 'settings.presets.underworld_mobile.desc',
    url: '/wallpapers/underworld_mobile.jpg',
    previewUrl: '/wallpapers/underworld_mobile.jpg'
  },
  {
    id: 'yggdrasil_mobile',
    nameKey: 'settings.presets.yggdrasil_mobile.name',
    descKey: 'settings.presets.yggdrasil_mobile.desc',
    url: '/wallpapers/yggdrasil_mobile.jpg',
    previewUrl: '/wallpapers/yggdrasil_mobile.jpg'
  },
  {
    id: 'cybersao',
    nameKey: 'settings.presets.cybersao.name',
    descKey: 'settings.presets.cybersao.desc',
    url: '/wallpapers/cyber_sao.jpg',
    previewUrl: '/wallpapers/cyber_sao.jpg'
  },
  {
    id: 'underworld',
    nameKey: 'settings.presets.underworld.name',
    descKey: 'settings.presets.underworld.desc',
    url: '/wallpapers/underworld.jpg',
    previewUrl: '/wallpapers/underworld.jpg'
  }
];

interface DimPresetConfig {
  key: string;
  labelKey: string;
  value: number;
}

const DIM_PRESETS: DimPresetConfig[] = [
  { key: '40', labelKey: 'settings.dimPresets.light', value: 0.4 },
  { key: '60', labelKey: 'settings.dimPresets.standard', value: 0.6 },
  { key: '75', labelKey: 'settings.dimPresets.dark', value: 0.75 },
  { key: '90', labelKey: 'settings.dimPresets.ultraDark', value: 0.9 }
];

const safeCssUrl = (url: string) => url.replace(/[\r\n]/g, '').replace(/"/g, '\\"');

const validateImageUrl = (url: string, timeoutMs = 8000): Promise<boolean> => {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(true);
      return;
    }
    const img = new window.Image();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);
    img.src = url;
  });
};

const safeSetStorage = (key: string, val: string) => {
  try {
    localStorage.setItem(key, val);
  } catch (err) {
    console.warn(`Cannot persist ${key} to localStorage:`, err);
  }
};

export default function WallpaperPicker() {
  const { t, language } = useI18n();
  const isEn = language === 'en';
  const [deviceTab, setDeviceTab] = useState<'desktop' | 'mobile'>('desktop');
  const [desktopBg, setDesktopBg] = useState<string>('/image.png');
  const [mobileBg, setMobileBg] = useState<string>('');
  const [dimLevel, setDimLevel] = useState<number>(0.6);
  const [urlInput, setUrlInput] = useState<string>('');
  const [urlError, setUrlError] = useState<string>('');
  const [isValidatingUrl, setIsValidatingUrl] = useState<boolean>(false);
  const [customImgStatus, setCustomImgStatus] = useState<'loading' | 'ok' | 'error'>('ok');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const loadFromStorage = useCallback(() => {
    const savedDesktop = localStorage.getItem('sao-custom-bg-desktop') || localStorage.getItem('sao-custom-bg') || '/image.png';
    const savedMobile = localStorage.getItem('sao-custom-bg-mobile') || '';
    setDesktopBg(savedDesktop);
    setMobileBg(savedMobile);

    const savedDim = localStorage.getItem('sao-bg-overlay');
    if (savedDim) {
      const parsed = parseFloat(savedDim);
      if (!isNaN(parsed) && parsed >= 0.1 && parsed <= 0.99) {
        setDimLevel(parsed);
      }
    }
  }, []);

  useEffect(() => {
    // Detect screen width to initialize device tab
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      setDeviceTab('mobile');
    }

    loadFromStorage();
    window.addEventListener('sao-wallpaper-changed', loadFromStorage);
    return () => window.removeEventListener('sao-wallpaper-changed', loadFromStorage);
  }, [loadFromStorage]);

  const dispatchUpdate = () => {
    window.dispatchEvent(new CustomEvent('sao-wallpaper-changed'));
  };

  const currentBg = deviceTab === 'desktop' ? desktopBg : (mobileBg || desktopBg || '/image.png');
  const activePresets = deviceTab === 'desktop' ? DESKTOP_PRESETS : MOBILE_PRESETS;
  const isCustomActive = !activePresets.some(p => p.url === currentBg);
  const isMobileInheritingDesktop = deviceTab === 'mobile' && !mobileBg && desktopBg !== '/image.png';
  const isUploadedCustom = currentBg.startsWith('data:image/') || currentBg.includes('.amazonaws.com/');

  // Đồng bộ ô nhập link với link ảnh nền tùy chỉnh đang áp dụng theo từng tab thiết bị
  useEffect(() => {
    setUrlError('');
    setCopiedLink(false);
    if (isCustomActive && (currentBg.startsWith('http://') || currentBg.startsWith('https://'))) {
      setUrlInput(currentBg);
    } else {
      setUrlInput('');
    }
  }, [deviceTab, currentBg, isCustomActive]);

  // Kiểm tra trạng thái tải của ảnh nền tùy chỉnh đang áp dụng (phát hiện link hỏng -> không bị nền trống mù mờ)
  useEffect(() => {
    if (!isCustomActive || !currentBg) {
      setCustomImgStatus('ok');
      return;
    }
    let cancelled = false;
    setCustomImgStatus('loading');
    validateImageUrl(currentBg, 8000).then((ok) => {
      if (!cancelled) {
        setCustomImgStatus(ok ? 'ok' : 'error');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentBg, isCustomActive]);

  const applyWallpaper = async (url: string) => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return;

    let newDesktop = desktopBg;
    let newMobile = mobileBg;

    if (deviceTab === 'desktop') {
      newDesktop = cleanUrl;
      setDesktopBg(cleanUrl);
      if (cleanUrl === '/image.png') {
        localStorage.removeItem('sao-custom-bg-desktop');
        localStorage.removeItem('sao-custom-bg');
      } else {
        safeSetStorage('sao-custom-bg-desktop', cleanUrl);
        safeSetStorage('sao-custom-bg', cleanUrl);
      }
    } else {
      newMobile = cleanUrl;
      setMobileBg(cleanUrl);
      if (cleanUrl === '/image.png' || !cleanUrl) {
        localStorage.removeItem('sao-custom-bg-mobile');
      } else {
        safeSetStorage('sao-custom-bg-mobile', cleanUrl);
      }
    }

    dispatchUpdate();

    // Đồng bộ lên Backend (Database) và nhận lại URL cố định (wallpapers/) nếu vừa upload từ temp/
    try {
      const res = await fetch('/api/user/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          custom_wallpapers: {
            desktop: newDesktop === '/image.png' ? '' : newDesktop,
            mobile: newMobile,
            overlay_dim: dimLevel
          }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const persisted = data?.user?.custom_wallpapers;
        if (persisted) {
          if (typeof persisted.desktop === 'string' && persisted.desktop && persisted.desktop !== newDesktop) {
            setDesktopBg(persisted.desktop);
            safeSetStorage('sao-custom-bg-desktop', persisted.desktop);
            safeSetStorage('sao-custom-bg', persisted.desktop);
            dispatchUpdate();
          }
          if (typeof persisted.mobile === 'string' && persisted.mobile && persisted.mobile !== newMobile) {
            setMobileBg(persisted.mobile);
            safeSetStorage('sao-custom-bg-mobile', persisted.mobile);
            dispatchUpdate();
          }
        }
      }
    } catch (err) {
      console.error('Failed to sync wallpapers to backend:', err);
    }
  };

  const handleApplyUrl = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlError(t('settings.wallpaperUrlInvalid'));
      return;
    }
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('data:image/')) {
      setUrlError(t('settings.wallpaperUrlPrefix'));
      return;
    }
    setUrlError('');
    setIsValidatingUrl(true);
    const canLoad = await validateImageUrl(trimmed, 8000);
    setIsValidatingUrl(false);

    if (!canLoad) {
      setUrlError(
        isEn
          ? 'Could not load image from this URL (broken link, hotlink-blocked, or not a direct image file).'
          : 'Không tải được ảnh từ link này (link lỗi, bị chặn hotlink hoặc không phải link ảnh trực tiếp).'
      );
      return;
    }

    await applyWallpaper(trimmed);
  };

  const handleUploadSuccess = async (url: string) => {
    setUrlError('');
    const canLoad = await validateImageUrl(url, 8000);
    if (!canLoad) {
      setUrlError(
        isEn
          ? 'Uploaded image could not be verified. Please try another photo.'
          : 'Ảnh tải lên/dán chưa thể hiển thị. Vui lòng thử lại với ảnh khác.'
      );
      return;
    }
    await applyWallpaper(url);
  };

  const handleCopyActiveLink = async () => {
    if (!currentBg || currentBg.startsWith('data:image/')) return;
    try {
      await navigator.clipboard.writeText(currentBg);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleDimChange = async (val: number) => {
    setDimLevel(val);
    localStorage.setItem('sao-bg-overlay', String(val));
    dispatchUpdate();

    try {
      await fetch('/api/user/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          custom_wallpapers: {
            desktop: desktopBg === '/image.png' ? '' : desktopBg,
            mobile: mobileBg,
            overlay_dim: val
          }
        })
      });
    } catch (err) {
      console.error('Failed to sync dim overlay to backend:', err);
    }
  };

  const handleReset = async () => {
    let newDesktop = desktopBg;
    let newMobile = mobileBg;

    if (deviceTab === 'desktop') {
      localStorage.removeItem('sao-custom-bg-desktop');
      localStorage.removeItem('sao-custom-bg');
      setDesktopBg('/image.png');
      newDesktop = '';
    } else {
      localStorage.removeItem('sao-custom-bg-mobile');
      setMobileBg('');
      newMobile = '';
    }

    setUrlInput('');
    setUrlError('');
    dispatchUpdate();

    try {
      await fetch('/api/user/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          custom_wallpapers: {
            desktop: newDesktop,
            mobile: newMobile,
            overlay_dim: dimLevel
          }
        })
      });
    } catch (err) {
      console.error('Failed to sync reset to backend:', err);
    }
  };

  const isPresetActive = (url: string) => {
    if (deviceTab === 'desktop') {
      return desktopBg === url;
    }
    return mobileBg === url || (!mobileBg && desktopBg === url);
  };

  const getCustomDisplayLabel = () => {
    if (currentBg.startsWith('data:image/')) {
      return isEn ? 'Pasted / Uploaded Image (Embedded)' : 'Ảnh đã dán / tải lên (Lưu trực tiếp)';
    }
    if (currentBg.includes('.amazonaws.com/wallpapers/') || currentBg.includes('.amazonaws.com/temp/')) {
      const parts = currentBg.split('/');
      return parts[parts.length - 1] || currentBg;
    }
    return currentBg;
  };

  return (
    <div className={styles.container}>
      {/* SECTION 0: DEVICE SELECTION (DESKTOP 16:9 VS MOBILE 9:16) */}
      <div className={styles.deviceSelectorCard}>
        <div className={styles.deviceSelectorHeader}>
          <div className={styles.deviceSelectorTitle}>
            <Sparkles size={16} className={styles.accentIcon} />
            <span>{t('settings.deviceTabsTitle')}</span>
          </div>
        </div>
        <div className={styles.deviceTabsRow}>
          <button
            type="button"
            className={`${styles.deviceTabBtn} ${deviceTab === 'desktop' ? styles.deviceTabBtnActive : ''}`}
            onClick={() => setDeviceTab('desktop')}
          >
            <Laptop size={18} />
            <span>{t('settings.deviceDesktop')}</span>
          </button>
          <button
            type="button"
            className={`${styles.deviceTabBtn} ${deviceTab === 'mobile' ? styles.deviceTabBtnActive : ''}`}
            onClick={() => setDeviceTab('mobile')}
          >
            <Smartphone size={18} />
            <span>{t('settings.deviceMobile')}</span>
          </button>
        </div>
      </div>

      {/* SECTION 1: SAO CURATED PRESETS */}
      <div className={styles.subSection}>
        <div className={styles.subHeader}>
          <div className={styles.subTitle}>
            <Sparkles size={16} className={styles.accentIcon} />
            <span>
              {t('settings.wallpaperPresets')} ({deviceTab === 'desktop' ? (isEn ? 'Landscape' : 'Màn hình ngang') : (isEn ? 'Portrait' : 'Màn hình dọc')})
            </span>
          </div>
          <button
            type="button"
            className={styles.resetBtn}
            onClick={handleReset}
            title={t('settings.wallpaperReset')}
          >
            <RotateCcw size={14} />
            <span>{t('settings.wallpaperReset')}</span>
          </button>
        </div>

        <div className={styles.presetGrid}>
          {activePresets.map((preset) => {
            const active = isPresetActive(preset.url);
            return (
              <div
                key={preset.id}
                className={`${styles.presetCard} ${active ? styles.presetActive : ''}`}
                onClick={() => applyWallpaper(preset.url)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    applyWallpaper(preset.url);
                  }
                }}
              >
                <div
                  className={`${styles.presetThumb} ${deviceTab === 'mobile' ? styles.presetThumbMobile : ''}`}
                >
                  <img
                    src={preset.previewUrl}
                    alt={t(preset.nameKey)}
                    loading="lazy"
                    decoding="async"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      pointerEvents: 'none',
                    }}
                  />
                  <div className={styles.presetOverlay} />
                  {active && (
                    <span className={styles.presetBadge}>
                      <Check size={12} />
                      <span>{isEn ? 'ACTIVE' : 'ĐANG DÙNG'}</span>
                    </span>
                  )}
                </div>
                <div className={styles.presetMeta}>
                  <div className={styles.presetName}>{t(preset.nameKey)}</div>
                  <div className={styles.presetDesc}>{t(preset.descKey)}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 2: CUSTOM URL & UPLOAD */}
      <div className={styles.subSection}>
        {/* THẺ NEO NỀN TÙY CHỈNH ĐANG ÁP DỤNG (NGOÀI CÁC MẪU MẶC ĐỊNH) */}
        {isCustomActive && (
          <div className={`${styles.customAnchorCard} ${customImgStatus === 'error' ? styles.customAnchorCardError : ''}`}>
            <div className={`${styles.customAnchorThumb} ${deviceTab === 'mobile' ? styles.customAnchorThumbMobile : ''}`}>
              {customImgStatus !== 'error' ? (
                <img
                  src={currentBg}
                  alt={isEn ? 'Active custom wallpaper' : 'Ảnh nền tùy chỉnh đang áp dụng'}
                  className={styles.customAnchorImg}
                  onLoad={() => setCustomImgStatus('ok')}
                  onError={() => setCustomImgStatus('error')}
                />
              ) : (
                <div className={styles.customAnchorBroken}>
                  <AlertTriangle size={22} />
                </div>
              )}
            </div>

            <div className={styles.customAnchorInfo}>
              <div className={styles.customAnchorHeader}>
                <span className={customImgStatus === 'error' ? styles.customAnchorBadgeError : styles.customAnchorBadge}>
                  {customImgStatus === 'error' ? <AlertTriangle size={12} /> : <Check size={12} />}
                  <span>
                    {customImgStatus === 'error'
                      ? (isEn ? 'IMAGE FAILED — USING FALLBACK' : 'LỖI TẢI ẢNH — ĐANG DÙNG NỀN DỰ PHÒNG')
                      : (isEn ? 'CUSTOM WALLPAPER ACTIVE' : 'NỀN TÙY CHỈNH ĐANG ÁP DỤNG')}
                  </span>
                </span>
                <span className={styles.customSourceTag}>
                  {isUploadedCustom
                    ? (isEn ? 'Uploaded / Pasted' : 'Ảnh tải lên / Dán')
                    : (isEn ? 'External Link' : 'Link ảnh ngoài')}
                </span>
              </div>

              {isMobileInheritingDesktop && (
                <div className={styles.customInheritNote}>
                  {isEn
                    ? 'Inheriting Desktop custom wallpaper (set a Mobile wallpaper below to override).'
                    : 'Đang kế thừa nền tùy chỉnh từ Laptop (chọn hoặc tải ảnh ở tab này để dùng riêng cho Điện thoại).'}
                </div>
              )}

              <div className={styles.customAnchorUrlRow} title={currentBg}>
                <LinkIcon size={13} className={styles.customAnchorUrlIcon} />
                <span className={styles.customAnchorUrlText}>{getCustomDisplayLabel()}</span>
              </div>

              <div className={styles.customAnchorActions}>
                {!currentBg.startsWith('data:image/') && (
                  <button
                    type="button"
                    className={styles.anchorActionBtn}
                    onClick={handleCopyActiveLink}
                  >
                    {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedLink ? (isEn ? 'Copied!' : 'Đã chép link') : (isEn ? 'Copy link' : 'Chép link')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`${styles.anchorActionBtn} ${styles.anchorActionBtnDanger}`}
                  onClick={handleReset}
                >
                  <Trash2 size={13} />
                  <span>{isEn ? 'Remove & Reset' : 'Gỡ & Về mặc định'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <div className={styles.customGrid}>
          {/* URL Input Box */}
          <div className={styles.customBox}>
            <div className={styles.boxTitle}>
              <LinkIcon size={16} className={styles.accentIcon} />
              <span>{t('settings.wallpaperCustomUrl')}</span>
            </div>
            <div className={styles.urlInputRow}>
              <SaoInput
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError('');
                }}
                placeholder={t('settings.wallpaperUrlPlaceholder')}
                className={styles.urlInput}
              />
              <SaoButton
                variant="primary"
                onClick={handleApplyUrl}
                disabled={!urlInput.trim() || isValidatingUrl}
              >
                {isValidatingUrl ? (
                  <>
                    <Loader2 size={14} className={styles.spinIcon} />
                    <span>{isEn ? 'Checking...' : 'Đang kiểm tra...'}</span>
                  </>
                ) : (
                  t('settings.wallpaperApplyUrl')
                )}
              </SaoButton>
            </div>
            {urlError && (
              <span className={styles.urlErrorText}>{urlError}</span>
            )}
          </div>

          {/* Upload Box */}
          <div className={styles.customBox}>
            <div className={styles.boxTitle}>
              <ImageIcon size={16} className={styles.accentIcon} />
              <span>{t('settings.wallpaperUpload')}</span>
            </div>
            <div className={styles.uploadRow}>
              <SaoImageUpload
                onUploadSuccess={handleUploadSuccess}
                label={`${t('settings.wallpaperUpload')} (${deviceTab === 'desktop' ? '16:9' : '9:16'})`}
                enableClipboardOption={true}
                variant="primary"
              />
            </div>
            <div className={styles.uploadNote}>
              {t('settings.wallpaperUploadDesc')}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 3: HUD DIMMING LEVEL & LIVE PREVIEW */}
      <div className={styles.subSection}>
        <div className={styles.dimmingLayout}>
          {/* Dimming Controls */}
          <div className={styles.dimmingControlBox}>
            <div className={styles.boxTitle}>
              <Sliders size={16} className={styles.accentIcon} />
              <span>{t('settings.wallpaperDimming')}</span>
              <span className={styles.dimValueBadge}>{Math.round(dimLevel * 100)}%</span>
            </div>
            <p className={styles.dimDesc}>{t('settings.wallpaperDimmingDesc')}</p>

            <div className={styles.dimPillRow}>
              {DIM_PRESETS.map((p) => {
                const active = Math.abs(dimLevel - p.value) < 0.04;
                return (
                  <button
                    key={p.value}
                    type="button"
                    className={`${styles.dimPill} ${active ? styles.dimPillActive : ''}`}
                    onClick={() => handleDimChange(p.value)}
                  >
                    {t(p.labelKey)}
                  </button>
                );
              })}
            </div>

            <div className={styles.sliderContainer}>
              <input
                type="range"
                min="0.2"
                max="0.95"
                step="0.05"
                value={dimLevel}
                onChange={(e) => handleDimChange(parseFloat(e.target.value))}
                className={styles.dimRange}
              />
              <div className={styles.rangeLabels}>
                <span>{t('settings.dimLabels.transparent')}</span>
                <span>{t('settings.dimLabels.standard')}</span>
                <span>{t('settings.dimLabels.oledDark')}</span>
              </div>
            </div>
          </div>

          {/* Live Preview Simulation Card */}
          <div className={styles.previewBox}>
            <div className={styles.boxTitle}>
              <Eye size={16} className={styles.accentIcon} />
              <span>
                {t('settings.wallpaperPreview')} ({deviceTab === 'desktop' ? 'Laptop' : 'Điện thoại'})
              </span>
              {isCustomActive && (
                <span className={styles.customBadge}>{t('settings.wallpaperCustomActive')}</span>
              )}
            </div>

            <div
              className={`${styles.simStage} ${deviceTab === 'mobile' ? styles.simStageMobile : ''}`}
              style={{
                backgroundImage:
                  currentBg && currentBg !== '/image.png'
                    ? `url("${safeCssUrl(currentBg)}"), url("/image.png")`
                    : 'url("/image.png")'
              }}
            >
              {deviceTab === 'mobile' && <div className={styles.mobileNotch} />}
              <div
                className={styles.simOverlay}
                style={{ backgroundColor: `rgba(0, 15, 30, ${dimLevel})` }}
              />
              <div className={styles.simCard}>
                <div className={styles.simCardHeader}>
                  <span className={styles.simDot} />
                  <span className={styles.simHudTitle}>
                    {deviceTab === 'mobile' ? 'MYBAG DI ĐỘNG' : 'MYBAG MÁY TÍNH'}
                  </span>
                </div>
                <div className={styles.simBarTrack}>
                  <div className={styles.simBarFill} />
                </div>
                <div className={styles.simMetaRow} style={deviceTab === 'mobile' ? { fontSize: '0.62rem', gap: 6 } : undefined}>
                  <span style={{ whiteSpace: 'nowrap' }}>{deviceTab === 'mobile' ? 'HP 8.450' : 'HP 8.450/10.000'}</span>
                  <span className={styles.simStatusOk} style={{ whiteSpace: 'nowrap' }}>Sẵn sàng</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
