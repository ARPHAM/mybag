import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth';

/**
 * Hashes a refresh token with SHA-256 before storing in MongoDB so a DB leak
 * cannot be used to mint new access tokens. Prefixed with `sha256:` for clean migration.
 */
export function hashRefreshToken(token: string): string {
  return `sha256:${crypto.createHash('sha256').update(token).digest('hex')}`;
}

export interface AuthSession {
  userId: string;
  username?: string;
}

/**
 * Centralized authentication helper for App Router API routes.
 * Returns `{ userId, username }` when authenticated, or a `401 NextResponse` otherwise.
 */
export async function requireAuth(): Promise<AuthSession | NextResponse> {
  const cookieStore = await cookies();
  const token = cookieStore.get('auth_token')?.value;
  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const decoded = await verifyToken(token, 'access');
  if (!decoded || !decoded.userId) {
    return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });
  }
  return { userId: decoded.userId, username: decoded.username };
}

/**
 * Logs internal server errors on the server and returns a sanitized 500 response
 * without leaking internal stack traces, MongoDB collection names, or raw `error.message`.
 */
export function safeServerError(
  context: string,
  error: unknown,
  fallbackMessage = 'Lỗi hệ thống, vui lòng thử lại sau'
): NextResponse {
  console.error(`[API Error] ${context}:`, error);
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}
