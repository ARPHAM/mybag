"use client";

import React, { useState, useEffect, useRef } from 'react';

export interface CleanNumberInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  value?: string | number | readonly string[];
}

/**
 * Chuẩn hóa chuỗi số nhập tay (chống tuyệt đối lỗi 01 / 02 / 00300 do bàn phím tiếng Việt IME & type="number"):
 * - Tự động chuyển dấu phẩy thập phân "," -> "." nếu cho phép số thập phân.
 * - Loại bỏ mọi ký tự không phải số.
 * - Xóa các số 0 thừa ở đầu ("00300" -> "300", "01" -> "1", "00" -> "0"), vẫn giữ nguyên "0.5" và "0.".
 */
export function normalizeNumericString(
  raw: string,
  allowDecimal: boolean,
  allowNegative: boolean
): string {
  if (!raw) return '';
  let s = raw.trim();
  if (allowDecimal) {
    s = s.replace(/,/g, '.');
  }

  let isNeg = false;
  if (allowNegative && s.startsWith('-')) {
    isNeg = true;
  }

  // Giữ lại duy nhất chữ số và tối đa 1 dấu chấm thập phân (nếu cho phép)
  let cleaned = '';
  let hasDot = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch >= '0' && ch <= '9') {
      cleaned += ch;
    } else if (allowDecimal && ch === '.' && !hasDot) {
      hasDot = true;
      cleaned += '.';
    }
  }

  if (!cleaned) return isNeg ? '-' : '';

  if (cleaned.startsWith('.')) {
    cleaned = '0' + cleaned;
  }

  // Xóa số 0 dư ở phần nguyên: "00300" -> "300", "01" -> "1", "00" -> "0", giữ "0.5" & "0."
  if (cleaned.includes('.')) {
    const [intPart, decPart] = cleaned.split('.');
    const normInt = intPart.replace(/^0+(?=\d)/, '') || '0';
    cleaned = `${normInt}.${decPart}`;
  } else {
    cleaned = cleaned.replace(/^0+(?=\d)/, '');
  }

  return isNeg ? `-${cleaned}` : cleaned;
}

function toExternalString(val: string | number | readonly string[] | undefined): string {
  if (val === undefined || val === null) return '';
  return String(val);
}

export default function CleanNumberInput({
  value,
  onChange,
  onFocus,
  onBlur,
  onCompositionEnd,
  step,
  min,
  inputMode,
  ...rest
}: CleanNumberInputProps) {
  const allowDecimal =
    inputMode === 'decimal' ||
    step === 'any' ||
    (step !== undefined && String(step).includes('.'));
  const allowNegative = min === undefined || Number(min) < 0;

  const isFocusedRef = useRef(false);
  const [displayValue, setDisplayValue] = useState<string>(() => toExternalString(value));

  // Đồng bộ khi prop value thay đổi từ bên ngoài (không ghi đè khi user đang gõ/xóa trong ô)
  useEffect(() => {
    if (!isFocusedRef.current) {
      setDisplayValue(toExternalString(value));
    }
  }, [value]);

  const emitCleaned = (rawInput: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = normalizeNumericString(rawInput, allowDecimal, allowNegative);
    setDisplayValue(cleaned);

    if (onChange) {
      // Tạo synthetic event giữ nguyên chuẩn target.value đã làm sạch cho mọi caller hiện có
      const syntheticEvent = Object.create(e, {
        target: {
          writable: false,
          value: Object.assign(Object.create(Object.getPrototypeOf(e.target)), e.target, {
            value: cleaned,
            name: e.target.name,
          }),
        },
        currentTarget: {
          writable: false,
          value: Object.assign(Object.create(Object.getPrototypeOf(e.currentTarget)), e.currentTarget, {
            value: cleaned,
            name: e.currentTarget.name,
          }),
        },
      });
      onChange(syntheticEvent);
    }
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={inputMode || (allowDecimal ? 'decimal' : 'numeric')}
      autoComplete="off"
      value={displayValue}
      onFocus={(e) => {
        isFocusedRef.current = true;
        onFocus?.(e);
      }}
      onChange={(e) => {
        emitCleaned(e.target.value, e);
      }}
      onCompositionEnd={(e) => {
        // Xử lý dứt điểm bộ gõ tiếng Việt (Telex/VNI) sau khi kết thúc tổ hợp phím
        const cleaned = normalizeNumericString(e.currentTarget.value, allowDecimal, allowNegative);
        setDisplayValue(cleaned);
        onCompositionEnd?.(e);
      }}
      onBlur={(e) => {
        isFocusedRef.current = false;
        let finalStr = displayValue;
        if (finalStr === '-' || finalStr === '.') {
          finalStr = '';
        } else if (finalStr.endsWith('.')) {
          finalStr = finalStr.slice(0, -1);
        }
        // Nếu user xóa trống, đồng bộ lại theo giá trị thực tế mà parent đang giữ (VD: "" hoặc "0")
        if (finalStr === '') {
          setDisplayValue(toExternalString(value));
        } else {
          setDisplayValue(finalStr);
        }
        onBlur?.(e);
      }}
    />
  );
}
