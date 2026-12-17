"use client";

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { BarChart3, Receipt } from 'lucide-react';
import NetWorthCard from './NetWorthCard';
import RecurringBillsPanel from './RecurringBillsPanel';
import MobileSegmentBar from '../MobileSegmentBar';
import SaoFab from '../SaoFab';
import SaoLoading from '../SaoLoading';
import styles from '@/app/(main)/finance/finance.module.css';
import type { WalletSource, Transaction } from '@/lib/types';

const FinanceCharts = dynamic(() => import('./FinanceCharts'), {
  ssr: false,
  loading: () => <SaoLoading />,
});

interface Props {
  wallets: WalletSource[];
  transactions: Transaction[];
  formatMoney: (n: number) => string;
  onAddTransaction: () => void;
  onEditWallet?: (w: WalletSource) => void;
}

export default function OverviewTab({ wallets, transactions, formatMoney, onAddTransaction }: Props) {
  const [mobilePanel, setMobilePanel] = useState<'charts' | 'bills'>('charts');
  const currentMonth = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 7);
  const totalBalance = wallets.reduce((sum, w) => sum + w.balance, 0);
  const monthlyIncome = transactions.filter(t => t.type === 'income' && t.date.startsWith(currentMonth)).reduce((sum, t) => sum + t.amount, 0);
  const monthlyExpense = transactions.filter(t => t.type === 'expense' && t.date.startsWith(currentMonth)).reduce((sum, t) => sum + t.amount, 0);

  return (
    <div className={styles.overviewGrid}>
      <NetWorthCard
        totalBalance={totalBalance}
        monthlyIncome={monthlyIncome}
        monthlyExpense={monthlyExpense}
        formatMoney={formatMoney}
      />

      <MobileSegmentBar
        className={styles.overviewFullRow}
        activeId={mobilePanel}
        onChange={(id) => setMobilePanel(id as 'charts' | 'bills')}
        items={[
          { id: 'charts', label: 'Biểu đồ', icon: <BarChart3 size={14} /> },
          { id: 'bills', label: 'Hóa đơn định kỳ', icon: <Receipt size={14} /> },
        ]}
      />

      <div className={`${styles.overviewFullRow} ${mobilePanel !== 'charts' ? styles.mobileHidden : ''}`}>
        <FinanceCharts transactions={transactions} formatMoney={formatMoney} />
      </div>

      <div className={`${styles.overviewFullRow} ${mobilePanel !== 'bills' ? styles.mobileHidden : ''}`}>
        <RecurringBillsPanel wallets={wallets} formatMoney={formatMoney} />
      </div>

      <SaoFab
        title="Thêm giao dịch"
        onClick={onAddTransaction}
        position="fixed"
      />
    </div>
  );
}
