"use client";

import { Bell, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import type { ProactiveAlert } from './types';
import styles from './YuiAssistant.module.css';

interface YuiBriefingBannerProps {
  alerts: ProactiveAlert[];
  expanded: boolean;
  busy: boolean;
  onToggleExpand: () => void;
  onDismiss: () => void;
  onSelectPrompt: (prompt: string) => void;
}

export default function YuiBriefingBanner({
  alerts,
  expanded,
  busy,
  onToggleExpand,
  onDismiss,
  onSelectPrompt,
}: YuiBriefingBannerProps) {
  const { t } = useI18n();

  if (alerts.length === 0) return null;

  return (
    <div className={styles.alertStrip}>
      <div className={styles.alertStripHeader}>
        <button
          type="button"
          className={styles.alertHeaderBtn}
          onClick={onToggleExpand}
        >
          <Bell size={13} color="#ffaa00" />
          <span className={styles.alertHeaderText}>
            <strong>{alerts.length} {t('yui.reminders')}:</strong> {alerts[0].title}
          </span>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        <button
          type="button"
          className={styles.alertDismissBtn}
          onClick={onDismiss}
          aria-label={t('yui.hideReminders')}
          title={t('yui.hideReminders')}
        >
          <X size={13} />
        </button>
      </div>
      {expanded && (
        <div className={styles.alertList}>
          {alerts.map((al) => (
            <button
              key={al.id}
              type="button"
              className={`${styles.alertItem} ${
                al.severity === 'danger'
                  ? styles.alertDanger
                  : al.severity === 'warning'
                    ? styles.alertWarning
                    : styles.alertInfo
              }`}
              onClick={() => onSelectPrompt(al.suggestedPrompt)}
              disabled={busy}
            >
              <span className={styles.alertItemTitle}>{al.title}</span>
              <span className={styles.alertItemDetail}>{al.detail}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
