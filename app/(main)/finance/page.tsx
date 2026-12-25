"use client";

import { useState, useEffect, useCallback } from 'react';
import SaoTabs from '@/app/components/SaoTabs';
import SaoLoading from '@/app/components/SaoLoading';
import { useSaoAlert } from '../../contexts/AlertContext';
import { getVnDateStr } from '@/lib/vnTime';
import { SAO_EVENTS } from '@/lib/saoEvents';
import { useSaoEventRefresh } from '@/hooks/useSaoEventRefresh';
import {
  getWallets,
  getTransactions,
  getBudgets,
  getDebts,
  deleteTransaction,
} from './api';
import styles from './finance.module.css';

import {
  FinanceTabId,
  WalletSource,
  BudgetPocket,
  Transaction,
  DebtItem,
} from '@/lib/types';
import { getFinanceTabs } from '@/lib/constants';
import { useI18n } from '@/lib/i18n';

// Tab components
import OverviewTab from '@/app/components/finance/OverviewTab';
import WalletsTab from '@/app/components/finance/WalletsTab';
import HistoryTab from '@/app/components/finance/HistoryTab';
import BudgetsTab from '@/app/components/finance/BudgetsTab';
import DebtsTab from '@/app/components/finance/DebtsTab';

// Modal components
import TransactionModal from '@/app/components/finance/TransactionModal';
import WalletModal from '@/app/components/finance/WalletModal';
import BudgetModal from '@/app/components/finance/BudgetModal';
import DebtModal from '@/app/components/finance/DebtModal';
import DebtActionModal from '@/app/components/finance/DebtActionModal';

type FinanceModalType = 'wallets' | 'transaction' | 'budgets' | 'debts' | 'debt_action' | null;

export default function FinancePage() {
  const { t } = useI18n();
  const { showAlert, showConfirm } = useSaoAlert();

  const [activeTab, setActiveTab] = useState<FinanceTabId>(() => {
    if (typeof window !== 'undefined') {
      const tabFromUrl = new URLSearchParams(window.location.search).get('tab') as FinanceTabId | null;
      const validTabs: FinanceTabId[] = ['overview', 'wallets', 'budgets', 'debts', 'history'];
      if (tabFromUrl && validTabs.includes(tabFromUrl)) return tabFromUrl;
    }
    return 'overview';
  });

  const [wallets, setWallets] = useState<WalletSource[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<BudgetPocket[]>([]);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [dataVersion, setDataVersion] = useState(0);

  const [activeModal, setActiveModal] = useState<FinanceModalType>(null);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [debtActionType, setDebtActionType] = useState<'borrow_more' | 'pay_back' | null>(null);

  const closeModal = useCallback(() => {
    setActiveModal(null);
    setEditingItem(null);
    setDebtActionType(null);
  }, []);

  const fetchData = useCallback(async (force = false) => {
    setIsLoading(true);
    try {
      // Chỉ tải giao dịch trong 6 tháng gần nhất (khớp tối đa biểu đồ 6 Tháng), tránh tải hàng nghìn bản ghi cũ vào RAM;
      // tab Lịch sử vẫn tự truy vấn server theo bất kỳ khoảng ngày tùy chọn nào.
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
      const startDate6m = getVnDateStr(sixMonthsAgo);

      const [wData, tData, bData, dData]: any = await Promise.all([
        getWallets(force),
        getTransactions({ startDate: startDate6m, force }),
        getBudgets(force),
        getDebts(force),
      ]);

      if (wData) {
        setWallets(
          wData.map((w: any) => ({
            id: w._id,
            name: w.name,
            balance: w.balance,
            type: w.type,
            color: w.color,
          }))
        );
      }
      if (tData) {
        setTransactions(
          tData.map((tx: any) => ({
            id: tx._id,
            type: tx.type,
            amount: tx.amount,
            date: getVnDateStr(tx.date),
            description: tx.description,
            walletName: tx.walletName,
            wallet_id: tx.wallet_id,
            to_wallet_id: tx.to_wallet_id,
            category: tx.category,
          }))
        );
      }
      if (bData) {
        setBudgets(
          bData.map((b: any) => ({
            id: b._id,
            name: b.name,
            category: b.category,
            month: b.month,
            limit: b.limit,
            spent: b.spent,
          }))
        );
      }
      if (dData) {
        setDebts(
          dData.map((d: any) => ({
            id: d._id,
            personName: d.personName,
            type: d.type,
            status: d.status,
            totalAmount: d.totalAmount,
            remainingAmount: d.remainingAmount,
            dueDate: d.dueDate ? getVnDateStr(d.dueDate) : undefined,
            completedDate: d.completedDate ? getVnDateStr(d.completedDate) : undefined,
            history: d.history.map((h: any) => ({
              id: h._id,
              date: getVnDateStr(h.date),
              amount: h.amount,
              type: h.type,
              walletName: h.walletName,
            })),
          }))
        );
      }
      setDataVersion((v) => v + 1);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useSaoEventRefresh(SAO_EVENTS.FINANCE_UPDATED, () => {
    fetchData(true);
  });

  const handleDeleteTransaction = useCallback(
    (id: string) => {
      showConfirm(
        'Bạn có chắc chắn muốn xóa giao dịch này? Số dư ví sẽ được tính toán hoàn trả tương ứng.',
        async () => {
          try {
            await deleteTransaction(id);
            fetchData(true);
            closeModal();
          } catch (err: any) {
            console.error(err);
            showAlert(err.message || 'Lỗi hệ thống');
          }
        }
      );
    },
    [showConfirm, showAlert, fetchData, closeModal]
  );

  const openModal = useCallback((type: Exclude<FinanceModalType, null | 'debt_action'>, item: any = null) => {
    setEditingItem(item);
    setActiveModal(type);
  }, []);

  const openDebtActionModal = useCallback((debt: DebtItem, action: 'borrow_more' | 'pay_back') => {
    setEditingItem(debt);
    setDebtActionType(action);
    setActiveModal('debt_action');
  }, []);

  const formatMoney = useCallback(
    (amount: number) => amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
    []
  );

  const handleSaved = useCallback(() => {
    fetchData(true);
  }, [fetchData]);

  if (isLoading) {
    return (
      <div className={styles.financeContainer}>
        <SaoLoading fullPage />
      </div>
    );
  }

  return (
    <div className={styles.financeContainer}>
      <SaoTabs
        tabs={getFinanceTabs(t).map((tab) => ({ id: tab.id, label: tab.label, icon: <tab.icon size={18} /> }))}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as FinanceTabId)}
        urlParamKey="tab"
      />

      <div className={styles.tabContent}>
        {activeTab === 'overview' && (
          <OverviewTab
            wallets={wallets}
            transactions={transactions}
            formatMoney={formatMoney}
            onAddTransaction={() => openModal('transaction')}
          />
        )}
        {activeTab === 'wallets' && (
          <WalletsTab
            wallets={wallets}
            formatMoney={formatMoney}
            onAdd={() => openModal('wallets')}
            onEdit={(w) => openModal('wallets', w)}
          />
        )}
        {activeTab === 'budgets' && (
          <BudgetsTab
            budgets={budgets}
            formatMoney={formatMoney}
            onAdd={() => openModal('budgets')}
            onEdit={(b) => openModal('budgets', b)}
          />
        )}
        {activeTab === 'history' && (
          <HistoryTab
            transactions={transactions}
            formatMoney={formatMoney}
            onAdd={() => openModal('transaction')}
            onEdit={(tx) => openModal('transaction', tx)}
            onDelete={handleDeleteTransaction}
            refreshTrigger={dataVersion}
          />
        )}
        {activeTab === 'debts' && (
          <DebtsTab
            debts={debts}
            formatMoney={formatMoney}
            onAdd={() => openModal('debts')}
            onEdit={(d) => openModal('debts', d)}
            onDebtAction={openDebtActionModal}
          />
        )}
      </div>

      <TransactionModal
        isOpen={activeModal === 'transaction'}
        onClose={closeModal}
        editingItem={activeModal === 'transaction' ? editingItem : null}
        wallets={wallets}
        formatMoney={formatMoney}
        onSaved={handleSaved}
        onDelete={handleDeleteTransaction}
      />

      <WalletModal
        isOpen={activeModal === 'wallets'}
        onClose={closeModal}
        editingItem={activeModal === 'wallets' ? editingItem : null}
        wallets={wallets}
        formatMoney={formatMoney}
        onSaved={handleSaved}
      />

      <BudgetModal
        isOpen={activeModal === 'budgets'}
        onClose={closeModal}
        editingItem={activeModal === 'budgets' ? editingItem : null}
        onSaved={handleSaved}
      />

      <DebtModal
        isOpen={activeModal === 'debts'}
        onClose={closeModal}
        editingItem={activeModal === 'debts' ? editingItem : null}
        wallets={wallets}
        onSaved={handleSaved}
      />

      <DebtActionModal
        isOpen={activeModal === 'debt_action'}
        onClose={closeModal}
        debt={activeModal === 'debt_action' ? editingItem : null}
        actionType={debtActionType}
        wallets={wallets}
        onSaved={handleSaved}
      />
    </div>
  );
}
