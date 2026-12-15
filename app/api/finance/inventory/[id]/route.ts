import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import Inventory from '@/models/Inventory';
import Wallet from '@/models/Wallet';
import Transaction from '@/models/Transaction';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
    }
    const {
      name, category, quantity, unit, purchaseDate, expiryDate,
      isGift, totalValue, wallet_id, justUpdateQty, justUpdateStockStatus,
      stock_status, operation, delta_quantity
    } = body;
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID không hợp lệ' }, { status: 400 });
    }

    const item = await Inventory.findOne({ _id: id, user_id: decoded.userId });
    if (!item) return NextResponse.json({ error: 'Không tìm thấy đồ dự trữ' }, { status: 404 });

    // Handle 1-tap stock status update for spices & secondary ingredients
    // Chỉ chạy nhánh này khi client đánh dấu justUpdateStockStatus hoặc CHỈ gửi stock_status (không kèm các field chỉnh sửa form)
    const hasFullEditFields =
      name !== undefined ||
      category !== undefined ||
      quantity !== undefined ||
      unit !== undefined ||
      purchaseDate !== undefined ||
      expiryDate !== undefined ||
      isGift !== undefined ||
      totalValue !== undefined ||
      wallet_id !== undefined;

    if (justUpdateStockStatus || (!hasFullEditFields && stock_status && ['stable', 'low', 'out'].includes(stock_status))) {
      if (!['stable', 'low', 'out'].includes(stock_status)) {
        return NextResponse.json({ error: 'Trạng thái không hợp lệ' }, { status: 400 });
      }
      item.stock_status = stock_status;
      if (stock_status === 'out') {
        item.quantity = 0;
        item.totalValue = 0;
      } else if (item.quantity === 0) {
        item.quantity = stock_status === 'low' ? 1 : (item.originalQuantity || 1);
      }
      await item.save();
      return NextResponse.json(item);
    }

    // Handle simple quantity update (from +/- buttons or Yui add/deduct/set)
    // Nếu người dùng đổi đơn vị (VD: 1 hộp -> 10 quả) thì đi qua Full Update để giữ nguyên totalValue và cập nhật unit + originalQuantity
    const normalizedNewUnit = typeof unit === 'string' ? unit.trim() : '';
    const isUnitConversion = Boolean(
      normalizedNewUnit &&
      normalizedNewUnit !== item.unit &&
      operation !== 'add' &&
      operation !== 'deduct'
    );
    if (!isUnitConversion && (justUpdateQty || operation === 'add' || operation === 'deduct')) {
      let nextQty = quantity !== undefined ? Number(quantity) : item.quantity;
      const delta = Number(delta_quantity);
      if (operation === 'add' && !isNaN(delta) && delta > 0) {
        nextQty = Number((item.quantity + delta).toFixed(4));
      } else if (operation === 'deduct' && !isNaN(delta) && delta > 0) {
        nextQty = Math.max(0, Number((item.quantity - delta).toFixed(4)));
      }
      if (isNaN(nextQty) || nextQty < 0) return NextResponse.json({ error: 'Số lượng không hợp lệ' }, { status: 400 });
      const oldQty = item.quantity;
      const oldTotalValue = Math.round(item.totalValue || 0);
      let newTotalValue = 0;
      if (nextQty === 0) {
        newTotalValue = 0;
      } else if (oldQty > 0 && oldTotalValue > 0) {
        const unitPrice = oldTotalValue / oldQty;
        newTotalValue = Math.max(0, Math.round(unitPrice * nextQty));
      } else if (oldQty === 0 && nextQty > 0) {
        let baseValue = item.originalValue || 0;
        if (!baseValue && item.transaction_id) {
          const tx = await Transaction.findById(item.transaction_id);
          if (tx) baseValue = tx.amount;
        }
        if (baseValue > 0 && item.originalQuantity > 0) {
          const unitPrice = baseValue / item.originalQuantity;
          newTotalValue = Math.round(unitPrice * nextQty);
        }
      }

      // Hỗ trợ hoàn tiền về ví khi xuất/cho đồ khỏi kho kèm giao dịch chi tiêu tương ứng
      const valueDifference = oldTotalValue - newTotalValue;
      let refundedAmount = 0;
      let refundedWalletId: string | undefined = undefined;
      if (body.refund_to_wallet && !item.isGift && valueDifference > 0 && item.wallet_id && item.transaction_id) {
        const tx = await Transaction.findById(item.transaction_id);
        if (tx) {
          const refundAmount = Math.min(valueDifference, Math.round(tx.amount));
          if (refundAmount > 0) {
            await Wallet.findOneAndUpdate(
              { _id: item.wallet_id, user_id: decoded.userId },
              { $inc: { balance: refundAmount } }
            );
            refundedAmount = refundAmount;
            refundedWalletId = item.wallet_id.toString();
            const remainingTxAmount = Math.round(tx.amount) - refundAmount;
            if (remainingTxAmount <= 0) {
              await Transaction.findByIdAndDelete(item.transaction_id);
              item.transaction_id = undefined;
            } else {
              tx.amount = remainingTxAmount;
              await tx.save();
            }
          }
        }
      }

      item.totalValue = newTotalValue;
      item.quantity = nextQty;
      if (nextQty > item.originalQuantity) {
        item.originalQuantity = nextQty;
      }
      await item.save();
      return NextResponse.json({
        ...item.toObject(),
        refundedAmount,
        refundedWalletId
      });
    }

    // Full update from Edit Form (an toàn cho partial update từ Yui)
    const resolvedName = name || item.name;
    const resolvedCategory = category || item.category;
    const resolvedUnit = unit || item.unit;
    const resolvedQuantity = quantity !== undefined ? Number(quantity) : item.quantity;
    const resolvedIsGift = isGift !== undefined ? Boolean(isGift) : item.isGift;
    const resolvedTotalValue = totalValue !== undefined ? totalValue : item.totalValue;
    const resolvedWalletId = wallet_id !== undefined ? wallet_id : item.wallet_id?.toString();

    if (!resolvedName || !resolvedCategory || !resolvedUnit || isNaN(resolvedQuantity) || resolvedQuantity < 0) {
      return NextResponse.json({ error: 'Thông tin không hợp lệ' }, { status: 400 });
    }

    // Logic to handle Cashflow changes (chỉ kích hoạt khi client thực sự truyền field tài chính)
    const oldTransactionId = item.transaction_id;
    let newTransactionId = oldTransactionId;
    let newWalletName = item.walletName;

    const oldIsGift = item.isGift;
    const oldTotalValue = item.totalValue || 0;
    const oldWalletId = item.wallet_id?.toString();
    const financialFieldsSent = isGift !== undefined || totalValue !== undefined || wallet_id !== undefined;
    const hasFinancialChange = financialFieldsSent && (
      (oldIsGift !== resolvedIsGift) ||
      (oldTotalValue !== (resolvedTotalValue || 0)) ||
      (oldWalletId !== resolvedWalletId)
    );
    const txCategory = (resolvedCategory === 'food' || resolvedCategory === 'spices') ? 'food' : 'shopping';

    if (hasFinancialChange) {
      const needsNewPayment = !resolvedIsGift && resolvedTotalValue !== undefined && resolvedTotalValue !== null && resolvedTotalValue > 0;
      // Validate ví mới TRƯỚC khi hoàn/xóa giao dịch cũ để không bao giờ để lại trạng thái nửa chừng
      if (needsNewPayment && (!resolvedWalletId || !mongoose.Types.ObjectId.isValid(String(resolvedWalletId)))) {
        return NextResponse.json({ error: 'Cần chọn ví thanh toán hợp lệ' }, { status: 400 });
      }

      let oldTxDoc: any = null;
      let oldTxAmount = 0;

      // 1. Revert old transaction if existed (lưu bản sao oldTxDoc để khôi phục nếu bước 2 lỗi)
      if (oldTransactionId) {
        const oldTx = await Transaction.findById(oldTransactionId);
        if (oldTx && oldWalletId) {
          oldTxDoc = oldTx.toObject();
          oldTxAmount = oldTx.amount;
          await Wallet.findOneAndUpdate(
            { _id: oldWalletId, user_id: decoded.userId },
            { $inc: { balance: oldTx.amount } }
          );
          await Transaction.findByIdAndDelete(oldTransactionId);
        }
        newTransactionId = undefined;
        newWalletName = undefined;
      }

      const rollbackOldTx = async () => {
        if (oldTxDoc && oldWalletId && oldTxAmount > 0) {
          await Wallet.findOneAndUpdate(
            { _id: oldWalletId, user_id: decoded.userId },
            { $inc: { balance: -oldTxAmount } }
          );
          await Transaction.create(oldTxDoc);
        }
      };

      // 2. Apply new transaction if it's not a gift and has cost
      if (needsNewPayment) {
        const diff = resolvedTotalValue - oldTotalValue;
        const newTxAmount = Math.round(oldTxAmount > 0 ? oldTxAmount + diff : resolvedTotalValue);

        if (newTxAmount > 0) {
          const wallet = await Wallet.findOneAndUpdate(
            { _id: resolvedWalletId, user_id: decoded.userId, balance: { $gte: newTxAmount } },
            { $inc: { balance: -newTxAmount } },
            { returnDocument: 'after' }
          );

          if (!wallet) {
            await rollbackOldTx();
            const exists = await Wallet.findOne({ _id: resolvedWalletId, user_id: decoded.userId });
            if (!exists) return NextResponse.json({ error: 'Nguồn tiền không tồn tại' }, { status: 404 });
            return NextResponse.json({ error: 'Số dư ví không đủ' }, { status: 400 });
          }

          newWalletName = wallet.name;

          try {
            const transaction = await Transaction.create({
              user_id: decoded.userId,
              type: 'expense',
              amount: newTxAmount,
              date: purchaseDate ? new Date(`${purchaseDate.split('T')[0]}T12:00:00+07:00`) : getRequestNow(req),
              description: `Mua dự trữ: ${resolvedName}`,
              category: txCategory,
              wallet_id: resolvedWalletId,
              walletName: newWalletName
            });
            newTransactionId = transaction._id;
          } catch (txErr) {
            await Wallet.findOneAndUpdate(
              { _id: resolvedWalletId, user_id: decoded.userId },
              { $inc: { balance: newTxAmount } }
            );
            await rollbackOldTx();
            throw txErr;
          }
        }
      }
    } else if (oldTransactionId && (name || category || purchaseDate)) {
      await Transaction.findByIdAndUpdate(oldTransactionId, {
        description: `Mua dự trữ: ${resolvedName}`,
        category: txCategory,
        date: purchaseDate ? new Date(`${purchaseDate.split('T')[0]}T12:00:00+07:00`) : item.purchaseDate
      });
    }

    const trimmedResolvedUnit = String(resolvedUnit).trim();
    const unitChanged = trimmedResolvedUnit !== item.unit;

    item.name = resolvedName;
    item.category = resolvedCategory;
    item.stock_status = stock_status || item.stock_status || (resolvedCategory === 'spices' ? 'stable' : undefined);
    item.quantity = resolvedQuantity;
    item.unit = trimmedResolvedUnit;
    item.purchaseDate = purchaseDate ? new Date(`${purchaseDate.split('T')[0]}T12:00:00+07:00`) : item.purchaseDate;
    if (expiryDate !== undefined) {
      item.expiryDate = expiryDate ? new Date(`${expiryDate.split('T')[0]}T12:00:00+07:00`) : undefined;
    }
    item.isGift = resolvedIsGift;
    item.totalValue = resolvedTotalValue;
    // Chỉ cập nhật originalValue khi thực sự có thay đổi tài chính hoặc chưa có originalValue (tránh ghi đè bằng giá trị còn lại khi chỉ đổi tên/đơn vị)
    if (hasFinancialChange || !item.originalValue) {
      item.originalValue = resolvedTotalValue;
    }
    item.wallet_id = (!resolvedIsGift && (resolvedTotalValue || 0) > 0) ? (resolvedWalletId as any) : undefined;
    item.walletName = newWalletName;
    item.transaction_id = newTransactionId;
    item.originalQuantity = unitChanged
      ? resolvedQuantity
      : Math.max(resolvedQuantity, item.originalQuantity || 0);

    await item.save();
    return NextResponse.json(item);
  } catch (error: any) {
    console.error('Finance inventory [id] error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID không hợp lệ' }, { status: 400 });
    }
    // Xóa bản ghi kho nguyên tử TRƯỚC khi hoàn tiền để chống double-refund khi gọi DELETE song song
    const item = await Inventory.findOneAndDelete({ _id: id, user_id: decoded.userId });

    if (!item) return NextResponse.json({ error: 'Không tìm thấy đồ dự trữ' }, { status: 404 });

    // Hỗ trợ ?discard=true (v1.2): vứt đồ hỏng/quá hạn KHÔNG hoàn tiền ngược về ví
    const { searchParams } = new URL(req.url);
    const isDiscard = searchParams.get('discard') === 'true';

    // Hoàn tiền nếu xóa nhầm món đồ (không áp dụng khi vứt đồ hỏng ?discard=true):
    // Nếu quantity <= 0 hoặc totalValue <= 0, có nghĩa là đã dùng hết -> Không hoàn tiền, giữ nguyên lịch sử giao dịch.
    // Nếu chưa dùng hết, hoàn lại số tiền tương ứng với lượng giá trị còn lại (totalValue).
    const currentTotalValue = Math.round(item.totalValue || 0);
    let refundedAmount = 0;
    let refundedWalletId: string | undefined = undefined;
    if (!isDiscard && item.transaction_id && item.quantity > 0 && currentTotalValue > 0) {
      const tx = await Transaction.findOne({ _id: item.transaction_id, user_id: decoded.userId });
      if (tx && item.wallet_id) {
        // Nếu số lượng còn nguyên vẹn hoặc giá trị còn lại >= số tiền giao dịch ban đầu:
        // Hoàn lại toàn bộ chi tiêu gốc và xóa bản ghi transaction
        if (currentTotalValue >= tx.amount || item.quantity >= (item.originalQuantity || 1)) {
          const refundAmount = Math.round(tx.amount);
          await Wallet.findOneAndUpdate(
            { _id: item.wallet_id, user_id: decoded.userId },
            { $inc: { balance: refundAmount } }
          );
          refundedAmount = refundAmount;
          refundedWalletId = item.wallet_id.toString();
          await Transaction.findOneAndDelete({ _id: item.transaction_id, user_id: decoded.userId });
        } else {
          // Nếu đã dùng một phần: hoàn lại giá trị còn lại, đảm bảo tx.amount còn lại luôn >= 1
          const refundAmount = Math.min(currentTotalValue, Math.max(0, Math.round(tx.amount) - 1));
          if (refundAmount > 0) {
            await Wallet.findOneAndUpdate(
              { _id: item.wallet_id, user_id: decoded.userId },
              { $inc: { balance: refundAmount } }
            );
            refundedAmount = refundAmount;
            refundedWalletId = item.wallet_id.toString();
            tx.amount = Math.round(tx.amount) - refundAmount;
            await tx.save();
          }
        }
      }
    }

    return NextResponse.json({ success: true, refundedAmount, refundedWalletId });
  } catch (error: any) {
    console.error('Finance inventory [id] error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
