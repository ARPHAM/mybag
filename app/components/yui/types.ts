import styles from './YuiAssistant.module.css';

export type Msg =
  | { role: 'user'; text: string; imagePreview?: string }
  | { role: 'yui'; text: string; plan?: any; done?: boolean; createdAt?: string };

export interface WalletOption {
  id: string;
  name: string;
  balance: number;
}

export interface ProactiveAlert {
  id: string;
  severity: 'danger' | 'warning' | 'info';
  category: string;
  title: string;
  detail: string;
  suggestedPrompt: string;
}

export interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

export interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

export interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const formatYuiText = (text: string, nickname: string = 'Papa'): string =>
  text.replace(/\{nick\}/g, (nickname || 'Papa').trim() || 'Papa');

export const getWelcomeMsg = (t: (key: any) => string, nickname: string = 'Papa'): Msg => ({
  role: 'yui',
  text: formatYuiText(t('yui.greeting'), nickname)
});

export const fmt = (n: number, lang: string = 'vi') => (Number(n) || 0).toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN');

export const getCategoryLabels = (t: (key: any) => string): Record<string, string> => ({
  food: t('finance.categories.food'),
  housing: t('finance.categories.housing'),
  transport: t('finance.categories.transport'),
  entertainment: t('finance.categories.entertainment'),
  shopping: t('finance.categories.shopping'),
  health: t('finance.categories.health'),
  other: t('finance.categories.other')
});

export const getTaskStatusLabels = (t: (key: any) => string): Record<string, string> => ({
  PENDING: t('yui.taskPending'),
  IN_PROGRESS: t('yui.taskInProgress'),
  COMPLETED: t('yui.taskCompleted')
});

export const getWeekdayShort = (t: (key: any) => string): Record<number, string> => ({
  0: t('yui.sunShort'),
  1: t('yui.monShort'),
  2: t('yui.tueShort'),
  3: t('yui.wedShort'),
  4: t('yui.thuShort'),
  5: t('yui.friShort'),
  6: t('yui.satShort')
});

export const getYuiSuggestions = (t: (key: any) => string, nickname: string = 'Papa'): string[] => [
  formatYuiText(t('yui.suggestion1'), nickname),
  t('yui.suggestion2'),
  t('yui.suggestion3'),
  t('yui.suggestion4'),
  t('yui.suggestion5'),
  t('yui.suggestion6'),
  t('yui.suggestion7'),
  t('yui.suggestion8')
];

export const WALLET_ACTION_TYPES = new Set([
  'meal',
  'expense',
  'income',
  'transfer',
  'debt_lent',
  'debt_borrowed',
  'pay_debt',
  'borrow_more_debt',
  'purchase_shopping',
  'create_inventory',
  'update_transaction'
]);

export const CATEGORY_ACTION_TYPES = new Set(['expense', 'income', 'upsert_budget', 'update_transaction']);
export const TASK_ACTION_TYPES = new Set(['create_task', 'update_task']);
export const CALENDAR_ACTION_TYPES = new Set(['create_calendar_event', 'update_calendar_event']);

export function getRowBorderClass(actType: string): string {
  switch (actType) {
    case 'meal':
    case 'delete_meal':
      return styles.planRowMeal;
    case 'expense':
    case 'pay_debt':
    case 'delete_transaction':
      return styles.planRowExpense;
    case 'income':
    case 'borrow_more_debt':
      return styles.planRowIncome;
    case 'transfer':
      return styles.planRowTransfer;
    case 'create_task':
    case 'update_task':
    case 'complete_task':
    case 'delete_task':
      return styles.planRowTask;
    case 'create_calendar_event':
    case 'update_calendar_event':
    case 'delete_calendar_event':
      return styles.planRowCalendar;
    case 'create_shopping_item':
    case 'purchase_shopping':
      return styles.planRowShopping;
    case 'create_inventory':
    case 'update_inventory':
      return styles.planRowInventory;
    case 'record_weight':
      return styles.planRowHealth;
    default:
      return '';
  }
}

export function getTitleFieldKey(actionType: string): string {
  if (actionType === 'meal') return 'food_name';
  if (['create_task', 'update_task', 'delete_task', 'complete_task', 'create_calendar_event', 'update_calendar_event', 'delete_calendar_event'].includes(actionType)) {
    return 'title';
  }
  if (['create_shopping_item', 'purchase_shopping', 'create_inventory', 'update_inventory', 'create_recipe'].includes(actionType)) {
    return 'name';
  }
  if (['debt_lent', 'debt_borrowed', 'pay_debt', 'borrow_more_debt'].includes(actionType)) {
    return 'person';
  }
  return 'description';
}

export function formatRecurrenceSummary(a: any, t?: (key: any) => string): string | null {
  if (!a?.is_recurring) return null;
  const type = String(a.recurrence_type || 'WEEKLY').toUpperCase();
  if (type === 'DAILY') return t ? t('yui.repeatDaily') : 'Lặp hàng ngày';
  if (type === 'MONTHLY') return t ? t('yui.repeatMonthly') : 'Lặp hàng tháng';
  if (type === 'YEARLY') return t ? t('yui.repeatYearly') : 'Lặp hàng năm';
  if (Array.isArray(a.recurrence_days) && a.recurrence_days.length > 0) {
    const weekdayShort = t ? getWeekdayShort(t) : { 0: 'CN', 1: 'T2', 2: 'T3', 3: 'T4', 4: 'T5', 5: 'T6', 6: 'T7' };
    const days = a.recurrence_days
      .map((d: number) => weekdayShort[Number(d)])
      .filter(Boolean)
      .join(', ');
    const weeklyText = t ? t('yui.repeatWeekly') : 'Lặp hàng tuần';
    return days ? `${weeklyText} (${days})` : weeklyText;
  }
  return t ? t('yui.repeatWeekly') : 'Lặp hàng tuần';
}
