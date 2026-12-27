"use client";

import { Activity, Scale, Zap } from 'lucide-react';
import {
  ComposedChart,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Bar
} from 'recharts';
import SaoPanel from '@/app/components/SaoPanel';
import { useI18n } from '@/lib/i18n';
import { useThemePalette } from '@/hooks/useThemePalette';
import type { WeightEntry } from '@/lib/types';
import styles from '@/app/(main)/health/health.module.css';

interface HealthChartsProps {
  weightHistory: WeightEntry[];
  macros: any[];
  mobileActiveSection?: 'weight' | 'nutrition' | 'ai';
}

function CustomWeightTooltip({ active, payload, label }: any) {
  if (active && payload && payload.length) {
    return (
      <div className={styles.chartTooltip}>
        <p className={styles.tooltipLabel}>{label}</p>
        <p className={styles.tooltipValue} style={{ color: 'var(--sao-primary-hex)' }}>
          {payload[0].value} kg
        </p>
      </div>
    );
  }
  return null;
}

function CustomNutritionComboTooltip({ active, payload, label }: any) {
  if (active && payload && payload.length) {
    const caloEntry = payload.find((p: any) => p.dataKey === 'calo');
    const macroEntries = payload.filter((p: any) => p.dataKey !== 'calo');

    const formattedLabel = typeof label === 'string' && label.includes('-')
      ? label.split('-').reverse().join('/')
      : label;

    return (
      <div className={styles.chartTooltip}>
        <p className={styles.tooltipLabel}>{formattedLabel}</p>
        {caloEntry && (
          <div className={styles.tooltipCaloHeader}>
            <span className={styles.tooltipCaloBadge}>
              <Zap size={13} className={styles.caloIcon} /> Calo:
            </span>
            <span className={styles.tooltipCaloValue}>{caloEntry.value} Kcal</span>
          </div>
        )}
        {macroEntries.length > 0 && (
          <div className={styles.tooltipMacroSection}>
            {macroEntries.map((entry: any, index: number) => (
              <div key={index} className={styles.tooltipMacroRow}>
                <span style={{ color: entry.color, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: entry.color, display: 'inline-block' }} />
                  {entry.name}:
                </span>
                <span className={styles.tooltipMacroVal}>{entry.value} g</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  return null;
}

export default function HealthCharts({ weightHistory, macros, mobileActiveSection = 'weight' }: HealthChartsProps) {
  const { t } = useI18n();
  const palette = useThemePalette();

  return (
    <>
      {/* PANEL 1: BIẾN ĐỘNG CÂN NẶNG */}
      <div className={mobileActiveSection !== 'weight' ? styles.mobileHidden : ''}>
      <SaoPanel
        title={t('health.weightFluctuation')}
        icon={<Scale size={18} />}
        variant="primary"
      >
        <div className={styles.chartContainer}>
          <ResponsiveContainer width="100%" height={260} minHeight={260}>
            <LineChart data={weightHistory} margin={{ top: 10, right: 20, bottom: 25, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(var(--sao-primary-rgb), 0.15)" vertical={false} />
              <XAxis
                dataKey="dateLabel"
                stroke={palette.textSecondary}
                tick={{ fill: palette.textSecondary, fontSize: 11 }}
                tickFormatter={(str: string) => (typeof str === 'string' ? str.replace(/-/g, '/') : str)}
                interval="preserveStartEnd"
                minTickGap={22}
              />
              <YAxis domain={['dataMin - 2', 'dataMax + 2']} stroke={palette.textSecondary} tick={{ fill: palette.textSecondary, fontSize: 12 }} />
              <Tooltip content={<CustomWeightTooltip />} cursor={{ stroke: 'rgba(var(--sao-primary-rgb), 0.4)', strokeWidth: 1.5 }} />
              <Line
                type="monotone"
                dataKey="weight"
                name={t('health.weight')}
                stroke={palette.primaryHex}
                strokeWidth={3}
                dot={{ r: 4, fill: `rgb(${palette.surfaceRgb})`, stroke: palette.primaryHex, strokeWidth: 2 }}
                activeDot={{ r: 7, fill: palette.primaryHex, stroke: '#fff', strokeWidth: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </SaoPanel>
      </div>

      {/* PANEL 2: DINH DƯỠNG 7 NGÀY GẦN NHẤT (COMBO CHART CALO & MACROS) */}
      <div className={mobileActiveSection !== 'nutrition' ? styles.mobileHidden : ''}>
      <SaoPanel
        title={t('health.nutrition7Days')}
        icon={<Activity size={18} />}
        variant="primary"
      >
        <div className={styles.legendRow}>
          <div className={styles.legendItem}>
            <span className={styles.legendCaloLine} style={{ background: palette.primaryHex }}>
              <span className={styles.legendCaloDot} style={{ background: palette.primaryHex, boxShadow: `0 0 6px ${palette.primaryHex}` }} />
            </span>
            <span className={styles.legendCaloText} style={{ color: palette.primaryHex }}>Calo (kcal)</span>
          </div>
          <div className={styles.legendItem}>
            <span className={styles.legendMacroSquare} style={{ background: palette.chartRamp[1], boxShadow: `0 0 6px ${palette.chartRamp[1]}` }} />
            <span style={{ color: palette.chartRamp[1] }}>{t('health.protein')} (g)</span>
          </div>
          <div className={styles.legendItem}>
            <span className={styles.legendMacroSquare} style={{ background: palette.chartRamp[2], boxShadow: `0 0 6px ${palette.chartRamp[2]}` }} />
            <span style={{ color: palette.chartRamp[2] }}>{t('health.carbs')} (g)</span>
          </div>
          <div className={styles.legendItem}>
            <span className={styles.legendMacroSquare} style={{ background: palette.chartRamp[3], boxShadow: `0 0 6px ${palette.chartRamp[3]}` }} />
            <span style={{ color: palette.chartRamp[3] }}>{t('health.fat')} (g)</span>
          </div>
          <div className={styles.legendItem}>
            <span className={styles.legendMacroSquare} style={{ background: palette.chartRamp[4], boxShadow: `0 0 6px ${palette.chartRamp[4]}` }} />
            <span style={{ color: palette.chartRamp[4] }}>{t('health.sugar')} (g)</span>
          </div>
        </div>

        <div className={styles.chartContainer}>
          <ResponsiveContainer width="100%" height={270} minHeight={270}>
            <ComposedChart data={macros} margin={{ top: 10, right: 15, bottom: 5, left: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(var(--sao-primary-rgb), 0.12)" vertical={false} />
              <XAxis
                dataKey="date"
                stroke={palette.textSecondary}
                tick={{ fill: palette.textSecondary, fontSize: 10 }}
                interval="preserveStartEnd"
                minTickGap={22}
                tickFormatter={(str: string) => {
                  if (!str) return '';
                  const parts = str.split('-');
                  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : str;
                }}
              />
              <YAxis
                yAxisId="calo"
                orientation="left"
                stroke={palette.primaryHex}
                tick={{ fill: palette.primaryHex, fontSize: 11 }}
                tickFormatter={(v) => `${v}`}
                width={46}
              />
              <YAxis
                yAxisId="macro"
                orientation="right"
                stroke={palette.textSecondary}
                tick={{ fill: palette.textSecondary, fontSize: 11 }}
                tickFormatter={(v) => `${v}g`}
                width={46}
              />
              <Tooltip
                content={<CustomNutritionComboTooltip />}
                cursor={{ fill: `rgba(${palette.primaryRgb}, 0.08)` }}
              />
              <Bar yAxisId="macro" dataKey="protein" name={`${t('health.protein')} (g)`} stackId="macro" fill={palette.chartRamp[1]} maxBarSize={52} />
              <Bar yAxisId="macro" dataKey="carbs" name={`${t('health.carbs')} (g)`} stackId="macro" fill={palette.chartRamp[2]} maxBarSize={52} />
              <Bar yAxisId="macro" dataKey="fat" name={`${t('health.fat')} (g)`} stackId="macro" fill={palette.chartRamp[3]} maxBarSize={52} />
              <Bar yAxisId="macro" dataKey="sugar" name={`${t('health.sugar')} (g)`} stackId="macro" fill={palette.chartRamp[4]} radius={[4, 4, 0, 0]} maxBarSize={52} />
              <Line
                yAxisId="calo"
                type="monotone"
                dataKey="calo"
                name="Calo (kcal)"
                stroke={palette.primaryHex}
                strokeWidth={3}
                dot={{ r: 4, fill: `rgb(${palette.surfaceRgb})`, stroke: palette.primaryHex, strokeWidth: 2 }}
                activeDot={{ r: 7, fill: palette.primaryHex, stroke: '#fff', strokeWidth: 2 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </SaoPanel>
      </div>
    </>
  );
}
