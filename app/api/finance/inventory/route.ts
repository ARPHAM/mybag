import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import dbConnect from '@/lib/db';
import Inventory from '@/models/Inventory';
import Wallet from '@/models/Wallet';
import Transaction from '@/models/Transaction';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';
import { RATE_LIMIT_PRESETS, enforceRateLimit } from '@/lib/rateLimit';

export async function GET(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    // Tự động dọn dẹp kho: xóa các món thực phẩm chính (không phải gia vị) có số lượng = 0 và đã không cập nhật từ 7 ngày trước
    const now = getRequestNow(req);
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    await Inventory.deleteMany({
      user_id: decoded.userId,
      category: { $ne: 'spices' },
      quantity: { $lte: 0 },
      updatedAt: { $lt: oneWeekAgo }
    });

    const { searchParams } = new URL(req.url);
    const filter = searchParams.get('filter');
    const query: any = { user_id: decoded.userId };
    if (filter === 'gift') {
      query.isGift = true;
    } else if (filter === 'paid') {
      query.isGift = { $ne: true };
    } else if (filter === 'expired') {
      query.quantity = { $gt: 0 };
      query.expiryDate = { $ne: null, $lt: now };
    } else if (filter === 'expiring') {
      const threeDaysLater = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      query.quantity = { $gt: 0 };
      query.expiryDate = { $ne: null, $lte: threeDaysLater };
    }

    const items = await Inventory.find(query).sort({ createdAt: -1 });
    return NextResponse.json(items, {
      headers: {
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      }
    });
  } catch (error) {
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.generalWrite, `inv:${decoded.userId}`);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { name, category, quantity, unit, purchaseDate, expiryDate, isGift, totalValue, wallet_id, stock_status } = body || {};

    if (!name || !category || !unit || quantity === undefined || quantity < 0) {
      return NextResponse.json({ error: 'Thông tin không hợp lệ' }, { status: 400 });
    }

    let transactionId = undefined;
    let walletName = undefined;

    // Handle payment if it's not a gift and has cost
    if (!isGift && totalValue && totalValue > 0) {
      if (!wallet_id) return NextResponse.json({ error: 'Cần chọn ví thanh toán' }, { status: 400 });

      // Atomic query: chỉ trừ tiền nếu số dư >= totalValue (tránh race condition)
      const wallet = await Wallet.findOneAndUpdate(
        { _id: wallet_id, user_id: decoded.userId, balance: { $gte: totalValue } },
        { $inc: { balance: -totalValue } },
        { returnDocument: 'after' }
      );
      if (!wallet) {
        const exists = await Wallet.findOne({ _id: wallet_id, user_id: decoded.userId });
        if (!exists) return NextResponse.json({ error: 'Nguồn tiền không tồn tại' }, { status: 404 });
        return NextResponse.json({ error: 'Số dư ví không đủ' }, { status: 400 });
      }
      walletName = wallet.name;

      const now = getRequestNow(req);
      const txCategory = (category === 'food' || category === 'spices') ? 'food' : 'shopping';
      const transaction = await Transaction.create({
        user_id: decoded.userId,
        type: 'expense',
        amount: totalValue,
        date: purchaseDate ? new Date(`${purchaseDate.split('T')[0]}T12:00:00+07:00`) : now,
        description: `Mua dự trữ: ${name}`,
        category: txCategory,
        wallet_id,
        walletName
      });
      transactionId = transaction._id;
    }

    const item = await Inventory.create({
      user_id: decoded.userId,
      name,
      category,
      stock_status: stock_status || (category === 'spices' ? (quantity <= 0 ? 'out' : quantity <= 2 ? 'low' : 'stable') : undefined),
      quantity,
      originalQuantity: quantity,
      unit,
      purchaseDate: purchaseDate ? new Date(`${purchaseDate.split('T')[0]}T12:00:00+07:00`) : getRequestNow(req),
      expiryDate: expiryDate ? new Date(`${expiryDate.split('T')[0]}T12:00:00.000Z`) : undefined,
      isGift,
      totalValue,
      originalValue: totalValue,
      wallet_id: (!isGift && totalValue > 0) ? wallet_id : undefined,
      walletName,
      transaction_id: transactionId
    });

    return NextResponse.json(item, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Server Error' }, { status: 500 });
  }
}
