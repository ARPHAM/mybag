import { NextResponse } from 'next/server';

export interface RateLimitRule {
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitPreset {
  name: string;
  rules: RateLimitRule[];
  message?: string;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
  resetAtMs: number;
}

interface BucketEntry {
  timestamps: number[];
  expiresAt: number;
}

interface RateLimitStore {
  buckets: Map<string, BucketEntry>;
  inFlight: Map<string, number>;
  lastSweepAt: number;
}

const MAX_BUCKETS = 10_000;
const SWEEP_INTERVAL_MS = 60_000;

const globalStoreKey = '__mybag_rate_limit_store__';

function getStore(): RateLimitStore {
  const g = globalThis as unknown as Record<string, RateLimitStore | undefined>;
  if (!g[globalStoreKey]) {
    g[globalStoreKey] = {
      buckets: new Map<string, BucketEntry>(),
      inFlight: new Map<string, number>(),
      lastSweepAt: Date.now()
    };
  }
  return g[globalStoreKey]!;
}

function isRateLimitBypassed(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.RATE_LIMIT_DISABLED === 'true';
}

function sweepExpiredBuckets(store: RateLimitStore, now: number): void {
  if (now - store.lastSweepAt < SWEEP_INTERVAL_MS && store.buckets.size < MAX_BUCKETS) {
    return;
  }
  store.lastSweepAt = now;

  for (const [key, entry] of store.buckets.entries()) {
    if (entry.expiresAt <= now || entry.timestamps.length === 0) {
      store.buckets.delete(key);
    }
  }

  // Bảo vệ RAM tuyệt đối trước tấn công IP spoofing tràn bộ nhớ
  if (store.buckets.size > MAX_BUCKETS) {
    const excess = store.buckets.size - Math.floor(MAX_BUCKETS * 0.8);
    let removed = 0;
    for (const key of store.buckets.keys()) {
      store.buckets.delete(key);
      removed++;
      if (removed >= excess) break;
    }
  }
}

/**
 * Trích xuất địa chỉ IP client an toàn qua các header proxy chuẩn.
 */
export function getClientIp(req: Request): string {
  const headers = req.headers;
  const candidates = [
    headers.get('cf-connecting-ip'),
    headers.get('x-real-ip'),
    headers.get('x-forwarded-for')?.split(',')[0]
  ];
  for (const raw of candidates) {
    if (raw && typeof raw === 'string') {
      const clean = raw.trim().slice(0, 64);
      if (clean) return clean;
    }
  }
  return 'unknown';
}

/**
 * Cấu hình giới hạn chống spam tập trung cho các nhóm API rủi ro cao.
 */
export const RATE_LIMIT_PRESETS = {
  // Nhóm 1: Xác thực (chống brute-force mật khẩu, spam tạo tài khoản, flood refresh)
  authLoginIp: {
    name: 'auth:login:ip',
    rules: [{ maxRequests: 30, windowMs: 5 * 60_000 }],
    message: 'Bạn thao tác đăng nhập quá nhanh. Vui lòng thử lại sau {retry} giây.'
  },
  authLoginFailAccount: {
    name: 'auth:login:fail:acct',
    rules: [{ maxRequests: 7, windowMs: 15 * 60_000 }],
    message: 'Nhập sai thông tin đăng nhập quá nhiều lần. Tài khoản tạm khóa trong {retry} giây.'
  },
  authLoginFailIp: {
    name: 'auth:login:fail:ip',
    rules: [{ maxRequests: 20, windowMs: 15 * 60_000 }],
    message: 'Quá nhiều lần đăng nhập thất bại từ thiết bị này. Vui lòng thử lại sau {retry} giây.'
  },
  authRegister: {
    name: 'auth:register',
    rules: [
      { maxRequests: 5, windowMs: 15 * 60_000 },
      { maxRequests: 10, windowMs: 60 * 60_000 }
    ],
    message: 'Bạn đã tạo quá nhiều tài khoản trong thời gian ngắn. Vui lòng thử lại sau {retry} giây.'
  },
  authRefresh: {
    name: 'auth:refresh',
    rules: [{ maxRequests: 30, windowMs: 5 * 60_000 }],
    message: 'Yêu cầu làm mới phiên quá dày. Vui lòng thử lại sau {retry} giây.'
  },

  // Nhóm 2: API gọi Gemini AI tốn quota & chi phí
  aiYui: {
    name: 'ai:yui',
    rules: [
      { maxRequests: 12, windowMs: 60_000 },
      { maxRequests: 80, windowMs: 60 * 60_000 }
    ],
    message: 'Papa gửi tin nhắn cho Yui hơi nhanh rồi ạ! Chờ {retry} giây rồi nhắn tiếp nhé.'
  },
  aiScanBill: {
    name: 'ai:scan-bill',
    rules: [
      { maxRequests: 6, windowMs: 5 * 60_000 },
      { maxRequests: 30, windowMs: 60 * 60_000 }
    ],
    message: 'Bạn quét hóa đơn quá nhanh. Vui lòng chờ {retry} giây trước khi quét tiếp.'
  },
  aiCalculateMacros: {
    name: 'ai:calculate-macros',
    rules: [
      { maxRequests: 12, windowMs: 5 * 60_000 },
      { maxRequests: 60, windowMs: 60 * 60_000 }
    ],
    message: 'Yêu cầu tính dinh dưỡng AI đang quá dày. Vui lòng thử lại sau {retry} giây.'
  },
  aiMealScan: {
    name: 'ai:meal-scan',
    rules: [
      { maxRequests: 10, windowMs: 5 * 60_000 },
      { maxRequests: 50, windowMs: 60 * 60_000 }
    ],
    message: 'Bạn quét ảnh bữa ăn quá nhanh. Vui lòng thử lại sau {retry} giây.'
  },
  aiMealCooldown: {
    name: 'ai:meal-cooldown',
    rules: [{ maxRequests: 1, windowMs: 15_000 }],
    message: 'Bữa ăn này vừa được gửi phân tích AI. Vui lòng chờ {retry} giây.'
  },
  aiHealthAnalysis: {
    name: 'ai:health-analysis',
    rules: [{ maxRequests: 5, windowMs: 10 * 60_000 }],
    message: 'Bạn yêu cầu phân tích sức khỏe AI quá nhiều lần. Vui lòng thử lại sau {retry} giây.'
  },

  // Nhóm 3: Upload S3, báo cáo Yui, đổi mật khẩu / cập nhật hồ sơ
  s3Upload: {
    name: 'upload:s3',
    rules: [
      { maxRequests: 15, windowMs: 5 * 60_000 },
      { maxRequests: 60, windowMs: 60 * 60_000 }
    ],
    message: 'Bạn tải ảnh lên quá nhiều lần trong thời gian ngắn. Vui lòng thử lại sau {retry} giây.'
  },
  yuiReport: {
    name: 'ai:yui:report',
    rules: [{ maxRequests: 10, windowMs: 10 * 60_000 }],
    message: 'Bạn gửi báo cáo quá nhanh. Vui lòng thử lại sau {retry} giây.'
  },
  passwordChange: {
    name: 'user:password',
    rules: [{ maxRequests: 6, windowMs: 15 * 60_000 }],
    message: 'Thử đổi mật khẩu quá nhiều lần. Vui lòng thử lại sau {retry} giây.'
  },
  profileUpdate: {
    name: 'user:profile',
    rules: [{ maxRequests: 20, windowMs: 5 * 60_000 }],
    message: 'Bạn cập nhật hồ sơ quá nhanh. Vui lòng thử lại sau {retry} giây.'
  },

  // Nhóm 4: Ghi DB hàng loạt / cộng EXP
  recipeCreate: {
    name: 'write:recipes',
    rules: [{ maxRequests: 15, windowMs: 5 * 60_000 }],
    message: 'Bạn tạo công thức quá nhanh. Vui lòng thử lại sau {retry} giây.'
  },
  cleanupExpired: {
    name: 'write:inventory-cleanup',
    rules: [{ maxRequests: 10, windowMs: 5 * 60_000 }],
    message: 'Bạn thao tác dọn kho quá nhanh. Vui lòng thử lại sau {retry} giây.'
  },
  generalWrite: {
    name: 'write:general',
    rules: [{ maxRequests: 60, windowMs: 60_000 }],
    message: 'Bạn gửi quá nhiều thao tác trong 1 phút. Vui lòng chậm lại khoảng {retry} giây.'
  }
} as const satisfies Record<string, RateLimitPreset>;

/**
 * Kiểm tra trạng thái giới hạn mà KHÔNG cộng thêm lượt (dùng trước khi xác thực mật khẩu).
 */
export function peekRateLimit(preset: RateLimitPreset, keySuffix: string, now = Date.now()): RateLimitCheckResult {
  if (isRateLimitBypassed()) {
    return { allowed: true, limit: preset.rules[0]?.maxRequests ?? 999, remaining: 999, retryAfterSec: 0, resetAtMs: now };
  }

  const store = getStore();
  sweepExpiredBuckets(store, now);

  const key = `${preset.name}:${keySuffix}`;
  const maxWindowMs = Math.max(...preset.rules.map((r) => r.windowMs));
  const entry = store.buckets.get(key);
  const validTs = entry ? entry.timestamps.filter((t) => now - t < maxWindowMs) : [];

  let worstRetryMs = 0;
  let tightestLimit = preset.rules[0].maxRequests;
  let tightestRemaining = Infinity;
  let tightestResetAt = now + preset.rules[0].windowMs;

  for (const rule of preset.rules) {
    const inWindow = validTs.filter((t) => now - t < rule.windowMs);
    const rem = Math.max(0, rule.maxRequests - inWindow.length);
    if (rem < tightestRemaining) {
      tightestRemaining = rem;
      tightestLimit = rule.maxRequests;
      tightestResetAt = inWindow.length > 0 ? inWindow[0] + rule.windowMs : now + rule.windowMs;
    }
    if (inWindow.length >= rule.maxRequests) {
      const oldestInWindow = inWindow[0];
      const retryMs = Math.max(1000, oldestInWindow + rule.windowMs - now);
      if (retryMs > worstRetryMs) {
        worstRetryMs = retryMs;
        tightestLimit = rule.maxRequests;
        tightestResetAt = oldestInWindow + rule.windowMs;
      }
    }
  }

  if (worstRetryMs > 0) {
    return {
      allowed: false,
      limit: tightestLimit,
      remaining: 0,
      retryAfterSec: Math.ceil(worstRetryMs / 1000),
      resetAtMs: tightestResetAt
    };
  }

  return {
    allowed: true,
    limit: tightestLimit,
    remaining: Number.isFinite(tightestRemaining) ? tightestRemaining : tightestLimit,
    retryAfterSec: 0,
    resetAtMs: tightestResetAt
  };
}

/**
 * Ghi nhận thêm 1 lượt vào cửa sổ trượt (dùng cho cả rate limit thông thường lẫn đếm số lần sai mật khẩu).
 */
export function recordRateLimitHit(preset: RateLimitPreset, keySuffix: string, now = Date.now()): void {
  if (isRateLimitBypassed()) return;
  const store = getStore();
  sweepExpiredBuckets(store, now);

  const key = `${preset.name}:${keySuffix}`;
  const maxWindowMs = Math.max(...preset.rules.map((r) => r.windowMs));
  const existing = store.buckets.get(key);
  const validTs = existing ? existing.timestamps.filter((t) => now - t < maxWindowMs) : [];
  validTs.push(now);
  store.buckets.set(key, {
    timestamps: validTs,
    expiresAt: now + maxWindowMs
  });
}

/**
 * Xóa bộ đếm (VD: sau khi đăng nhập thành công -> reset số lần sai mật khẩu).
 */
export function clearRateLimit(preset: RateLimitPreset, keySuffix: string): void {
  const store = getStore();
  store.buckets.delete(`${preset.name}:${keySuffix}`);
}

/**
 * Kiểm tra và tiêu thụ 1 lượt trong cùng 1 bước. Trả về NextResponse 429 nếu vượt ngưỡng, ngược lại trả null.
 */
export function enforceRateLimit(
  preset: RateLimitPreset,
  keySuffix: string,
  now = Date.now()
): NextResponse | null {
  const check = peekRateLimit(preset, keySuffix, now);
  if (!check.allowed) {
    return createRateLimitResponse(check, preset.message);
  }
  recordRateLimitHit(preset, keySuffix, now);
  return null;
}

export function createRateLimitResponse(check: RateLimitCheckResult, messageTemplate?: string): NextResponse {
  const retrySec = Math.max(1, check.retryAfterSec);
  const template = messageTemplate || 'Bạn thao tác quá nhanh. Vui lòng thử lại sau {retry} giây.';
  const errorMessage = template.replace(/\{retry\}/g, String(retrySec));

  return NextResponse.json(
    {
      error: errorMessage,
      retryAfter: retrySec
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(retrySec),
        'X-RateLimit-Limit': String(check.limit),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(Math.ceil(check.resetAtMs / 1000))
      }
    }
  );
}

/**
 * Chặn spam gọi song song nhiều request AI nặng cùng lúc từ 1 user (in-flight concurrency guard).
 * Trả về hàm release() nếu được phép, hoặc NextResponse 429 nếu đã chạm trần đồng thời.
 */
export function acquireConcurrencySlot(
  scope: string,
  keySuffix: string,
  maxConcurrent = 1,
  customMessage?: string
): { release: () => void } | NextResponse {
  if (isRateLimitBypassed()) {
    return { release: () => {} };
  }

  const store = getStore();
  const key = `conc:${scope}:${keySuffix}`;
  const current = store.inFlight.get(key) || 0;

  if (current >= maxConcurrent) {
    return NextResponse.json(
      {
        error: customMessage || 'Hệ thống đang xử lý yêu cầu AI trước đó của bạn. Vui lòng đợi hoàn tất rồi thử lại.',
        retryAfter: 5
      },
      {
        status: 429,
        headers: {
          'Retry-After': '5'
        }
      }
    );
  }

  store.inFlight.set(key, current + 1);
  let released = false;
  return {
    release: () => {
      if (released) return;
      released = true;
      const latest = store.inFlight.get(key) || 0;
      if (latest <= 1) {
        store.inFlight.delete(key);
      } else {
        store.inFlight.set(key, latest - 1);
      }
    }
  };
}
