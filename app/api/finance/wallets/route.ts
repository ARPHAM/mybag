import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import dbConnect from '@/lib/db';
import Wallet from '@/models/Wallet';
import { verifyToken } from '@/lib/auth';
import { RATE_LIMIT_PRESETS, enforceRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const wallets = await Wallet.find({ user_id: decoded.userId }).sort({ createdAt: 1 }).lean();
    return NextResponse.json(wallets, {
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

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.generalWrite, `wallets:${decoded.userId}`);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { name, type, balance, color } = body || {};

    if (!name || !type) {
      return NextResponse.json({ error: 'Thiếu thông tin bắt buộc' }, { status: 400 });
    }

    if (balance < 0) {
      return NextResponse.json({ error: 'Số dư không được âm' }, { status: 400 });
    }

    const wallet = await Wallet.create({
      user_id: decoded.userId,
      name,
      type,
      balance: balance || 0,
      color: color || '#0055ff'
    });

    return NextResponse.json(wallet, { status: 201 });
  } catch (error: any) {
    console.error('POST /api/finance/wallets error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
