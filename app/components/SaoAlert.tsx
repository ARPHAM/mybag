"use client";

import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSaoAlertState, ToastItem } from '../contexts/AlertContext';
import { useI18n } from '@/lib/i18n';
import { CheckCircle2, XCircle, AlertTriangle, Info, HelpCircle, X } from 'lucide-react';
import SaoButton from './SaoButton';
import styles from './SaoAlert.module.css';

function SaoToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: string) => void }) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(toast.duration);
  const startedAtRef = useRef(Date.now());

  useEffect(() => {
    if (paused) return;
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, Math.max(200, remainingRef.current));

    return () => {
      window.clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
    };
  }, [paused, toast.id, onDismiss]);

  const variantClass =
    toast.variant === 'success'
      ? styles.toastSuccess
      : toast.variant === 'error'
        ? styles.toastError
        : toast.variant === 'warning'
          ? styles.toastWarning
          : styles.toastInfo;

  const Icon =
    toast.variant === 'success'
      ? CheckCircle2
      : toast.variant === 'error'
        ? XCircle
        : toast.variant === 'warning'
          ? AlertTriangle
          : Info;

  return (
    <div
      role={toast.variant === 'error' ? 'alert' : 'status'}
      className={`${styles.toastShell} ${variantClass}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className={styles.toastBody}>
        <span className={styles.toastAccentRail} aria-hidden="true" />
        <span className={styles.toastIcon}>
          <Icon size={18} strokeWidth={2.3} />
        </span>
        <div className={styles.toastMessage}>
          {toast.message.split('\n').map((line, i, arr) => (
            <React.Fragment key={i}>
              {line}
              {i !== arr.length - 1 && <br />}
            </React.Fragment>
          ))}
        </div>
        <button
          type="button"
          className={styles.toastCloseBtn}
          onClick={() => onDismiss(toast.id)}
          aria-label="Đóng thông báo"
        >
          <X size={14} />
        </button>
        <span
          className={styles.toastProgress}
          style={{
            animationDuration: `${toast.duration}ms`,
            animationPlayState: paused ? 'paused' : 'running'
          }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

export default function SaoAlert() {
  const { toasts, confirmState, dismissToast, closeConfirm } = useSaoAlertState();
  const { t } = useI18n();
  const [mounted, setMounted] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const confirmLockRef = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const isDestructive = confirmState.isOpen && (confirmState.message.toLowerCase().includes('xóa') || confirmState.message.toLowerCase().includes('delete'));

  const handleConfirm = async () => {
    if (confirmLockRef.current || isConfirming) return;
    if (!confirmState.onConfirm) {
      closeConfirm();
      return;
    }
    confirmLockRef.current = true;
    setIsConfirming(true);
    try {
      await confirmState.onConfirm();
    } finally {
      confirmLockRef.current = false;
      setIsConfirming(false);
      closeConfirm();
    }
  };

  const handleCancel = () => {
    if (isConfirming) return;
    if (confirmState.onCancel) confirmState.onCancel();
    closeConfirm();
  };

  return createPortal(
    <>
      {toasts.length > 0 && (
        <div className={styles.toastStack} aria-live="polite">
          {toasts.map((toast) => (
            <SaoToastCard key={toast.id} toast={toast} onDismiss={dismissToast} />
          ))}
        </div>
      )}

      {confirmState.isOpen && (
        <div className={styles.alertOverlay}>
          <div className={`${styles.alertShell} ${isDestructive ? styles.alertShellDanger : ''}`}>
            <div className={styles.alertBox}>
              <div className={`${styles.iconContainer} ${isDestructive ? styles.error : ''}`}>
                <HelpCircle size={42} />
              </div>

              <div className={styles.message}>
                {confirmState.message.split('\n').map((line, i, arr) => (
                  <React.Fragment key={i}>
                    {line}
                    {i !== arr.length - 1 && <br />}
                  </React.Fragment>
                ))}
              </div>

              <div className={styles.buttonGroup}>
                <SaoButton type="button" variant="default" onClick={handleCancel} disabled={isConfirming}>
                  {t('common.cancel').toUpperCase()}
                </SaoButton>
                <SaoButton
                  type="button"
                  variant={isDestructive ? 'danger' : 'primary'}
                  onClick={handleConfirm}
                  loading={isConfirming}
                  autoFocus
                >
                  {isDestructive ? t('common.delete').toUpperCase() : t('common.confirm').toUpperCase()}
                </SaoButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}
