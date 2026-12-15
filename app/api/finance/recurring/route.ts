import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import RecurringBill from '@/models/RecurringBill';
import { verifyToken } from '@/lib/auth';
import { RATE_LIMIT_PRESETS, enforceRateLimit } from '@/lib/rateLimit';

export async function GET() {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const bills = await RecurringBill.find({ user_id: decoded.userId, active: true })
      .sort({ day_of_month: 1, createdAt: -1 })
      .lean();

    return NextResponse.json(bills, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch (error) {
    console.error('GET /api/finance/recurring error:', error);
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

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.generalWrite, `recurring:${decoded.userId}`);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const amount = Number(body.amount);
    const type = body.type === 'income' ? 'income' : 'expense';
    const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'housing';
    const dayOfMonth = Math.max(1, Math.min(31, Math.round(Number(body.day_of_month) || 1)));
    const walletId = body.wallet_id && mongoose.Types.ObjectId.isValid(body.wallet_id) ? body.wallet_id : undefined;

    if (!name || name.length > 120) {
      return NextResponse.json({ error: 'Tên khoản định kỳ không hợp lệ (1-120 ký tự)' }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Số tiền phải lớn hơn 0' }, { status: 400 });
    }

    const bill = await RecurringBill.create({
      user_id: decoded.userId,
      name,
      type,
      amount,
      category,
      wallet_id: walletId,
      day_of_month: dayOfMonth,
      active: true,
    });

    return NextResponse.json(bill, { status: 201 });
  } catch (error) {
    console.error('POST /api/finance/recurring error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
