"use client";

import { useState, useMemo, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { Activity, Scale, Ruler, Sparkles, Clock } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import styles from './health.module.css';
import SaoModal from '@/app/components/SaoModal';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import SaoDatePicker from '@/app/components/SaoDatePicker';
import SaoLoading from '@/app/components/SaoLoading';
import SaoPanel from '@/app/components/SaoPanel';
import SaoSummaryCard, { SummaryCardVariant } from '@/app/components/SaoSummaryCard';
import MobileSegmentBar from '@/app/components/MobileSegmentBar';
import { useSaoAlert } from '../../contexts/AlertContext';
import { getHealthData, getHealthMacros, getAiAnalysis, saveHealthData, requestAiAnalysis } from './api';

import { WeightEntry } from '@/lib/types';
import { useI18n } from '@/lib/i18n';

const HealthCharts = dynamic(() => import('@/app/components/health/HealthCharts'), {
  ssr: false,
  loading: () => <SaoLoading />,
});

export default function HealthPage() {
  const { t, language } = useI18n();
  const [height, setHeight] = useState<number>(170); // cm
  const [weightHistory, setWeightHistory] = useState<WeightEntry[]>([]);
  const [macros, setMacros] = useState<any[]>([]);
  const [aiAnalysis, setAiAnalysis] = useState<any>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSavingWeight, setIsSavingWeight] = useState(false);
  const weightLockRef = useRef(false);
  const [isLoading, setIsLoading] = useState(true);
  const [mobileSection, setMobileSection] = useState<'weight' | 'nutrition' | 'ai'>('weight');

  useEffect(() => {
    fetchHealthData();
    const handleHealthUpdate = () => fetchHealthData(true);
    window.addEventListener('sao-health-updated', handleHealthUpdate);
    return () => window.removeEventListener('sao-health-updated', handleHealthUpdate);
  }, []);

  const fetchHealthData = async (force = false) => {
    try {
      const [data, macrosData, aiData]: any[] = await Promise.all([
        getHealthData(force),
        getHealthMacros(force),
        getAiAnalysis()
      ]);
      if (data) {
        setHeight(data.height || 170);
        setHeightForm(data.height?.toString() || '170');
        if (data.history) setWeightHistory(data.history);
      }
      if (macrosData) setMacros(macrosData);
      if (aiData) setAiAnalysis(aiData);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  // Modals state
  const [isWeightModalOpen, setIsWeightModalOpen] = useState(false);

  const openWeightModal = () => {
    setWeightForm({ weight: '', date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0] });
    setHeightForm(height.toString());
    setIsWeightModalOpen(true);
  };

  // Form states
  const [weightForm, setWeightForm] = useState({ weight: '', date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0] });
  const [heightForm, setHeightForm] = useState(height.toString());

  const { showAlert } = useSaoAlert();

  const currentWeight = weightHistory.length > 0 ? weightHistory[weightHistory.length - 1].weight : 0;
  
  const getLastUpdateText = () => {
    if (weightHistory.length === 0) return t('health.noDataYet');
    const lastDateStr = weightHistory[weightHistory.length - 1].date;
    if (!lastDateStr) return t('health.recentlyUpdated');
    
    // Normalize both dates to midnight local time for fair comparison
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
    today.setUTCHours(0,0,0,0);
    
    const target = new Date(lastDateStr);
    target.setUTCHours(0,0,0,0);
    
    const diffTime = today.getTime() - target.getTime();
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays === 0) return t('health.updatedToday');
    if (diffDays === 1) return t('health.updatedYesterday');
    if (diffDays <= 30) return `${diffDays} ${t('health.daysAgo')}`;
    
    const months = Math.floor(diffDays / 30);
    return `${months} ${t('health.monthsAgo')}`;
  };
  
  const lastUpdateText = getLastUpdateText();
  const bmi = useMemo(() => {
    if (height === 0 || currentWeight === 0) return 0;
    const heightInMeters = height / 100;
    return (currentWeight / (heightInMeters * heightInMeters)).toFixed(1);
  }, [height, currentWeight]);

  const getBmiStatus = (bmiValue: number): { label: string; variant: SummaryCardVariant } => {
    if (!bmiValue || bmiValue <= 0) return { label: '--', variant: 'default' };
    if (bmiValue < 18.5) return { label: t('health.bmiUnderweight'), variant: 'balance' };
    if (bmiValue < 25) return { label: t('health.bmiNormal'), variant: 'income' };
    if (bmiValue < 30) return { label: t('health.bmiOverweight'), variant: 'balance' };
    return { label: t('health.bmiObese'), variant: 'expense' };
  };

  const bmiStatus = getBmiStatus(parseFloat(bmi.toString()));

  const handleSaveWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weightForm.weight || weightLockRef.current || isSavingWeight) return;
    weightLockRef.current = true;
    setIsSavingWeight(true);

    try {
      const data: any = await saveHealthData({ 
        weight: parseFloat(weightForm.weight), 
        height: parseFloat(heightForm),
        date: weightForm.date
      });
      
      if (data.rewardExp) {
        showAlert(`${data.message}\n${t('health.expRewardPrefix')}: +${data.rewardExp} EXP!`);
        window.dispatchEvent(new CustomEvent('sao-user-updated'));
      } else {
        showAlert(data.message);
      }
      fetchHealthData(true);
      setIsWeightModalOpen(false);
    } catch (err) {
      console.error(err);
    } finally {
      weightLockRef.current = false;
      setIsSavingWeight(false);
    }
  };

  const handleRequestAI = async () => {
    if (isAnalyzing) return;
    setIsAnalyzing(true);
    try {
      const data: any = await requestAiAnalysis();
      if (data) {
        setAiAnalysis(data);
        showAlert(t('health.aiAnalysisSuccess'));
      }
    } catch (e: any) {
      showAlert(e.message || t('health.connectionError'));
    } finally {
      setIsAnalyzing(false);
    }
  };

  if (isLoading) {
    return (
      <div className={styles.healthContainer}>
        <SaoLoading fullPage />
      </div>
    );
  }

  return (
    <div className={styles.healthContainer}>
      <MobileSegmentBar
        activeId={mobileSection}
        onChange={(id) => setMobileSection(id as 'weight' | 'nutrition' | 'ai')}
        items={[
          { id: 'weight', label: t('health.weight'), icon: <Scale size={14} /> },
          { id: 'nutrition', label: t('health.nutritionTab'), icon: <Activity size={14} /> },
          { id: 'ai', label: t('health.aiAnalysis'), icon: <Sparkles size={14} /> },
        ]}
      />
      <div className={styles.scrollArea}>
        {/* 3 THẺ CHỈ SỐ CƠ THỂ (VITALS METRIC CARDS) */}
        <div className={styles.gridStats}>
          <SaoSummaryCard
            title={t('health.weight')}
            amount={currentWeight}
            currency="kg"
            icon={<Scale size={18} />}
            subText={lastUpdateText}
            variant="primary"
            onClick={openWeightModal}
          />

          <SaoSummaryCard
            title={t('health.height')}
            amount={height}
            currency="cm"
            icon={<Ruler size={18} />}
            subText={lastUpdateText}
            variant="primary"
            onClick={openWeightModal}
          />

          <SaoSummaryCard
            title={t('health.bmi')}
            amount={bmi}
            currency=""
            icon={<Activity size={18} />}
            subText={`${t('common.status')}: ${bmiStatus.label}`}
            variant={bmiStatus.variant}
            className={styles.bmiCard}
          />
        </div>

        {/* PANEL 1 & 2: BIỂU ĐỒ CÂN NẶNG & DINH DƯỠNG (LAZY-LOADED) */}
        <HealthCharts weightHistory={weightHistory} macros={macros} mobileActiveSection={mobileSection} />

        {/* PANEL 3: BÁC SĨ AI (TRỢ LÝ YUI PHÂN TÍCH THỂ TRẠNG) */}
        <div className={mobileSection !== 'ai' ? styles.mobileHidden : ''}>
        <SaoPanel
          title={t('health.aiAnalysisTitle')}
          icon={<Sparkles size={18} />}
          variant="primary"
          headerActions={
            <SaoButton onClick={handleRequestAI} loading={isAnalyzing} variant="primary">
              {isAnalyzing ? (
                <span>{t('health.analyzing')}</span>
              ) : (
                <>
                  <Sparkles size={15} /> {t('health.analyzeNow')}
                </>
              )}
            </SaoButton>
          }
        >
          {aiAnalysis ? (
            <div className={styles.aiResultWrapper}>
              <div className={styles.analyzedTimeBadge}>
                <Clock size={13} />
                <span>{t('health.analyzedAt')}: {new Date(aiAnalysis.analyzed_at).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')}</span>
              </div>
              <div className={styles.markdownContent}>
                <ReactMarkdown>{aiAnalysis.analysis_text}</ReactMarkdown>
              </div>
              {Array.isArray(aiAnalysis.shopping_recommendations) && aiAnalysis.shopping_recommendations.length > 0 && (
                <div className={styles.shoppingRecBox}>
                  <div className={styles.shoppingRecHeader}>
                    <Sparkles size={14} />
                    <span>{t('health.shoppingRecHeader')}</span>
                  </div>
                  <div className={styles.shoppingRecGrid}>
                    {aiAnalysis.shopping_recommendations.map((rec: any, idx: number) => (
                      <div key={idx} className={`${styles.shoppingRecChip} ${rec.priority === 'high' ? styles.shoppingRecHigh : ''}`}>
                        <span className={styles.shoppingRecItem}>{rec.item}</span>
                        {rec.reason && <span className={styles.shoppingRecReason}>{rec.reason}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className={styles.emptyAiBox}>
              <Sparkles size={32} className={styles.emptySparkleIcon} />
              <p>{t('health.emptyAiAnalysis')}</p>
            </div>
          )}
        </SaoPanel>
        </div>
      </div>

      {/* MODAL: WEIGHT & HEIGHT */}
      <SaoModal
        isOpen={isWeightModalOpen}
        onClose={() => setIsWeightModalOpen(false)}
        title={t('health.updateVitalsModal')}
        icon={<Scale size={20} />}
      >
        <form onSubmit={handleSaveWeight} className={styles.modalForm}>
          <div className={styles.formGroup}>
            <label className={styles.fieldLabel}>{t('health.recordDate')}</label>
            <SaoDatePicker 
              value={weightForm.date}
              onChange={v => setWeightForm({...weightForm, date: v})}
              required
            />
          </div>
          <div className={styles.formGroup}>
            <label className={styles.fieldLabel}>{t('health.weight')} (kg)</label>
            <SaoInput 
              type="number" 
              step="0.1"
              placeholder="VD: 65.5" 
              value={weightForm.weight}
              onChange={e => setWeightForm({...weightForm, weight: e.target.value})}
              required
              autoFocus
            />
          </div>
          <div className={styles.formGroup}>
            <label className={styles.fieldLabel}>{t('health.currentHeight')} (cm)</label>
            <SaoInput 
              type="number" 
              value={heightForm}
              onChange={e => setHeightForm(e.target.value)}
              required
            />
          </div>

          <div className={styles.modalFooter}>
            <SaoButton type="button" variant="default" onClick={() => setIsWeightModalOpen(false)} disabled={isSavingWeight}>
              {t('common.cancel')}
            </SaoButton>
            <SaoButton type="submit" variant="primary" loading={isSavingWeight}>
              {t('common.save')}
            </SaoButton>
          </div>
        </form>
      </SaoModal>
      
      <style jsx>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
