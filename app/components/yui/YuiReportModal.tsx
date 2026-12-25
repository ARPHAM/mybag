"use client";

import { createPortal } from 'react-dom';
import { AlertTriangle, Check, GraduationCap, Send, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { formatYuiText, type Msg } from './types';
import styles from './YuiAssistant.module.css';

interface YuiReportModalProps {
  mounted: boolean;
  reportingMsgIdx: number | null;
  msgs: Msg[];
  yuiNickname?: string;
  expectedText: string;
  submitting: boolean;
  successNotice: boolean;
  errorNotice: string | null;
  onChangeExpectedText: (val: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export default function YuiReportModal({
  mounted,
  reportingMsgIdx,
  msgs,
  yuiNickname = 'Papa',
  expectedText,
  submitting,
  successNotice,
  errorNotice,
  onChangeExpectedText,
  onClose,
  onSubmit,
}: YuiReportModalProps) {
  const { t } = useI18n();
  const ty = (key: any) => formatYuiText(t(key), yuiNickname);

  if (!mounted || reportingMsgIdx === null) return null;

  let prevPrompt = '(Không có tin nhắn trước đó)';
  for (let k = reportingMsgIdx - 1; k >= 0; k--) {
    if (msgs[k].role === 'user') {
      prevPrompt = msgs[k].text;
      break;
    }
  }

  const cur = msgs[reportingMsgIdx];
  const actionsNote =
    cur && cur.role === 'yui' && cur.plan?.actions?.length
      ? ` (${cur.plan.actions.length} hành động đề xuất)`
      : '';

  return createPortal(
    <div
      className={styles.reportModalOverlay}
      onClick={() => !submitting && onClose()}
      role="dialog"
      aria-modal="true"
    >
      <div className={styles.reportModal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.reportHeader}>
          <div className={styles.reportTitleArea}>
            <div className={styles.reportTitle}>
              <GraduationCap size={16} color="#ffaa00" />
              <span>{t('yui.reportTitle')}</span>
            </div>
            <div className={styles.reportSub}>
              {t('yui.reportDesc')}
            </div>
          </div>
          <button
            type="button"
            className={styles.reportCloseBtn}
            onClick={onClose}
            aria-label={t('yui.reportCancel')}
          >
            <X size={16} />
          </button>
        </div>

        <div className={styles.reportContent}>
          <div className={styles.reportSnippetBox}>
            <span className={styles.reportSnippetLabel}>{ty('yui.reportPromptLabel')}</span>
            <div className={styles.reportSnippetText}>{prevPrompt}</div>
          </div>

          <div className={styles.reportSnippetBox}>
            <span className={styles.reportSnippetLabel}>{t('yui.reportReplyLabel')}</span>
            <div className={styles.reportSnippetText}>
              {(cur?.text || '') + actionsNote}
            </div>
          </div>

          <div className={styles.reportField}>
            <label>{ty('yui.reportExpectedLabel')}</label>
            <textarea
              className={styles.reportTextarea}
              value={expectedText}
              onChange={(e) => onChangeExpectedText(e.target.value)}
              placeholder={t('yui.reportExpectedPlaceholder')}
              rows={3}
              disabled={submitting || successNotice}
              autoFocus
            />
          </div>

          {successNotice && (
            <div className={styles.reportSuccessNotice}>
              <Check size={14} />
              <span>{ty('yui.reportSuccess')}</span>
            </div>
          )}

          {errorNotice && (
            <div className={styles.reportErrorNotice}>
              <AlertTriangle size={14} />
              <span>{errorNotice}</span>
            </div>
          )}
        </div>

        <div className={styles.reportFooter}>
          <button
            type="button"
            className={styles.reportCancelBtn}
            onClick={onClose}
            disabled={submitting}
          >
            {t('yui.reportCancel')}
          </button>
          <button
            type="button"
            className={styles.reportSubmitBtn}
            onClick={onSubmit}
            disabled={submitting || !expectedText.trim() || successNotice}
          >
            <Send size={13} />
            <span>{submitting ? t('yui.reportSubmitting') : t('yui.reportSubmit')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
