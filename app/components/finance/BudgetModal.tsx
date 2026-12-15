"use client";

import { useState, useEffect, useRef } from 'react';
import { Save, Trash2 } from 'lucide-react';
import SaoModal from '@/app/components/SaoModal';
import SaoSelect from '@/app/components/SaoSelect';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import { useSaoAlert } from '@/app/contexts/AlertContext';
import { createBudget, updateBudget, deleteBudget } from '@/app/(main)/finance/api';
import { getFinanceCategoryOptions } from '@/lib/constants';
import { getVnDateStr } from '@/lib/vnTime';
import { useI18n } from '@/lib/i18n';
import type { BudgetPocket } from '@/lib/types';
import styles from '@/app/(main)/finance/finance.module.css';

interface BudgetModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingItem: BudgetPocket | null;
  onSaved: () => void;
}

export default function BudgetModal({
  isOpen,
  onClose,
  editingItem,
  onSaved,
}: BudgetModalProps) {
  const { t } = useI18n();
  const { showAlert, showConfirm } = useSaoAlert();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [budgetForm, setBudgetForm] = useState({
    name: '',
    month: getVnDateStr().slice(0, 7),
    category: 'food',
    limit: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingItem) {
      setBudgetForm({
        name: editingItem.name,
        month: editingItem.month,
        category: editingItem.category,
        limit: editingItem.limit.toString(),
      });
    } else {
      setBudgetForm({
        name: '',
        month: getVnDateStr().slice(0, 7),
        category: 'food',
        limit: '',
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
        name: budgetForm.name,
        month: budgetForm.month,
        category: budgetForm.category,
        limit: parseFloat(budgetForm.limit) || 0,
      };
      if (editingItem) {
        await updateBudget(editingItem.id, reqData);
      } else {
        await createBudget(reqData);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      console.error(err);
      showAlert(err.message || 'Lỗi lưu hạn mức');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDelete = () => {
    if (!editingItem) return;
    showConfirm('Bạn có chắc muốn xóa hạn mức này?', async () => {
      try {
        await deleteBudget(editingItem.id);
        onSaved();
        onClose();
      } catch (e: any) {
        showAlert(e.message || 'Lỗi xóa hạn mức');
      }
    });
  };

  return (
    <SaoModal
      isOpen={isOpen}
      onClose={onClose}
      title={`${editingItem ? t('common.edit') : t('common.add')} ${t('finance.budgetsTab')}`}
    >
      <form onSubmit={handleSubmit}>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.budgetName')}</label>
          <SaoInput
            type="text"
            placeholder={t('finance.budgetNamePlaceholder')}
            value={budgetForm.name}
            onChange={(e) => setBudgetForm({ ...budgetForm, name: e.target.value })}
            required
          />
        </div>
        <div className={styles.formRow}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.budgetMonth')}</label>
            <SaoInput
              type="month"
              value={budgetForm.month}
              onChange={(e) => setBudgetForm({ ...budgetForm, month: e.target.value })}
              required
            />
          </div>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.budgetIconCat')}</label>
            <SaoSelect
              initialValue={budgetForm.category}
              options={getFinanceCategoryOptions(t)}
              onChange={(v) => setBudgetForm({ ...budgetForm, category: v })}
            />
          </div>
        </div>
        <div className={styles.formGroup}>
          <label className={styles.formLabel}>{t('finance.budgetLimit')}</label>
          <SaoInput
            type="number"
            placeholder="VD: 5000000"
            value={budgetForm.limit}
            onChange={(e) => setBudgetForm({ ...budgetForm, limit: e.target.value })}
            required
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
          <SaoButton variant="primary" type="submit" loading={isSubmitting}>
            {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />}{' '}
            {editingItem ? t('finance.saveChanges') : t('finance.setupBudget')}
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
