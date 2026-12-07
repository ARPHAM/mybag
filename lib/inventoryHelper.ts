export interface InventoryQtyLike {
  quantity: number;
  totalValue?: number;
  originalQuantity?: number;
  originalValue?: number;
}

/**
 * Khớp chính xác công thức tính lại totalValue & originalQuantity của BE
 * (PUT /api/finance/inventory/[id] nhánh justUpdateQty) để FE cập nhật tức thì
 * trong đúng 1 nhịp render, không bị nhảy số 2 lần khi BE trả response.
 */
export function computeOptimisticInventoryQtyUpdate(
  item: InventoryQtyLike,
  nextQty: number
): { quantity: number; totalValue: number; originalQuantity: number } {
  const safeNextQty = Math.max(0, Number(nextQty.toFixed(4)));
  const oldQty = Number(item.quantity) || 0;
  const oldTotalValue = Math.round(Number(item.totalValue) || 0);
  let newTotalValue = 0;

  if (safeNextQty === 0) {
    newTotalValue = 0;
  } else if (oldQty > 0 && oldTotalValue > 0) {
    const unitPrice = oldTotalValue / oldQty;
    newTotalValue = Math.max(0, Math.round(unitPrice * safeNextQty));
  } else if (oldQty === 0 && safeNextQty > 0) {
    const baseValue = Number(item.originalValue) || 0;
    const origQty = Number(item.originalQuantity) || 0;
    if (baseValue > 0 && origQty > 0) {
      const unitPrice = baseValue / origQty;
      newTotalValue = Math.round(unitPrice * safeNextQty);
    }
  }

  return {
    quantity: safeNextQty,
    totalValue: newTotalValue,
    originalQuantity: Math.max(safeNextQty, Number(item.originalQuantity) || 0)
  };
}
