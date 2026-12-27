"use client";

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Wallet, CheckSquare, Calendar, Package, Sparkles, LayoutDashboard } from 'lucide-react';
import SaoSummaryCard from '@/app/components/SaoSummaryCard';
import SaoButton from '@/app/components/SaoButton';
import SaoPanel from '@/app/components/SaoPanel';
import WeeklyDigestModal from './WeeklyDigestModal';
import { getWallets, getTransactions, getInventory } from '@/app/(main)/finance/api';
import { getTasks } from '@/app/(main)/tasks/api';
import { getEvents } from '@/app/(main)/calendar/api';
import { getShoppingItems } from '@/app/(main)/shopping/api';
import { getVnDateStr } from '@/lib/vnTime';
import { SAO_EVENTS } from '@/lib/saoEvents';
import { useSaoEventRefresh } from '@/hooks/useSaoEventRefresh';
import { useI18n } from '@/lib/i18n';
import styles from './DailyCommandCenter.module.css';

interface CommandSummary {
  totalBalance: number;
  monthlyExpense: number;
  pendingTasks: number;
  overdueTasks: number;
  todayEventsCount: number;
  nextEventTitle: string | null;
  expiringSoonCount: number;
  pendingShoppingCount: number;
}

const INITIAL_SUMMARY: CommandSummary = {
  totalBalance: 0,
  monthlyExpense: 0,
  pendingTasks: 0,
  overdueTasks: 0,
  todayEventsCount: 0,
  nextEventTitle: null,
  expiringSoonCount: 0,
  pendingShoppingCount: 0,
};

const DASHBOARD_EVENTS = [
  SAO_EVENTS.FINANCE_UPDATED,
  SAO_EVENTS.TASKS_UPDATED,
  SAO_EVENTS.CALENDAR_UPDATED,
  SAO_EVENTS.INVENTORY_UPDATED,
  SAO_EVENTS.SHOPPING_UPDATED,
] as const;

export default function DailyCommandCenter() {
  const router = useRouter();
  const { language } = useI18n();
  const [summary, setSummary] = useState<CommandSummary>(INITIAL_SUMMARY);
  const [digestOpen, setDigestOpen] = useState(false);
  const lastLoadedDayRef = useRef<string>(getVnDateStr());
  const lastLoadedAtRef = useRef<number>(0);

  const loadSummary = useCallback(async (force = false) => {
    const todayStr = getVnDateStr();
    lastLoadedDayRef.current = todayStr;
    lastLoadedAtRef.current = Date.now();
    const monthPrefix = todayStr.slice(0, 7);
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).toISOString();
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();

    const [walletsRes, txRes, tasksRes, eventsRes, invRes, shopRes] = await Promise.allSettled([
      getWallets(force),
      getTransactions({ startDate: `${monthPrefix}-01`, type: 'expense', force }),
      getTasks(true), // Luôn gọi tươi không cache để đảm bảo server chạy syncUserTasksStatus & reset Daily Quests
      getEvents(startOfDay, endOfDay, force),
      getInventory(force),
      getShoppingItems(force),
    ]);

    const wallets: any[] = walletsRes.status === 'fulfilled' && Array.isArray(walletsRes.value) ? walletsRes.value : [];
    const txs: any[] = txRes.status === 'fulfilled' && Array.isArray(txRes.value) ? txRes.value : [];
    const tasks: any[] = tasksRes.status === 'fulfilled' && Array.isArray(tasksRes.value) ? tasksRes.value : [];
    const events: any[] = eventsRes.status === 'fulfilled' && Array.isArray(eventsRes.value) ? eventsRes.value : [];
    const inventory: any[] = invRes.status === 'fulfilled' && Array.isArray(invRes.value) ? invRes.value : [];
    const shopping: any[] = shopRes.status === 'fulfilled' && Array.isArray(shopRes.value) ? shopRes.value : [];

    const totalBalance = wallets.reduce((sum, w) => sum + (Number(w.balance) || 0), 0);
    const monthlyExpense = txs
      .filter((tx) => tx.type === 'expense')
      .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);

    const nowMs = Date.now();
    const pendingTaskList = tasks.filter((tk) => tk.status !== 'COMPLETED');
    // Daily quests tự reset mỗi ngày nên không bao giờ tính là quá hạn
    const overdueTasks = pendingTaskList.filter(
      (tk) =>
        !tk.is_daily &&
        (tk.status === 'OVERDUE' || (tk.due_date && new Date(tk.due_date).getTime() < nowMs))
    ).length;

    const upcomingEvents = events
      .filter((ev) => !ev.is_cancelled)
      .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
    const nextEv = upcomingEvents.find((ev) => new Date(ev.end_time || ev.start_time).getTime() >= nowMs) || upcomingEvents[0];

    const threeDaysMs = nowMs + 3 * 24 * 60 * 60 * 1000;
    const expiringSoonCount = inventory.filter(
      (item) =>
        item.category !== 'spices' &&
        item.category !== 'utilities' &&
        (Number(item.quantity) || 0) > 0 &&
        item.expiryDate &&
        new Date(item.expiryDate).getTime() <= threeDaysMs
    ).length;

    const pendingShoppingCount = shopping.filter((it) => !it.checked).length;

    setSummary({
      totalBalance,
      monthlyExpense,
      pendingTasks: pendingTaskList.length,
      overdueTasks,
      todayEventsCount: upcomingEvents.length,
      nextEventTitle: nextEv?.title || null,
      expiringSoonCount,
      pendingShoppingCount,
    });
  }, []);

  useEffect(() => {
    void loadSummary(true);
  }, [loadSummary]);

  // Khi người dùng mở lại tab nền (đặc biệt qua ngày mới trên mobile/laptop), tự đồng bộ lại Daily Quests & Tổng quan
  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState !== 'visible') return;
      const currentDay = getVnDateStr();
      const elapsed = Date.now() - lastLoadedAtRef.current;
      if (currentDay !== lastLoadedDayRef.current || elapsed > 60_000) {
        void loadSummary(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [loadSummary]);

  useSaoEventRefresh(DASHBOARD_EVENTS, () => {
    void loadSummary(true);
  });

  const fmtShortMoney = (n: number) => {
    const abs = Math.abs(n);
    if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
    if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (abs >= 1_000) return `${Math.round(n / 1_000)}K`;
    return `${Math.round(n)}`;
  };

  return (
    <SaoPanel
      title={language === 'en' ? 'Today Overview' : 'Tổng quan hôm nay'}
      icon={<LayoutDashboard size={16} />}
      variant="primary"
      className={styles.hubSection}
      headerActions={
        <SaoButton
          type="button"
          variant="primary"
          onClick={() => setDigestOpen(true)}
          style={{ fontSize: '0.74rem', padding: '5px 10px' }}
        >
          <Sparkles size={13} />
          <span>{language === 'en' ? 'Weekly Digest' : 'Tổng kết tuần / tháng'}</span>
        </SaoButton>
      }
    >
      <div className={styles.hubGrid}>
        <SaoSummaryCard
          title={language === 'en' ? 'Total Balance' : 'Tổng số dư'}
          amount={fmtShortMoney(summary.totalBalance)}
          currency="đ"
          icon={<Wallet size={18} />}
          subText={
            language === 'en'
              ? `Month spend: ${fmtShortMoney(summary.monthlyExpense)} đ`
              : `Chi tháng này: ${fmtShortMoney(summary.monthlyExpense)} đ`
          }
          variant="balance"
          onClick={() => router.push('/finance')}
        />

        <SaoSummaryCard
          title={language === 'en' ? 'Active Tasks' : 'Việc cần làm'}
          amount={summary.pendingTasks}
          currency={language === 'en' ? 'tasks' : 'việc'}
          icon={<CheckSquare size={18} />}
          subText={
            summary.overdueTasks > 0
              ? language === 'en'
                ? `${summary.overdueTasks} overdue`
                : `${summary.overdueTasks} việc quá hạn`
              : language === 'en'
                ? 'All on track'
                : 'Không có việc quá hạn'
          }
          variant={summary.overdueTasks > 0 ? 'expense' : 'primary'}
          onClick={() => router.push('/tasks')}
        />

        <SaoSummaryCard
          title={language === 'en' ? "Today's Schedule" : 'Lịch hôm nay'}
          amount={summary.todayEventsCount}
          currency={language === 'en' ? 'events' : 'lịch'}
          icon={<Calendar size={18} />}
          subText={
            summary.nextEventTitle
              ? summary.nextEventTitle
              : language === 'en'
                ? 'No events today'
                : 'Hôm nay chưa có lịch'
          }
          variant="income"
          onClick={() => router.push('/calendar')}
        />

        <SaoSummaryCard
          title={language === 'en' ? 'Pantry & Shopping' : 'Kho & Đi chợ'}
          amount={summary.pendingShoppingCount}
          currency={language === 'en' ? 'to buy' : 'cần mua'}
          icon={<Package size={18} />}
          subText={
            summary.expiringSoonCount > 0
              ? language === 'en'
                ? `${summary.expiringSoonCount} expiring soon`
                : `${summary.expiringSoonCount} món sắp hết hạn`
              : language === 'en'
                ? 'Pantry looks fresh'
                : 'Kho đồ đang ổn định'
          }
          variant={summary.expiringSoonCount > 0 ? 'expense' : 'default'}
          onClick={() => router.push(summary.expiringSoonCount > 0 ? '/menu?tab=inventory' : '/shopping')}
        />
      </div>
      <WeeklyDigestModal isOpen={digestOpen} onClose={() => setDigestOpen(false)} />
    </SaoPanel>
  );
}
