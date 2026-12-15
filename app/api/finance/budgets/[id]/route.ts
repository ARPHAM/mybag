import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import Budget from '@/models/Budget';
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

    const currentBudget = await Budget.findOne({ _id: id, user_id: decoded.userId });
    if (!currentBudget) {
      return NextResponse.json({ error: 'Không tìm thấy hạn mức' }, { status: 404 });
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
    const { name, category, limit } = body;

    const resolvedName = name !== undefined ? String(name).trim() : currentBudget.name;
    const cleanCategory = category !== undefined ? String(category).trim().toLowerCase() : currentBudget.category;
    const cleanLimit = limit !== undefined ? Math.round(Number(limit)) : currentBudget.limit;

    if (!resolvedName || !cleanCategory || isNaN(cleanLimit) || cleanLimit < 0) {
      return NextResponse.json({ error: 'Thông tin không hợp lệ' }, { status: 400 });
    }

    const existing = await Budget.findOne({
      _id: { $ne: id },
      user_id: decoded.userId,
      category: cleanCategory,
      month: currentBudget.month
    });
    if (existing) {
      return NextResponse.json({ error: 'Danh mục này đã có hạn mức trong tháng' }, { status: 400 });
    }

    currentBudget.name = resolvedName;
    currentBudget.category = cleanCategory;
    currentBudget.limit = cleanLimit;
    await currentBudget.save();

    return NextResponse.json(currentBudget);
  } catch (error: any) {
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
    const budget = await Budget.findOneAndDelete({ _id: id, user_id: decoded.userId });

    if (!budget) {
      return NextResponse.json({ error: 'Không tìm thấy hạn mức' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
