"use client";

import { useState, useEffect, useRef } from 'react';
import { Wallet, Plus, Activity, Save, Trash2, ArrowRightLeft, RotateCcw } from 'lucide-react';
import SaoModal from '@/app/components/SaoModal';
import SaoSelect from '@/app/components/SaoSelect';
import SaoTabs from '@/app/components/SaoTabs';
import SaoDatePicker from '@/app/components/SaoDatePicker';
import SaoLoading from '@/app/components/SaoLoading';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import { useSaoAlert } from '../../contexts/AlertContext';
import { getVnDateStr } from '@/lib/vnTime';
import { computeOptimisticInventoryQtyUpdate } from '@/lib/inventoryHelper';

import { getWallets, getTransactions, getBudgets, getDebts, getInventory, createWallet, createTransaction, createBudget, createDebt, createInventory, updateWallet, updateTransaction, updateBudget, updateDebt, updateInventory, deleteWallet, deleteTransaction, deleteBudget, deleteDebt, deleteInventory } from './api';
import styles from './finance.module.css';

import {
  FinanceTabId,
  WalletSource,
  BudgetPocket,
  Transaction,
  DebtRecord,
  DebtItem,
  InventoryItem
} from '@/lib/types';
import {
  FINANCE_CATEGORY_OPTIONS,
  WALLET_TYPE_OPTIONS,
  INVENTORY_CATEGORY_OPTIONS,
  INVENTORY_UNIT_OPTIONS,
  FINANCE_TABS,
  getFinanceTabs,
  getFinanceCategoryOptions,
  getWalletTypeOptions,
  getInventoryCategoryOptions
} from '@/lib/constants';
import { useI18n } from '@/lib/i18n';

// Tab components
import OverviewTab from '@/app/components/finance/OverviewTab';
import WalletsTab from '@/app/components/finance/WalletsTab';
import HistoryTab from '@/app/components/finance/HistoryTab';
import BudgetsTab from '@/app/components/finance/BudgetsTab';
import DebtsTab from '@/app/components/finance/DebtsTab';
import InventoryTab from '@/app/components/menu/InventoryTab';

export default function FinancePage() {
  const { t } = useI18n();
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
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [dataVersion, setDataVersion] = useState(0);

  // Form states
  const [walletForm, setWalletForm] = useState({ name: '', type: 'bank', color: '#00f0ff', balance: '' });
  const [txForm, setTxForm] = useState({ type: 'expense', amount: '', date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0], description: '', wallet_id: '', to_wallet_id: '', category: 'food' });
  const [budgetForm, setBudgetForm] = useState({ name: '', month: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 7), category: 'food', limit: '' });
  const [debtForm, setDebtForm] = useState({ personName: '', type: 'lent', status: 'unpaid', amount: '', dueDate: '', wallet_id: '' });
  const [debtActionForm, setDebtActionForm] = useState({ amount: '', wallet_id: '', date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0] });
  const [inventoryForm, setInventoryForm] = useState({ name: '', category: 'food', purchaseDate: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0], expiryDate: '', quantity: '', unit: '', isGift: false, totalValue: '', wallet_id: '' });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalType, setModalType] = useState<'wallets' | 'transaction' | 'budgets' | 'debts' | 'debt_action' | 'inventory' | 'history' | 'scan_bill_review'>('transaction');
  const [editingItem, setEditingItem] = useState<any>(null);

  const [isScanningBill, setIsScanningBill] = useState(false);
  const [scannedBillItems, setScannedBillItems] = useState<any[]>([]);
  const [billWalletId, setBillWalletId] = useState('');
  const [debtActionType, setDebtActionType] = useState<'borrow_more' | 'pay_back' | null>(null);
  const [isInventoryFabExpanded, setIsInventoryFabExpanded] = useState(false);

  const closeModal = () => setIsModalOpen(false);
  const { showAlert, showConfirm } = useSaoAlert();

  useEffect(() => {
    fetchData();
    const handleFinanceUpdate = () => fetchData(true);
    window.addEventListener('sao-finance-updated', handleFinanceUpdate);
    return () => window.removeEventListener('sao-finance-updated', handleFinanceUpdate);
  }, []);

  const fetchData = async (force = false) => {
    setIsLoading(true);
    try {
      const [wData, tData, bData, dData]: any = await Promise.all([
        getWallets(force),
        getTransactions(force),
        getBudgets(force),
        getDebts(force)
      ]);

      if (wData) {
        setWallets(wData.map((w: any) => ({
          id: w._id,
          name: w.name,
          balance: w.balance,
          type: w.type,
          color: w.color
        })));
      }
      if (tData) {
        setTransactions(tData.map((t: any) => ({
          id: t._id,
          type: t.type,
          amount: t.amount,
          date: getVnDateStr(t.date),
          description: t.description,
          walletName: t.walletName,
          wallet_id: t.wallet_id,
          to_wallet_id: t.to_wallet_id,
          category: t.category
        })));
      }
      if (bData) {
        setBudgets(bData.map((b: any) => ({
          id: b._id,
          name: b.name,
          category: b.category,
          month: b.month,
          limit: b.limit,
          spent: b.spent
        })));
      }
      if (dData) {
        setDebts(dData.map((d: any) => ({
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
            walletName: h.walletName
          }))
        })));
      }

      const iData: any = await getInventory(force);
      if (iData) {
        setInventory(iData.map((i: any) => ({
          id: i._id,
          name: i.name,
          category: i.category,
          quantity: i.quantity,
          originalQuantity: i.originalQuantity,
          unit: i.unit,
          purchaseDate: i.purchaseDate ? getVnDateStr(i.purchaseDate) : undefined,
          expiryDate: i.expiryDate ? getVnDateStr(i.expiryDate) : undefined,
          isGift: i.isGift,
          totalValue: i.totalValue,
          originalValue: i.originalValue,
          wallet_id: i.wallet_id,
          walletName: i.walletName
        })));
      }
      setDataVersion(v => v + 1);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    showConfirm('Bạn có chắc chắn muốn xóa giao dịch này? Số dư ví sẽ được tính toán hoàn trả tương ứng.', async () => {
      try {
        await deleteTransaction(id);
        fetchData(true);
        if (isModalOpen) setIsModalOpen(false);
      } catch (err: any) {
        console.error(err);
        showAlert(err.message || 'Lỗi hệ thống');
      }
    });
  };

  const inventoryRef = useRef<InventoryItem[]>(inventory);
  inventoryRef.current = inventory;
  const qtyQueueRef = useRef<Record<string, { inFlight: boolean; pendingQty: number | null }>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const updateInventoryQty = async (id: string, delta: number) => {
    const currentItem = inventoryRef.current.find(i => i.id === id);
    if (!currentItem) return;

    const computedNextQty = Math.max(0, Number((currentItem.quantity + delta).toFixed(4)));
    const optimistic = computeOptimisticInventoryQtyUpdate(currentItem, computedNextQty);
    const nextList = inventoryRef.current.map(i => i.id === id ? { ...i, ...optimistic } : i);
    inventoryRef.current = nextList;
    setInventory(nextList);

    const slot = qtyQueueRef.current[id] || { inFlight: false, pendingQty: null };
    qtyQueueRef.current[id] = slot;

    if (slot.inFlight) {
      slot.pendingQty = computedNextQty;
      return;
    }

    slot.inFlight = true;
    let targetQty: number | null = computedNextQty;

    try {
      while (targetQty !== null) {
        const res: any = await updateInventory(id, { justUpdateQty: true, quantity: targetQty });
        const doc = res?.data ?? res;

        if (slot.pendingQty !== null) {
          targetQty = slot.pendingQty;
          slot.pendingQty = null;
          continue;
        }

        if (doc && typeof doc.quantity === 'number') {
          setInventory(prev => {
            const synced = prev.map(i => i.id === id ? {
              ...i,
              quantity: doc.quantity,
              totalValue: doc.totalValue,
              originalQuantity: doc.originalQuantity,
              ...(doc.originalValue !== undefined ? { originalValue: doc.originalValue } : {})
            } : i);
            inventoryRef.current = synced;
            return synced;
          });
        }
        window.dispatchEvent(new CustomEvent('sao-inventory-updated', { detail: { source: 'finance-inline', itemId: id } }));
        targetQty = null;
      }
    } catch (err) {
      console.error('Lỗi khi cập nhật số lượng', err);
      slot.pendingQty = null;
      fetchData(true);
    } finally {
      slot.inFlight = false;
    }
  };

  const handleScanBill = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanningBill(true);
    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64data = reader.result;
        try {
          const res = await fetch('/api/ai/scan-bill', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image_data: base64data })
          });
          const data = await res.json();
          if (data && data.items) {
            const items = data.items.map((item: any, index: number) => ({
              ...item,
              id: index,
              isGift: false,
              keep: true,
            }));
            setScannedBillItems(items);
            setBillWalletId('');
            openModal('scan_bill_review');
          } else {
            showAlert(data.error || 'Lỗi quét hóa đơn');
          }
        } catch (err) {
          console.error(err);
          showAlert('Lỗi gọi API AI');
        } finally {
          setIsScanningBill(false);
          e.target.value = '';
        }
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error(error);
      showAlert('Lỗi đọc file hóa đơn');
      setIsScanningBill(false);
      e.target.value = '';
    }
  };

  const handleSaveScannedBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    const itemsToSave = scannedBillItems.filter(i => i.keep);

    const needsWallet = itemsToSave.some(i => !i.isGift && (i.price > 0));
    if (needsWallet && !billWalletId) {
      showAlert('Vui lòng chọn nguồn tiền thanh toán cho hóa đơn này.');
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      for (const item of itemsToSave) {
        const isFoodType = item.category === 'food';

        if (isFoodType) {
          await createInventory({
            name: item.name,
            category: item.category,
            quantity: item.quantity,
            unit: item.unit || 'cái',
            purchaseDate: new Date().toISOString(),
            isGift: item.isGift,
            totalValue: item.price,
            wallet_id: (!item.isGift && item.price > 0) ? billWalletId : undefined
          });
        } else {
          if (!item.isGift && item.price > 0) {
            await createTransaction({
              type: 'expense',
              amount: item.price,
              date: new Date().toISOString(),
              description: `Mua sắm: ${item.name}`,
              category: item.category,
              wallet_id: billWalletId
            });
          }
        }
      }

      closeModal();
      fetchData(true);
    } catch (error) {
      console.error(error);
      showAlert('Có lỗi xảy ra khi lưu một số mặt hàng.');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const openModal = (type: 'wallets' | 'transaction' | 'budgets' | 'debts' | 'debt_action' | 'inventory' | 'history' | 'scan_bill_review', item: any = null) => { //**********
    setModalType(type);
    setEditingItem(item);
    if (type === 'wallets') {
      setWalletForm(item ? { name: item.name, type: item.type, color: item.color, balance: item.balance.toString() } : { name: '', type: 'bank', color: '#00f0ff', balance: '' });
    }
    if (type === 'transaction' || type === 'history') {
      let formattedDate = getVnDateStr();
      if (item && item.date) {
        formattedDate = getVnDateStr(item.date);
      }
      setTxForm(item ? {
        type: item.type, amount: item.amount.toString(), wallet_id: item.wallet_id || '', to_wallet_id: item.to_wallet_id || '', date: formattedDate, description: item.description, category: item.category || 'food'
      } : {
        type: 'expense', amount: '', wallet_id: wallets[0]?.id || '', to_wallet_id: wallets[1]?.id || '', date: formattedDate, description: '', category: 'food'
      });
    }
    if (type === 'budgets') {
      setBudgetForm(item ? {
        name: item.name, month: item.month, category: item.category, limit: item.limit.toString()
      } : {
        name: '', month: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 7), category: 'food', limit: ''
      });
    }
    if (type === 'debts') {
      setDebtForm(item ? {
        personName: item.personName, type: item.type, status: item.status, amount: item.totalAmount?.toString(), dueDate: item.dueDate || '', wallet_id: ''
      } : {
        personName: '', type: 'lent', status: 'unpaid', amount: '', dueDate: '', wallet_id: ''
      });
    }
    if (type === 'inventory') {
      setInventoryForm(item ? {
        name: item.name, category: item.category, purchaseDate: item.purchaseDate || new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0], expiryDate: item.expiryDate || '',
        quantity: item.quantity?.toString(), unit: item.unit, isGift: item.isGift,
        totalValue: item.totalValue?.toString() || '', wallet_id: item.wallet_id || ''
      } : {
        name: '', category: 'food', purchaseDate: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0], expiryDate: '', quantity: '', unit: '', isGift: false, totalValue: '', wallet_id: ''
      });
    }
    setIsModalOpen(true);
  };

  const openDebtActionModal = (debt: DebtItem, action: 'borrow_more' | 'pay_back') => {
    setModalType('debt_action');
    setEditingItem(debt);
    setDebtActionType(action);
    setDebtActionForm({ amount: '', wallet_id: '', date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0] });
    setIsModalOpen(true);
  };

  const formatMoney = (amount: number) =>
    amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  const renderModalContent = () => {
    const handleSaveBudget = async (e: React.FormEvent) => {
      e.preventDefault();
      if (submitLockRef.current || isSubmitting) return;
      submitLockRef.current = true;
      setIsSubmitting(true);
      try {
        const reqData = {
          name: budgetForm.name,
          month: budgetForm.month,
          category: budgetForm.category,
          limit: parseFloat(budgetForm.limit) || 0
        };
        if (editingItem) {
          await updateBudget(editingItem.id, reqData);
        } else {
          await createBudget(reqData);
        }
        fetchData(true);
        setIsModalOpen(false);
      } catch (err: any) {
        console.error(err);
        showAlert(err.message || 'Lỗi lưu hạn mức');
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    };

    const handleSaveDebt = async (e: React.FormEvent) => {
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
          wallet_id: debtForm.wallet_id
        };
        if (editingItem) {
          await updateDebt(editingItem.id, reqData);
        } else {
          await createDebt(reqData);
        }
        fetchData(true);
        setIsModalOpen(false);
      } catch (err: any) {
        console.error(err);
        showAlert(err.message || 'Lỗi lưu sổ nợ');
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    };

    const handleSaveDebtAction = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!editingItem || !debtActionType || submitLockRef.current || isSubmitting) return;
      submitLockRef.current = true;
      setIsSubmitting(true);
      try {
        await updateDebt(editingItem.id, {
          action: debtActionType,
          actionAmount: parseFloat(debtActionForm.amount) || 0,
          wallet_id: debtActionForm.wallet_id,
          date: debtActionForm.date
        });
        fetchData(true);
        setIsModalOpen(false);
      } catch (err: any) {
        console.error(err);
        showAlert(err.message || 'Lỗi giao dịch nợ');
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    };

    const handleSaveInventory = async (e: React.FormEvent) => {
      e.preventDefault();
      if (submitLockRef.current || isSubmitting) return;
      submitLockRef.current = true;
      setIsSubmitting(true);
      try {
        const reqData = {
          name: inventoryForm.name,
          category: inventoryForm.category,
          quantity: parseFloat(inventoryForm.quantity) || 0,
          unit: inventoryForm.unit,
          purchaseDate: inventoryForm.purchaseDate,
          expiryDate: inventoryForm.expiryDate,
          isGift: inventoryForm.isGift,
          totalValue: parseFloat(inventoryForm.totalValue) || 0,
          wallet_id: inventoryForm.wallet_id
        };
        if (editingItem) {
          await updateInventory(editingItem.id, reqData);
        } else {
          await createInventory(reqData);
        }
        fetchData(true);
        setIsModalOpen(false);
      } catch (err: any) {
        console.error(err);
        showAlert(err.message || 'Lỗi lưu kho');
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    };

    const handleDeleteBudget = async (id: string) => {
      showConfirm('Bạn có chắc muốn xóa hạn mức này?', async () => {
        try {
          await deleteBudget(id);
          fetchData(true);
          if (isModalOpen) setIsModalOpen(false);
        } catch (e: any) {
          showAlert(e.message || 'Lỗi xóa hạn mức');
        }
      });
    };

    const handleDeleteDebt = async (id: string) => {
      showConfirm('Bạn có chắc muốn xóa sổ nợ này? Lưu ý: Xóa sổ nợ sẽ không hoàn lại các giao dịch đã ghi nhận trong ví.', async () => {
        try {
          await deleteDebt(id);
          fetchData(true);
          if (isModalOpen) setIsModalOpen(false);
        } catch (e: any) {
          showAlert(e.message || 'Lỗi xóa sổ nợ');
        }
      });
    };

    const handleDeleteInventory = async (id: string) => {
      showConfirm('Bạn có chắc muốn xóa mặt hàng này khỏi kho? Số tiền mua hàng sẽ được hoàn lại vào ví nếu có.', async () => {
        try {
          await deleteInventory(id);
          fetchData(true);
          if (isModalOpen) setIsModalOpen(false);
        } catch (e: any) {
          showAlert(e.message || 'Lỗi xóa hàng tồn');
        }
      });
    };

    const handleDeleteWallet = async (walletToDelete: WalletSource) => {
      if (wallets.length <= 1) {
        showAlert('Bạn không thể xóa ví duy nhất còn lại của mình.');
        return;
      }

      const otherWallets = wallets.filter(w => w.id !== walletToDelete.id);
      const targetWallet = otherWallets[0];

      if (walletToDelete.balance > 0) {
        showConfirm(
          `Ví "${walletToDelete.name}" hiện còn số dư ${formatMoney(walletToDelete.balance)}.\nToàn bộ số dư và lịch sử giao dịch/kho sẽ được tự động chuyển nhượng sang ví "${targetWallet.name}".\nBạn có chắc chắn muốn đóng ví này không?`,
          async () => {
            try {
              await deleteWallet(walletToDelete.id, targetWallet.id);
              fetchData(true);
              setIsModalOpen(false);
            } catch (e: any) {
              showAlert(e.message || 'Lỗi xóa ví');
            }
          }
        );
      } else {
        showConfirm(
          `Bạn có chắc chắn muốn xóa ví "${walletToDelete.name}"?\nToàn bộ dữ liệu liên quan sẽ được chuyển nhượng an toàn sang ví "${targetWallet.name}".`,
          async () => {
            try {
              await deleteWallet(walletToDelete.id, targetWallet.id);
              fetchData(true);
              setIsModalOpen(false);
            } catch (e: any) {
              showAlert(e.message || 'Lỗi xóa ví');
            }
          }
        );
      }
    };

    const handleSaveWallet = async (e: React.FormEvent) => {
      e.preventDefault();
      if (submitLockRef.current || isSubmitting) return;
      submitLockRef.current = true;
      setIsSubmitting(true);
      try {
        const reqData = {
          name: walletForm.name,
          type: walletForm.type,
          color: walletForm.color,
          balance: parseFloat(walletForm.balance) || 0
        };
        if (editingItem) {
          await updateWallet(editingItem.id, reqData);
        } else {
          await createWallet(reqData);
        }
        fetchData(true);
        setIsModalOpen(false);
      } catch (err: any) {
        console.error(err);
        showAlert(err.message || 'Lỗi lưu nguồn tiền');
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    };

    const handleSaveTransaction = async (e: React.FormEvent) => {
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
          to_wallet_id: txForm.to_wallet_id
        };
        if (editingItem) {
          await updateTransaction(editingItem.id, reqData);
        } else {
          await createTransaction(reqData);
        }
        fetchData(true);
        setIsModalOpen(false);
      } catch (err: any) {
        console.error(err);
        showAlert(err.message || 'Lỗi lưu giao dịch');
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    };

    if (modalType === 'transaction' || modalType === 'history') {
      return (
        <form onSubmit={handleSaveTransaction}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.txType')}</label>
            <SaoSelect
              value={txForm.type}
              options={[
                { value: 'expense', label: t('finance.expense') },
                { value: 'income', label: t('finance.income') },
                { value: 'transfer', label: t('finance.transfer') }
              ]}
              onChange={v => setTxForm({ ...txForm, type: v as 'expense' | 'income' | 'transfer' })}
            />
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.amountVnd')}</label>
              <SaoInput type="number" placeholder={t('finance.amountPlaceholder')} value={txForm.amount} onChange={e => setTxForm({ ...txForm, amount: e.target.value })} required />
            </div>
            {txForm.type === 'expense' && (
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>{t('finance.category')}</label>
                <SaoSelect
                  value={txForm.category}
                  options={getFinanceCategoryOptions(t)}
                  onChange={v => setTxForm({ ...txForm, category: v })}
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
                  options={wallets.map(w => ({ value: w.id, label: `${w.name} (${formatMoney(w.balance)})` }))}
                  onChange={v => setTxForm({ ...txForm, wallet_id: v })}
                />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>{t('finance.toWallet')}</label>
                <SaoSelect
                  value={txForm.to_wallet_id}
                  placeholder={t('finance.selectReceiverWallet')}
                  options={wallets.map(w => ({ value: w.id, label: w.name }))}
                  onChange={v => setTxForm({ ...txForm, to_wallet_id: v })}
                />
              </div>
            </div>
          ) : (
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.walletsTab')}</label>
              <SaoSelect
                value={txForm.wallet_id}
                placeholder={t('finance.selectWalletPlaceholder')}
                options={wallets.map(w => ({ value: w.id, label: `${w.name} (${formatMoney(w.balance)})` }))}
                onChange={v => setTxForm({ ...txForm, wallet_id: v })}
              />
            </div>
          )}

          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.txDate')}</label>
            <SaoDatePicker value={txForm.date} onChange={v => setTxForm({ ...txForm, date: v })} required />
          </div>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.description')}</label>
            <SaoInput isTextarea placeholder={t('finance.descPlaceholder')} value={txForm.description} onChange={e => setTxForm({ ...txForm, description: e.target.value })} required></SaoInput>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
            <SaoButton variant="primary" type="submit" loading={isSubmitting}>
              {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />} {editingItem ? t('finance.saveChanges') : t('finance.saveTransaction')}
            </SaoButton>
            {editingItem && (
              <SaoButton variant="danger" type="button" disabled={isSubmitting} onClick={() => handleDeleteTransaction(editingItem.id)}>
                <Trash2 size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('common.delete')}
              </SaoButton>
            )}
          </div>
        </form>
      );
    }

    if (modalType === 'wallets') {
      return (
        <form onSubmit={handleSaveWallet}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.walletName')}</label>
            <SaoInput type="text" placeholder={t('finance.walletNamePlaceholder')} value={walletForm.name} onChange={e => setWalletForm({ ...walletForm, name: e.target.value })} required />
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.walletType')}</label>
              <SaoSelect
                value={walletForm.type}
                options={getWalletTypeOptions(t)}
                onChange={v => setWalletForm({ ...walletForm, type: v })}
              />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.walletColor')}</label>
              <SaoInput type="color" style={{ padding: '0 5px' }} value={walletForm.color} onChange={e => setWalletForm({ ...walletForm, color: e.target.value })} required />
            </div>
          </div>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.initialBalance')}</label>
            <SaoInput type="number" placeholder="0" value={walletForm.balance} onChange={e => setWalletForm({ ...walletForm, balance: e.target.value })} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
            <SaoButton variant="primary" type="submit" loading={isSubmitting}>
              {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />} {editingItem ? t('finance.saveChanges') : t('finance.addWallet')}
            </SaoButton>
            {editingItem && (
              <SaoButton variant="danger" type="button" disabled={isSubmitting} onClick={() => handleDeleteWallet(editingItem)}>
                <Trash2 size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('common.delete')}
              </SaoButton>
            )}
          </div>
        </form>
      );
    }

    if (modalType === 'budgets') {
      return (
        <form onSubmit={handleSaveBudget}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.budgetName')}</label>
            <SaoInput type="text" placeholder={t('finance.budgetNamePlaceholder')} value={budgetForm.name} onChange={e => setBudgetForm({ ...budgetForm, name: e.target.value })} required />
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.budgetMonth')}</label>
              <SaoInput type="month" value={budgetForm.month} onChange={e => setBudgetForm({ ...budgetForm, month: e.target.value })} required />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.budgetIconCat')}</label>
              <SaoSelect
                initialValue={budgetForm.category}
                options={getFinanceCategoryOptions(t)}
                onChange={v => setBudgetForm({ ...budgetForm, category: v })}
              />
            </div>
          </div>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.budgetLimit')}</label>
            <SaoInput type="number" placeholder="VD: 5000000" value={budgetForm.limit} onChange={e => setBudgetForm({ ...budgetForm, limit: e.target.value })} required />
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
            <SaoButton variant="primary" type="submit" loading={isSubmitting}>
              {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />} {editingItem ? t('finance.saveChanges') : t('finance.setupBudget')}
            </SaoButton>
            {editingItem && (
              <SaoButton variant="danger" type="button" disabled={isSubmitting} onClick={() => handleDeleteBudget(editingItem.id)}>
                <Trash2 size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('common.delete')}
              </SaoButton>
            )}
          </div>
        </form>
      );
    }

    if (modalType === 'debt_action') {
      const isBorrowMore = debtActionType === 'borrow_more';
      const titleLabel = isBorrowMore
        ? (editingItem?.type === 'lent' ? t('finance.lendMore') : t('finance.borrowMore'))
        : (editingItem?.type === 'lent' ? t('finance.collectDebt') : t('finance.payDebt'));

      return (
        <form onSubmit={handleSaveDebtAction}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.transactWith')}: <span style={{ color: '#fff' }}>{editingItem?.personName}</span></label>
            <div style={{ padding: '10px', background: 'rgba(0, 240, 255, 0.1)', borderRadius: '0', border: '1px solid rgba(0, 240, 255, 0.3)', color: '#00f0ff', margin: '5px 0 15px' }}>
              {t('finance.actionLabel')}: <strong>{titleLabel}</strong>
            </div>
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.amountVnd')}</label>
              <SaoInput type="number" placeholder="VD: 500000" value={debtActionForm.amount} onChange={e => setDebtActionForm({ ...debtActionForm, amount: e.target.value })} required />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.walletsTab')}</label>
              <SaoSelect
                initialValue={debtActionForm.wallet_id}
                placeholder={t('finance.selectWalletPlaceholder')}
                options={wallets.map(w => ({ value: w.id, label: w.name }))}
                onChange={v => setDebtActionForm({ ...debtActionForm, wallet_id: v })}
              />
            </div>
          </div>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.actionDate')}</label>
            <SaoDatePicker value={debtActionForm.date} onChange={v => setDebtActionForm({ ...debtActionForm, date: v })} required />
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '16px' }}>
            <SaoButton variant="primary" type="submit" loading={isSubmitting}>
              {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />} {t('finance.recordAction')}
            </SaoButton>
          </div>
        </form>
      );
    }

    if (modalType === 'debts') {
      return (
        <form onSubmit={handleSaveDebt}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.debtPerson')}</label>
            <SaoInput type="text" placeholder={t('finance.debtPersonPlaceholder')} value={debtForm.personName} onChange={e => setDebtForm({ ...debtForm, personName: e.target.value })} required />
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.debtType')}</label>
              <SaoSelect
                initialValue={debtForm.type}
                options={[
                  { value: 'lent', label: t('finance.lentDesc') },
                  { value: 'borrowed', label: t('finance.borrowedDesc') }
                ]}
                onChange={v => setDebtForm({ ...debtForm, type: v })}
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
                    { value: 'paid', label: t('finance.statusPaid') }
                  ]}
                  onChange={v => setDebtForm({ ...debtForm, status: v })}
                />
              </div>
            )}
          </div>
          {!editingItem && (
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.amountVnd')}</label>
              <SaoInput type="number" placeholder="VD: 1000000" value={debtForm.amount} onChange={e => setDebtForm({ ...debtForm, amount: e.target.value })} required />
            </div>
          )}
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.dueDate')}</label>
              <SaoDatePicker value={debtForm.dueDate} onChange={v => setDebtForm({ ...debtForm, dueDate: v })} />
            </div>
            {!editingItem && (
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>{t('finance.walletTransfer')}</label>
                <SaoSelect
                  initialValue={debtForm.wallet_id}
                  placeholder={t('finance.selectWalletPlaceholder')}
                  options={wallets.map(w => ({ value: w.id, label: w.name }))}
                  onChange={v => setDebtForm({ ...debtForm, wallet_id: v })}
                />
              </div>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
            <SaoButton variant="primary" type="submit" loading={isSubmitting}>
              {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />} {editingItem ? t('finance.saveChanges') : t('finance.addDebt')}
            </SaoButton>
            {editingItem && (
              <SaoButton variant="danger" type="button" disabled={isSubmitting} onClick={() => handleDeleteDebt(editingItem.id)}>
                <Trash2 size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('common.delete')}
              </SaoButton>
            )}
          </div>
        </form>
      );
    }

    if (modalType === 'inventory') {
      return (
        <form onSubmit={handleSaveInventory}>
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>{t('finance.itemName')}</label>
            <SaoInput type="text" placeholder={t('finance.itemNamePlaceholder')} value={inventoryForm.name} onChange={e => setInventoryForm({ ...inventoryForm, name: e.target.value })} required />
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.purchaseDate')}</label>
              <SaoDatePicker value={inventoryForm.purchaseDate} onChange={v => setInventoryForm({ ...inventoryForm, purchaseDate: v })} required />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.expiryDateOptional')}</label>
              <SaoDatePicker value={inventoryForm.expiryDate} onChange={v => setInventoryForm({ ...inventoryForm, expiryDate: v })} />
            </div>
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.classification')}</label>
              <SaoSelect
                initialValue={inventoryForm.category}
                options={getInventoryCategoryOptions(t)}
                onChange={v => setInventoryForm({ ...inventoryForm, category: v })}
              />
            </div>
          </div>
          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.quantity')}</label>
              <SaoInput type="number" min="1" step="1" placeholder="VD: 5" value={inventoryForm.quantity} onChange={e => setInventoryForm({ ...inventoryForm, quantity: e.target.value })} required />
            </div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.unit')}</label>
              <SaoSelect
                initialValue={inventoryForm.unit}
                placeholder={t('finance.unitPlaceholder')}
                allowCustom={true}
                options={INVENTORY_UNIT_OPTIONS}
                onChange={v => setInventoryForm({ ...inventoryForm, unit: v })}
              />
            </div>
          </div>

          <div className={styles.formGroup} style={{ marginTop: 10, marginBottom: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', color: '#a0c4ff' }}>
              <input
                type="checkbox"
                checked={inventoryForm.isGift}
                onChange={e => {
                  setInventoryForm({ ...inventoryForm, isGift: e.target.checked, wallet_id: e.target.checked ? '' : inventoryForm.wallet_id });
                }}
                style={{ width: 18, height: 18 }}
              />
              {t('finance.isGiftFree')}
            </label>
          </div>

          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>{t('finance.totalCostEst')}</label>
              <SaoInput type="number" placeholder="VD: 200000" value={inventoryForm.totalValue} onChange={e => setInventoryForm({ ...inventoryForm, totalValue: e.target.value })} />
              {inventoryForm.quantity && inventoryForm.totalValue && Number(inventoryForm.quantity) > 0 && (
                <small style={{ color: '#a0c4ff', marginTop: 6, display: 'block' }}>
                  Tỉ lệ: ≈ {formatMoney(Math.round(Number(inventoryForm.totalValue) / Number(inventoryForm.quantity)))} đ / {inventoryForm.unit || 'đơn vị'}
                </small>
              )}
            </div>
            {!inventoryForm.isGift && (
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>{t('finance.walletDeduct')}</label>
                <SaoSelect
                  initialValue={inventoryForm.wallet_id}
                  placeholder={t('finance.selectWalletPlaceholder')}
                  options={wallets.map(w => ({ value: w.id, label: w.name }))}
                  onChange={v => setInventoryForm({ ...inventoryForm, wallet_id: v })}
                />
              </div>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
            <SaoButton variant="primary" type="submit" loading={isSubmitting}>
              {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />} {editingItem ? t('finance.saveChanges') : t('finance.addToInventory')}
            </SaoButton>
            {editingItem && (
              <SaoButton variant="danger" type="button" disabled={isSubmitting} onClick={() => handleDeleteInventory(editingItem.id)}>
                <Trash2 size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('common.delete')}
              </SaoButton>
            )}
          </div>
        </form>
      );
    }

    if (modalType === 'scan_bill_review') {
      const totalAmount = scannedBillItems.filter(i => i.keep && !i.isGift).reduce((sum, item) => sum + (item.price || 0), 0);

      return (
        <form onSubmit={handleSaveScannedBill}>
          <div className={styles.scannedItemsTable}>
            <div className={styles.tableHeader}>
              <div className={styles.colName}>{t('finance.scannedItemsCount')}</div>
              <div className={styles.colQty}>{t('finance.scannedQty')}</div>
              <div className={styles.colPrice}>{t('finance.scannedPrice')}</div>
              <div className={styles.colCategory}>{t('finance.scannedCategory')}</div>
              <div className={styles.colActions}>{t('finance.scannedOptions')}</div>
            </div>
            {scannedBillItems.map((item, index) => (
              <div key={item.id} className={`${styles.tableRow} ${!item.keep ? styles.deletedRow : ''}`}>
                <div className={styles.colName}>
                  <span className={styles.mobileCellLabel}>{t('finance.scannedItemsCount')}</span>
                  <SaoInput type="text" value={item.name} onChange={e => {
                    const newItems = [...scannedBillItems];
                    newItems[index].name = e.target.value;
                    setScannedBillItems(newItems);
                  }} disabled={!item.keep} />
                </div>
                <div className={styles.colQty}>
                  <span className={styles.mobileCellLabel}>{t('finance.scannedQty')}</span>
                  <div className={styles.qtyPair}>
                    <SaoInput type="number" value={item.quantity} onChange={e => {
                      const newItems = [...scannedBillItems];
                      newItems[index].quantity = parseFloat(e.target.value) || 0;
                      setScannedBillItems(newItems);
                    }} disabled={!item.keep} />
                    <SaoInput type="text" value={item.unit} onChange={e => {
                      const newItems = [...scannedBillItems];
                      newItems[index].unit = e.target.value;
                      setScannedBillItems(newItems);
                    }} disabled={!item.keep} />
                  </div>
                </div>
                <div className={styles.colPrice}>
                  <span className={styles.mobileCellLabel}>{t('finance.scannedPrice')}</span>
                  <SaoInput type="number" value={item.price} onChange={e => {
                    const newItems = [...scannedBillItems];
                    newItems[index].price = parseFloat(e.target.value) || 0;
                    setScannedBillItems(newItems);
                  }} disabled={!item.keep || item.isGift} />
                </div>
                <div className={styles.colCategory}>
                  <span className={styles.mobileCellLabel}>{t('finance.scannedCategory')}</span>
                  <SaoSelect options={[...getInventoryCategoryOptions(t), ...getFinanceCategoryOptions(t).filter(c => c.value !== 'food' && c.value !== 'other'), { value: 'other', label: t('finance.categories.other') }]} initialValue={item.category} onChange={v => {
                    const newItems = [...scannedBillItems];
                    newItems[index].category = v;
                    setScannedBillItems(newItems);
                  }} disabled={!item.keep} />
                </div>
                <div className={styles.colActions}>
                  <label className={styles.freeToggle} style={{ color: item.isGift ? '#00ffaa' : '#a0c4ff' }}>
                    <input type="checkbox" checked={item.isGift} onChange={e => {
                      const newItems = [...scannedBillItems];
                      newItems[index].isGift = e.target.checked;
                      setScannedBillItems(newItems);
                    }} disabled={!item.keep} />
                    Free
                  </label>
                  <button
                    type="button"
                    className={styles.scanRowToggleBtn}
                    onClick={() => {
                      const newItems = [...scannedBillItems];
                      newItems[index].keep = !newItems[index].keep;
                      setScannedBillItems(newItems);
                    }}
                    style={{ color: item.keep ? '#ff4444' : '#00f0ff' }}
                    aria-label={item.keep ? 'Bỏ món này' : 'Khôi phục món này'}
                  >
                    {item.keep ? <Trash2 size={16} /> : <RotateCcw size={16} />}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className={styles.scannedSummaryBar}>
            <div>
              <div className={styles.scannedSummaryTotal}>{t('finance.scannedTotal')}: {formatMoney(totalAmount)} VND</div>
              <div className={styles.scannedSummaryHint}>{t('finance.scannedHint')}</div>
            </div>
            <div className={styles.scannedWalletBox}>
              <label className={styles.formLabel}>{t('finance.walletsTab')}</label>
              <SaoSelect
                initialValue={billWalletId}
                placeholder={t('finance.selectWalletPlaceholder')}
                options={wallets.map(w => ({ value: w.id, label: `${w.name} (${formatMoney(w.balance)})` }))}
                onChange={v => setBillWalletId(v)}
              />
            </div>
          </div>

          <div className={styles.scannedSubmitRow}>
            <SaoButton variant="primary" type="submit" loading={isSubmitting} style={{ width: '100%', justifyContent: 'center' }}>
              {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />} {t('finance.saveStockExpense')}
            </SaoButton>
          </div>
        </form>
      );
    }

    return null;
  };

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
        tabs={getFinanceTabs(t).map(tab => ({ id: tab.id, label: tab.label, icon: <tab.icon size={18} /> }))}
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
            onEdit={(tx) => openModal('history', tx)}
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
        {activeTab === 'inventory' && (
          <InventoryTab
            inventory={inventory}
            formatMoney={formatMoney}
            isFabExpanded={isInventoryFabExpanded}
            onToggleFab={() => setIsInventoryFabExpanded(!isInventoryFabExpanded)}
            onManualAdd={() => openModal('inventory')}
            onEdit={(item) => openModal('inventory', item)}
            onUpdateQty={updateInventoryQty}
            onScanBill={handleScanBill}
          />
        )}
      </div>

      <SaoModal
        isOpen={isModalOpen}
        onClose={closeModal}
        title={
          modalType === 'scan_bill_review'
            ? t('finance.scanBillReview')
            : modalType === 'debt_action'
              ? t('finance.debtActionTitle')
              : editingItem
                ? `${t('common.edit')} ${modalType === 'transaction' || modalType === 'history' ? (txForm.type === 'income' ? t('finance.income') : txForm.type === 'transfer' ? t('finance.transfer') : t('finance.expense')) : modalType === 'wallets' ? t('finance.walletsTab') : modalType === 'budgets' ? t('finance.budgetsTab') : modalType === 'debts' ? t('finance.debtsTab') : t('finance.inventoryTab')}`
                : `${t('common.add')} ${modalType === 'transaction' ? (txForm.type === 'income' ? t('finance.income') : txForm.type === 'transfer' ? t('finance.transfer') : t('finance.expense')) : modalType === 'wallets' ? t('finance.walletsTab') : modalType === 'budgets' ? t('finance.budgetsTab') : modalType === 'debts' ? t('finance.debtsTab') : t('finance.inventoryTab')}`
        }
      >
        {renderModalContent()}
      </SaoModal>
    </div>
  );
}
