"use client";

import { Check } from 'lucide-react';
import {
  formatVnDisplayTime,
  getVnDateStr
} from '@/lib/vnTime';
import { useI18n } from '@/lib/i18n';
import SaoDatePicker from '../SaoDatePicker';
import SaoSelect from '../SaoSelect';
import styles from './YuiAssistant.module.css';
import {
  WalletOption,
  fmt,
  getCategoryLabels,
  WALLET_ACTION_TYPES,
  CATEGORY_ACTION_TYPES,
  TASK_ACTION_TYPES,
  CALENDAR_ACTION_TYPES,
  getTitleFieldKey,
} from './types';

interface InlineEditorProps {
  action: any;
  fallbackTime?: string;
  wallets: WalletOption[];
  onChange: (patch: Record<string, unknown>) => void;
  onClose: () => void;
}

export default function YuiPlanInlineEditor({ action, fallbackTime, wallets, onChange, onClose }: InlineEditorProps) {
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
