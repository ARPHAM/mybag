import { NextResponse } from 'next/server';
import dbConnect from '@/lib/db';
import User from '@/models/User';
import { verifyToken, signAccessToken, signRefreshToken } from '@/lib/auth';
import { hashRefreshToken } from '@/lib/apiHelpers';
import { cookies } from 'next/headers';
import { RATE_LIMIT_PRESETS, enforceRateLimit, getClientIp } from '@/lib/rateLimit';

export async function POST(req: Request) {
  try {
    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.authRefresh, getClientIp(req));
    if (rateLimited) return rateLimited;

    const cookieStore = await cookies();
    const refreshToken = cookieStore.get('refresh_token')?.value;

    if (!refreshToken) {
      console.log('Refresh Token Failed: No refresh token in cookies');
      const response = NextResponse.json({ error: 'Không tìm thấy refresh token' }, { status: 401 });
      response.cookies.delete('auth_token');
      response.cookies.delete('refresh_token');
      return response;
    }

    const payload = await verifyToken(refreshToken, 'refresh');
    if (!payload || !payload.userId) {
      console.log('Refresh Token Failed: Invalid payload or expired', payload);
      const response = NextResponse.json({ error: 'Refresh token không hợp lệ hoặc đã hết hạn' }, { status: 401 });
      response.cookies.delete('auth_token');
      response.cookies.delete('refresh_token');
      return response;
    }

    await dbConnect();
    const user = await User.findById(payload.userId);

    if (!user) {
      console.log('Refresh Token Failed: User not found in DB', payload.userId);
      const response = NextResponse.json({ error: 'Tài khoản không tồn tại' }, { status: 401 });
      response.cookies.delete('auth_token');
      response.cookies.delete('refresh_token');
      return response;
    }

    const hashedIncoming = hashRefreshToken(refreshToken);
    const storedTokens = user.refresh_tokens || [];
    const matchedEntry = storedTokens.includes(hashedIncoming)
      ? hashedIncoming
      : storedTokens.includes(refreshToken)
        ? refreshToken
        : null;

    if (!matchedEntry) {
      console.log('Refresh Token Failed: Token mismatch in DB');
      const response = NextResponse.json({ error: 'Refresh token không khớp' }, { status: 401 });
      response.cookies.delete('auth_token');
      response.cookies.delete('refresh_token');
      return response;
    }

    // Rotate refresh token + mint new access token
    const [accessToken, newRefreshToken] = await Promise.all([
      signAccessToken({ userId: user._id.toString(), username: user.username }),
      signRefreshToken({ userId: user._id.toString() }),
    ]);

    const nextTokens = storedTokens.filter((t: string) => t !== matchedEntry);
    nextTokens.push(hashRefreshToken(newRefreshToken));
    user.refresh_tokens = nextTokens.slice(-5);
    await user.save();

    const response = NextResponse.json({ message: 'Làm mới token thành công' }, { status: 200 });

    response.cookies.set({
      name: 'auth_token',
      value: accessToken,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 15, // 15 phút
    });

    response.cookies.set({
      name: 'refresh_token',
      value: newRefreshToken,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 30, // 30 ngày
    });

    return response;
  } catch (error: any) {
    console.error('Refresh token error:', error);
    return NextResponse.json({ error: 'Lỗi server khi làm mới token' }, { status: 500 });
  }
}
