"use client";

import { useState, useEffect, useCallback, useRef } from 'react';
import { CalendarClock, Plus, CheckCircle2, Trash2, Save } from 'lucide-react';
import SaoPanel from '@/app/components/SaoPanel';
import SaoButton from '@/app/components/SaoButton';
import SaoModal from '@/app/components/SaoModal';
import SaoInput from '@/app/components/SaoInput';
import SaoSelect from '@/app/components/SaoSelect';
import { useSaoAlert } from '@/app/contexts/AlertContext';
import {
  getRecurringBills,
  createRecurringBill,
  deleteRecurringBill,
  payRecurringBill,
} from '@/app/(main)/finance/api';
import { getFinanceCategoryOptions } from '@/lib/constants';
import { getVnDateStr } from '@/lib/vnTime';
import { SAO_EVENTS, emitSaoEvent } from '@/lib/saoEvents';
import { useSaoEventRefresh } from '@/hooks/useSaoEventRefresh';
import { useI18n } from '@/lib/i18n';
import type { WalletSource } from '@/lib/types';

export interface RecurringBillItem {
  _id: string;
  name: string;
  type: 'expense' | 'income';
  amount: number;
  category: string;
  wallet_id?: string;
  day_of_month: number;
  last_paid_month?: string;
}

interface RecurringBillsPanelProps {
  wallets: WalletSource[];
  formatMoney: (n: number) => string;
}

export default function RecurringBillsPanel({ wallets, formatMoney }: RecurringBillsPanelProps) {
  const { t, language } = useI18n();
  const { showAlert, showConfirm } = useSaoAlert();
  const [bills, setBills] = useState<RecurringBillItem[]>([]);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [form, setForm] = useState({
    name: '',
    type: 'expense' as 'expense' | 'income',
    amount: '',
    category: 'housing',
    wallet_id: '',
    day_of_month: '1',
  });

  const currentMonth = getVnDateStr().slice(0, 7);

  const loadBills = useCallback(async (force = false) => {
    try {
      const data: any = await getRecurringBills(force);
      if (Array.isArray(data)) setBills(data);
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    void loadBills();
  }, [loadBills]);

  useSaoEventRefresh(SAO_EVENTS.FINANCE_UPDATED, () => {
    void loadBills(true);
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      await createRecurringBill({
        name: form.name.trim(),
        type: form.type,
        amount: parseFloat(form.amount) || 0,
        category: form.category,
        wallet_id: form.wallet_id || wallets[0]?.id,
        day_of_month: Number(form.day_of_month) || 1,
      });
      setIsAddOpen(false);
      setForm({ name: '', type: 'expense', amount: '', category: 'housing', wallet_id: '', day_of_month: '1' });
      await loadBills(true);
      emitSaoEvent(SAO_EVENTS.FINANCE_UPDATED);
      showAlert(language === 'en' ? 'Recurring bill added!' : 'Đã thêm khoản định kỳ!');
    } catch (err: any) {
      showAlert(err?.message || 'Lỗi tạo khoản định kỳ');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handlePay = async (bill: RecurringBillItem) => {
    if (payingId) return;
    setPayingId(bill._id);
    try {
      const res: any = await payRecurringBill(bill._id, bill.wallet_id || wallets[0]?.id);
      showAlert(res?.message || `Đã ghi nhận "${bill.name}"!`);
      await loadBills(true);
      emitSaoEvent(SAO_EVENTS.FINANCE_UPDATED);
    } catch (err: any) {
      showAlert(err?.message || 'Lỗi thanh toán khoản định kỳ');
    } finally {
      setPayingId(null);
    }
  };

  const handleDelete = (bill: RecurringBillItem) => {
    showConfirm(`Xóa khoản định kỳ "${bill.name}"?`, async () => {
      try {
        await deleteRecurringBill(bill._id);
        await loadBills(true);
        emitSaoEvent(SAO_EVENTS.FINANCE_UPDATED);
      } catch (err: any) {
        showAlert(err?.message || 'Lỗi xóa khoản định kỳ');
      }
    });
  };

  return (
    <>
      <SaoPanel
        title={language === 'en' ? 'Monthly Recurring Bills & Income' : 'Hóa đơn & Thu/Chi định kỳ hàng tháng'}
        icon={<CalendarClock size={18} />}
        variant="primary"
        headerActions={
          <SaoButton
            type="button"
            variant="primary"
            onClick={() => {
              setForm((prev) => ({ ...prev, wallet_id: prev.wallet_id || wallets[0]?.id || '' }));
              setIsAddOpen(true);
            }}
            style={{ fontSize: '0.76rem', padding: '5px 10px' }}
          >
            <Plus size={14} />
            <span>{language === 'en' ? 'Add' : 'Thêm'}</span>
          </SaoButton>
        }
      >
        {bills.length === 0 ? (
          <div style={{ color: 'var(--sao-text-secondary, rgba(160, 196, 255, 0.72))', fontSize: '0.82rem', padding: '8px 2px' }}>
            {language === 'en'
              ? 'Add fixed monthly items (rent, electricity, internet, salary) to pay in 1 click and sync to Calendar.'
              : 'Thêm các khoản cố định hàng tháng (tiền nhà, điện nước, mạng, lương...) để thanh toán 1 chạm và tự hiện lên Lịch.'}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 10 }}>
            {bills.map((bill) => {
              const isPaid = bill.last_paid_month === currentMonth;
              return (
                <div
                  key={bill._id}
                  style={{
                    padding: '10px 12px',
                    background: isPaid ? 'rgba(var(--sao-success-rgb, 0, 255, 170), 0.06)' : 'rgba(var(--sao-surface-rgb, 6, 18, 35), 0.65)',
                    border: `1px solid ${isPaid ? 'rgba(var(--sao-success-rgb, 0, 255, 170), 0.35)' : 'rgba(var(--sao-primary-rgb, 0, 240, 255), 0.25)'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ color: '#fff', fontWeight: 700, fontSize: '0.86rem' }}>{bill.name}</div>
                      <div style={{ color: 'var(--sao-text-muted, #94a3b8)', fontSize: '0.74rem', marginTop: 2 }}>
                        {language === 'en' ? `Day ${bill.day_of_month} monthly` : `Ngày ${bill.day_of_month} hàng tháng`}
                      </div>
                    </div>
                    <div
                      style={{
                        fontWeight: 800,
                        fontSize: '0.86rem',
                        color: bill.type === 'income' ? 'var(--sao-success-hex, #00ffaa)' : 'var(--sao-danger-hex, #ff6b6b)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {bill.type === 'income' ? '+' : '-'}
                      {formatMoney(bill.amount)} đ
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    {isPaid ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.74rem', color: 'var(--sao-success-hex, #00ffaa)', fontWeight: 700 }}>
                        <CheckCircle2 size={13} />
                        {language === 'en' ? 'Paid this month' : 'Đã ghi nhận tháng này'}
                      </span>
                    ) : (
                      <SaoButton
                        type="button"
                        variant="primary"
                        loading={payingId === bill._id}
                        onClick={() => handlePay(bill)}
                        style={{ fontSize: '0.73rem', padding: '4px 10px' }}
                      >
                        <CheckCircle2 size={13} />
                        <span>{bill.type === 'income' ? (language === 'en' ? 'Receive' : 'Đã nhận') : (language === 'en' ? 'Mark Paid' : 'Thanh toán')}</span>
                      </SaoButton>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDelete(bill)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'rgba(var(--sao-danger-rgb, 255, 100, 100), 0.75)',
                        cursor: 'pointer',
                        padding: 4,
                      }}
                      title={t('common.delete')}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SaoPanel>

      <SaoModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title={language === 'en' ? 'Add Recurring Bill / Income' : 'Thêm khoản định kỳ hàng tháng'}
      >
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--sao-text-secondary, #a0c4ff)', marginBottom: 4 }}>
              {language === 'en' ? 'Name' : 'Tên khoản định kỳ'}
            </label>
            <SaoInput
              type="text"
              placeholder="VD: Tiền thuê nhà, Internet, Lương..."
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--sao-text-secondary, #a0c4ff)', marginBottom: 4 }}>
                {t('finance.txType')}
              </label>
              <SaoSelect
                value={form.type}
                options={[
                  { value: 'expense', label: t('finance.expense') },
                  { value: 'income', label: t('finance.income') },
                ]}
                onChange={(v) => setForm({ ...form, type: v as 'expense' | 'income' })}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--sao-text-secondary, #a0c4ff)', marginBottom: 4 }}>
                {language === 'en' ? 'Day of month (1-31)' : 'Ngày hàng tháng (1-31)'}
              </label>
              <SaoInput
                type="number"
                min="1"
                max="31"
                value={form.day_of_month}
                onChange={(e) => setForm({ ...form, day_of_month: e.target.value })}
                required
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--sao-text-secondary, #a0c4ff)', marginBottom: 4 }}>
                {t('finance.amountVnd')}
              </label>
              <SaoInput
                type="number"
                placeholder="VD: 3500000"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                required
              />
            </div>
            {form.type === 'expense' && (
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--sao-text-secondary, #a0c4ff)', marginBottom: 4 }}>
                  {t('finance.category')}
                </label>
                <SaoSelect
                  value={form.category}
                  options={getFinanceCategoryOptions(t)}
                  onChange={(v) => setForm({ ...form, category: v })}
                />
              </div>
            )}
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--sao-text-secondary, #a0c4ff)', marginBottom: 4 }}>
              {t('finance.walletsTab')}
            </label>
            <SaoSelect
              value={form.wallet_id}
              placeholder={t('finance.selectWalletPlaceholder')}
              options={wallets.map((w) => ({ value: w.id, label: `${w.name} (${formatMoney(w.balance)} đ)` }))}
              onChange={(v) => setForm({ ...form, wallet_id: v })}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
            <SaoButton type="button" variant="default" onClick={() => setIsAddOpen(false)}>
              {t('common.cancel')}
            </SaoButton>
            <SaoButton type="submit" variant="primary" loading={isSubmitting}>
              {!isSubmitting && <Save size={15} />}
              <span>{t('common.save')}</span>
            </SaoButton>
          </div>
        </form>
      </SaoModal>
    </>
  );
}
