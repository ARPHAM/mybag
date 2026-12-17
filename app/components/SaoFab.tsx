"use client";

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';
import SaoButton, { ButtonVariant } from './SaoButton';
import styles from './SaoFab.module.css';

export interface SaoFabProps {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  icon?: React.ReactNode;
  title?: string;
  ariaLabel?: string;
  variant?: ButtonVariant;
  position?: 'absolute' | 'fixed';
  className?: string;
  style?: React.CSSProperties;
}

export default function SaoFab({
  onClick,
  icon,
  title,
  ariaLabel,
  variant = 'primary',
  position = 'fixed',
  className = '',
  style
}: SaoFabProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const button = (
    <SaoButton
      type="button"
      variant={variant}
      shape="round"
      className={`${styles.fab} ${styles[position]} ${className}`}
      title={title}
      aria-label={ariaLabel || title}
      onClick={onClick}
      style={style}
    >
      {icon || <Plus size={26} strokeWidth={2.5} />}
    </SaoButton>
  );

  // Portal ra document.body khi position="fixed" để không bao giờ bị bẫy bởi transform / contain: layout / clip-path của container cha đang cuộn
  if (position === 'fixed') {
    if (!mounted) return null;
    return createPortal(button, document.body);
  }

  return button;
}
