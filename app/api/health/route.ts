import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import dbConnect from '@/lib/db';
import User from '@/models/User';
import WeightLog from '@/models/WeightLog';
import { verifyToken } from '@/lib/auth';
import { getVnDateStr, parseVnDateTime } from '@/lib/vnTime';
import { calculateLevelProgression } from '@/lib/gameLevel';
import { getRequestNow } from '@/lib/simClock';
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

    const now = getRequestNow(req);
    const todayEndVn = new Date(`${getVnDateStr(now)}T23:59:59.999+07:00`);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [user, logs] = await Promise.all([
      User.findById(decoded.userId).select('height').lean(),
      WeightLog.find({
        user_id: decoded.userId,
        date: { $gte: thirtyDaysAgo, $lte: todayEndVn }
      }).sort({ date: 1 }).lean()
    ]);
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    // Map dữ liệu format để biểu đồ Recharts dễ đọc (kèm _id để hỗ trợ xóa bản ghi nhập nhầm)
    const history = logs.map(log => ({
      _id: log._id.toString(),
      dateLabel: new Date(log.date).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }),
      date: new Date(log.date).toISOString(), // Giữ nguyên ISO string để frontend tính toán date math
      weight: log.weight,
    }));

    return NextResponse.json({ height: user.height, history }, {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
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

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.generalWrite, `health:${decoded.userId}`);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { weight, height, date } = body || {};

    const user = await User.findById(decoded.userId);
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    // Validate và cập nhật chiều cao nếu có thay đổi
    if (height !== undefined && height !== null && height !== '') {
      const h = Number(height);
      if (isNaN(h) || h < 50 || h > 250) {
        return NextResponse.json({ error: 'Chiều cao không hợp lệ (50 - 250 cm)' }, { status: 400 });
      }
      user.height = Math.round(h);
    }

    // Validate và ghi nhận cân nặng
    let rewardExp = 0;
    let leveledUp = false;
    if (weight !== undefined && weight !== null && weight !== '') {
      const w = Number(weight);
      if (isNaN(w) || w < 20 || w > 300) {
        return NextResponse.json({ error: 'Cân nặng không hợp lệ (20 - 300 kg)' }, { status: 400 });
      }

      const now = getRequestNow(req);
      const recordDate = date ? (parseVnDateTime(date, '12:00:00') ?? now) : now;
      // Xoá toàn bộ log cũ cùng ngày theo múi giờ Việt Nam (dùng deleteMany để dọn sạch kể cả nếu có trùng do race)
      const vnDateKey = getVnDateStr(recordDate);
      const todayKey = getVnDateStr(now);
      const startOfDay = new Date(`${vnDateKey}T00:00:00+07:00`);
      const endOfDay = new Date(`${vnDateKey}T23:59:59.999+07:00`);

      const deleteRes = await WeightLog.deleteMany({ 
        user_id: decoded.userId, 
        date: { $gte: startOfDay, $lte: endOfDay } 
      });
      const hadExistingSameDay = (deleteRes.deletedCount || 0) > 0;

      const createdLog = await WeightLog.create({
        user_id: decoded.userId,
        weight: Number(w.toFixed(1)),
        date: recordDate,
      });

      // Chỉ thưởng +20 EXP cho lần ghi cân nặng đầu tiên của NGÀY HÔM NAY (VN) và tuân thủ trần 3000 EXP/ngày (chống farm lùi/tiến ngày)
      if (!hadExistingSameDay && vnDateKey === todayKey) {
        if (user.last_task_exp_date !== todayKey) {
          user.last_task_exp_date = todayKey;
          user.today_task_exp = 0;
        }
        const MAX_DAILY_EXP = 3000;
        const availableExp = Math.max(0, MAX_DAILY_EXP - (user.today_task_exp || 0));
        rewardExp = Math.min(20, availableExp);
        if (rewardExp > 0) {
          user.today_task_exp = (user.today_task_exp || 0) + rewardExp;
          const prog = calculateLevelProgression((user.current_exp || 0) + rewardExp, user.level || 1);
          user.level = prog.level;
          user.current_exp = prog.currentExp;
          leveledUp = prog.leveledUp;
        }
      }

      await user.save();

      return NextResponse.json({
        message: 'Đã cập nhật chỉ số sức khoẻ!',
        log: { _id: createdLog._id.toString(), weight: createdLog.weight, date: createdLog.date },
        ...(rewardExp > 0 ? { rewardExp, leveledUp, newLevel: user.level } : {})
      });
    }

    await user.save();

    return NextResponse.json({
      message: 'Đã cập nhật chỉ số sức khoẻ!'
    });
  } catch (error) {
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
