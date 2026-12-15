"use client";

import React, { createContext, useContext, useState, useCallback, useMemo, useRef, ReactNode } from 'react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
  duration: number;
  onDismiss?: () => void | Promise<void>;
}

interface ConfirmState {
  isOpen: boolean;
  message: string;
  onConfirm?: () => void | Promise<void>;
  onCancel?: () => void;
}

interface AlertActionsContextType {
  showAlert: (message: string, onConfirm?: () => void | Promise<void>, variant?: ToastVariant) => void;
  showConfirm: (message: string, onConfirm: () => void | Promise<void>, onCancel?: () => void) => void;
}

interface AlertStateContextType {
  toasts: ToastItem[];
  confirmState: ConfirmState;
  dismissToast: (id: string) => void;
  closeConfirm: () => void;
}

const AlertActionsContext = createContext<AlertActionsContextType | undefined>(undefined);
const AlertStateContext = createContext<AlertStateContextType | undefined>(undefined);

function inferToastVariant(message: string): ToastVariant {
  const lower = message.toLowerCase();
  if (/(lỗi|error|không thể|thất bại|vượt quá|sai mật khẩu|không hợp lệ|không tìm thấy|chưa đủ|quá nhanh|tạm khóa|không khớp|failed|mismatch|invalid)/i.test(lower)) {
    return 'error';
  }
  if (/(vui lòng|cần chọn|thiếu |phải sau|không có dữ liệu|không thể xóa|chưa có|hết hạn|cảnh báo|warning)/i.test(lower)) {
    return 'warning';
  }
  if (/(thành công|đã lưu|đã tạo|đã cập nhật|đã xóa|đã thêm|đã mua|đã dọn|đã tạm nghỉ|thưởng:|level up|quest cleared|link start|success)/i.test(lower)) {
    return 'success';
  }
  return 'info';
}

export function AlertProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState>({
    isOpen: false,
    message: ''
  });
  const counterRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => {
      const target = prev.find((t) => t.id === id);
      if (target?.onDismiss) {
        void target.onDismiss();
      }
      return prev.filter((t) => t.id !== id);
    });
  }, []);

  const showAlert = useCallback((message: string, onConfirm?: () => void | Promise<void>, explicitVariant?: ToastVariant) => {
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) return;
    const variant = explicitVariant || inferToastVariant(cleanMsg);
    const isLong = cleanMsg.includes('\n') || cleanMsg.length > 70;
    const duration = variant === 'error' ? 4800 : isLong ? 4200 : 3200;
    counterRef.current += 1;
    const id = `sao-toast-${Date.now()}-${counterRef.current}`;

    setToasts((prev) => {
      const next = [...prev, { id, message: cleanMsg, variant, duration, onDismiss: onConfirm }];
      return next.slice(-4);
    });
  }, []);

  const showConfirm = useCallback((message: string, onConfirm: () => void | Promise<void>, onCancel?: () => void) => {
    setConfirmState({
      isOpen: true,
      message,
      onConfirm,
      onCancel
    });
  }, []);

  const closeConfirm = useCallback(() => {
    setConfirmState((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const actionsValue = useMemo<AlertActionsContextType>(
    () => ({ showAlert, showConfirm }),
    [showAlert, showConfirm]
  );

  const stateValue = useMemo<AlertStateContextType>(
    () => ({ toasts, confirmState, dismissToast, closeConfirm }),
    [toasts, confirmState, dismissToast, closeConfirm]
  );

  return (
    <AlertActionsContext.Provider value={actionsValue}>
      <AlertStateContext.Provider value={stateValue}>
        {children}
      </AlertStateContext.Provider>
    </AlertActionsContext.Provider>
  );
}

export function useSaoAlert() {
  const context = useContext(AlertActionsContext);
  if (context === undefined) {
    throw new Error('useSaoAlert must be used within an AlertProvider');
  }
  return context;
}

export function useSaoAlertState() {
  const context = useContext(AlertStateContext);
  if (context === undefined) {
    throw new Error('useSaoAlertState must be used within an AlertProvider');
  }
  return context;
}
