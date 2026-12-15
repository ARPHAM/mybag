import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import WeightLog from '@/models/WeightLog';
import { verifyToken } from '@/lib/auth';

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
      return NextResponse.json({ error: 'ID bản ghi cân nặng không hợp lệ' }, { status: 400 });
    }

    const deleted = await WeightLog.findOneAndDelete({ _id: id, user_id: decoded.userId });
    if (!deleted) {
      return NextResponse.json({ error: 'Không tìm thấy bản ghi cân nặng' }, { status: 404 });
    }

    return NextResponse.json({ message: 'Đã xóa bản ghi cân nặng', id });
  } catch (error) {
    console.error('DELETE /api/health/[id] error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
