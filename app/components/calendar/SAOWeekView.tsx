"use client";

import React, { useMemo } from 'react';
import { Clock, ShieldAlert, Award, Check, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { getLocalDateKey } from '@/app/(main)/calendar/utils';

interface SAOWeekViewProps {
  selectedDate: Date;
  events: any[];
  tasks: any[];
  onSelectDate: (date: Date) => void;
  onEventClick: (event: any) => void;
  onTaskClick?: (task: any) => void;
}

const RANK_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  S: {
    bg: 'rgba(var(--sao-warning-rgb, 255, 184, 77), 0.16)',
    text: 'var(--sao-warning-hex, #ffb84d)',
    border: 'rgba(var(--sao-warning-rgb, 255, 184, 77), 0.55)',
  },
  A: {
    bg: 'rgba(var(--sao-secondary-rgb, 167, 139, 250), 0.16)',
    text: 'var(--sao-secondary-hex, #a78bfa)',
    border: 'rgba(var(--sao-secondary-rgb, 167, 139, 250), 0.55)',
  },
  B: {
    bg: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.16)',
    text: 'var(--sao-primary-hex, #00e5ff)',
    border: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.55)',
  },
  C: {
    bg: 'rgba(var(--sao-success-rgb, 46, 229, 157), 0.16)',
    text: 'var(--sao-success-hex, #2ee59d)',
    border: 'rgba(var(--sao-success-rgb, 46, 229, 157), 0.55)',
  },
  D: {
    bg: 'rgba(148, 163, 184, 0.14)',
    text: 'var(--sao-text-muted, #94a3b8)',
    border: 'rgba(148, 163, 184, 0.35)',
  },
};

const resolveEventAccent = (colorCode?: string) => {
  const raw = typeof colorCode === 'string' ? colorCode.trim() : '';
  if (!raw || ['#00f0ff', '#00e5ff', '#f97316'].includes(raw.toLowerCase())) {
    return 'var(--sao-primary-hex, #00e5ff)';
  }
  return raw;
};

export default function SAOWeekView({
  selectedDate,
  events,
  tasks,
  onSelectDate,
  onEventClick,
  onTaskClick
}: SAOWeekViewProps) {
  const { t, language } = useI18n();
  // Lấy 7 ngày trong tuần chứa selectedDate (Thứ Hai -> Chủ Nhật)
  const weekDays = useMemo(() => {
    const day = selectedDate.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const days: Date[] = [];
    for (let i = 0; i < 7; i++) {
      days.push(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + diffToMonday + i));
    }
    return days;
  }, [selectedDate]);

  const isSameDay = (d1: Date, d2: Date) => {
    return d1.getFullYear() === d2.getFullYear() &&
           d1.getMonth() === d2.getMonth() &&
           d1.getDate() === d2.getDate();
  };

  const today = new Date();

  return (
    <div
      className="h-full flex flex-col rounded-sm overflow-hidden font-mono shadow-[0_0_15px_rgba(0,0,0,0.5)]"
      style={{
        background: 'rgba(var(--sao-surface-rgb, 6, 18, 36), 0.88)',
        border: '1px solid rgba(var(--sao-primary-rgb, 0, 229, 255), 0.3)',
      }}
    >
      {/* Desktop: 7 Columns Grid | Mobile: Vertical 7-day Agenda */}
      <div className="flex flex-col md:grid md:grid-cols-7 flex-1 min-h-0 divide-y md:divide-y-0 md:divide-x divide-white/10 overflow-y-auto custom-scrollbar">
        {weekDays.map((day, idx) => {
          const isSelected = isSameDay(day, selectedDate);
          const isCurrentToday = isSameDay(day, today);
          const targetDayKey = getLocalDateKey(day);

          // Filter events on this day (chuẩn xác theo giờ địa phương)
          const dayEvents = events.filter(ev => {
            return getLocalDateKey(ev.start_time) === targetDayKey;
          });

          // Filter tasks due on this day (chuẩn xác theo giờ địa phương)
          const dayTasks = tasks.filter(t => {
            if (!t.due_date) return false;
            return getLocalDateKey(t.due_date) === targetDayKey;
          });

          return (
            <div
              key={idx}
              onClick={() => onSelectDate(day)}
              className="flex flex-col md:min-h-[350px] cursor-pointer transition-all duration-200 relative hover:bg-white/[0.03]"
              style={
                isSelected
                  ? {
                      background: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.08)',
                      boxShadow: 'inset 0 0 0 1px rgba(var(--sao-primary-rgb, 0, 229, 255), 0.5), inset 0 0 16px rgba(var(--sao-primary-rgb, 0, 229, 255), 0.1)',
                    }
                  : undefined
              }
            >
              {/* Vạch đèn neon đỉnh cột khi được chọn */}
              {isSelected && (
                <div className="absolute top-0 left-0 right-0 h-[2px] bg-[var(--sao-primary-hex,#00e5ff)] shadow-[0_0_8px_var(--sao-primary-hex,#00e5ff)] z-10" />
              )}

              {/* Day Header */}
              <div
                className="px-3 py-2 md:p-2 border-b flex flex-row md:flex-col items-center justify-between md:justify-center transition-colors"
                style={
                  isSelected
                    ? {
                        borderBottomColor: 'var(--sao-primary-hex, #00e5ff)',
                        background: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.16)',
                        color: 'var(--sao-primary-hex, #00e5ff)',
                      }
                    : isCurrentToday
                      ? {
                          borderBottomColor: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.35)',
                          background: 'rgba(var(--sao-surface-elevated-rgb, 10, 28, 52), 0.75)',
                        }
                      : {
                          borderBottomColor: 'rgba(255, 255, 255, 0.08)',
                          background: 'rgba(var(--sao-surface-rgb, 6, 18, 36), 0.6)',
                        }
                }
              >
                <div className="flex items-center gap-2 md:flex-col md:gap-0">
                  <span className="text-xs md:text-[11px] uppercase tracking-wider" style={{ color: 'var(--sao-text-muted, #94a3b8)' }}>
                    {day.toLocaleDateString(language === 'en' ? 'en-US' : 'vi-VN', { weekday: 'short' })}
                  </span>
                  <span
                    className="text-sm md:text-base font-bold"
                    style={{
                      color: isSelected
                        ? 'var(--sao-primary-hex, #00e5ff)'
                        : isCurrentToday
                          ? 'var(--sao-text-primary, #f1f7ff)'
                          : 'var(--sao-text-secondary, #9ec5fe)',
                    }}
                  >
                    <span className="md:hidden">
                      {day.getDate()}/{day.getMonth() + 1}
                    </span>
                    <span className="hidden md:inline">{day.getDate()}</span>
                  </span>
                </div>
                <div className="flex items-center gap-1.5 md:hidden text-[10px]">
                  {isCurrentToday && (
                    <span
                      className="px-1.5 py-0.5 rounded font-semibold"
                      style={{
                        background: 'rgba(var(--sao-primary-rgb, 0, 229, 255), 0.16)',
                        color: 'var(--sao-primary-hex, #00e5ff)',
                        border: '1px solid rgba(var(--sao-primary-rgb, 0, 229, 255), 0.4)',
                      }}
                    >
                      {t('calendar.today')}
                    </span>
                  )}
                  {(dayEvents.length > 0 || dayTasks.length > 0) && (
                    <span style={{ color: 'var(--sao-text-muted, #94a3b8)' }}>
                      {dayEvents.length + dayTasks.length} {t('calendar.itemsCount')}
                    </span>
                  )}
                </div>
              </div>

              {/* Day Content (Events & Quests) */}
              <div className="flex-1 p-2 md:p-1.5 space-y-1.5 md:overflow-y-auto">
                {/* Events list */}
                {dayEvents.map((ev, evIdx) => {
                  const accent = resolveEventAccent(ev.color_code);
                  return (
                  <div
                    key={ev._id || evIdx}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEventClick(ev);
                    }}
                    className="p-2 md:p-1.5 rounded-sm border-l-2 hover:brightness-110 transition-all text-xs flex items-center justify-between gap-2 md:block"
                    style={{
                      background: 'rgba(var(--sao-surface-elevated-rgb, 10, 28, 52), 0.72)',
                      borderLeftColor: accent,
                      boxShadow: '0 2px 5px rgba(0,0,0,0.2)'
                    }}
                  >
                    <div className="font-semibold text-zinc-100 truncate" title={ev.title}>
                      {ev.title}
                    </div>
                    <div className="text-[11px] md:text-[10px] flex items-center gap-1 md:mt-0.5 shrink-0" style={{ color: accent, opacity: 0.9 }}>
                      <Clock size={10} />
                      {new Date(ev.start_time).toLocaleTimeString(language === 'en' ? 'en-US' : 'vi-VN', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                  );
                })}

                {/* Quests list */}
                {dayTasks.map((task, tIdx) => {
                  const rank = task.quest_rank || 'C';
                  const rankStyle = RANK_COLORS[rank] || RANK_COLORS.C;
                  return (
                    <div
                      key={task._id || tIdx}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onTaskClick) onTaskClick(task);
                      }}
                      className="p-2 md:p-1.5 rounded-sm border bg-zinc-900/80 hover:bg-zinc-800/80 transition-all text-xs"
                      style={{
                        borderColor: rankStyle.border,
                        boxShadow: `0 0 8px ${rankStyle.bg}`
                      }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="px-1 py-0.2 text-[9px] font-bold rounded"
                          style={{ backgroundColor: rankStyle.bg, color: rankStyle.text }}
                        >
                          RANK {rank}
                        </span>
                        <span className="text-[9px] text-zinc-400 flex items-center gap-0.5">
                          {task.status === 'COMPLETED' ? (
                            <><Check size={10} className="text-emerald-400" /> {t('tasks.completed')}</>
                          ) : task.status === 'OVERDUE' ? (
                            <><X size={10} className="text-red-400" /> {t('tasks.overdue')}</>
                          ) : (
                            t('tasks.quest')
                          )}
                        </span>
                      </div>
                      <div className="font-semibold text-zinc-200 truncate mt-1" title={task.title}>
                        {task.title}
                      </div>
                    </div>
                  );
                })}

                {dayEvents.length === 0 && dayTasks.length === 0 && (
                  <div className="py-1 md:h-full flex items-center md:justify-center text-[11px] text-zinc-600 italic">
                    {t('calendar.empty')}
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
