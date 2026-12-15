import axiosClient from './axiosClient';

/**
 * `axiosClient` response interceptor already unwraps `response.data`,
 * while raw axios responses carry `.data`. Normalize safely in both cases.
 */
function unwrapData(res: any): any {
  if (res && typeof res === 'object' && 'data' in res && res.data !== undefined && ('status' in res || 'headers' in res || 'config' in res)) {
    return res.data;
  }
  return res;
}

export interface ActionResult {
  type: string;
  id?: string;
  name?: string;
  amount?: number;
  hp?: number;
  exp?: number;
  rewardExp?: number;
  [key: string]: any;
}

export async function executeActionViaStandardApi(action: any): Promise<ActionResult> {
  const actionType = action.actionType;

  switch (actionType) {
    case 'meal': {
      const payload: any = {
        food_name: action.food_name || action.description || 'Món ăn',
        consumed_at: action.custom_time || undefined,
        source: action.source || (action.ingredients_used?.length ? 'home' : 'eat_out'),
        cost: Math.max(0, Math.round(Number(action.amount) || 0)),
        wallet_id: action.wallet_id || undefined,
        ingredients_used: action.ingredients_used,
        calo: Number(action.calo) || 0,
        protein: Number(action.protein) || 0,
        fat: Number(action.fat) || 0,
        carb: Number(action.carb ?? action.carbs) || 0,
        meal_tier: action.meal_tier,
        ai_description: action.ai_description,
        image_url: action.image_url || action.imageUrl
      };
      const res = await axiosClient.post('/api/meals', payload);
      const body = unwrapData(res);
      const meal = body?.mealLog;
      const hp = meal?.hp_restored || Math.floor((payload.calo || 200) * 1.0);
      return {
        type: 'meal',
        id: meal?._id,
        name: payload.food_name,
        hp,
        cost: payload.cost
      };
    }

    case 'delete_meal': {
      const mealId = action.meal_id || action.id;
      if (!mealId) throw new Error('Thiếu ID bữa ăn cần xóa');
      await axiosClient.delete(`/api/meals/${mealId}`);
      return { type: 'delete_meal', id: mealId };
    }

    case 'expense':
    case 'income': {
      const amount = Math.round(Number(action.amount) || 0);
      const res = await axiosClient.post('/api/finance/transactions', {
        type: actionType,
        amount,
        date: action.custom_time || undefined,
        description: action.description || action.name || (actionType === 'expense' ? 'Chi tiêu' : 'Thu nhập'),
        category: action.category || 'other',
        wallet_id: action.wallet_id
      });
      const body = unwrapData(res);
      return {
        type: actionType,
        id: body?._id,
        amount,
        name: action.description || action.name
      };
    }

    case 'transfer': {
      const amount = Math.round(Number(action.amount) || 0);
      const fromWallet = action.wallet_id || action.from_wallet_id;
      const toWallet = action.to_wallet_id;
      const res = await axiosClient.post('/api/finance/transactions', {
        type: 'transfer',
        amount,
        date: action.custom_time || undefined,
        description: action.description || 'Chuyển tiền',
        wallet_id: fromWallet,
        to_wallet_id: toWallet
      });
      const body = unwrapData(res);
      return {
        type: 'transfer',
        id: body?._id,
        amount
      };
    }

    case 'debt_lent':
    case 'debt_borrowed': {
      const type = actionType === 'debt_lent' ? 'lent' : 'borrowed';
      const amount = Math.round(Number(action.amount) || 0);
      const res = await axiosClient.post('/api/finance/debts', {
        personName: action.personName || action.name || 'Người quen',
        type,
        amount,
        dueDate: action.dueDate || undefined,
        date: action.custom_time || undefined,
        wallet_id: action.wallet_id
      });
      const body = unwrapData(res);
      return {
        type: actionType,
        id: body?._id || body?.debt?._id,
        amount,
        personName: action.personName || action.name
      };
    }

    case 'pay_debt': {
      const debtId = action.debt_id || action.id;
      if (!debtId) throw new Error('Thiếu ID khoản nợ');
      const amount = Math.round(Number(action.amount) || 0);
      await axiosClient.put(`/api/finance/debts/${debtId}`, {
        action: 'pay_back',
        actionAmount: amount,
        wallet_id: action.wallet_id,
        date: action.custom_time || undefined
      });
      return {
        type: 'pay_debt',
        id: debtId,
        amount
      };
    }

    case 'borrow_more_debt': {
      const debtId = action.debt_id || action.id;
      if (!debtId) throw new Error('Thiếu ID khoản nợ');
      const amount = Math.round(Number(action.amount) || 0);
      await axiosClient.put(`/api/finance/debts/${debtId}`, {
        action: 'borrow_more',
        actionAmount: amount,
        wallet_id: action.wallet_id,
        date: action.custom_time || undefined
      });
      return {
        type: 'borrow_more_debt',
        id: debtId,
        amount
      };
    }

    case 'upsert_budget': {
      const limit = Math.round(Number(action.limit) || Number(action.amount) || 0);
      const res = await axiosClient.post('/api/finance/budgets', {
        category: action.category,
        limit,
        name: action.name || action.category,
        month: action.month,
        upsert: true
      });
      const body = unwrapData(res);
      return {
        type: 'upsert_budget',
        id: body?._id || body?.budget?._id,
        category: action.category,
        limit
      };
    }

    case 'update_transaction': {
      const txId = action.transaction_id || action.id;
      if (!txId) throw new Error('Thiếu ID giao dịch');
      const updatePayload: any = {};
      if (action.amount !== undefined) updatePayload.amount = Math.round(Number(action.amount));
      if (action.description !== undefined) updatePayload.description = action.description;
      if (action.category !== undefined) updatePayload.category = action.category;
      if (action.wallet_id !== undefined) updatePayload.wallet_id = action.wallet_id;
      if (action.custom_time !== undefined) updatePayload.date = action.custom_time;
      await axiosClient.put(`/api/finance/transactions/${txId}`, updatePayload);
      return { type: 'update_transaction', id: txId };
    }

    case 'delete_transaction': {
      const txId = action.transaction_id || action.id;
      if (!txId) throw new Error('Thiếu ID giao dịch cần xóa');
      await axiosClient.delete(`/api/finance/transactions/${txId}`);
      return { type: 'delete_transaction', id: txId };
    }

    case 'create_task': {
      const rank = action.quest_rank || 'C';
      const res = await axiosClient.post('/api/tasks', {
        title: action.title || action.name,
        description: action.description || '',
        quest_rank: rank,
        due_date: action.due_date || action.custom_time || new Date().toISOString()
      });
      const body = unwrapData(res);
      const task = body?.task;
      return {
        type: 'create_task',
        id: task?._id,
        title: task?.title || action.title
      };
    }

    case 'complete_task': {
      const taskId = action.task_id || action.id;
      if (!taskId) throw new Error('Thiếu ID nhiệm vụ');
      const res = await axiosClient.put(`/api/tasks/${taskId}`, { status: 'COMPLETED' });
      const body = unwrapData(res);
      const exp = body?.reward?.exp ?? 0;
      return {
        type: 'complete_task',
        id: taskId,
        exp
      };
    }

    case 'update_task': {
      const taskId = action.task_id || action.id;
      if (!taskId) throw new Error('Thiếu ID nhiệm vụ');
      await axiosClient.put(`/api/tasks/${taskId}`, {
        title: action.title,
        description: action.description,
        quest_rank: action.quest_rank,
        due_date: action.due_date,
        status: action.status
      });
      return { type: 'update_task', id: taskId };
    }

    case 'delete_task': {
      const taskId = action.task_id || action.id;
      if (!taskId) throw new Error('Thiếu ID nhiệm vụ cần xóa');
      await axiosClient.delete(`/api/tasks/${taskId}`);
      return { type: 'delete_task', id: taskId };
    }

    case 'create_calendar_event': {
      const res = await axiosClient.post('/api/calendar', {
        title: action.title || action.name,
        description: action.description || '',
        start_time: action.start_time || action.custom_time,
        end_time: action.end_time,
        color_code: action.color_code || '#f97316',
        is_recurring: Boolean(action.is_recurring),
        recurrence_type: action.recurrence_type,
        recurrence_days: action.recurrence_days,
        recurrence_end: action.recurrence_end
      });
      const body = unwrapData(res);
      return {
        type: 'create_calendar_event',
        id: body?.event?._id,
        title: action.title
      };
    }

    case 'update_calendar_event': {
      const eventId = action.event_id || action.id;
      if (!eventId) throw new Error('Thiếu ID lịch hẹn');
      await axiosClient.put(`/api/calendar/${eventId}`, {
        updateType: action.updateType || action.scope,
        exceptionDate: action.exceptionDate || action.exception_date,
        title: action.title,
        description: action.description,
        start_time: action.start_time,
        end_time: action.end_time,
        color_code: action.color_code,
        is_recurring: action.is_recurring,
        recurrence_type: action.recurrence_type,
        recurrence_days: action.recurrence_days,
        recurrence_end: action.recurrence_end
      });
      return { type: 'update_calendar_event', id: eventId };
    }

    case 'delete_calendar_event': {
      const eventId = action.event_id || action.id;
      if (!eventId) throw new Error('Thiếu ID lịch hẹn cần xóa');
      const exceptionDates: string[] = Array.isArray(action.exception_dates) && action.exception_dates.length > 0
        ? action.exception_dates.map((d: any) => String(d)).filter(Boolean)
        : (action.exception_date || action.exceptionDate
            ? [String(action.exception_date || action.exceptionDate)]
            : []);

      if (exceptionDates.length > 0 && action.scope !== 'series') {
        for (const exDate of exceptionDates) {
          await axiosClient.delete(`/api/calendar/${eventId}?type=exception&date=${encodeURIComponent(exDate)}`);
        }
        return {
          type: 'delete_calendar_event',
          id: eventId,
          scope: 'exception',
          exception_dates: exceptionDates
        };
      }

      await axiosClient.delete(`/api/calendar/${eventId}`);
      return { type: 'delete_calendar_event', id: eventId };
    }

    case 'create_shopping_item': {
      const res = await axiosClient.post('/api/shopping', {
        name: action.name || action.food_name,
        quantity: Number(action.quantity) || 1,
        unit: action.unit || 'món',
        category: ['food', 'household', 'other'].includes(action.category) ? action.category : 'food'
      });
      const body = unwrapData(res);
      return {
        type: 'create_shopping_item',
        id: body?.item?._id,
        name: action.name
      };
    }

    case 'purchase_shopping': {
      const addToInventory = action.add_to_inventory !== false;
      const amount = Math.max(0, Math.round(Number(action.amount) || 0));
      let itemId: string | undefined = undefined;

      if (addToInventory) {
        const invCat = action.inventory_category || 'food';
        const invRes = await axiosClient.post('/api/finance/inventory', {
          name: action.name,
          category: invCat,
          quantity: Math.max(0.01, Number(action.quantity) || 1),
          unit: action.unit || 'món',
          stock_status: action.stock_status || (invCat === 'spices' ? 'stable' : undefined),
          totalValue: amount > 0 ? amount : undefined,
          wallet_id: amount > 0 ? action.wallet_id : undefined,
          purchaseDate: action.custom_time || undefined,
          expiryDate: action.expiryDate || undefined
        });
        const invBody = unwrapData(invRes);
        itemId = invBody?._id || invBody?.item?._id;
      } else if (amount > 0) {
        const txRes = await axiosClient.post('/api/finance/transactions', {
          type: 'expense',
          amount,
          date: action.custom_time || undefined,
          description: `Mua sắm: ${action.name}`,
          category: action.inventory_category === 'food' || action.inventory_category === 'spices' ? 'food' : 'shopping',
          wallet_id: action.wallet_id
        });
        const txBody = unwrapData(txRes);
        itemId = txBody?._id;
      }

      if (action.shopping_item_id) {
        await axiosClient.put(`/api/shopping/${action.shopping_item_id}`, { checked: true });
      }

      return {
        type: 'purchase_shopping',
        id: itemId,
        name: action.name,
        amount
      };
    }

    case 'create_inventory': {
      const amount = Math.max(0, Math.round(Number(action.amount) || 0));
      const res = await axiosClient.post('/api/finance/inventory', {
        name: action.name,
        category: action.category || 'food',
        quantity: Math.max(0.01, Number(action.quantity) || 1),
        unit: action.unit || 'món',
        totalValue: amount > 0 ? amount : undefined,
        wallet_id: amount > 0 ? action.wallet_id : undefined,
        purchaseDate: action.purchaseDate || action.custom_time || undefined,
        expiryDate: action.expiryDate || undefined,
        stock_status: action.stock_status || (action.category === 'spices' ? 'stable' : undefined),
        isGift: Boolean(action.isGift || (!amount && !action.wallet_id))
      });
      const body = unwrapData(res);
      return {
        type: 'create_inventory',
        id: body?._id || body?.item?._id,
        name: action.name,
        amount
      };
    }

    case 'update_inventory': {
      const invId = action.inventory_id || action.inv_id || action.id;
      if (!invId) throw new Error('Thiếu ID món đồ kho');

      if (action.operation === 'discard' || action.operation === 'delete') {
        const discardQuery = action.refund_to_wallet === false ? '?discard=true' : '';
        const res = await axiosClient.delete(`/api/finance/inventory/${invId}${discardQuery}`);
        const body = unwrapData(res);
        return {
          type: 'update_inventory',
          id: invId,
          operation: 'discard',
          refundedAmount: Number(body?.refundedAmount) || 0,
          refundedWalletId: body?.refundedWalletId
        };
      } else {
        const updatePayload: any = {};
        if (action.name !== undefined) updatePayload.name = action.name;
        if (action.quantity !== undefined) updatePayload.quantity = Number(action.quantity);
        if (action.delta_quantity !== undefined) updatePayload.delta_quantity = Number(action.delta_quantity);
        if (action.operation !== undefined) updatePayload.operation = action.operation;
        if (action.unit !== undefined) updatePayload.unit = action.unit;
        if (action.category !== undefined) updatePayload.category = action.category;
        if (action.expiryDate !== undefined) updatePayload.expiryDate = action.expiryDate;
        if (action.refund_to_wallet) updatePayload.refund_to_wallet = true;
        if (action.stock_status !== undefined) {
          updatePayload.stock_status = action.stock_status;
          updatePayload.justUpdateStockStatus = true;
        } else if (
          !action.unit_changed &&
          (action.operation === 'add' ||
            action.operation === 'deduct' ||
            action.refund_to_wallet ||
            (action.quantity !== undefined && action.expiryDate === undefined))
        ) {
          updatePayload.justUpdateQty = true;
        }
        const res = await axiosClient.put(`/api/finance/inventory/${invId}`, updatePayload);
        const body = unwrapData(res);
        return {
          type: 'update_inventory',
          id: invId,
          refundedAmount: Number(body?.refundedAmount) || 0,
          refundedWalletId: body?.refundedWalletId
        };
      }
    }

    case 'record_weight': {
      const res = await axiosClient.post('/api/health', {
        weight: action.weight,
        height: action.height,
        date: action.custom_time
      });
      const body = unwrapData(res);
      return {
        type: 'record_weight',
        weight: action.weight,
        exp: body?.rewardExp ?? 0
      };
    }

    case 'create_recipe': {
      const res = await axiosClient.post('/api/recipes', {
        name: action.name,
        ingredients: Array.isArray(action.ingredients) ? action.ingredients : [],
        instructions: action.instructions
      });
      const body = unwrapData(res);
      return {
        type: 'create_recipe',
        id: body?.recipe?._id,
        name: action.name,
        exp: body?.rewardExp ?? 0
      };
    }

    default:
      console.warn('Unknown action type for client dispatcher:', actionType);
      return { type: actionType, ...action };
  }
}

export async function executeActionsViaStandardApis(
  actions: any[],
  onActionDone?: (index: number, result: ActionResult) => void
): Promise<{ success: boolean; message: string; results: ActionResult[] }> {
  if (!Array.isArray(actions) || actions.length === 0) {
    throw new Error('Danh sách hành động không hợp lệ');
  }

  const results: ActionResult[] = [];
  const inventoryRefundById = new Map<string, { amount: number; walletId?: string }>();

  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    // Chống chạy trùng khi thử lại sau lỗi nửa chừng: bỏ qua các action đã thực thi thành công ở lần trước
    if (action?._executed) {
      if (action._executedResult) {
        const prev = action._executedResult as ActionResult;
        if (prev.type === 'update_inventory' && prev.id && typeof prev.refundedAmount === 'number') {
          inventoryRefundById.set(String(prev.id), {
            amount: prev.refundedAmount,
            walletId: prev.refundedWalletId
          });
        }
        results.push(prev);
      }
      continue;
    }

    let actionToRun = action;

    // Bảo vệ cân bằng ví về 0 khi cho đồ kho (hỗ trợ cả 1 món balance_inventory_id lẫn nhiều món balance_inventory_ids):
    // đồng bộ tuyệt đối số tiền expense theo đúng tổng số tiền hoàn kho thực tế của các món có trả tiền
    if (action?.actionType === 'expense') {
      const balanceIds: string[] = Array.isArray(action?.balance_inventory_ids) && action.balance_inventory_ids.length > 0
        ? action.balance_inventory_ids.map((id: any) => String(id))
        : (action?.balance_inventory_id ? [String(action.balance_inventory_id)] : []);

      if (balanceIds.length > 0) {
        let totalRefunded = 0;
        let matchedAny = false;
        let resolvedWalletId: string | undefined = undefined;
        for (const bid of balanceIds) {
          const invRefund = inventoryRefundById.get(bid);
          if (invRefund) {
            matchedAny = true;
            totalRefunded += Math.max(0, Number(invRefund.amount) || 0);
            if (!resolvedWalletId && invRefund.walletId) {
              resolvedWalletId = invRefund.walletId;
            }
          }
        }
        if (matchedAny) {
          if (totalRefunded <= 0) {
            onActionDone?.(i, { type: 'expense', skipped: true });
            continue;
          }
          actionToRun = {
            ...action,
            amount: totalRefunded,
            ...(resolvedWalletId ? { wallet_id: resolvedWalletId } : {})
          };
        }
      }
    }

    const res = await executeActionViaStandardApi(actionToRun);
    if (res.type === 'update_inventory' && res.id && typeof res.refundedAmount === 'number') {
      inventoryRefundById.set(String(res.id), {
        amount: res.refundedAmount,
        walletId: res.refundedWalletId
      });
    }
    onActionDone?.(i, res);
    results.push(res);
  }

  return {
    success: true,
    message: `Đã thực hiện thành công ${results.length} hành động!`,
    results
  };
}
