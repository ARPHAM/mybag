"use client";

import React, { useState, useEffect } from 'react';
import { PackageCheck, Wallet as WalletIcon, Calendar } from 'lucide-react';
import SaoModal from '@/app/components/SaoModal';
import SaoInput from '@/app/components/SaoInput';
import SaoSelect from '@/app/components/SaoSelect';
import SaoDatePicker from '@/app/components/SaoDatePicker';
import SaoButton from '@/app/components/SaoButton';
import { GroceryItem } from '@/lib/types';
import { useI18n } from '@/lib/i18n';
import styles from './ShoppingModal.module.css';

export interface WalletOption {
  _id?: string;
  id?: string;
  name: string;
  balance?: number;
}

interface ShoppingPurchaseModalProps {
  item: GroceryItem | null;
  wallets: WalletOption[];
  onClose: () => void;
  onConfirm: (
    item: GroceryItem,
    payload: {
      amount: number;
      wallet_id?: string;
      quantity: number;
      unit: string;
      addToInventory: boolean;
      inventoryCategory: 'food' | 'spices' | 'utilities';
      expiryDate?: string;
      isGift?: boolean;
    }
  ) => Promise<void> | void;
}

function addDaysLocal(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().split('T')[0];
}

export default function ShoppingPurchaseModal({
  item,
  wallets,
  onClose,
  onConfirm
}: ShoppingPurchaseModalProps) {
  const { t, language } = useI18n();
  const [amount, setAmount] = useState<string>('');
  const [walletId, setWalletId] = useState<string>('');
  const [quantity, setQuantity] = useState<string>('1');
  const [unit, setUnit] = useState<string>('món');
  const [addToInventory, setAddToInventory] = useState<boolean>(true);
  const [inventoryCategory, setInventoryCategory] = useState<'food' | 'spices' | 'utilities'>('food');
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (item) {
      setAmount('');
      const defaultW = wallets[0]?._id || wallets[0]?.id || '';
      setWalletId(defaultW);
      setQuantity(String(item.quantity ?? 1));
      setUnit(item.unit || 'món');
      setAddToInventory(true);
      setInventoryCategory(item.category === 'food' ? 'food' : 'utilities');
      setExpiryDate('');
    }
  }, [item, wallets]);

  if (!item) return null;

  const numericAmount = Math.max(0, Math.round(Number(amount) || 0));

  const walletOptions = wallets.map((w) => {
    const id = w._id || w.id || '';
    const bal = typeof w.balance === 'number' ? ` (${w.balance.toLocaleString('vi-VN')}đ)` : '';
    return { value: id, label: `${w.name}${bal}` };
  });

  const invCategoryOptions = [
    { value: 'food', label: t('shopping.catMainFood') },
    { value: 'spices', label: t('shopping.catSpices') },
    { value: 'utilities', label: t('shopping.catUtilities') }
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const qtyNum = Number(quantity);
    if (isNaN(qtyNum) || qtyNum <= 0) return;

    setIsSubmitting(true);
    try {
      await onConfirm(item, {
        amount: numericAmount,
        wallet_id: numericAmount > 0 ? walletId : undefined,
        quantity: qtyNum,
        unit: unit.trim() || item.unit,
        addToInventory,
        inventoryCategory,
        expiryDate: expiryDate || undefined,
        isGift: numericAmount === 0
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SaoModal
      isOpen={!!item}
      onClose={onClose}
      title={t('shopping.buyAndStoreModalTitle').replace('{name}', item.name)}
      icon={<PackageCheck size={20} />}
    >
      <form onSubmit={handleSubmit}>
        <div className={styles.formRow}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('shopping.quantity')}</label>
            <SaoInput
              type="number"
              min="0.01"
              step="any"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />
          </div>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('shopping.unit')}</label>
            <SaoInput
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              required
            />
          </div>
        </div>

        <div className={styles.formGroup}>
          <label className={styles.formLabel}>
            {t('shopping.amountPaidLabel')}
          </label>
          <SaoInput
            type="number"
            min="0"
            step="1000"
            placeholder="VD: 85000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
          />
        </div>

        {numericAmount > 0 && (
          <div className={styles.formGroup}>
            <label className={styles.formLabel} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <WalletIcon size={13} />
              {t('shopping.walletSource')}
            </label>
            <SaoSelect
              options={walletOptions}
              initialValue={walletId}
              onChange={(val) => setWalletId(val)}
            />
          </div>
        )}

        <div className={styles.formGroup} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <input
            id="purchase-add-to-inv"
            type="checkbox"
            checked={addToInventory}
            onChange={(e) => setAddToInventory(e.target.checked)}
            style={{ width: 16, height: 16, accentColor: 'var(--sao-primary-hex, #00f0ff)', cursor: 'pointer' }}
          />
          <label htmlFor="purchase-add-to-inv" className={styles.formLabel} style={{ margin: 0, cursor: 'pointer' }}>
            {t('shopping.storeDirectlyLabel')}
          </label>
        </div>

        {addToInventory && (
          <>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('shopping.inventoryCategoryLabel')}</label>
              <SaoSelect
                options={invCategoryOptions}
                initialValue={inventoryCategory}
                onChange={(val) => setInventoryCategory(val as 'food' | 'spices' | 'utilities')}
              />
            </div>

            <div className={styles.formGroup}>
              <label className={styles.formLabel} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Calendar size={13} />
                {t('shopping.expiryDateLabel')}
              </label>
              <SaoDatePicker
                value={expiryDate}
                onChange={(val) => setExpiryDate(val)}
                placeholder={t('shopping.expiryDatePlaceholder')}
              />
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                {[3, 7, 14].map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setExpiryDate(addDaysLocal(days))}
                    style={{
                      padding: '3px 10px',
                      fontSize: '0.75rem',
                      fontFamily: 'Tauri, sans-serif',
                      background: 'rgba(var(--sao-primary-rgb, 0, 240, 255), 0.1)',
                      border: '1px solid rgba(var(--sao-primary-rgb, 0, 240, 255), 0.35)',
                      color: 'var(--sao-primary-hex, #00f0ff)',
                      cursor: 'pointer'
                    }}
                  >
                    {t('shopping.plusDaysChip').replace('{days}', String(days))}
                  </button>
                ))}
                {expiryDate && (
                  <button
                    type="button"
                    onClick={() => setExpiryDate('')}
                    style={{
                      padding: '3px 10px',
                      fontSize: '0.75rem',
                      background: 'rgba(255, 255, 255, 0.06)',
                      border: '1px solid rgba(255, 255, 255, 0.2)',
                      color: '#94a3b8',
                      cursor: 'pointer'
                    }}
                  >
                    {t('shopping.clearExpiry')}
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        <div className={styles.modalFooter}>
          <SaoButton variant="default" onClick={onClose} type="button" disabled={isSubmitting}>
            {t('common.cancel')}
          </SaoButton>
          <SaoButton variant="primary" type="submit" loading={isSubmitting} disabled={numericAmount > 0 && !walletId}>
            {t('shopping.confirmBuyAndStore')}
          </SaoButton>
        </div>
      </form>
    </SaoModal>
  );
}
