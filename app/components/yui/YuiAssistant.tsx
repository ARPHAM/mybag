"use client";

import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import {
  Sparkles,
  Send,
  X,
  Utensils,
  ArrowDownRight,
  ArrowUpRight,
  ArrowRightLeft,
  Users,
  HandCoins,
  Check,
  CheckSquare,
  CheckCircle2,
  Calendar,
  CalendarDays,
  CalendarX2,
  Repeat,
  Clock,
  ShoppingCart,
  ShoppingBag,
  Package,
  AlertTriangle,
  RotateCcw,
  Wallet,
  Scale,
  ChefHat,
  CreditCard,
  Pencil,
  Trash2,
  ImagePlus,
  Camera,
  Mic,
  MicOff,
  Bell,
  ChevronDown,
  ChevronUp,
  Eraser,
  GraduationCap
} from 'lucide-react';
import { compressImageFile } from '@/lib/imageClient';
import {
  formatVnIsoString,
  fromVnDatetimeLocalValue,
  getYuiActionScheduleDisplay,
  toVnDatetimeLocalValue,
  formatVnDisplayTime,
  getVnDateStr
} from '@/lib/vnTime';
import { getYuiBriefing, parseYuiMessage, executeYuiActions, sendYuiReport } from './api';
import styles from './YuiAssistant.module.css';
import SaoDatePicker from '../SaoDatePicker';
import SaoMediaPickerButton from '../SaoMediaPickerButton';
import SaoSelect from '../SaoSelect';
import SaoConfirmModal from '../SaoConfirmModal';
import SaoButton from '../SaoButton';
import { useI18n } from '@/lib/i18n';

type Msg =
  | { role: 'user'; text: string; imagePreview?: string }
  | { role: 'yui'; text: string; plan?: any; done?: boolean; createdAt?: string };

interface WalletOption {
  id: string;
  name: string;
  balance: number;
}

interface ProactiveAlert {
  id: string;
  severity: 'danger' | 'warning' | 'info';
  category: string;
  title: string;
  detail: string;
  suggestedPrompt: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const getWelcomeMsg = (t: (key: any) => string): Msg => ({
  role: 'yui',
  text: t('yui.greeting')
});

const fmt = (n: number, lang: string = 'vi') => (Number(n) || 0).toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN');

const getCategoryLabels = (t: (key: any) => string): Record<string, string> => ({
  food: t('finance.categories.food'),
  housing: t('finance.categories.housing'),
  transport: t('finance.categories.transport'),
  entertainment: t('finance.categories.entertainment'),
  shopping: t('finance.categories.shopping'),
  health: t('finance.categories.health'),
  other: t('finance.categories.other')
});

const getTaskStatusLabels = (t: (key: any) => string): Record<string, string> => ({
  PENDING: t('yui.taskPending'),
  IN_PROGRESS: t('yui.taskInProgress'),
  COMPLETED: t('yui.taskCompleted')
});

const getWeekdayShort = (t: (key: any) => string): Record<number, string> => ({
  0: t('yui.sunShort'),
  1: t('yui.monShort'),
  2: t('yui.tueShort'),
  3: t('yui.wedShort'),
  4: t('yui.thuShort'),
  5: t('yui.friShort'),
  6: t('yui.satShort')
});

const getYuiSuggestions = (t: (key: any) => string): string[] => [
  t('yui.suggestion1'),
  t('yui.suggestion2'),
  t('yui.suggestion3'),
  t('yui.suggestion4'),
  t('yui.suggestion5'),
  t('yui.suggestion6'),
  t('yui.suggestion7'),
  t('yui.suggestion8')
];

const WALLET_ACTION_TYPES = new Set([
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

const CATEGORY_ACTION_TYPES = new Set(['expense', 'income', 'upsert_budget', 'update_transaction']);
const TASK_ACTION_TYPES = new Set(['create_task', 'update_task']);
const CALENDAR_ACTION_TYPES = new Set(['create_calendar_event', 'update_calendar_event']);

function getRowBorderClass(actType: string): string {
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

function getTitleFieldKey(actionType: string): string {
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

function formatRecurrenceSummary(a: any, t?: (key: any) => string): string | null {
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

interface InlineEditorProps {
  action: any;
  fallbackTime?: string;
  wallets: WalletOption[];
  onChange: (patch: Record<string, unknown>) => void;
  onClose: () => void;
}

function YuiPlanInlineEditor({ action, fallbackTime, wallets, onChange, onClose }: InlineEditorProps) {
  const { t, language } = useI18n();
  const actType = String(action?.actionType || '');
  const titleKey = getTitleFieldKey(actType);
  const titleVal = String(action?.[titleKey] ?? action?.description ?? action?.name ?? action?.food_name ?? '');
  const categoryLabels = getCategoryLabels(t);

  const showAmount = ['meal', 'expense', 'income', 'transfer', 'debt_lent', 'debt_borrowed', 'pay_debt', 'borrow_more_debt', 'purchase_shopping', 'create_inventory', 'update_transaction'].includes(actType);
  const showWallet = WALLET_ACTION_TYPES.has(actType) && wallets.length > 0;
  const isTransfer = actType === 'transfer';
  const showCategory = CATEGORY_ACTION_TYPES.has(actType);
  const showShoppingCategory = ['create_shopping_item', 'purchase_shopping'].includes(actType);
  const showInventoryCategory = ['create_inventory', 'update_inventory'].includes(actType);
  const showTaskFields = TASK_ACTION_TYPES.has(actType);
  const showCalendarFields = CALENDAR_ACTION_TYPES.has(actType);
  const isSpiceInventory = (actType === 'create_inventory' || actType === 'update_inventory') && action?.category === 'spices';
  const showQuantityUnit = ['create_shopping_item', 'purchase_shopping', 'create_inventory', 'update_inventory'].includes(actType) && !isSpiceInventory;
  const showGeneralTime = ['meal', 'expense', 'income', 'transfer', 'pay_debt', 'borrow_more_debt', 'record_weight', 'update_transaction'].includes(actType);

  const baseFallback = fallbackTime ? new Date(fallbackTime) : new Date();

  // Calendar event date & times
  const calStartIso = action?.start_time ? String(action.start_time) : '';
  const calEndIso = action?.end_time ? String(action.end_time) : '';
  const calDateStr = calStartIso ? getVnDateStr(calStartIso) : getVnDateStr(baseFallback);
  const calStartTimeOnly = calStartIso ? formatVnDisplayTime(calStartIso) : '09:00';
  const calEndTimeOnly = calEndIso ? formatVnDisplayTime(calEndIso) : '10:00';

  // Task due date & time
  const taskDueIso = action?.due_date ? String(action.due_date) : '';
  const taskDueDateStr = taskDueIso ? getVnDateStr(taskDueIso) : getVnDateStr(baseFallback);
  const taskDueTimeStr = taskDueIso ? formatVnDisplayTime(taskDueIso) : '23:59';

  // Inventory / Shopping dates
  const invCustomIso = action?.custom_time ? String(action.custom_time) : '';
  const invDateStr = invCustomIso ? getVnDateStr(invCustomIso) : getVnDateStr(baseFallback);

  // Debt dates
  const debtCustomIso = action?.custom_time ? String(action.custom_time) : '';
  const debtCustomDateStr = debtCustomIso ? getVnDateStr(debtCustomIso) : getVnDateStr(baseFallback);

  // General custom_time
  const genCustomIso = action?.custom_time ? String(action.custom_time) : '';
  const generalDateStr = genCustomIso ? getVnDateStr(genCustomIso) : getVnDateStr(baseFallback);
  const generalTimeStr = genCustomIso ? formatVnDisplayTime(genCustomIso) : formatVnDisplayTime(baseFallback);

  const inventoryCategoryLabels: Record<string, string> = {
    food: t('finance.categories.food') || 'Thực phẩm',
    spices: t('finance.categories.spices') || 'Gia vị',
    household: t('finance.categories.housing') || 'Gia dụng',
    medicine: t('finance.categories.health') || 'Y tế / Thuốc',
    cosmetics: 'Mỹ phẩm',
    electronics: 'Điện tử',
    other: t('finance.categories.other') || 'Khác'
  };

  const shoppingCategoryLabels: Record<string, string> = {
    food: t('shopping.foodTab') || 'Thực phẩm',
    household: t('shopping.householdTab') || 'Gia dụng',
    other: t('shopping.otherTab') || 'Khác'
  };

  return (
    <div className={styles.inlineEditor}>
      {/* Row 1: Tiêu đề / Tên / Đối tượng + Số tiền / Hạn mức / Cân nặng */}
      <div className={styles.inlineRow2}>
        <div className={styles.inlineField}>
          <label>
            {titleKey === 'person'
              ? t('yui.targetPerson')
              : titleKey === 'title'
                ? t('yui.fieldTitle')
                : t('yui.fieldNameDesc')}
          </label>
          <input
            type="text"
            value={titleVal}
            onChange={(e) => {
              const val = e.target.value;
              const patch: Record<string, any> = { [titleKey]: val };
              if (titleKey === 'food_name') patch.description = val;
              if (titleKey === 'person') patch.personName = val;
              onChange(patch);
            }}
          />
        </div>

        {showAmount && (
          <div className={styles.inlineField}>
            <label>
              {actType === 'create_inventory'
                ? `${t('finance.totalCostEst')} (${t('common.currency')})`
                : `${t('menu.cost')} (${t('common.currency')})`}
            </label>
            <input
              type="number"
              min={0}
              value={action?.amount ?? ''}
              onChange={(e) => onChange({ amount: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) })}
            />
          </div>
        )}

        {actType === 'upsert_budget' && (
          <div className={styles.inlineField}>
            <label>{t('finance.limit')} ({t('common.currency')})</label>
            <input
              type="number"
              min={0}
              value={action?.limit ?? action?.amount ?? ''}
              onChange={(e) => onChange({ limit: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)) })}
            />
          </div>
        )}

        {actType === 'record_weight' && (
          <div className={styles.inlineField}>
            <label>{t('health.weight')} (kg)</label>
            <input
              type="number"
              step="0.1"
              min={1}
              value={action?.weight ?? ''}
              onChange={(e) => onChange({ weight: e.target.value === '' ? 0 : Number(e.target.value) })}
            />
          </div>
        )}
      </div>

      {/* Row Chiều cao khi ghi cân nặng */}
      {actType === 'record_weight' && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{t('yui.height') || 'Chiều cao (cm)'}</label>
            <input
              type="number"
              step="0.5"
              min={50}
              value={action?.height ?? ''}
              onChange={(e) => onChange({ height: e.target.value === '' ? undefined : Number(e.target.value) })}
            />
          </div>
        </div>
      )}

      {/* Row Mức sử dụng khi là gia vị */}
      {isSpiceInventory && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{t('menu.spiceUsageLevel') || 'Mức sử dụng'}</label>
            <SaoSelect
              className={styles.inlineSelect}
              value={action?.stock_status || 'stable'}
              options={[
                { value: 'stable', label: t('menu.spiceStable') || 'Dùng tốt / Còn nhiều' },
                { value: 'low', label: t('menu.spiceLow') || 'Sắp hết' },
                { value: 'out', label: t('menu.spiceOut') || 'Hết sạch' }
              ]}
              onChange={(val) => {
                const sVal = val as 'stable' | 'low' | 'out';
                onChange({
                  stock_status: sVal,
                  quantity: sVal === 'out' ? 0 : 1,
                  unit: action?.unit || 'hộp'
                });
              }}
            />
          </div>
          <div className={styles.inlineField}>
            <label>{t('yui.unit') || 'Đơn vị đóng gói'}</label>
            <input
              type="text"
              value={action?.unit || 'hộp'}
              placeholder="hộp, chai, lọ, gói..."
              onChange={(e) => onChange({ unit: e.target.value })}
            />
          </div>
        </div>
      )}

      {/* Row Số lượng & Đơn vị tính */}
      {showQuantityUnit && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{t('yui.quantity')}</label>
            <input
              type="number"
              step="0.1"
              min={0.01}
              value={action?.quantity ?? action?.delta_quantity ?? 1}
              onChange={(e) => {
                const q = Math.max(0.01, Number(e.target.value) || 1);
                onChange({ quantity: q, delta_quantity: q });
              }}
            />
          </div>
          <div className={styles.inlineField}>
            <label>{t('yui.unit') || 'Đơn vị'}</label>
            <input
              type="text"
              value={action?.unit ?? ''}
              placeholder="kg, món, gói..."
              onChange={(e) => onChange({ unit: e.target.value })}
            />
          </div>
        </div>
      )}

      {/* Row Danh mục (Tài chính / Mua sắm / Kho đồ) & Thao tác kho */}
      {(showCategory || showShoppingCategory || showInventoryCategory) && (
        <div className={styles.inlineRow2}>
          {showCategory && (
            <div className={styles.inlineField}>
              <label>{t('menu.category')}</label>
              <SaoSelect
                className={styles.inlineSelect}
                value={action?.category || 'other'}
                options={Object.entries(categoryLabels).map(([k, lbl]) => ({ value: k, label: lbl }))}
                onChange={(val) => onChange({ category: val })}
              />
            </div>
          )}

          {showShoppingCategory && (
            <div className={styles.inlineField}>
              <label>{t('menu.category')}</label>
              <SaoSelect
                className={styles.inlineSelect}
                value={action?.category || 'food'}
                options={Object.entries(shoppingCategoryLabels).map(([k, lbl]) => ({ value: k, label: lbl }))}
                onChange={(val) => onChange({ category: val, inventory_category: val })}
              />
            </div>
          )}

          {showInventoryCategory && (
            <div className={styles.inlineField}>
              <label>{t('menu.category')}</label>
              <SaoSelect
                className={styles.inlineSelect}
                value={action?.category || 'food'}
                options={Object.entries(inventoryCategoryLabels).map(([k, lbl]) => ({ value: k, label: lbl }))}
                onChange={(val) => onChange({ category: val })}
              />
            </div>
          )}

          {actType === 'update_inventory' && (
            <div className={styles.inlineField}>
              <label>{t('yui.inventoryOp') || 'Thao tác kho'}</label>
              <SaoSelect
                className={styles.inlineSelect}
                value={action?.operation || 'set'}
                options={[
                  { value: 'set', label: t('yui.opSet') || 'Cập nhật SL' },
                  { value: 'add', label: t('yui.opAdd') || 'Thêm vào (+)' },
                  { value: 'deduct', label: t('yui.opDeduct') || 'Dùng bớt (-)' },
                  { value: 'discard', label: t('yui.opDiscard') || 'Hủy / Bỏ' }
                ]}
                onChange={(val) => onChange({ operation: val })}
              />
            </div>
          )}

          {actType === 'upsert_budget' && (
            <div className={styles.inlineField}>
              <label>{t('yui.month') || 'Tháng'}</label>
              <input
                type="text"
                placeholder="YYYY-MM (vd: 2026-11)"
                value={action?.month ?? ''}
                onChange={(e) => onChange({ month: e.target.value })}
              />
            </div>
          )}
        </div>
      )}

      {/* Row Nguồn ví / Tài khoản thanh toán */}
      {showWallet && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{isTransfer ? t('yui.sourceWallet') : t('yui.accountWallet')}</label>
            <SaoSelect
              className={styles.inlineSelect}
              value={action?.wallet_id || ''}
              placeholder={t('yui.unselectedWallet')}
              options={[
                { value: '', label: t('yui.unselectedWallet') },
                ...wallets.map((w) => ({
                  value: w.id,
                  label: `${w.name} (${fmt(w.balance, language)}${t('common.vnd')})`
                }))
              ]}
              onChange={(val) => {
                const chosen = wallets.find((w) => w.id === val);
                onChange({
                  wallet_id: chosen?.id || undefined,
                  walletName: chosen?.name || undefined
                });
              }}
            />
          </div>

          {isTransfer && wallets.length > 0 && (
            <div className={styles.inlineField}>
              <label>{t('yui.destWallet')}</label>
              <SaoSelect
                className={styles.inlineSelect}
                value={action?.to_wallet_id || ''}
                placeholder={t('yui.selectDestWallet')}
                options={[
                  { value: '', label: t('yui.selectDestWallet') },
                  ...wallets.map((w) => ({
                    value: w.id,
                    label: `${w.name} (${fmt(w.balance, language)}${t('common.vnd')})`
                  }))
                ]}
                onChange={(val) => {
                  const chosen = wallets.find((w) => w.id === val);
                  onChange({
                    to_wallet_id: chosen?.id || undefined,
                    toWalletName: chosen?.name || undefined
                  });
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Bữa ăn nâng cao: Nguồn, Cấp bữa ăn (Tier), Calo, Dinh dưỡng Macro */}
      {actType === 'meal' && (
        <>
          <div className={styles.inlineRow3}>
            <div className={styles.inlineField}>
              <label>{t('yui.mealSourceCalo')}</label>
              <SaoSelect
                className={styles.inlineSelect}
                value={action?.source === 'home' ? 'home' : 'eat_out'}
                options={[
                  { value: 'eat_out', label: t('menu.eatOut') },
                  { value: 'home', label: t('menu.homeCook') }
                ]}
                onChange={(val) => onChange({ source: val })}
              />
            </div>
            <div className={styles.inlineField}>
              <label>{t('yui.mealTier') || 'Cấp bữa ăn'}</label>
              <SaoSelect
                className={styles.inlineSelect}
                value={action?.meal_tier || 'HEAVY'}
                options={[
                  { value: 'HEAVY', label: t('yui.mealTierHeavy') || 'Bữa chính' },
                  { value: 'LIGHT', label: t('yui.mealTierLight') || 'Bữa nhẹ' },
                  { value: 'DRINK', label: t('yui.mealTierDrink') || 'Thức uống' }
                ]}
                onChange={(val) => onChange({ meal_tier: val })}
              />
            </div>
            <div className={styles.inlineField}>
              <label>Calo (kcal)</label>
              <input
                type="number"
                min={0}
                value={action?.calo ?? 0}
                onChange={(e) => onChange({ calo: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>

          <div className={styles.inlineMacroRow}>
            <div className={styles.inlineField}>
              <label>{t('health.protein')} (g)</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={action?.protein ?? ''}
                onChange={(e) => onChange({ protein: Number(e.target.value) || 0 })}
              />
            </div>
            <div className={styles.inlineField}>
              <label>{t('health.carbs')} (g)</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={action?.carb ?? action?.carbs ?? ''}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  onChange({ carb: val, carbs: val });
                }}
              />
            </div>
            <div className={styles.inlineField}>
              <label>{t('health.fat')} (g)</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={action?.fat ?? ''}
                onChange={(e) => onChange({ fat: Number(e.target.value) || 0 })}
              />
            </div>
          </div>
        </>
      )}

      {/* Nhiệm vụ: Rank, Tiến độ Status */}
      {showTaskFields && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{t('tasks.rank')}</label>
            <SaoSelect
              className={styles.inlineSelect}
              value={action?.quest_rank || 'C'}
              options={['S', 'A', 'B', 'C', 'D'].map((r) => ({ value: r, label: `Rank ${r}` }))}
              onChange={(val) => onChange({ quest_rank: val })}
            />
          </div>

          {actType === 'update_task' && (
            <div className={styles.inlineField}>
              <label>{t('tasks.progress')}</label>
              <SaoSelect
                className={styles.inlineSelect}
                value={action?.status || 'PENDING'}
                options={[
                  { value: 'PENDING', label: t('yui.taskPending') },
                  { value: 'IN_PROGRESS', label: t('yui.taskInProgress') },
                  { value: 'COMPLETED', label: t('yui.taskCompleted') }
                ]}
                onChange={(val) => onChange({ status: val })}
              />
            </div>
          )}
        </div>
      )}

      {/* Mua sắm: Tùy chọn nhập thẳng vào kho dự trữ */}
      {actType === 'purchase_shopping' && (
        <div className={styles.inlineField}>
          <label className={styles.inlineCheckboxLabel}>
            <input
              type="checkbox"
              checked={action?.add_to_inventory !== false}
              onChange={(e) => onChange({ add_to_inventory: e.target.checked })}
            />
            <span>{t('shopping.moveToPantry')} ({t('yui.badgeBuyAndStock')})</span>
          </label>
        </div>
      )}

      {/* 1. Lịch hẹn (Calendar): Ngày diễn ra bằng SaoDatePicker + Giờ bắt đầu & Giờ kết thúc */}
      {showCalendarFields && (
        <>
          <div className={styles.inlineField}>
            <label>{t('calendar.eventDate') || 'Ngày diễn ra'}</label>
            <SaoDatePicker
              className={styles.inlineDatePicker}
              value={calDateStr}
              onChange={(newDate) => {
                if (!newDate) return;
                onChange({
                  start_time: `${newDate}T${calStartTimeOnly}:00+07:00`,
                  end_time: `${newDate}T${calEndTimeOnly}:00+07:00`
                });
              }}
            />
          </div>
          <div className={styles.inlineRow2}>
            <div className={styles.inlineField}>
              <label>{t('calendar.startTime')}</label>
              <input
                type="time"
                value={calStartTimeOnly}
                onChange={(e) => {
                  onChange({ start_time: `${calDateStr}T${e.target.value}:00+07:00` });
                }}
              />
            </div>
            <div className={styles.inlineField}>
              <label>{t('calendar.endTime')}</label>
              <input
                type="time"
                value={calEndTimeOnly}
                onChange={(e) => {
                  onChange({ end_time: `${calDateStr}T${e.target.value}:00+07:00` });
                }}
              />
            </div>
          </div>
        </>
      )}

      {/* 2. Nhiệm vụ (Task): Hạn chót Ngày (SaoDatePicker) + Giờ */}
      {showTaskFields && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{t('tasks.deadline')}</label>
            <SaoDatePicker
              className={styles.inlineDatePicker}
              value={taskDueDateStr}
              onChange={(newDate) => {
                if (!newDate) return;
                onChange({ due_date: `${newDate}T${taskDueTimeStr || '23:59'}:00+07:00` });
              }}
            />
          </div>
          <div className={styles.inlineField}>
            <label>{t('common.time')}</label>
            <input
              type="time"
              value={taskDueTimeStr}
              onChange={(e) => {
                onChange({ due_date: `${taskDueDateStr}T${e.target.value}:00+07:00` });
              }}
            />
          </div>
        </div>
      )}

      {/* 3. Kho đồ & Mua sắm (Inventory / Purchase): Ngày nhập/mua + Hạn sử dụng (đều dùng SaoDatePicker) */}
      {['create_inventory', 'update_inventory', 'purchase_shopping'].includes(actType) && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{actType === 'purchase_shopping' ? (t('shopping.purchaseDate') || 'Ngày mua') : (t('menu.purchaseDateStock') || 'Ngày nhập')}</label>
            <SaoDatePicker
              className={styles.inlineDatePicker}
              value={invDateStr}
              onChange={(newDate) => {
                if (!newDate) return;
                onChange({ custom_time: `${newDate}T12:00:00+07:00` });
              }}
            />
          </div>
          <div className={styles.inlineField}>
            <label>{t('yui.expiryDate') || 'Hạn sử dụng'}</label>
            <SaoDatePicker
              className={styles.inlineDatePicker}
              value={action?.expiryDate ? getVnDateStr(action.expiryDate) : ''}
              onChange={(val) => onChange({ expiryDate: val ? `${val}T12:00:00+07:00` : undefined })}
              onClear={() => onChange({ expiryDate: undefined })}
              clearable
              placeholder="YYYY-MM-DD"
            />
          </div>
        </div>
      )}

      {/* 4. Khoản nợ (Debt): Ngày ghi + Hạn trả nợ */}
      {['debt_lent', 'debt_borrowed'].includes(actType) && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{t('common.date') || 'Ngày tạo'}</label>
            <SaoDatePicker
              className={styles.inlineDatePicker}
              value={debtCustomDateStr}
              onChange={(newDate) => {
                if (!newDate) return;
                onChange({ custom_time: `${newDate}T12:00:00+07:00` });
              }}
            />
          </div>
          <div className={styles.inlineField}>
            <label>{t('yui.dueDate') || 'Hạn trả nợ'}</label>
            <SaoDatePicker
              className={styles.inlineDatePicker}
              value={action?.dueDate ? getVnDateStr(action.dueDate) : ''}
              onChange={(val) => onChange({ dueDate: val ? `${val}T12:00:00+07:00` : undefined })}
              onClear={() => onChange({ dueDate: undefined })}
              clearable
              placeholder="YYYY-MM-DD"
            />
          </div>
        </div>
      )}

      {/* 5. Giao dịch khác có thời gian (Bữa ăn, Chi tiêu, Thu nhập, Chuyển khoản, Cân nặng...) */}
      {showGeneralTime && (
        <div className={styles.inlineRow2}>
          <div className={styles.inlineField}>
            <label>{t('common.date') || 'Ngày'}</label>
            <SaoDatePicker
              className={styles.inlineDatePicker}
              value={generalDateStr}
              onChange={(newDate) => {
                if (!newDate) return;
                onChange({ custom_time: `${newDate}T${generalTimeStr || '12:00'}:00+07:00` });
              }}
            />
          </div>
          <div className={styles.inlineField}>
            <label>{t('common.time') || 'Giờ'}</label>
            <input
              type="time"
              value={generalTimeStr}
              onChange={(e) => {
                onChange({ custom_time: `${generalDateStr}T${e.target.value}:00+07:00` });
              }}
            />
          </div>
        </div>
      )}

      {/* Mô tả chi tiết Task hoặc Sự kiện */}
      {(showTaskFields || showCalendarFields) && (
        <div className={styles.inlineField}>
          <label>{t('tasks.taskDesc')}</label>
          <input
            type="text"
            value={action?.description ?? ''}
            placeholder={t('tasks.taskDescPlaceholder')}
            onChange={(e) => onChange({ description: e.target.value })}
          />
        </div>
      )}

      {/* Chi tiết Công thức nấu ăn: Nguyên liệu & Hướng dẫn */}
      {actType === 'create_recipe' && (
        <>
          <div className={styles.inlineField}>
            <label>{t('yui.ingredients') || 'Nguyên liệu'} (phân tách bởi dấu phẩy)</label>
            <input
              type="text"
              value={Array.isArray(action?.ingredients) ? action.ingredients.join(', ') : (action?.ingredients ?? '')}
              placeholder="VD: Thịt bò, Trứng, Hành tây..."
              onChange={(e) => {
                const list = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
                onChange({ ingredients: list });
              }}
            />
          </div>
          <div className={styles.inlineField}>
            <label>{t('yui.instructions') || 'Hướng dẫn nấu'}</label>
            <textarea
              rows={2}
              value={action?.instructions ?? ''}
              placeholder="Các bước chế biến..."
              onChange={(e) => onChange({ instructions: e.target.value })}
            />
          </div>
        </>
      )}

      <div className={styles.inlineDoneRow}>
        <button type="button" className={styles.inlineDoneBtn} onClick={onClose}>
          <Check size={12} /> {t('yui.doneEditing')}
        </button>
      </div>
    </div>
  );
}

export default function YuiAssistant() {
  const { t, language } = useI18n();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(() => [getWelcomeMsg(t)]);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    setMsgs((prev) => {
      if (prev.length === 1 && prev[0].role === 'yui' && (!prev[0].plan)) {
        return [getWelcomeMsg(t)];
      }
      return prev;
    });
  }, [t]);
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  const [alerts, setAlerts] = useState<ProactiveAlert[]>([]);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [alertsDismissed, setAlertsDismissed] = useState(false);
  const [pendingImage, setPendingImage] = useState<{ dataUrl: string; name: string } | null>(null);
  const [listening, setListening] = useState(false);
  const [editingRow, setEditingRow] = useState<{ msgIdx: number; actionIdx: number } | null>(null);
  const [mobilePanelStyle, setMobilePanelStyle] = useState<React.CSSProperties | undefined>(undefined);
  const [reportingMsgIdx, setReportingMsgIdx] = useState<number | null>(null);
  const [reportExpectedText, setReportExpectedText] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportSuccessNotice, setReportSuccessNotice] = useState(false);
  const [reportErrorNotice, setReportErrorNotice] = useState<string | null>(null);
  const [clearChatConfirmOpen, setClearChatConfirmOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  useEffect(() => {
    if (reportingMsgIdx === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !reportSubmitting) {
        setReportingMsgIdx(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [reportingMsgIdx, reportSubmitting]);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const hydratedUserRef = useRef<string | null>(null);
  const confirmLockRef = useRef(false);
  const [executingMsgIdx, setExecutingMsgIdx] = useState<number | null>(null);

  const loadBriefing = async () => {
    try {
      const res: any = await getYuiBriefing(language);
      const data = res?.data;
      if (!data) return;
      if (data.userId) setUserId(data.userId);
      if (Array.isArray(data.wallets)) setWallets(data.wallets);
      if (Array.isArray(data.alerts)) setAlerts(data.alerts);

      // Hydrate lịch sử chat theo đúng tài khoản 1 lần sau khi biết userId
      if (data.userId && hydratedUserRef.current !== data.userId) {
        hydratedUserRef.current = data.userId;
        try {
          const savedRaw = localStorage.getItem(`sao_yui_msgs_${data.userId}`);
          if (savedRaw) {
            const parsed = JSON.parse(savedRaw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setMsgs((prev) => (prev.length <= 1 ? parsed : prev));
            }
          }
        } catch {
          // Bỏ qua lỗi đọc localStorage hỏng
        }
      }
    } catch {
      // Không làm gián đoạn UX chat nếu briefing tải lỗi
    }
  };

  useEffect(() => {
    if (open) {
      void loadBriefing();
    }
  }, [language, open]);

  useEffect(() => {
    if (!userId) return;
    try {
      const compact = msgs.slice(-24).map((m) =>
        m.role === 'user'
          ? { role: 'user', text: m.text || (m.imagePreview ? '[Đã gửi 1 hình ảnh]' : '') }
          : m
      );
      localStorage.setItem(`sao_yui_msgs_${userId}`, JSON.stringify(compact));
    } catch {
      // Bỏ qua nếu bộ nhớ đầy
    }
  }, [msgs, userId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs, open, busy]);

  useEffect(() => {
    if (!open) {
      recognitionRef.current?.stop();
      return;
    }

    if (window.innerWidth > 768) {
      inputRef.current?.focus();
    }

    const vv = window.visualViewport;
    if (!vv) return;

    const syncViewport = () => {
      if (window.innerWidth > 768) {
        setMobilePanelStyle(undefined);
        return;
      }
      const keyboardOpen = vv.height < window.innerHeight - 80;
      if (keyboardOpen) {
        setMobilePanelStyle({
          top: `${Math.max(4, vv.offsetTop + 4)}px`,
          bottom: 'auto',
          height: `${Math.max(240, vv.height - 8)}px`,
          maxHeight: 'none'
        });
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'auto' });
      } else {
        setMobilePanelStyle(undefined);
      }
    };

    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [open]);

  const attachImageFile = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    if (file.size > 25 * 1024 * 1024) {
      setMsgs((m) => [...m, { role: 'yui', text: t('yui.imageTooLarge') }]);
      return;
    }
    try {
      const prepared = await compressImageFile(file);
      setPendingImage({ dataUrl: prepared.base64, name: prepared.filename });
    } catch {
      setMsgs((m) => [...m, { role: 'yui', text: t('yui.imageReadError') }]);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          await attachImageFile(file);
          break;
        }
      }
    }
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setMsgs((m) => [
        ...m,
        {
          role: 'yui',
          text: t('yui.voiceNotSupported')
        }
      ]);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = language === 'en' ? 'en-US' : 'vi-VN';
    rec.interimResults = true;
    rec.continuous = false;

    const baseInput = input.trim();
    rec.onresult = (ev: SpeechRecognitionEventLike) => {
      if (!ev.results) return;
      let spoken = '';
      for (let k = 0; k < ev.results.length; k++) {
        spoken += ev.results[k]?.[0]?.transcript || '';
      }
      const trimmedSpoken = spoken.trim();
      setInput(baseInput ? `${baseInput} ${trimmedSpoken}`.trim() : trimmedSpoken);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);

    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const doClearChat = () => {
    setMsgs([getWelcomeMsg(t)]);
    setEditingRow(null);
    if (userId) {
      try {
        localStorage.removeItem(`sao_yui_msgs_${userId}`);
      } catch {
        // ignore
      }
    }
  };

  const handleClearChat = () => {
    if (msgs.length > 1) {
      setClearChatConfirmOpen(true);
      return;
    }
    doClearChat();
  };

  const handleSendText = async (textToSend: string, imageToSend?: { dataUrl: string; name: string } | null) => {
    const text = textToSend.trim();
    const attached = imageToSend !== undefined ? imageToSend : pendingImage;
    if ((!text && !attached) || busy) return;

    recognitionRef.current?.stop();
    setListening(false);
    setInput('');
    setPendingImage(null);
    setEditingRow(null);

    // Thu thập 8 tin nhắn gần nhất làm ngữ cảnh hội thoại
    const recentHistory = msgs.slice(-8).map(m => ({
      role: m.role,
      text: m.text
    }));

    setMsgs(m => [
      ...m,
      {
        role: 'user',
        text: text || t('yui.inspectImagePrompt'),
        ...(attached ? { imagePreview: attached.dataUrl } : {})
      }
    ]);
    setBusy(true);

    try {
      const res: any = await parseYuiMessage(text, recentHistory, attached?.dataUrl, language);
      const plan = res?.data;

      if (plan && Array.isArray(plan.actions) && attached?.dataUrl) {
        for (const act of plan.actions) {
          if (act.actionType === 'meal' && !act.image_url) {
            act.image_url = attached.dataUrl;
          }
        }
      }

      if (plan && !plan.actions?.length && (plan.reply || plan.summary)) {
        setMsgs(m => [...m, { role: 'yui', text: plan.reply || plan.summary }]);
      } else if (!plan?.actions?.length) {
        setMsgs(m => [
          ...m,
          { role: 'yui', text: t('yui.notUnderstood') }
        ]);
      } else {
        const replyText = plan.reply || plan.summary || t('yui.planReady');
        setMsgs(m => [...m, { role: 'yui', text: replyText, plan, createdAt: formatVnIsoString(new Date()) }]);
      }
    } catch (err: any) {
      const errMsg = typeof err === 'string' ? err : err?.response?.data?.error || err?.message || 'Error';
      setMsgs(m => [...m, { role: 'yui', text: `${t('yui.errorOccurred')} ${errMsg}` }]);
    } finally {
      confirmLockRef.current = false;
      setExecutingMsgIdx(null);
      setBusy(false);
    }
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSendText(input, pendingImage);
  };

  const updatePlanAction = (msgIdx: number, actionIdx: number, patch: Record<string, unknown>) => {
    setMsgs((prev) => {
      const copy = [...prev];
      const target = copy[msgIdx];
      if (!target || target.role !== 'yui' || !target.plan || target.done) return prev;
      const nextActions = [...target.plan.actions];
      if (!nextActions[actionIdx]) return prev;
      nextActions[actionIdx] = { ...nextActions[actionIdx], ...patch };
      copy[msgIdx] = { ...target, plan: { ...target.plan, actions: nextActions } };
      return copy;
    });
  };

  const removePlanAction = (msgIdx: number, actionIdx: number) => {
    setEditingRow((cur) => (cur && cur.msgIdx === msgIdx && cur.actionIdx === actionIdx ? null : cur));
    setMsgs((prev) => {
      const copy = [...prev];
      const target = copy[msgIdx];
      if (!target || target.role !== 'yui' || !target.plan || target.done) return prev;
      const nextActions = target.plan.actions.filter((_: unknown, idx: number) => idx !== actionIdx);
      if (nextActions.length === 0) {
        copy[msgIdx] = { ...target, plan: undefined, text: target.text + '\n\n' + t('yui.userCancelledActions') };
      } else {
        copy[msgIdx] = { ...target, plan: { ...target.plan, actions: nextActions } };
      }
      return copy;
    });
  };

  const confirm = async (idx: number) => {
    if (busy || confirmLockRef.current) return;
    const msg = msgs[idx];
    if (msg.role !== 'yui' || !msg.plan || msg.done) return;
    confirmLockRef.current = true;
    setExecutingMsgIdx(idx);
    setEditingRow(null);
    setBusy(true);

    try {
      const res: any = await executeYuiActions(msg.plan.actions, (actIdx, actRes) => {
        setMsgs((prev) => {
          const copy = [...prev];
          const cur = copy[idx];
          if (!cur || cur.role !== 'yui' || !cur.plan) return prev;
          const nextActions = [...cur.plan.actions];
          if (!nextActions[actIdx]) return prev;
          nextActions[actIdx] = { ...nextActions[actIdx], _executed: true, _executedResult: actRes };
          copy[idx] = { ...cur, plan: { ...cur.plan, actions: nextActions } };
          return copy;
        });
      });
      const results: any[] = res?.results ?? [];

      const hpRestored = results.filter(r => r.type === 'meal').reduce((s, r) => s + (r.hp || 0), 0);
      const expGained = results.reduce((s, r) => s + (r.exp || r.rewardExp || 0), 0);
      const weightLogged = results.some(r => r.type === 'record_weight');

      const bonuses: string[] = [];
      if (hpRestored > 0) bonuses.push(`+${hpRestored} HP`);
      if (expGained > 0) bonuses.push(`+${expGained} EXP`);
      if (weightLogged) bonuses.push(t('yui.weightLogged'));

      const bonusStr = bonuses.length > 0 ? ` (${bonuses.join(', ')})` : '';

      setMsgs(m => {
        const copy = [...m];
        copy[idx] = { ...msg, done: true };
        return [
          ...copy,
          {
            role: 'yui',
            text: `${t('yui.donePrefix')} ${results.length} ${t('yui.doneSuffix')}${bonusStr}.`
          }
        ];
      });

      // Bắn event để toàn bộ hệ thống các màn hình cập nhật ngay lập tức & làm mới briefing
      window.dispatchEvent(new CustomEvent('sao-user-updated'));
      window.dispatchEvent(new CustomEvent('sao-tasks-updated'));
      window.dispatchEvent(new CustomEvent('sao-calendar-updated'));
      window.dispatchEvent(new CustomEvent('sao-shopping-updated'));
      window.dispatchEvent(new CustomEvent('sao-finance-updated'));
      window.dispatchEvent(new CustomEvent('sao-health-updated'));
      window.dispatchEvent(new CustomEvent('sao-menu-updated'));
      window.dispatchEvent(new CustomEvent('sao-inventory-updated'));
      void loadBriefing();

    } catch (err: any) {
      const errMsg = typeof err === 'string' ? err : err?.response?.data?.error || err?.message || 'Error';
      setMsgs(m => [...m, { role: 'yui', text: `${t('yui.actionFailed')} ${errMsg}` }]);
    } finally {
      confirmLockRef.current = false;
      setExecutingMsgIdx(null);
      setBusy(false);
    }
  };

  const cancel = (idx: number) => {
    setEditingRow((cur) => (cur && cur.msgIdx === idx ? null : cur));
    setMsgs(m => {
      const copy = [...m];
      const msg = copy[idx];
      if (msg.role === 'yui') {
        copy[idx] = { ...msg, plan: undefined, text: msg.text + '\n\n' + t('yui.userCancelledThisAction') };
      }
      return copy;
    });
  };

  const openReportModal = (yuiIdx: number) => {
    setReportingMsgIdx(yuiIdx);
    setReportExpectedText('');
    setReportSuccessNotice(false);
    setReportErrorNotice(null);
  };

  const handleSendReport = async () => {
    if (reportingMsgIdx === null || !reportExpectedText.trim() || reportSubmitting) return;
    const yuiMsg = msgs[reportingMsgIdx];
    if (!yuiMsg || yuiMsg.role !== 'yui') return;

    setReportSubmitting(true);
    try {
      let userText = '';
      for (let k = reportingMsgIdx - 1; k >= 0; k--) {
        if (msgs[k].role === 'user') {
          userText = msgs[k].text;
          break;
        }
      }
      if (!userText) {
        userText = input.trim() || 'Hội thoại Yui';
      }

      await sendYuiReport({
        user_message: userText,
        yui_reply: yuiMsg.text || '',
        suggested_actions: yuiMsg.plan?.actions || [],
        expected_behavior: reportExpectedText.trim(),
        context_snapshot: {
          history: msgs.slice(Math.max(0, reportingMsgIdx - 4), reportingMsgIdx + 1).map((m) => ({ role: m.role, text: m.text }))
        }
      });
      setReportSuccessNotice(true);
      setTimeout(() => {
        setReportingMsgIdx(null);
        setReportSuccessNotice(false);
      }, 1800);
    } catch (err: any) {
      setReportErrorNotice(err?.response?.data?.error || err?.message || 'Lỗi gửi báo cáo huấn luyện');
    } finally {
      setReportSubmitting(false);
    }
  };

  const renderActionBadge = (a: any) => {
    switch (a?.actionType) {
      case 'meal':
        return <span className={`${styles.badge} ${styles.badgeMeal}`}>{a.source === 'home' ? t('menu.homeCook') : t('yui.badgeMeal')}</span>;
      case 'delete_meal':
        return <span className={`${styles.badge} ${styles.badgeDanger}`}>{t('yui.badgeUndoMeal')}</span>;
      case 'expense':
        return <span className={`${styles.badge} ${styles.badgeExpense}`}>{t('finance.expense')}</span>;
      case 'income':
        return <span className={`${styles.badge} ${styles.badgeIncome}`}>{t('finance.income')}</span>;
      case 'transfer':
        return <span className={`${styles.badge} ${styles.badgeTransfer}`}>{t('finance.transfer')}</span>;
      case 'debt_lent':
        return <span className={`${styles.badge} ${styles.badgeDebt}`}>{t('finance.lendMore')}</span>;
      case 'debt_borrowed':
        return <span className={`${styles.badge} ${styles.badgeDebt}`}>{t('finance.borrowMore')}</span>;
      case 'pay_debt':
        return <span className={`${styles.badge} ${a.debt_type === 'lent' ? styles.badgeIncome : styles.badgeDebt}`}>{a.debt_type === 'lent' ? t('finance.collectDebt') : t('finance.payDebt')}</span>;
      case 'borrow_more_debt':
        return <span className={`${styles.badge} ${a.debt_type === 'lent' ? styles.badgeDebt : styles.badgeIncome}`}>{a.debt_type === 'lent' ? t('finance.lendMore') : t('finance.borrowMore')}</span>;
      case 'upsert_budget':
        return <span className={`${styles.badge} ${styles.badgeBudget}`}>{t('finance.limit')}</span>;
      case 'update_transaction':
        return <span className={`${styles.badge} ${styles.badgeEdit}`}>{t('yui.badgeEditTx')}</span>;
      case 'delete_transaction':
        return <span className={`${styles.badge} ${styles.badgeDanger}`}>{t('yui.badgeDeleteTx')}</span>;
      case 'create_task':
        return <span className={`${styles.badge} ${styles.badgeTask}`}>{t('yui.badgeNewQuest')}</span>;
      case 'complete_task':
        return <span className={`${styles.badge} ${styles.badgeTask}`}>{t('yui.badgeDoneQuest')}</span>;
      case 'update_task':
        return <span className={`${styles.badge} ${styles.badgeEdit}`}>{t('yui.badgeEditQuest')}</span>;
      case 'delete_task':
        return <span className={`${styles.badge} ${styles.badgeDanger}`}>{t('yui.badgeDeleteQuest')}</span>;
      case 'create_calendar_event':
        return <span className={`${styles.badge} ${styles.badgeCalendar}`}>{t('calendar.title')}</span>;
      case 'update_calendar_event':
        return <span className={`${styles.badge} ${styles.badgeEdit}`}>{t('yui.badgeEditEvent')}</span>;
      case 'delete_calendar_event':
        return <span className={`${styles.badge} ${styles.badgeDanger}`}>{t('yui.badgeCancelEvent')}</span>;
      case 'create_shopping_item':
        return <span className={`${styles.badge} ${styles.badgeShopping}`}>{t('nav.shopping')}</span>;
      case 'purchase_shopping':
        return <span className={`${styles.badge} ${styles.badgeShopping}`}>{a.add_to_inventory === false ? t('shopping.statusBought') : t('yui.badgeBuyAndStock')}</span>;
      case 'create_inventory':
        return <span className={`${styles.badge} ${styles.badgeInventory}`}>{t('menu.inventoryTab')}</span>;
      case 'update_inventory':
        return <span className={`${styles.badge} ${a.operation === 'discard' ? styles.badgeDanger : styles.badgeInventory}`}>{t('yui.badgeEditStock')}</span>;
      case 'record_weight':
        return <span className={`${styles.badge} ${styles.badgeHealth}`}>{t('health.weight')}</span>;
      case 'create_recipe':
        return <span className={`${styles.badge} ${styles.badgeRecipe}`}>{t('menu.recipesTab')}</span>;
      default:
        return <span className={styles.badge}>{t('common.actions')}</span>;
    }
  };

  const iconFor = (t: string) => {
    switch (t) {
      case 'meal':
        return <Utensils size={15} color="#ffaa00" />;
      case 'delete_meal':
        return <RotateCcw size={15} color="#ff4444" />;
      case 'expense':
        return <ArrowDownRight size={15} color="#ff4444" />;
      case 'income':
        return <ArrowUpRight size={15} color="#00ffaa" />;
      case 'transfer':
        return <ArrowRightLeft size={15} color="#00f0ff" />;
      case 'debt_lent':
      case 'debt_borrowed':
        return <Users size={15} color="#c084fc" />;
      case 'pay_debt':
      case 'borrow_more_debt':
        return <HandCoins size={15} color="#c084fc" />;
      case 'upsert_budget':
        return <CreditCard size={15} color="#38bdf8" />;
      case 'update_transaction':
      case 'update_task':
      case 'update_calendar_event':
        return <Pencil size={15} color="#fbbf24" />;
      case 'delete_transaction':
      case 'delete_task':
        return <Trash2 size={15} color="#ff6666" />;
      case 'delete_calendar_event':
        return <CalendarX2 size={15} color="#ff6666" />;
      case 'create_task':
        return <CheckSquare size={15} color="#38bdf8" />;
      case 'complete_task':
        return <CheckCircle2 size={15} color="#00ffaa" />;
      case 'create_calendar_event':
        return <Calendar size={15} color="#f472b6" />;
      case 'create_shopping_item':
        return <ShoppingCart size={15} color="#4ade80" />;
      case 'purchase_shopping':
        return <ShoppingBag size={15} color="#4ade80" />;
      case 'create_inventory':
      case 'update_inventory':
        return <Package size={15} color="#fb923c" />;
      case 'record_weight':
        return <Scale size={15} color="#10b981" />;
      case 'create_recipe':
        return <ChefHat size={15} color="#00f0ff" />;
      default:
        return <Sparkles size={15} color="#ffb6e6" />;
    }
  };

  const renderActionDesc = (a: any) => {
    switch (a.actionType) {
      case 'meal': {
        const isHome = a.source === 'home' || (Array.isArray(a.ingredients_used) && a.ingredients_used.length > 0);
        return `${a.food_name || a.description || 'Món ăn'} · ${a.calo || 0} kcal${isHome ? ' (Tự nấu từ kho)' : ''}`;
      }
      case 'delete_meal':
        return `Xoá lịch sử ăn & hoàn kho: ${a.food_name || 'Bữa ăn gần nhất'}`;
      case 'expense':
      case 'income':
        return a.description || 'Giao dịch';
      case 'transfer':
        return a.description || (
          a.walletName && (a.toWalletName || a.to_wallet_name)
            ? `Chuyển: ${a.walletName} → ${a.toWalletName || a.to_wallet_name}`
            : 'Chuyển khoản nội bộ'
        );
      case 'debt_lent':
        return `Cho vay / Trả hộ: ${a.person || 'Khác'} - ${a.description || ''}`;
      case 'debt_borrowed':
        return `Đi vay: ${a.person || 'Khác'} - ${a.description || ''}`;
      case 'pay_debt':
        return `${a.debt_type === 'lent' ? 'Thu nợ từ' : 'Trả nợ cho'}: ${a.person || 'Đối tượng'}`;
      case 'borrow_more_debt':
        return `${a.debt_type === 'lent' ? 'Cho vay thêm' : 'Vay thêm từ'}: ${a.person || 'Đối tượng'}${a.walletName ? ` (${a.walletName})` : ''}`;
      case 'upsert_budget':
        return `Ngân sách ${getCategoryLabels(t)[a.category] || a.name || a.category}`;
      case 'update_transaction':
        return `Sửa GD: ${a.description || 'Giao dịch'}`;
      case 'delete_transaction':
        return `Xóa GD: ${a.description || 'Giao dịch'}`;
      case 'create_task':
        return `[Rank ${a.quest_rank || 'C'}] ${a.title || 'Nhiệm vụ mới'}`;
      case 'complete_task':
        return `Hoàn thành: ${a.title || 'Quest'}`;
      case 'update_task': {
        const statusLabel = a.status ? ` → ${getTaskStatusLabels(t)[a.status] || a.status}` : '';
        const rankLabel = a.quest_rank ? ` [Rank ${a.quest_rank}]` : '';
        return `Sửa Quest: ${a.title || a.original_title || 'Quest'}${rankLabel}${statusLabel}`;
      }
      case 'delete_task':
        return `Xóa Quest: ${a.title || 'Quest'}`;
      case 'create_calendar_event':
        return `Sự kiện: ${a.title || 'Lịch hẹn'}`;
      case 'update_calendar_event':
        return `Cập nhật lịch: ${a.title || 'Sự kiện'}${a.scope === 'series' ? ' (cả chuỗi)' : ''}`;
      case 'delete_calendar_event': {
        if (a.scope === 'series') {
          return `Dừng chuỗi lịch: ${a.title || 'Sự kiện'}`;
        }
        const exDateRaw = a.exception_date || a.exceptionDate;
        const exDateLabel = exDateRaw
          ? (() => {
              const s = getVnDateStr(exDateRaw);
              if (!s) return '';
              const [y, m, d] = s.split('-');
              return y && m && d ? ` (${d}/${m}/${y})` : '';
            })()
          : '';
        return `Hủy / Nghỉ buổi: ${a.title || 'Sự kiện'}${exDateLabel}`;
      }
      case 'create_shopping_item':
        return `Mua: ${a.name} (${a.quantity || 1} ${a.unit || 'món'})`;
      case 'purchase_shopping':
        return `Đã mua: ${a.name} (${a.quantity || 1} ${a.unit || 'món'})${a.add_to_inventory === false ? ' (Ghi chi tiêu)' : ' → Cất kho'}`;
      case 'create_inventory':
        return `Cất kho: ${a.name} (${a.quantity || 1} ${a.unit || 'món'})`;
      case 'update_inventory': {
        if (a.category === 'spices' && a.stock_status) {
          const statusMap: Record<string, string> = {
            stable: t('menu.spiceStable') || 'Vẫn ổn',
            low: t('menu.spiceLow') || 'Sắp hết',
            out: t('menu.spiceOut') || 'Hết sạch'
          };
          return `Cập nhật gia vị: ${a.name} → ${statusMap[a.stock_status] || a.stock_status}`;
        }
        const op = a.operation || (a.mode === 'subtract' ? 'deduct' : a.mode);
        if (op === 'discard') return `Dùng hết / Bỏ khỏi kho: ${a.name}`;
        if (op === 'deduct') return `Dùng bớt kho: ${a.name} (-${a.delta_quantity ?? a.quantity ?? a.qty ?? 0} ${a.unit || ''})`.trim();
        if (op === 'add') return `Thêm vào kho: ${a.name} (+${a.delta_quantity ?? a.quantity ?? a.qty ?? 0} ${a.unit || ''})`.trim();
        return `Cập nhật kho: ${a.name}${a.quantity !== undefined ? ` (${a.quantity} ${a.unit || ''})` : ''}`.trim();
      }
      case 'record_weight':
        return `Cập nhật cân nặng: ${a.weight} kg${a.height ? ` (Chiều cao: ${a.height} cm)` : ''} (+20 EXP)`;
      case 'create_recipe':
        return `Công thức: ${a.name || 'Món mới'} (${(a.ingredients || []).length} nguyên liệu)`;
      default:
        return a.description || 'Hành động';
    }
  };

  const getAmountBadgeProps = (a: any): { text: string; className: string } | null => {
    if (a?.actionType === 'upsert_budget' && a.limit !== undefined) {
      return { text: `${fmt(a.limit, language)}${t('common.vnd')}`, className: styles.planAmtTransfer };
    }
    if (a?.amount === undefined || Number(a.amount) <= 0) return null;

    const val = fmt(a.amount, language);
    const actType = a.actionType;
    if (actType === 'income' || actType === 'debt_borrowed' || (actType === 'pay_debt' && a.debt_type === 'lent') || (actType === 'borrow_more_debt' && a.debt_type === 'borrowed')) {
      return { text: `+${val}${t('common.vnd')}`, className: '' };
    }
    if (actType === 'transfer' || actType === 'update_transaction' || actType === 'delete_transaction') {
      return { text: `${val}${t('common.vnd')}`, className: styles.planAmtTransfer };
    }
    return { text: `-${val}${t('common.vnd')}`, className: styles.planAmtExpense };
  };

  return (
    <>
      {!open && (
        <button
          className={styles.fab}
          onClick={() => {
            setOpen(true);
            void loadBriefing();
          }}
          title={t('yui.callYui')}
          aria-label={t('yui.callYui')}
        >
          <Sparkles size={26} />
        </button>
      )}

      {open && (
        <div className={styles.panel} style={mobilePanelStyle}>
          {/* HEADER */}
          <div className={styles.head}>
            <div className={styles.topLeftBevelLine} />
            <div className={styles.avatar}>
              <Sparkles size={18} />
            </div>
            <div className={styles.headTitleArea}>
              <div className={styles.nameRow}>
                <span className={styles.name}>YUI</span>
                <span className={styles.pixieBadge}>
                  <span className={`${styles.statusDot} ${busy ? styles.statusDotBusy : ''}`} />
                  MHCP-001
                </span>
              </div>
              <div className={styles.sub}>
                Navigation Pixie · {busy ? t('yui.thinking') : t('yui.readyToHelp')}
              </div>
            </div>
            <div className={styles.headActions}>
              <button
                type="button"
                className={styles.headIconBtn}
                onClick={handleClearChat}
                title={t('yui.refreshChat')}
                aria-label={t('yui.refreshChat')}
                disabled={busy}
              >
                <Eraser size={16} />
              </button>
              <button
                type="button"
                className={styles.close}
                onClick={() => {
                  setOpen(false);
                  setMobilePanelStyle(undefined);
                }}
                aria-label={t('yui.closePanel')}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* QUICK SUGGESTIONS */}
          <div className={styles.suggestions}>
            {getYuiSuggestions(t).map((s, idx) => (
              <button
                key={idx}
                className={styles.chip}
                onClick={() => void handleSendText(s, null)}
                disabled={busy}
              >
                {s}
              </button>
            ))}
          </div>

          {/* PROACTIVE ALERTS BAR */}
          {!alertsDismissed && alerts.length > 0 && (
            <div className={styles.alertStrip}>
              <div className={styles.alertStripHeader}>
                <button
                  type="button"
                  className={styles.alertHeaderBtn}
                  onClick={() => setAlertsExpanded((v) => !v)}
                >
                  <Bell size={13} color="#ffaa00" />
                  <span className={styles.alertHeaderText}>
                    <strong>{alerts.length} {t('yui.reminders')}:</strong> {alerts[0].title}
                  </span>
                  {alertsExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                <button
                  type="button"
                  className={styles.alertDismissBtn}
                  onClick={() => setAlertsDismissed(true)}
                  aria-label={t('yui.hideReminders')}
                  title={t('yui.hideReminders')}
                >
                  <X size={13} />
                </button>
              </div>
              {alertsExpanded && (
                <div className={styles.alertList}>
                  {alerts.map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      className={`${styles.alertItem} ${
                        al.severity === 'danger'
                          ? styles.alertDanger
                          : al.severity === 'warning'
                            ? styles.alertWarning
                            : styles.alertInfo
                      }`}
                      onClick={() => {
                        setAlertsExpanded(false);
                        void handleSendText(al.suggestedPrompt, null);
                      }}
                      disabled={busy}
                    >
                      <span className={styles.alertItemTitle}>{al.title}</span>
                      <span className={styles.alertItemDetail}>{al.detail}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* CHAT MESSAGES */}
          <div className={styles.list} ref={listRef}>
            {msgs.map((m, i) => (
              <div key={i} className={m.role === 'user' ? styles.userMsg : styles.yuiMsg}>
                {m.role === 'user' && m.imagePreview && (
                  <img src={m.imagePreview} alt={t('yui.attachedPhoto')} className={styles.userImage} />
                )}
                <div className={styles.markdown}>
                  <ReactMarkdown>{m.text}</ReactMarkdown>
                </div>

                {/* CONFIRMATION PLAN CARD */}
                {m.role === 'yui' && m.plan && (
                  <div className={styles.plan}>
                    <div className={styles.confirmNotice}>
                      <div className={styles.systemNoticeTitle}>
                        <AlertTriangle size={14} />
                        <span>{t('yui.actionConfirmation')}</span>
                      </div>
                      <span className={styles.systemNoticeTag}>[ SYSTEM // MHCP-001 ]</span>
                    </div>

                    {m.plan.actions.map((a: any, j: number) => {
                      const schedule = getYuiActionScheduleDisplay(a, m.createdAt);
                      const amtProps = getAmountBadgeProps(a);
                      const recSummary = formatRecurrenceSummary(a, t);
                      const hasIngredientsUsed = a.actionType === 'meal' && a.source === 'home' && Array.isArray(a.ingredients_used) && a.ingredients_used.length > 0;
                      const showMetaTags = Boolean(schedule || a.walletName || a.toWalletName || a.to_wallet_name || recSummary || hasIngredientsUsed);
                      const isEditing = !m.done && editingRow?.msgIdx === i && editingRow?.actionIdx === j;
                      return (
                      <div key={j} className={`${styles.planRow} ${getRowBorderClass(a.actionType)}`}>
                        <div className={styles.planRowHeader}>
                          <div className={styles.planTypeInfo}>
                            {iconFor(a.actionType)}
                            {renderActionBadge(a)}
                            <span className={styles.planDesc}>
                              {renderActionDesc(a)}
                            </span>
                          </div>
                          <div className={styles.planRowRight}>
                            {amtProps && (
                              <span className={`${styles.planAmt} ${amtProps.className}`}>
                                {amtProps.text}
                              </span>
                            )}
                            {!m.done && (
                              <div className={styles.planRowActions}>
                                <button
                                  type="button"
                                  className={styles.planIconBtn}
                                  onClick={() => setEditingRow(isEditing ? null : { msgIdx: i, actionIdx: j })}
                                  title={t('common.edit')}
                                  aria-label={t('common.edit')}
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  className={`${styles.planIconBtn} ${styles.planIconBtnDanger}`}
                                  onClick={() => removePlanAction(i, j)}
                                  title={t('yui.removeAction')}
                                  aria-label={t('yui.removeAction')}
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <YuiPlanInlineEditor
                            action={a}
                            fallbackTime={m.createdAt}
                            wallets={wallets}
                            onChange={(patch) => updatePlanAction(i, j, patch)}
                            onClose={() => setEditingRow(null)}
                          />
                        )}

                        {/* Hiển thị ngày giờ ghi DB, ví nguồn & thông tin liên thông rõ ràng trước khi xác nhận */}
                        {showMetaTags && (
                          <div className={styles.planMetaTags}>
                            {schedule && (
                              <div className={styles.planDateTag}>
                                <CalendarDays size={12} color="#ffb6e6" />
                                <span>{schedule.label}: <strong>{schedule.value}</strong></span>
                              </div>
                            )}
                            {schedule?.expiry && (
                              <div className={styles.planExpiryTag}>
                                <Clock size={12} color="#ffaa00" />
                                <span>HSD: <strong>{schedule.expiry}</strong></span>
                              </div>
                            )}
                            {recSummary && (
                              <div className={styles.planRecurrenceTag}>
                                <Repeat size={12} color="#f472b6" />
                                <span><strong>{recSummary}</strong></span>
                              </div>
                            )}
                            {hasIngredientsUsed && (
                              <div className={styles.planHomeCookTag}>
                                <Package size={12} color="#fbbf24" />
                                <span>
                                  Trừ kho: <strong>{a.ingredients_used.map((ing: any) => `${ing.qty} ${ing.unit || ''} ${ing.name}`.trim()).join(', ')}</strong>
                                </span>
                              </div>
                            )}
                            {(a.walletName || a.toWalletName || a.to_wallet_name) && (
                              <div className={styles.planWalletTag}>
                                <Wallet size={12} color="#00f0ff" />
                                {a.actionType === 'transfer' ? (
                                  <span>Từ <strong>{a.walletName || '?'}</strong> → <strong>{a.toWalletName || a.to_wallet_name || '?'}</strong></span>
                                ) : (
                                  <span>Tài khoản/Ví: <strong>{a.walletName}</strong></span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Hiển thị nguyên liệu sẽ được hoàn trả về kho khi xoá bữa ăn */}
                        {a.actionType === 'delete_meal' && Array.isArray(a.restored_ingredients) && a.restored_ingredients.length > 0 && (
                          <div className={styles.planRecipeBox}>
                            <div className={styles.planRecipeTags}>
                              {a.restored_ingredients.map((ing: any, k: number) => (
                                <span key={k} className={styles.planRecipeTag} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  <RotateCcw size={11} /> Hoàn kho: +{ing.qty} {ing.unit} {ing.name}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Hiển thị chi tiết định lượng dinh dưỡng chuyên gia */}
                        {a.actionType === 'meal' && a.ai_description && (
                          <div className={styles.planNutritionDetail}>
                            {a.ai_description}
                          </div>
                        )}

                        {/* Hiển thị nguyên liệu và các bước nấu của công thức */}
                        {a.actionType === 'create_recipe' && (
                          <div className={styles.planRecipeBox}>
                            {Array.isArray(a.ingredients) && a.ingredients.length > 0 && (
                              <div className={styles.planRecipeTags}>
                                {a.ingredients.map((ing: string, k: number) => (
                                  <span key={k} className={styles.planRecipeTag}>{ing}</span>
                                ))}
                              </div>
                            )}
                            {a.instructions && (
                              <div className={styles.planInstructions}>
                                <strong>{t('menu.cookingGuide')}:</strong> {a.instructions}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      );
                    })}

                    {!m.done ? (
                      <div className={styles.planBtns}>
                        <SaoButton
                          type="button"
                          variant="default"
                          disabled={busy}
                          onClick={() => cancel(i)}
                          style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                        >
                          <RotateCcw size={13} /> {t('yui.cancelAction')}
                        </SaoButton>
                        <SaoButton
                          type="button"
                          variant="primary"
                          loading={executingMsgIdx === i}
                          disabled={busy}
                          onClick={() => confirm(i)}
                          style={{ padding: '6px 14px', fontSize: '0.8rem' }}
                        >
                          {executingMsgIdx !== i && <Check size={14} />} {t('yui.confirmAction')}
                        </SaoButton>
                      </div>
                    ) : (
                      <div className={styles.doneTag} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Check size={14} /> {t('yui.doneTag')}
                      </div>
                    )}
                  </div>
                )}

                {/* NÚT BÁO CÁO & HUẤN LUYỆN YUI */}
                {m.role === 'yui' && i > 0 && (
                  <div className={styles.msgFooterActions}>
                    <button
                      type="button"
                      className={styles.reportTriggerBtn}
                      onClick={() => openReportModal(i)}
                      title={t('yui.reportBtn')}
                    >
                      <GraduationCap size={12} />
                      <span>{t('yui.reportBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
            ))}

            {busy && (
              <div className={styles.yuiMsg}>
                <span className={styles.dots}>
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            )}
          </div>

          {/* PENDING IMAGE PREVIEW */}
          {pendingImage && (
            <div className={styles.imagePreviewBar}>
              <img src={pendingImage.dataUrl} alt={pendingImage.name} className={styles.imagePreviewThumb} />
              <div className={styles.imagePreviewMeta}>
                {t('yui.attachedPhotoMeta')} ({pendingImage.name}) · {t('yui.addNoteOptional')}
              </div>
              <button
                type="button"
                className={styles.removePreviewBtn}
                onClick={() => setPendingImage(null)}
                aria-label={t('yui.removeAttachedPhoto')}
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* INPUT FORM */}
          <form className={styles.inputRow} onSubmit={send}>
            <SaoMediaPickerButton
              onSelectFile={attachImageFile}
              disabled={busy}
              placement="top"
              align="left"
              enableClipboardOption={true}
              title={t('media.selectImage')}
              ariaLabel={t('media.uploadOptions')}
              trigger={({ isOpen, toggle, disabled: btnDisabled }) => (
                <button
                  type="button"
                  className={`${styles.iconInputBtn} ${isOpen ? styles.activeInputBtn : ''}`}
                  onClick={toggle}
                  disabled={btnDisabled}
                  title={t('media.selectImage')}
                  aria-label={t('media.selectImage')}
                >
                  <Camera size={17} />
                </button>
              )}
            />
            <button
              type="button"
              className={`${styles.iconInputBtn} ${listening ? styles.micActive : ''}`}
              onClick={toggleVoiceInput}
              disabled={busy}
              title={listening ? t('yui.stopRecording') : t('yui.voiceInput')}
              aria-label={listening ? t('yui.stopRecording') : t('yui.voiceInput')}
            >
              {listening ? <MicOff size={17} /> : <Mic size={17} />}
            </button>
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              onPaste={handlePaste}
              placeholder={listening ? t('yui.listening') : pendingImage ? t('yui.pendingImagePlaceholder') : t('yui.inputPlaceholder')}
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || (!input.trim() && !pendingImage)}
              title={t('yui.sendTitle')}
              aria-label={t('yui.sendTitle')}
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      )}

      {/* SAO RESET CHAT CONFIRMATION MODAL */}
      <SaoConfirmModal
        isOpen={clearChatConfirmOpen}
        onClose={() => setClearChatConfirmOpen(false)}
        onConfirm={() => {
          doClearChat();
          setClearChatConfirmOpen(false);
        }}
        title={language === 'en' ? 'Reset Conversation' : 'Xóa lịch sử trò chuyện'}
        message={
          language === 'en'
            ? 'Reset conversation history with Yui to start fresh?'
            : 'Xóa toàn bộ lịch sử trò chuyện với Yui để bắt đầu lại?'
        }
        confirmText={language === 'en' ? 'Reset' : 'Xác nhận xóa'}
        cancelText={t('common.cancel')}
        confirmVariant="danger"
      />

      {/* SAO REPORT & TRAINING MODAL (PORTALED TO DOCUMENT.BODY) */}
      {mounted && reportingMsgIdx !== null && createPortal(
        <div
          className={styles.reportModalOverlay}
          onClick={() => !reportSubmitting && setReportingMsgIdx(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className={styles.reportModal} onClick={(e) => e.stopPropagation()}>
            <div className={styles.reportHeader}>
              <div className={styles.reportTitleArea}>
                <div className={styles.reportTitle}>
                  <GraduationCap size={16} color="#ffaa00" />
                  <span>{t('yui.reportTitle')}</span>
                </div>
                <div className={styles.reportSub}>
                  {t('yui.reportDesc')}
                </div>
              </div>
              <button
                type="button"
                className={styles.reportCloseBtn}
                onClick={() => setReportingMsgIdx(null)}
                aria-label={t('yui.reportCancel')}
              >
                <X size={16} />
              </button>
            </div>

            <div className={styles.reportContent}>
              {/* Prompt của Papa */}
              <div className={styles.reportSnippetBox}>
                <span className={styles.reportSnippetLabel}>{t('yui.reportPromptLabel')}</span>
                <div className={styles.reportSnippetText}>
                  {(() => {
                    for (let k = reportingMsgIdx - 1; k >= 0; k--) {
                      if (msgs[k].role === 'user') return msgs[k].text;
                    }
                    return '(Không có tin nhắn trước đó)';
                  })()}
                </div>
              </div>

              {/* Phản hồi của Yui */}
              <div className={styles.reportSnippetBox}>
                <span className={styles.reportSnippetLabel}>{t('yui.reportReplyLabel')}</span>
                <div className={styles.reportSnippetText}>
                  {msgs[reportingMsgIdx]?.text || ''}
                  {(() => {
                    const cur = msgs[reportingMsgIdx];
                    if (cur && cur.role === 'yui' && cur.plan?.actions?.length) {
                      return ` (${cur.plan.actions.length} hành động đề xuất)`;
                    }
                    return '';
                  })()}
                </div>
              </div>

              {/* Ô nhập mong muốn thực sự */}
              <div className={styles.reportField}>
                <label>{t('yui.reportExpectedLabel')}</label>
                <textarea
                  className={styles.reportTextarea}
                  value={reportExpectedText}
                  onChange={(e) => setReportExpectedText(e.target.value)}
                  placeholder={t('yui.reportExpectedPlaceholder')}
                  rows={3}
                  disabled={reportSubmitting || reportSuccessNotice}
                  autoFocus
                />
              </div>

              {reportSuccessNotice && (
                <div className={styles.reportSuccessNotice}>
                  <Check size={14} />
                  <span>{t('yui.reportSuccess')}</span>
                </div>
              )}

              {reportErrorNotice && (
                <div className={styles.reportErrorNotice}>
                  <AlertTriangle size={14} />
                  <span>{reportErrorNotice}</span>
                </div>
              )}
            </div>

            <div className={styles.reportFooter}>
              <button
                type="button"
                className={styles.reportCancelBtn}
                onClick={() => setReportingMsgIdx(null)}
                disabled={reportSubmitting}
              >
                {t('yui.reportCancel')}
              </button>
              <button
                type="button"
                className={styles.reportSubmitBtn}
                onClick={handleSendReport}
                disabled={reportSubmitting || !reportExpectedText.trim() || reportSuccessNotice}
              >
                <Send size={13} />
                <span>{reportSubmitting ? t('yui.reportSubmitting') : t('yui.reportSubmit')}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
