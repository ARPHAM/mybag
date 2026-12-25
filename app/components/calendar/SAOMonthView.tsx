"use client";

import React, { useMemo } from 'react';
import { getLocalDateKey } from '@/app/(main)/calendar/utils';
import { useI18n } from '@/lib/i18n';

interface SAOMonthViewProps {
  selectedDate: Date;
  events: any[];
  tasks: any[];
  onSelectDate: (date: Date) => void;
  onEventClick: (event: any) => void;
  onTaskClick?: (task: any) => void;
  onSwitchToDayView?: () => void;
}

export default function SAOMonthView({
  selectedDate,
  events,
  tasks,
  onSelectDate,
  onEventClick,
  onTaskClick,
  onSwitchToDayView
}: SAOMonthViewProps) {
  const { t, language } = useI18n();
  const currentYear = selectedDate.getFullYear();
  const currentMonth = selectedDate.getMonth();

  // Generate 35-42 calendar days for current month grid (Monday start)
  const monthDays = useMemo(() => {
    const firstDay = new Date(currentYear, currentMonth, 1);
    const lastDay = new Date(currentYear, currentMonth + 1, 0);

    let startDayOfWeek = firstDay.getDay(); // 0 is Sun, 1 is Mon
    startDayOfWeek = startDayOfWeek === 0 ? 6 : startDayOfWeek - 1; // 0 is Mon, 6 is Sun

    const days: { date: Date; isCurrentMonth: boolean }[] = [];

    // Leading days from previous month
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(currentYear, currentMonth, -i);
      days.push({ date: d, isCurrentMonth: false });
    }

    // Days in current month
    for (let i = 1; i <= lastDay.getDate(); i++) {
      const d = new Date(currentYear, currentMonth, i);
      days.push({ date: d, isCurrentMonth: true });
    }

    // Trailing days from next month to complete rows of 7
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const d = new Date(currentYear, currentMonth + 1, i);
      days.push({ date: d, isCurrentMonth: false });
    }

    return days;
  }, [currentYear, currentMonth]);

  const isSameDay = (d1: Date, d2: Date) => {
    return d1.getFullYear() === d2.getFullYear() &&
           d1.getMonth() === d2.getMonth() &&
           d1.getDate() === d2.getDate();
  };

  const today = new Date();
  const weekDayHeaders = language === 'en' 
    ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] 
    : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

  const monthTitle = language === 'en'
    ? `${new Date(currentYear, currentMonth, 1).toLocaleDateString('en-US', { month: 'long' })} ${currentYear}`
    : `${t('calendar.monthLabel')} ${currentMonth + 1} / ${currentYear}`;

  return (
    <div
      className="h-full flex flex-col rounded-sm overflow-hidden font-mono shadow-[0_0_15px_rgba(0,0,0,0.5)]"
      style={{
        background: 'rgba(var(--sao-surface-rgb, 6, 18, 36), 0.88)',
        border: '1px solid rgba(var(--sao-primary-rgb, 0, 229, 255), 0.3)',
      }}
    >
      {/* Month Title Header */}
      <div
        className="px-4 py-2.5 border-b flex items-center justify-between shrink-0"
        style={{
          borderBottomColor: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.18)',
          background: 'rgba(var(--sao-surface-rgb, 6, 18, 36), 0.92)',
        }}
      >
        <span className="text-sm font-bold text-[var(--sao-primary-hex)] uppercase tracking-wider">
          {monthTitle}
        </span>
        {onSwitchToDayView && (
          <button
            onClick={onSwitchToDayView}
            className="text-xs hover:underline cursor-pointer"
            style={{ color: 'var(--sao-primary-hex, #00e5ff)' }}
          >
            {t('calendar.switchToDayView')}
          </button>
        )}
      </div>

      {/* Weekday Labels Header */}
      <div
        className="grid grid-cols-7 border-b text-center py-1.5 text-xs font-bold"
        style={{
          borderBottomColor: 'rgba(255, 255, 255, 0.08)',
          background: 'rgba(var(--sao-surface-elevated-rgb, 10, 28, 52), 0.5)',
          color: 'var(--sao-text-muted, #94a3b8)',
        }}
      >
        {weekDayHeaders.map((header, i) => (
          <div key={i}>{header}</div>
        ))}
      </div>

      {/* Month Days Grid */}
      <div className="grid grid-cols-7 flex-1 min-h-0 divide-x divide-y divide-white/[0.07] overflow-y-auto custom-scrollbar">
        {monthDays.map(({ date, isCurrentMonth }, idx) => {
          const isSelected = isSameDay(date, selectedDate);
          const isCurrentToday = isSameDay(date, today);
          const targetDayKey = getLocalDateKey(date);

          const dayEvents = events.filter(ev => {
            return getLocalDateKey(ev.start_time) === targetDayKey;
          });

          const dayTasks = tasks.filter(t => {
            if (!t.due_date) return false;
            return getLocalDateKey(t.due_date) === targetDayKey;
          });

          return (
            <div
              key={idx}
              onClick={() => onSelectDate(date)}
              className={`p-1.5 min-h-[70px] lg:min-h-[90px] flex flex-col cursor-pointer transition-colors ${
                isCurrentMonth ? 'hover:bg-white/[0.04]' : 'opacity-40 hover:opacity-60'
              }`}
              style={
                isSelected
                  ? {
                      background: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.14)',
                      boxShadow: 'inset 0 0 0 1px rgba(var(--sao-primary-rgb, 0, 229, 255), 0.55)',
                    }
                  : {
                      background: isCurrentMonth
                        ? 'rgba(var(--sao-surface-rgb, 6, 18, 36), 0.42)'
                        : 'rgba(0, 0, 0, 0.25)',
                    }
              }
            >
              {/* Day Number & Indicators */}
              <div className="flex items-center justify-between mb-1">
                <span
                  className={`text-xs font-bold ${isCurrentToday && !isSelected ? 'px-1 rounded' : ''}`}
                  style={
                    isSelected
                      ? { color: 'var(--sao-primary-hex, #00e5ff)' }
                      : isCurrentToday
                        ? {
                            color: 'var(--sao-primary-hex, #00e5ff)',
                            background: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.16)',
                            border: '1px solid rgba(var(--sao-primary-rgb, 0, 229, 255), 0.42)',
                          }
                        : { color: isCurrentMonth ? 'var(--sao-text-primary, #f1f7ff)' : 'var(--sao-text-muted, #94a3b8)' }
                  }
                >
                  {date.getDate()}
                </span>

                <div className="flex items-center gap-1">
                  {dayEvents.length > 0 && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--sao-primary-hex)]" title={`${dayEvents.length} ${t('calendar.eventsCount')}`} />
                  )}
                  {dayTasks.length > 0 && (
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: 'var(--sao-secondary-hex, #a78bfa)' }}
                      title={`${dayTasks.length} ${t('calendar.questsCount')}`}
                    />
                  )}
                </div>
              </div>

              {/* Mini previews (up to 2 items) */}
              <div className="flex-1 space-y-1 overflow-hidden">
                {dayEvents.slice(0, 2).map((ev, evIdx) => {
                  const rawCode = typeof ev.color_code === 'string' ? ev.color_code.trim() : '';
                  const isLegacyDefault = !rawCode || ['#00f0ff', '#00e5ff', '#f97316'].includes(rawCode.toLowerCase());
                  const accent = isLegacyDefault ? 'var(--sao-primary-hex, #00e5ff)' : rawCode;
                  return (
                  <div
                    key={ev._id || evIdx}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEventClick(ev);
                    }}
                    className="text-[10px] px-1 py-0.5 rounded truncate hover:text-white"
                    style={{
                      background: isLegacyDefault ? 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.14)' : `${accent}24`,
                      borderLeft: `2px solid ${accent}`,
                      color: 'var(--sao-text-primary, #f1f7ff)',
                    }}
                  >
                    {ev.title}
                  </div>
                  );
                })}
                {dayEvents.length > 2 && (
                  <div className="text-[9px] italic pl-1" style={{ color: 'var(--sao-text-muted, #94a3b8)' }}>
                    +{dayEvents.length - 2} {t('calendar.andMore')}
                  </div>
                )}
                {dayEvents.length === 0 && dayTasks.length > 0 && (
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onTaskClick) onTaskClick(dayTasks[0]);
                    }}
                    className="text-[10px] px-1 py-0.5 rounded truncate hover:text-white"
                    style={{
                      background: 'rgba(var(--sao-secondary-rgb, 167, 139, 250), 0.16)',
                      borderLeft: '2px solid var(--sao-secondary-hex, #a78bfa)',
                      color: 'var(--sao-secondary-hex, #a78bfa)',
                    }}
                  >
                    {dayTasks[0].title}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
