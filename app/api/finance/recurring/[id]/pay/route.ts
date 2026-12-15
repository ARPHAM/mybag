import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import RecurringBill from '@/models/RecurringBill';
import Wallet from '@/models/Wallet';
import Transaction from '@/models/Transaction';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';
import { getVnDateStr } from '@/lib/vnTime';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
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

    let body: any = {};
    try {
      const text = await req.text();
      if (text.trim()) body = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }

    const bill = await RecurringBill.findOne({ _id: id, user_id: decoded.userId });
    if (!bill) return NextResponse.json({ error: 'Không tìm thấy khoản định kỳ' }, { status: 404 });

    const now = getRequestNow(req);
    const currentMonth = getVnDateStr(now).slice(0, 7);

    if (bill.last_paid_month === currentMonth) {
      return NextResponse.json({ error: 'Khoản này đã được thanh toán trong tháng hiện tại' }, { status: 400 });
    }

    const walletId = body.wallet_id && mongoose.Types.ObjectId.isValid(body.wallet_id)
      ? body.wallet_id
      : bill.wallet_id;

    let wallet = walletId
      ? await Wallet.findOne({ _id: walletId, user_id: decoded.userId })
      : await Wallet.findOne({ user_id: decoded.userId }).sort({ createdAt: 1 });

    if (!wallet) {
      return NextResponse.json({ error: 'Vui lòng tạo ít nhất 1 nguồn tiền trước khi thanh toán' }, { status: 400 });
    }

    if (bill.type === 'expense') {
      const updatedWallet = await Wallet.findOneAndUpdate(
        { _id: wallet._id, user_id: decoded.userId, balance: { $gte: bill.amount } },
        { $inc: { balance: -bill.amount } },
        { returnDocument: 'after' }
      );
      if (!updatedWallet) {
        return NextResponse.json(
          { error: `Số dư ví "${wallet.name}" không đủ để thanh toán khoản này` },
          { status: 400 }
        );
      }
      wallet = updatedWallet;
    } else {
      const updatedWallet = await Wallet.findOneAndUpdate(
        { _id: wallet._id, user_id: decoded.userId },
        { $inc: { balance: bill.amount } },
        { returnDocument: 'after' }
      );
      if (updatedWallet) wallet = updatedWallet;
    }

    const tx = await Transaction.create({
      user_id: decoded.userId,
      type: bill.type,
      amount: bill.amount,
      date: now,
      description: `[Định kỳ] ${bill.name}`,
      category: bill.type === 'expense' ? bill.category : undefined,
      wallet_id: wallet._id,
      walletName: wallet.name,
    });

    bill.last_paid_month = currentMonth;
    if (!bill.wallet_id) bill.wallet_id = wallet._id;
    await bill.save();

    return NextResponse.json({
      message: `Đã ghi nhận "${bill.name}" tháng ${currentMonth}!`,
      bill,
      transaction: tx,
    });
  } catch (error) {
    console.error('POST /api/finance/recurring/[id]/pay error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
