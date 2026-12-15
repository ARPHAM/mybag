import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import Debt from '@/models/Debt';
import Wallet from '@/models/Wallet';
import Transaction from '@/models/Transaction';
import { verifyToken } from '@/lib/auth';
import { RATE_LIMIT_PRESETS, enforceRateLimit } from '@/lib/rateLimit';
import { parseVnDateTime } from '@/lib/vnTime';
import { getRequestNow } from '@/lib/simClock';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const debts = await Debt.find({ user_id: decoded.userId }).sort({ createdAt: -1 }).limit(500).lean();
    return NextResponse.json(debts, {
      headers: {
        'Cache-Control': 'private, max-age=15, stale-while-revalidate=30', // Cache 15s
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

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.generalWrite, `debts:${decoded.userId}`);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { personName, type, amount, dueDate, wallet_id, date } = body || {};

    const cleanAmount = Math.round(Number(amount));
    if (!personName || (type !== 'lent' && type !== 'borrowed') || !cleanAmount || !wallet_id || cleanAmount <= 0) {
      return NextResponse.json({ error: 'Thông tin không hợp lệ' }, { status: 400 });
    }
    if (!mongoose.Types.ObjectId.isValid(String(wallet_id))) {
      return NextResponse.json({ error: 'ID nguồn tiền không hợp lệ' }, { status: 400 });
    }

    const now = getRequestNow(req);
    const txDate = date ? (parseVnDateTime(date, '12:00:00') ?? now) : now;
    const parsedDueDate = dueDate ? (parseVnDateTime(dueDate, '12:00:00') ?? undefined) : undefined;

    let wallet;
    let walletMutated = false;
    if (type === 'lent') {
      wallet = await Wallet.findOneAndUpdate(
        { _id: wallet_id, user_id: decoded.userId, balance: { $gte: cleanAmount } },
        { $inc: { balance: -cleanAmount } },
        { returnDocument: 'after' }
      );
      if (!wallet) {
        const exists = await Wallet.findOne({ _id: wallet_id, user_id: decoded.userId });
        if (!exists) return NextResponse.json({ error: 'Nguồn tiền không tồn tại' }, { status: 404 });
        return NextResponse.json({ error: 'Số dư ví không đủ để cho vay' }, { status: 400 });
      }
      walletMutated = true;
    } else {
      wallet = await Wallet.findOneAndUpdate(
        { _id: wallet_id, user_id: decoded.userId },
        { $inc: { balance: cleanAmount } },
        { returnDocument: 'after' }
      );
      if (!wallet) return NextResponse.json({ error: 'Nguồn tiền không tồn tại' }, { status: 404 });
      walletMutated = true;
    }

    let txId;
    try {
      const tx = await Transaction.create({
        user_id: decoded.userId,
        type: type === 'lent' ? 'expense' : 'income',
        amount: cleanAmount,
        date: txDate,
        description: type === 'lent' ? `Cho ${personName} vay tiền` : `Vay tiền của ${personName}`,
        category: 'debt_loan',
        wallet_id,
        walletName: wallet?.name || ''
      });
      txId = tx._id;

      const debt = await Debt.create({
        user_id: decoded.userId,
        personName,
        type,
        totalAmount: cleanAmount,
        remainingAmount: cleanAmount,
        dueDate: parsedDueDate,
        status: 'unpaid',
        history: []
      });

      return NextResponse.json(debt, { status: 201 });
    } catch (err: any) {
      // Chỉ rollback ví nếu thực sự đã thay đổi số dư trước đó
      if (walletMutated) {
        if (type === 'lent') {
          await Wallet.findOneAndUpdate(
            { _id: wallet_id, user_id: decoded.userId },
            { $inc: { balance: cleanAmount } }
          );
        } else {
          await Wallet.findOneAndUpdate(
            { _id: wallet_id, user_id: decoded.userId },
            { $inc: { balance: -cleanAmount } }
          );
        }
      }
      if (txId) {
        await Transaction.findByIdAndDelete(txId);
      }
      throw err;
    }
  } catch (error: any) {
    console.error('POST /api/finance/debts error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
