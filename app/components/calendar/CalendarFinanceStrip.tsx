"use client";

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { CalendarClock, HandCoins, ChevronDown, ChevronUp } from 'lucide-react';
import { getDebts, getRecurringBills } from '@/app/(main)/finance/api';
import { getVnDateStr } from '@/lib/vnTime';
import { SAO_EVENTS } from '@/lib/saoEvents';
import { useSaoEventRefresh } from '@/hooks/useSaoEventRefresh';
import { useI18n } from '@/lib/i18n';

interface CalendarFinanceStripProps {
  selectedDate: Date;
}

export default function CalendarFinanceStrip({ selectedDate }: CalendarFinanceStripProps) {
  const { language } = useI18n();
  const [debts, setDebts] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      setExpanded(false);
    }
  }, []);

  const loadFinanceMilestones = useCallback(async (force = false) => {
    const [dRes, bRes] = await Promise.allSettled([getDebts(force), getRecurringBills(force)]);
    if (dRes.status === 'fulfilled' && Array.isArray(dRes.value)) setDebts(dRes.value);
    if (bRes.status === 'fulfilled' && Array.isArray(bRes.value)) setBills(bRes.value);
  }, []);

  useEffect(() => {
    void loadFinanceMilestones();
  }, [loadFinanceMilestones]);

  useSaoEventRefresh(SAO_EVENTS.FINANCE_UPDATED, () => {
    void loadFinanceMilestones(true);
  });

  const monthKey = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}`;

  const milestones = useMemo(() => {
    const items: { id: string; label: string; day: string; kind: 'debt' | 'bill'; href: string; urgent?: boolean }[] = [];
    const todayStr = getVnDateStr();

    for (const d of debts) {
      if (d.status === 'paid' || !d.dueDate) continue;
      const dueStr = getVnDateStr(d.dueDate);
      if (dueStr.startsWith(monthKey) || dueStr < todayStr) {
        items.push({
          id: `debt-${d._id || d.id}`,
          label: `${d.type === 'lent' ? 'Thu nợ' : 'Trả nợ'}: ${d.personName} (${Number(d.remainingAmount || d.totalAmount || 0).toLocaleString('vi-VN')}đ)`,
          day: dueStr.slice(5).split('-').reverse().join('/'),
          kind: 'debt',
          href: '/finance?tab=debts',
          urgent: dueStr <= todayStr,
        });
      }
    }

    for (const b of bills) {
      if (b.last_paid_month === monthKey) continue;
      const dayPadded = String(b.day_of_month || 1).padStart(2, '0');
      const billDateStr = `${monthKey}-${dayPadded}`;
      items.push({
        id: `bill-${b._id}`,
        label: `${b.name} (${Number(b.amount || 0).toLocaleString('vi-VN')}đ)`,
        day: `${dayPadded}/${monthKey.slice(5)}`,
        kind: 'bill',
        href: '/finance',
        urgent: billDateStr <= todayStr,
      });
    }

    return items.slice(0, 6);
  }, [debts, bills, monthKey]);

  if (milestones.length === 0) return null;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        flexWrap: 'wrap',
        padding: '6px 10px',
        marginBottom: 8,
        background: 'rgba(var(--sao-surface-rgb, 6, 18, 36), 0.78)',
        border: '1px solid rgba(var(--sao-warning-rgb, 255, 184, 77), 0.35)',
        flexShrink: 0,
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          fontSize: '0.72rem',
          fontWeight: 800,
          color: 'var(--sao-warning-hex, #ffcc66)',
          letterSpacing: '0.6px',
          whiteSpace: 'nowrap',
          background: 'none',
          border: 'none',
          padding: 0,
          cursor: 'pointer',
        }}
      >
        <span>
          {language === 'en' ? `FINANCE DUE (${milestones.length})` : `MỐC TÀI CHÍNH (${milestones.length})`}
        </span>
        {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>
      {expanded && milestones.map((m) => (
        <Link
          key={m.id}
          href={m.href}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: '0.72rem',
            padding: '2px 8px',
            textDecoration: 'none',
            background: m.urgent ? 'rgba(255, 68, 68, 0.16)' : 'rgba(0, 240, 255, 0.1)',
            border: `1px solid ${m.urgent ? 'rgba(255, 68, 68, 0.5)' : 'rgba(0, 240, 255, 0.35)'}`,
            color: m.urgent ? '#ff9999' : '#c8f4ff',
            fontWeight: 600,
          }}
        >
          {m.kind === 'debt' ? <HandCoins size={12} /> : <CalendarClock size={12} />}
          <span>{m.day}</span>
          <span>•</span>
          <span>{m.label}</span>
        </Link>
      ))}
    </div>
  );
}
