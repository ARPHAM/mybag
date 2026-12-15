import { NextResponse } from 'next/server';
import { requireAuth, safeServerError } from '@/lib/apiHelpers';
import { parseYuiRequest, getYuiProactiveBriefing } from '@/lib/yuiEngine';
import { getRequestNow } from '@/lib/simClock';
import { RATE_LIMIT_PRESETS, acquireConcurrencySlot, enforceRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const lang = searchParams.get('lang') === 'en' ? 'en' : 'vi';

    const briefing = await getYuiProactiveBriefing(auth.userId, lang, getRequestNow(req));
    return NextResponse.json({ success: true, data: briefing });
  } catch (error: unknown) {
    return safeServerError('GET /api/ai/yui', error, 'Lỗi tải nhắc nhở Yui');
  }
}

export async function POST(req: Request) {
  let slot: { release: () => void } | null = null;
  try {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.aiYui, auth.userId);
    if (rateLimited) return rateLimited;

    const slotOrRes = acquireConcurrencySlot('ai:yui', auth.userId, 2, 'Yui đang xử lý câu hỏi trước của Papa ạ! Đợi Yui một chút nhé.');
    if (slotOrRes instanceof NextResponse) return slotOrRes;
    slot = slotOrRes;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { text, history, imageData, lang } = body || {};

    const cleanText = typeof text === 'string' ? text.trim() : '';
    const hasValidImage = typeof imageData === 'string' && imageData.startsWith('data:image/');

    if (!cleanText && !hasValidImage) {
      return NextResponse.json({ error: 'Vui lòng nhập nội dung hoặc đính kèm hình ảnh cho Yui' }, { status: 400 });
    }

    if (cleanText.length > 4000) {
      return NextResponse.json({ error: 'Tin nhắn quá dài (tối đa 4.000 ký tự)' }, { status: 400 });
    }

    if (hasValidImage && imageData.length > 6 * 1024 * 1024) {
      return NextResponse.json({ error: 'Ảnh đính kèm quá lớn, vui lòng chọn ảnh nhỏ hơn' }, { status: 400 });
    }

    const safeHistory = Array.isArray(history) ? history.slice(-12) : [];

    const data = await parseYuiRequest(
      auth.userId,
      cleanText,
      safeHistory,
      hasValidImage ? imageData : undefined,
      lang === 'en' ? 'en' : 'vi',
      getRequestNow(req)
    );

    return NextResponse.json({
      success: true,
      data
    });
  } catch (error: unknown) {
    return safeServerError('POST /api/ai/yui', error, 'Lỗi xử lý của Yui');
  } finally {
    slot?.release();
  }
}


