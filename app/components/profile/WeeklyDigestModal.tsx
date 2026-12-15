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
  const { language } = useI18n();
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

  const fmt = (n: number) => Math.round(n || 0).toLocaleString('vi-VN');

  const cardStyle: React.CSSProperties = {
    padding: '12px 14px',
    background: 'rgba(6, 18, 35, 0.72)',
    border: '1px solid rgba(0, 240, 255, 0.22)',
  };

  return (
    <SaoModal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={language === 'en' ? 'Yui Cross-Domain Digest' : 'Tổng kết đa miền (Yui Digest)'}
      icon={<Sparkles size={18} />}
    >
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <SaoButton
          type="button"
          variant={period === 'week' ? 'primary' : 'default'}
          onClick={() => setPeriod('week')}
          style={{ fontSize: '0.78rem', padding: '5px 12px' }}
        >
          {language === 'en' ? 'Last 7 Days' : '7 ngày qua (Tuần)'}
        </SaoButton>
        <SaoButton
          type="button"
          variant={period === 'month' ? 'primary' : 'default'}
          onClick={() => setPeriod('month')}
          style={{ fontSize: '0.78rem', padding: '5px 12px' }}
        >
          {language === 'en' ? 'Last 30 Days' : '30 ngày qua (Tháng)'}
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#00f0ff', fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
              <Wallet size={15} /> {language === 'en' ? 'Finance' : 'Tài chính'}
            </div>
            <div style={{ fontSize: '0.8rem', color: '#cbd5e1', lineHeight: 1.7 }}>
              <div>Thu: <strong style={{ color: '#00ffaa' }}>+{fmt(data.finance.totalIncome)} đ</strong></div>
              <div>Chi: <strong style={{ color: '#ff6b6b' }}>-{fmt(data.finance.totalExpense)} đ</strong></div>
              <div>
                Ròng:{' '}
                <strong style={{ color: data.finance.netCashflow >= 0 ? '#00ffaa' : '#ffaa00' }}>
                  {data.finance.netCashflow >= 0 ? '+' : ''}
                  {fmt(data.finance.netCashflow)} đ
                </strong>
              </div>
            </div>
          </div>

          {/* Meals & Cooking */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#00ffaa', fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
              <Utensils size={15} /> {language === 'en' ? 'Home vs Eat Out' : 'Nấu nhà vs Ăn ngoài'}
            </div>
            <div style={{ fontSize: '0.8rem', color: '#cbd5e1', lineHeight: 1.7 }}>
              <div>Nấu nhà: <strong>{data.meals.homeMealsCount} bữa</strong> ({fmt(data.meals.homeMealsCost)} đ)</div>
              <div>Ăn ngoài: <strong>{data.meals.eatOutMealsCount} bữa</strong> ({fmt(data.meals.eatOutMealsCost)} đ)</div>
              <div>TB ngày: <strong style={{ color: '#ffcc66' }}>{data.meals.avgDailyCalo} kcal</strong> • {data.meals.avgDailyProtein}g P</div>
            </div>
          </div>

          {/* Health */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#ffcc66', fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
              <Activity size={15} /> {language === 'en' ? 'Vitals & Health' : 'Sức khỏe'}
            </div>
            <div style={{ fontSize: '0.8rem', color: '#cbd5e1', lineHeight: 1.7 }}>
              <div>Cân nặng gần nhất: <strong>{data.health.latestWeight !== null ? `${data.health.latestWeight} kg` : '--'}</strong></div>
              <div>
                Biến động:{' '}
                <strong>
                  {data.health.weightDelta !== null
                    ? `${data.health.weightDelta > 0 ? '+' : ''}${data.health.weightDelta} kg`
                    : '--'}
                </strong>
              </div>
              <div>Đường TB/ngày: <strong>{data.meals.avgDailySugar} g</strong></div>
            </div>
          </div>

          {/* Quests & Pantry */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#c084fc', fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>
              <CheckSquare size={15} /> {language === 'en' ? 'Quests & Pantry' : 'Nhiệm vụ & Kho đồ'}
            </div>
            <div style={{ fontSize: '0.8rem', color: '#cbd5e1', lineHeight: 1.7 }}>
              <div>Hoàn thành: <strong>{data.tasks.completedTasks}/{data.tasks.totalPeriodTasks}</strong> ({data.tasks.completionRate}%)</div>
              <div>Chuỗi Daily cao nhất: <strong style={{ color: '#ffcc66' }}>🔥 {data.tasks.topStreak} ngày</strong></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <Package size={13} color={data.pantry.expiredCount > 0 ? '#ff6b6b' : '#00ffaa'} />
                <span>
                  {data.pantry.expiredCount > 0
                    ? `Quá hạn: ${data.pantry.expiredCount} món (~${fmt(data.pantry.expiredWasteValue)} đ)`
                    : `Không lãng phí (${data.pantry.expiringSoonCount} sắp hết hạn)`}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </SaoModal>
  );
}
