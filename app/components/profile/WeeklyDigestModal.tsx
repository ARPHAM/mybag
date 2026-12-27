"use client";

import { useState, useEffect, useCallback } from 'react';
import { Sparkles, Wallet, Utensils, Activity, CheckSquare, Package } from 'lucide-react';
import SaoModal from '@/app/components/SaoModal';
import SaoButton from '@/app/components/SaoButton';
import SaoLoading from '@/app/components/SaoLoading';
import axiosClient from '@/lib/axiosClient';
import { useI18n } from '@/lib/i18n';

interface DigestData {
  period: 'week' | 'month';
  days: number;
  finance: {
    totalIncome: number;
    totalExpense: number;
    netCashflow: number;
    topExpenseCategory: { category: string; amount: number } | null;
  };
  meals: {
    totalMeals: number;
    homeMealsCount: number;
    eatOutMealsCount: number;
    homeMealsCost: number;
    eatOutMealsCost: number;
    avgDailyCalo: number;
    avgDailyProtein: number;
    avgDailySugar: number;
  };
  health: {
    latestWeight: number | null;
    weightDelta: number | null;
    recordsCount: number;
  };
  tasks: {
    completedTasks: number;
    totalPeriodTasks: number;
    overdueTasks: number;
    completionRate: number;
    topStreak: number;
  };
  pantry: {
    expiredCount: number;
    expiredWasteValue: number;
    expiringSoonCount: number;
  };
}

interface WeeklyDigestModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function WeeklyDigestModal({ isOpen, onClose }: WeeklyDigestModalProps) {
  const { t, language } = useI18n();
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [data, setData] = useState<DigestData | null>(null);
  const [loading, setLoading] = useState(false);

  const loadDigest = useCallback(async (targetPeriod: 'week' | 'month') => {
    setLoading(true);
    try {
      const res: any = await axiosClient.get(`/api/digest?period=${targetPeriod}`);
      setData(res);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void loadDigest(period);
    }
  }, [isOpen, period, loadDigest]);

  const fmt = (n: number) => Math.round(n || 0).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN');

  const cardStyle: React.CSSProperties = {
    padding: '12px 14px',
    background: 'rgba(var(--sao-surface-rgb, 6, 18, 36), 0.78)',
    border: '1px solid rgba(var(--sao-primary-rgb, 0, 229, 255), 0.28)',
  };

  return (
    <SaoModal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={t('profile.digestTitle')}
      icon={<Sparkles size={18} />}
    >
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <SaoButton
          type="button"
          variant={period === 'week' ? 'primary' : 'default'}
          onClick={() => setPeriod('week')}
          style={{ fontSize: '0.78rem', padding: '5px 12px' }}
        >
          {t('profile.digestLast7Days')}
        </SaoButton>
        <SaoButton
          type="button"
          variant={period === 'month' ? 'primary' : 'default'}
          onClick={() => setPeriod('month')}
          style={{ fontSize: '0.78rem', padding: '5px 12px' }}
        >
          {t('profile.digestLast30Days')}
        </SaoButton>
      </div>

      {loading || !data ? (
        <div style={{ padding: '32px 0' }}>
          <SaoLoading />
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
          {/* Finance */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--sao-primary-hex)', fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
              <Wallet size={15} /> {t('profile.digestFinance')}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--sao-text-secondary)', lineHeight: 1.7 }}>
              <div>{t('profile.digestIncome')}: <strong style={{ color: 'var(--sao-success-hex)' }}>+{fmt(data.finance.totalIncome)} đ</strong></div>
              <div>{t('profile.digestExpense')}: <strong style={{ color: 'var(--sao-danger-hex)' }}>-{fmt(data.finance.totalExpense)} đ</strong></div>
              <div>
                {t('profile.digestNet')}:{' '}
                <strong style={{ color: data.finance.netCashflow >= 0 ? 'var(--sao-success-hex)' : 'var(--sao-warning-hex)' }}>
                  {data.finance.netCashflow >= 0 ? '+' : ''}
                  {fmt(data.finance.netCashflow)} đ
                </strong>
              </div>
            </div>
          </div>

          {/* Meals & Cooking */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--sao-success-hex)', fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
              <Utensils size={15} /> {t('profile.digestHomeEatOut')}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--sao-text-secondary)', lineHeight: 1.7 }}>
              <div>{t('profile.digestHomeCook')}: <strong>{data.meals.homeMealsCount} {t('profile.digestMealsUnit')}</strong> ({fmt(data.meals.homeMealsCost)} đ)</div>
              <div>{t('profile.digestEatOut')}: <strong>{data.meals.eatOutMealsCount} {t('profile.digestMealsUnit')}</strong> ({fmt(data.meals.eatOutMealsCost)} đ)</div>
              <div>{t('profile.digestDailyAvg')}: <strong style={{ color: 'var(--sao-warning-hex)' }}>{data.meals.avgDailyCalo} kcal</strong> • {data.meals.avgDailyProtein}g {t('profile.digestProteinUnit')}</div>
            </div>
          </div>

          {/* Health */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--sao-warning-hex)', fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
              <Activity size={15} /> {t('profile.digestHealth')}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--sao-text-secondary)', lineHeight: 1.7 }}>
              <div>{t('profile.digestLatestWeight')}: <strong>{data.health.latestWeight !== null ? `${data.health.latestWeight} kg` : '--'}</strong></div>
              <div>
                {t('profile.digestWeightDelta')}:{' '}
                <strong>
                  {data.health.weightDelta !== null
                    ? `${data.health.weightDelta > 0 ? '+' : ''}${data.health.weightDelta} kg`
                    : '--'}
                </strong>
              </div>
              <div>{t('profile.digestAvgSugar')}: <strong>{data.meals.avgDailySugar} g</strong></div>
            </div>
          </div>

          {/* Quests & Pantry */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--sao-secondary-hex)', fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
              <CheckSquare size={15} /> {t('profile.digestQuestsPantry')}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--sao-text-secondary)', lineHeight: 1.7 }}>
              <div>{t('profile.digestCompleted')}: <strong>{data.tasks.completedTasks}/{data.tasks.totalPeriodTasks}</strong> ({data.tasks.completionRate}%)</div>
              <div>{t('profile.digestTopStreak')}: <strong style={{ color: 'var(--sao-warning-hex)' }}>🔥 {data.tasks.topStreak} {t('profile.digestDaysUnit')}</strong></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Package size={13} color={data.pantry.expiredCount > 0 ? 'var(--sao-danger-hex)' : 'var(--sao-success-hex)'} />
                <span>
                  {data.pantry.expiredCount > 0
                    ? t('profile.digestExpiredWaste')
                        .replace('{count}', String(data.pantry.expiredCount))
                        .replace('{value}', fmt(data.pantry.expiredWasteValue))
                    : t('profile.digestNoWaste').replace('{count}', String(data.pantry.expiringSoonCount))}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </SaoModal>
  );
}
