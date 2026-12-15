"use client";

import { useState, useEffect, useRef } from 'react';
import { Save, Trash2 } from 'lucide-react';
import SaoModal from '@/app/components/SaoModal';
import SaoSelect from '@/app/components/SaoSelect';
import SaoDatePicker from '@/app/components/SaoDatePicker';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import { useSaoAlert } from '@/app/contexts/AlertContext';
import { createTransaction, updateTransaction } from '@/app/(main)/finance/api';
import { getFinanceCategoryOptions } from '@/lib/constants';
import { getVnDateStr } from '@/lib/vnTime';
import { useI18n } from '@/lib/i18n';
import type { Transaction, WalletSource } from '@/lib/types';
import styles from '@/app/(main)/finance/finance.module.css';

interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingItem: Transaction | null;
  wallets: WalletSource[];
  formatMoney: (n: number) => string;
  onSaved: () => void;
  onDelete: (id: string) => void;
}

export default function TransactionModal({
  isOpen,
  onClose,
  editingItem,
  wallets,
  formatMoney,
  onSaved,
  onDelete,
}: TransactionModalProps) {
  const { t } = useI18n();
  const { showAlert } = useSaoAlert();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [txForm, setTxForm] = useState({
    type: 'expense' as 'expense' | 'income' | 'transfer',
    amount: '',
    date: getVnDateStr(),
    description: '',
    wallet_id: '',
    to_wallet_id: '',
    category: 'food',
  });

  useEffect(() => {
    if (!isOpen) return;
    const formattedDate = editingItem?.date ? getVnDateStr(editingItem.date) : getVnDateStr();
    if (editingItem) {
      setTxForm({
        type: editingItem.type,
        amount: editingItem.amount.toString(),
        wallet_id: editingItem.wallet_id || '',
        to_wallet_id: editingItem.to_wallet_id || '',
        date: formattedDate,
        description: editingItem.description,
        category: editingItem.category || 'food',
      });
    } else {
      setTxForm({
        type: 'expense',
        amount: '',
        wallet_id: wallets[0]?.id || '',
        to_wallet_id: wallets[1]?.id || '',
        date: formattedDate,
        description: '',
        category: 'food',
      });
    }
  }, [isOpen, editingItem, wallets]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const reqData = {
        type: txForm.type,
        amount: parseFloat(txForm.amount) || 0,
        date: txForm.date,
        description: txForm.description,
        category: txForm.type === 'expense' ? txForm.category : undefined,
        wallet_id: txForm.wallet_id,
        to_wallet_id: txForm.to_wallet_id,
      };
      if (editingItem) {
        await updateTransaction(editingItem.id, reqData);
      } else {
        await createTransaction(reqData);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      console.error(err);
      showAlert(err.message || 'Lỗi lưu giao dịch');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const typeLabel =
    txForm.type === 'income'
      ? t('finance.income')
      : txForm.type === 'transfer'
        ? t('finance.transfer')
        : t('finance.expense');

  return (
    <SaoModal
      isOpen={isOpen}
      onClose={onClose}
      title={`${editingItem ? t('common.edit') : t('common.add')} ${typeLabel}`}
    >
      <form onSubmit={handleSubmit}>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.txType')}</label>
          <SaoSelect
            value={txForm.type}
            options={[
              { value: 'expense', label: t('finance.expense') },
              { value: 'income', label: t('finance.income') },
              { value: 'transfer', label: t('finance.transfer') },
            ]}
            onChange={(v) => setTxForm({ ...txForm, type: v as 'expense' | 'income' | 'transfer' })}
          />
        </div>
        <div className={styles.formRow}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.amountVnd')}</label>
            <SaoInput
              type="number"
              placeholder={t('finance.amountPlaceholder')}
              value={txForm.amount}
              onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
              required
            />
          </div>
          {txForm.type === 'expense' && (
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.category')}</label>
              <SaoSelect
                value={txForm.category}
                options={getFinanceCategoryOptions(t)}
                onChange={(v) => setTxForm({ ...txForm, category: v })}
              />
            </div>
          )}
        </div>

        {txForm.type === 'transfer' ? (
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.fromWallet')}</label>
              <SaoSelect
                value={txForm.wallet_id}
                placeholder={t('finance.selectSenderWallet')}
                options={wallets.map((w) => ({ value: w.id, label: `${w.name} (${formatMoney(w.balance)})` }))}
                onChange={(v) => setTxForm({ ...txForm, wallet_id: v })}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.toWallet')}</label>
              <SaoSelect
                value={txForm.to_wallet_id}
                placeholder={t('finance.selectReceiverWallet')}
                options={wallets.map((w) => ({ value: w.id, label: w.name }))}
                onChange={(v) => setTxForm({ ...txForm, to_wallet_id: v })}
              />
            </div>
          </div>
        ) : (
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.walletsTab')}</label>
            <SaoSelect
              value={txForm.wallet_id}
              placeholder={t('finance.selectWalletPlaceholder')}
              options={wallets.map((w) => ({ value: w.id, label: `${w.name} (${formatMoney(w.balance)})` }))}
              onChange={(v) => setTxForm({ ...txForm, wallet_id: v })}
            />
          </div>
        )}

        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.txDate')}</label>
          <SaoDatePicker value={txForm.date} onChange={(v) => setTxForm({ ...txForm, date: v })} required />
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.description')}</label>
          <SaoInput
            isTextarea
            placeholder={t('finance.descPlaceholder')}
            value={txForm.description}
            onChange={(e) => setTxForm({ ...txForm, description: e.target.value })}
            required
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
          <SaoButton variant="primary" type="submit" loading={isSubmitting}>
            {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />}{' '}
            {editingItem ? t('finance.saveChanges') : t('finance.saveTransaction')}
          </SaoButton>
          {editingItem && (
            <SaoButton
              variant="danger"
              type="button"
              disabled={isSubmitting}
              onClick={() => onDelete(editingItem.id)}
            >
              <Trash2 size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('common.delete')}
            </SaoButton>
          )}
        </div>
      </form>
    </SaoModal>
  );
}
