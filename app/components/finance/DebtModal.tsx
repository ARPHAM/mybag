"use client";

import { useState, useEffect, useRef } from 'react';
import { Save, Trash2 } from 'lucide-react';
import SaoModal from '@/app/components/SaoModal';
import SaoSelect from '@/app/components/SaoSelect';
import SaoDatePicker from '@/app/components/SaoDatePicker';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import { useSaoAlert } from '@/app/contexts/AlertContext';
import { createDebt, updateDebt, deleteDebt } from '@/app/(main)/finance/api';
import { useI18n } from '@/lib/i18n';
import type { DebtItem, WalletSource } from '@/lib/types';
import styles from '@/app/(main)/finance/finance.module.css';

interface DebtModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingItem: DebtItem | null;
  wallets: WalletSource[];
  onSaved: () => void;
}

export default function DebtModal({
  isOpen,
  onClose,
  editingItem,
  wallets,
  onSaved,
}: DebtModalProps) {
  const { t } = useI18n();
  const { showAlert, showConfirm } = useSaoAlert();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [debtForm, setDebtForm] = useState({
    personName: '',
    type: 'lent',
    status: 'unpaid',
    amount: '',
    dueDate: '',
    wallet_id: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingItem) {
      setDebtForm({
        personName: editingItem.personName,
        type: editingItem.type,
        status: editingItem.status,
        amount: editingItem.totalAmount?.toString() || '',
        dueDate: editingItem.dueDate || '',
        wallet_id: '',
      });
    } else {
      setDebtForm({
        personName: '',
        type: 'lent',
        status: 'unpaid',
        amount: '',
        dueDate: '',
        wallet_id: '',
      });
    }
  }, [isOpen, editingItem]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const reqData = {
        personName: debtForm.personName,
        type: debtForm.type,
        status: debtForm.status,
        amount: parseFloat(debtForm.amount) || 0,
        dueDate: debtForm.dueDate,
        wallet_id: debtForm.wallet_id,
      };
      if (editingItem) {
        await updateDebt(editingItem.id, reqData);
      } else {
        await createDebt(reqData);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      console.error(err);
      showAlert(err.message || 'Lỗi lưu sổ nợ');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDelete = () => {
    if (!editingItem) return;
    showConfirm(
      'Bạn có chắc muốn xóa sổ nợ này? Lưu ý: Xóa sổ nợ sẽ không hoàn lại các giao dịch đã ghi nhận trong ví.',
      async () => {
        try {
          await deleteDebt(editingItem.id);
          onSaved();
          onClose();
        } catch (e: any) {
          showAlert(e.message || 'Lỗi xóa sổ nợ');
        }
      }
    );
  };

  return (
    <SaoModal
      isOpen={isOpen}
      onClose={onClose}
      title={`${editingItem ? t('common.edit') : t('common.add')} ${t('finance.debtsTab')}`}
    >
      <form onSubmit={handleSubmit}>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.debtPerson')}</label>
          <SaoInput
            type="text"
            placeholder={t('finance.debtPersonPlaceholder')}
            value={debtForm.personName}
            onChange={(e) => setDebtForm({ ...debtForm, personName: e.target.value })}
            required
          />
        </div>
        <div className={styles.formRow}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.debtType')}</label>
            <SaoSelect
              initialValue={debtForm.type}
              options={[
                { value: 'lent', label: t('finance.lentDesc') },
                { value: 'borrowed', label: t('finance.borrowedDesc') },
              ]}
              onChange={(v) => setDebtForm({ ...debtForm, type: v })}
            />
          </div>
          {editingItem && (
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.debtStatus')}</label>
              <SaoSelect
                initialValue={debtForm.status}
                options={[
                  { value: 'unpaid', label: t('finance.statusUnpaid') },
                  { value: 'partial', label: t('finance.statusPartial') },
                  { value: 'paid', label: t('finance.statusPaid') },
                ]}
                onChange={(v) => setDebtForm({ ...debtForm, status: v })}
              />
            </div>
          )}
        </div>
        {!editingItem && (
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.amountVnd')}</label>
            <SaoInput
              type="number"
              placeholder="VD: 1000000"
              value={debtForm.amount}
              onChange={(e) => setDebtForm({ ...debtForm, amount: e.target.value })}
              required
            />
          </div>
        )}
        <div className={styles.formRow}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.dueDate')}</label>
            <SaoDatePicker value={debtForm.dueDate} onChange={(v) => setDebtForm({ ...debtForm, dueDate: v })} />
          </div>
          {!editingItem && (
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.walletTransfer')}</label>
              <SaoSelect
                initialValue={debtForm.wallet_id}
                placeholder={t('finance.selectWalletPlaceholder')}
                options={wallets.map((w) => ({ value: w.id, label: w.name }))}
                onChange={(v) => setDebtForm({ ...debtForm, wallet_id: v })}
              />
            </div>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
          <SaoButton variant="primary" type="submit" loading={isSubmitting}>
            {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />}{' '}
            {editingItem ? t('finance.saveChanges') : t('finance.addDebt')}
          </SaoButton>
          {editingItem && (
            <SaoButton variant="danger" type="button" disabled={isSubmitting} onClick={handleDelete}>
              <Trash2 size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('common.delete')}
            </SaoButton>
          )}
        </div>
      </form>
    </SaoModal>
  );
}
