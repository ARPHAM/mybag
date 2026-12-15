import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import RecurringBill from '@/models/RecurringBill';
import { verifyToken } from '@/lib/auth';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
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

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
    }

    const bill = await RecurringBill.findOne({ _id: id, user_id: decoded.userId });
    if (!bill) return NextResponse.json({ error: 'Không tìm thấy khoản định kỳ' }, { status: 404 });

    if (typeof body.name === 'string' && body.name.trim()) bill.name = body.name.trim().slice(0, 120);
    if (body.type === 'income' || body.type === 'expense') bill.type = body.type;
    if (body.amount !== undefined) {
      const amt = Number(body.amount);
      if (!Number.isFinite(amt) || amt <= 0) {
        return NextResponse.json({ error: 'Số tiền phải lớn hơn 0' }, { status: 400 });
      }
      bill.amount = amt;
    }
    if (typeof body.category === 'string' && body.category.trim()) bill.category = body.category.trim();
    if (body.day_of_month !== undefined) {
      bill.day_of_month = Math.max(1, Math.min(31, Math.round(Number(body.day_of_month) || 1)));
    }
    if (body.wallet_id !== undefined) {
      bill.wallet_id = body.wallet_id && mongoose.Types.ObjectId.isValid(body.wallet_id) ? body.wallet_id : undefined;
    }

    await bill.save();
    return NextResponse.json(bill);
  } catch (error) {
    console.error('PUT /api/finance/recurring/[id] error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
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

    await RecurringBill.findOneAndDelete({ _id: id, user_id: decoded.userId });
    return NextResponse.json({ message: 'Đã xóa khoản định kỳ' });
  } catch (error) {
    console.error('DELETE /api/finance/recurring/[id] error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
