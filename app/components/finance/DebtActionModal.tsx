"use client";

import { useState, useEffect, useRef } from 'react';
import { Save } from 'lucide-react';
import SaoModal from '@/app/components/SaoModal';
import SaoSelect from '@/app/components/SaoSelect';
import SaoDatePicker from '@/app/components/SaoDatePicker';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import { useSaoAlert } from '@/app/contexts/AlertContext';
import { updateDebt } from '@/app/(main)/finance/api';
import { getVnDateStr } from '@/lib/vnTime';
import { useI18n } from '@/lib/i18n';
import type { DebtItem, WalletSource } from '@/lib/types';
import styles from '@/app/(main)/finance/finance.module.css';

interface DebtActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  debt: DebtItem | null;
  actionType: 'borrow_more' | 'pay_back' | null;
  wallets: WalletSource[];
  onSaved: () => void;
}

export default function DebtActionModal({
  isOpen,
  onClose,
  debt,
  actionType,
  wallets,
  onSaved,
}: DebtActionModalProps) {
  const { t } = useI18n();
  const { showAlert } = useSaoAlert();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [debtActionForm, setDebtActionForm] = useState({
    amount: '',
    wallet_id: '',
    date: getVnDateStr(),
  });

  useEffect(() => {
    if (!isOpen) return;
    setDebtActionForm({
      amount: '',
      wallet_id: '',
      date: getVnDateStr(),
    });
  }, [isOpen, debt, actionType]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!debt || !actionType || submitLockRef.current || isSubmitting) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      await updateDebt(debt.id, {
        action: actionType,
        actionAmount: parseFloat(debtActionForm.amount) || 0,
        wallet_id: debtActionForm.wallet_id,
        date: debtActionForm.date,
      });
      onSaved();
      onClose();
    } catch (err: any) {
      console.error(err);
      showAlert(err.message || 'Lỗi giao dịch nợ');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const isBorrowMore = actionType === 'borrow_more';
  const titleLabel = isBorrowMore
    ? debt?.type === 'lent'
      ? t('finance.lendMore')
      : t('finance.borrowMore')
    : debt?.type === 'lent'
      ? t('finance.collectDebt')
      : t('finance.payDebt');

  return (
    <SaoModal isOpen={isOpen} onClose={onClose} title={t('finance.debtActionTitle')}>
      <form onSubmit={handleSubmit}>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>
            {t('finance.transactWith')}: <span style={{ color: '#fff' }}>{debt?.personName}</span>
          </label>
          <div
            style={{
              padding: '10px',
              background: 'rgba(var(--sao-primary-rgb, 0, 240, 255), 0.1)',
              borderRadius: '0',
              border: '1px solid rgba(var(--sao-primary-rgb, 0, 240, 255), 0.3)',
              color: 'var(--sao-primary-hex, #00f0ff)',
              margin: '5px 0 15px',
            }}
          >
            {t('finance.actionLabel')}: <strong>{titleLabel}</strong>
          </div>
        </div>
        <div className={styles.formRow}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.amountVnd')}</label>
            <SaoInput
              type="number"
              placeholder="VD: 500000"
              value={debtActionForm.amount}
              onChange={(e) => setDebtActionForm({ ...debtActionForm, amount: e.target.value })}
              required
            />
          </div>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.walletsTab')}</label>
            <SaoSelect
              initialValue={debtActionForm.wallet_id}
              placeholder={t('finance.selectWalletPlaceholder')}
              options={wallets.map((w) => ({ value: w.id, label: w.name }))}
              onChange={(v) => setDebtActionForm({ ...debtActionForm, wallet_id: v })}
            />
          </div>
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.actionDate')}</label>
          <SaoDatePicker
            value={debtActionForm.date}
            onChange={(v) => setDebtActionForm({ ...debtActionForm, date: v })}
            required
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: '16px' }}>
          <SaoButton variant="primary" type="submit" loading={isSubmitting}>
            {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />} {t('finance.recordAction')}
          </SaoButton>
        </div>
      </form>
    </SaoModal>
  );
}
