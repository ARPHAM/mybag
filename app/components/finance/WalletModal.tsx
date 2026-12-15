"use client";

import { useState, useEffect, useRef } from 'react';
import { Save, Trash2 } from 'lucide-react';
import SaoModal from '@/app/components/SaoModal';
import SaoSelect from '@/app/components/SaoSelect';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import { useSaoAlert } from '@/app/contexts/AlertContext';
import { createWallet, updateWallet, deleteWallet } from '@/app/(main)/finance/api';
import { getWalletTypeOptions } from '@/lib/constants';
import { useI18n } from '@/lib/i18n';
import type { WalletSource } from '@/lib/types';
import styles from '@/app/(main)/finance/finance.module.css';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingItem: WalletSource | null;
  wallets: WalletSource[];
  formatMoney: (n: number) => string;
  onSaved: () => void;
}

export default function WalletModal({
  isOpen,
  onClose,
  editingItem,
  wallets,
  formatMoney,
  onSaved,
}: WalletModalProps) {
  const { t } = useI18n();
  const { showAlert, showConfirm } = useSaoAlert();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [walletForm, setWalletForm] = useState({
    name: '',
    type: 'bank',
    color: '#00f0ff',
    balance: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingItem) {
      setWalletForm({
        name: editingItem.name,
        type: editingItem.type,
        color: editingItem.color,
        balance: editingItem.balance.toString(),
      });
    } else {
      setWalletForm({ name: '', type: 'bank', color: '#00f0ff', balance: '' });
    }
  }, [isOpen, editingItem]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const reqData = {
        name: walletForm.name,
        type: walletForm.type,
        color: walletForm.color,
        balance: parseFloat(walletForm.balance) || 0,
      };
      if (editingItem) {
        await updateWallet(editingItem.id, reqData);
      } else {
        await createWallet(reqData);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      console.error(err);
      showAlert(err.message || 'Lỗi lưu nguồn tiền');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDelete = () => {
    if (!editingItem) return;
    if (wallets.length <= 1) {
      showAlert('Bạn không thể xóa ví duy nhất còn lại của mình.');
      return;
    }

    const otherWallets = wallets.filter((w) => w.id !== editingItem.id);
    const targetWallet = otherWallets[0];

    const confirmMsg =
      editingItem.balance > 0
        ? `Ví "${editingItem.name}" hiện còn số dư ${formatMoney(editingItem.balance)}.\nToàn bộ số dư và lịch sử giao dịch/kho sẽ được tự động chuyển nhượng sang ví "${targetWallet.name}".\nBạn có chắc chắn muốn đóng ví này không?`
        : `Bạn có chắc chắn muốn xóa ví "${editingItem.name}"?\nToàn bộ dữ liệu liên quan sẽ được chuyển nhượng an toàn sang ví "${targetWallet.name}".`;

    showConfirm(confirmMsg, async () => {
      try {
        await deleteWallet(editingItem.id, targetWallet.id);
        onSaved();
        onClose();
      } catch (e: any) {
        showAlert(e.message || 'Lỗi xóa ví');
      }
    });
  };

  return (
    <SaoModal
      isOpen={isOpen}
      onClose={onClose}
      title={`${editingItem ? t('common.edit') : t('common.add')} ${t('finance.walletsTab')}`}
    >
      <form onSubmit={handleSubmit}>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.walletName')}</label>
          <SaoInput
            type="text"
            placeholder={t('finance.walletNamePlaceholder')}
            value={walletForm.name}
            onChange={(e) => setWalletForm({ ...walletForm, name: e.target.value })}
            required
          />
        </div>
        <div className={styles.formRow}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.walletType')}</label>
            <SaoSelect
              value={walletForm.type}
              options={getWalletTypeOptions(t)}
              onChange={(v) => setWalletForm({ ...walletForm, type: v })}
            />
          </div>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.walletColor')}</label>
            <SaoInput
              type="color"
              style={{ padding: '0 5px' }}
              value={walletForm.color}
              onChange={(e) => setWalletForm({ ...walletForm, color: e.target.value })}
              required
            />
          </div>
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.initialBalance')}</label>
          <SaoInput
            type="number"
            placeholder="0"
            value={walletForm.balance}
            onChange={(e) => setWalletForm({ ...walletForm, balance: e.target.value })}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
          <SaoButton variant="primary" type="submit" loading={isSubmitting}>
            {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />}{' '}
            {editingItem ? t('finance.saveChanges') : t('finance.addWallet')}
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
