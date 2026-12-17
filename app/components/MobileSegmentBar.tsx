"use client";

import React from 'react';
import styles from './MobileSegmentBar.module.css';

export interface MobileSegmentItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: number | string;
}

interface MobileSegmentBarProps {
  items: MobileSegmentItem[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}

/**
 * Thanh chuyển tác vụ gọn nhẹ chỉ hiển thị trên Mobile (<= 768px).
 * Giúp "cất vợi UI", mỗi màn hình tập trung 1 không gian rộng rãi cho 1 tác vụ.
 */
export default function MobileSegmentBar({
  items,
  activeId,
  onChange,
  className = '',
}: MobileSegmentBarProps) {
  return (
    <div className={`${styles.bar} ${className}`} role="tablist">
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`${styles.tab} ${active ? styles.tabActive : ''}`}
            onClick={() => onChange(item.id)}
          >
            {item.icon && <span className={styles.icon}>{item.icon}</span>}
            <span className={styles.label}>{item.label}</span>
            {item.badge !== undefined && item.badge !== 0 && item.badge !== '' && (
              <span className={styles.badge}>{item.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
