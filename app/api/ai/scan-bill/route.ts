import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth';
import { generateContentWithFallback } from '@/lib/ai';
import { fetchOwnedS3ImageAsDataUri } from '@/lib/s3';
import { RATE_LIMIT_PRESETS, acquireConcurrencySlot, enforceRateLimit } from '@/lib/rateLimit';

export async function POST(req: Request) {
  let slot: { release: () => void } | null = null;
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const decoded = await verifyToken(token);
    if (!decoded) {
      return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });
    }

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.aiScanBill, decoded.userId);
    if (rateLimited) return rateLimited;

    const slotOrRes = acquireConcurrencySlot('ai:scan-bill', decoded.userId, 1, 'Đang quét hóa đơn trước đó. Vui lòng đợi hoàn tất.');
    if (slotOrRes instanceof NextResponse) return slotOrRes;
    slot = slotOrRes;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { image_data } = body || {};

    if (!image_data || typeof image_data !== 'string') {
      return NextResponse.json({ error: 'Missing image_data' }, { status: 400 });
    }

    if (image_data.length > 8 * 1024 * 1024) {
      return NextResponse.json({ error: 'Ảnh hóa đơn quá lớn (>6MB), vui lòng nén ảnh trước khi tải lên' }, { status: 400 });
    }

    let resolvedImageData: string;
    if (image_data.startsWith('data:image/')) {
      resolvedImageData = image_data;
    } else {
      const fetched = await fetchOwnedS3ImageAsDataUri(image_data, decoded.userId, ['temp/']);
      if (!fetched) {
        return NextResponse.json({ error: 'Định dạng hình ảnh không hợp lệ' }, { status: 400 });
      }
      resolvedImageData = fetched;
    }

    const prompt = `Bạn là một trợ lý tài chính và quản lý kho thông minh.
Hãy bóc tách hóa đơn mua sắm trong hình ảnh. Trả về kết quả là một mảng các món đồ đã mua.
Đối với mỗi món đồ, hãy xác định các thông tin sau:
- "name": Tên món đồ (string).
- "quantity": Số lượng (number).
- "unit": Đơn vị tính (VD: "kg", "gói", "hộp", "lít", "cái"...). Nếu không có, hãy tự suy luận đơn vị hợp lý (string).
- "price": TỔNG GIÁ TIỀN của món đó (tức là Đơn giá x Số lượng) tính theo VND (number). Không có chữ "VND" hay dấu phẩy.
- "category": CHỈ được phép chọn MỘT trong các giá trị sau:
   - "food": Dành cho thực phẩm, thịt cá, rau củ quả, đồ ăn vặt, nguyên liệu nấu ăn, nước uống.
   - "spices": Dành cho gia vị (mắm, muối, mì chính, dầu ăn).
   - "utilities": Dành cho đồ dùng gia đình, thiết bị, bột giặt, nước rửa chén...
   - "housing": Các chi phí liên quan tới nhà cửa, điện nước (nếu có trên bill).
   - "health": Thuốc men, y tế.
   - "other": Các mục khác không thuộc các nhóm trên.

Trả về DUY NHẤT một mảng JSON các object theo đúng cấu trúc sau (không có văn bản nào khác):
[
  {
    "name": "...",
    "quantity": ...,
    "unit": "...",
    "price": ...,
    "category": "..."
  }
]`;

    let result;
    try {
      const text = await generateContentWithFallback(prompt, resolvedImageData, true);
      result = JSON.parse(text);
    } catch (aiError) {
      console.error("AI Generation Error:", aiError);
      return NextResponse.json({ error: 'AI Error hoặc AI không nhận diện được hóa đơn.' }, { status: 500 });
    }

    return NextResponse.json({ items: result }, { status: 200 });

  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  } finally {
    slot?.release();
  }
}
