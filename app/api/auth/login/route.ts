import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import dbConnect from '@/lib/db';
import User from '@/models/User';
import { signAccessToken, signRefreshToken } from '@/lib/auth';
import { hashRefreshToken } from '@/lib/apiHelpers';
import {
  RATE_LIMIT_PRESETS,
  clearRateLimit,
  createRateLimitResponse,
  enforceRateLimit,
  getClientIp,
  peekRateLimit,
  recordRateLimitHit
} from '@/lib/rateLimit';

export async function POST(req: Request) {
  try {
    const clientIp = getClientIp(req);
    const ipLimitRes = enforceRateLimit(RATE_LIMIT_PRESETS.authLoginIp, clientIp);
    if (ipLimitRes) return ipLimitRes;

    const ipFailCheck = peekRateLimit(RATE_LIMIT_PRESETS.authLoginFailIp, clientIp);
    if (!ipFailCheck.allowed) {
      return createRateLimitResponse(ipFailCheck, RATE_LIMIT_PRESETS.authLoginFailIp.message);
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { email, password } = body || {};

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!cleanEmail || !password) {
      return NextResponse.json({ error: 'Vui lòng nhập Email và Mật khẩu' }, { status: 400 });
    }

    const accountKey = `${clientIp}:${cleanEmail}`;
    const acctFailCheck = peekRateLimit(RATE_LIMIT_PRESETS.authLoginFailAccount, accountKey);
    if (!acctFailCheck.allowed) {
      return createRateLimitResponse(acctFailCheck, RATE_LIMIT_PRESETS.authLoginFailAccount.message);
    }

    await dbConnect();

    // Tra cứu theo email đã chuẩn hóa hoặc regex không phân biệt chữ hoa/thường
    const user = await User.findOne({
      $or: [
        { email: cleanEmail },
        { email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } }
      ]
    });
    if (!user) {
      recordRateLimitHit(RATE_LIMIT_PRESETS.authLoginFailAccount, accountKey);
      recordRateLimitHit(RATE_LIMIT_PRESETS.authLoginFailIp, clientIp);
      return NextResponse.json({ error: 'Không tìm thấy tài khoản' }, { status: 401 });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      recordRateLimitHit(RATE_LIMIT_PRESETS.authLoginFailAccount, accountKey);
      recordRateLimitHit(RATE_LIMIT_PRESETS.authLoginFailIp, clientIp);
      return NextResponse.json({ error: 'Sai mật khẩu' }, { status: 401 });
    }

    clearRateLimit(RATE_LIMIT_PRESETS.authLoginFailAccount, accountKey);

    // Update last active time upon login
    user.last_active_at = new Date();
    
    const accessToken = await signAccessToken({ userId: user._id.toString(), username: user.username });
    const refreshToken = await signRefreshToken({ userId: user._id.toString() });

    // Save hashed refresh token to user (keep up to 5 concurrent sessions)
    user.refresh_tokens = user.refresh_tokens || [];
    user.refresh_tokens.push(hashRefreshToken(refreshToken));
    if (user.refresh_tokens.length > 5) {
      user.refresh_tokens = user.refresh_tokens.slice(-5);
    }
    await user.save();

    const response = NextResponse.json({ message: 'Link Start!', user: { username: user.username } }, { status: 200 });
    
    // Set HTTP-only cookies
    response.cookies.set({
      name: 'auth_token',
      value: accessToken,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 15, // 15 minutes
    });

    response.cookies.set({
      name: 'refresh_token',
      value: refreshToken,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 30, // 30 days
    });

    return response;
  } catch (error: any) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Lỗi server khi đăng nhập' }, { status: 500 });
  }
}
