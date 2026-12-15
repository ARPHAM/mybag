import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import dbConnect from '@/lib/db';
import Task from '@/models/Task';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';
import { getVnDateStr } from '@/lib/vnTime';
import { RATE_LIMIT_PRESETS, enforceRateLimit } from '@/lib/rateLimit';

export async function GET(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const decoded = await verifyToken(token);
    if (!decoded) {
      return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });
    }

    // Tối ưu read-path: tự động reset Daily Quests khi sang ngày VN mới + đánh dấu task quá hạn
    const now = getRequestNow(req);
    const todayKey = getVnDateStr(now);
    const yesterdayKey = getVnDateStr(new Date(now.getTime() - 24 * 60 * 60 * 1000));
    const endOfTodayVn = new Date(`${todayKey}T23:59:59+07:00`);

    const tasks = await Task.find({ user_id: decoded.userId }).sort({ createdAt: -1 }).limit(500).lean();
    const newlyOverdueIds: any[] = [];
    const dailyResetOps: any[] = [];

    for (const task of tasks) {
      if (task.is_daily) {
        const lastDone = task.last_completed_date || '';
        const isPastDue = task.due_date && new Date(task.due_date) < now;
        if (task.status === 'COMPLETED' && lastDone !== todayKey) {
          const nextStreak = lastDone === yesterdayKey ? (task.streak || 0) : 0;
          task.status = 'PENDING';
          task.due_date = endOfTodayVn;
          task.streak = nextStreak;
          dailyResetOps.push({
            updateOne: {
              filter: { _id: task._id, user_id: decoded.userId },
              update: { $set: { status: 'PENDING', due_date: endOfTodayVn, streak: nextStreak } },
            },
          });
        } else if (task.status !== 'COMPLETED' && isPastDue) {
          const nextStreak = lastDone === yesterdayKey ? (task.streak || 0) : 0;
          task.status = 'PENDING';
          task.due_date = endOfTodayVn;
          task.streak = nextStreak;
          dailyResetOps.push({
            updateOne: {
              filter: { _id: task._id, user_id: decoded.userId },
              update: { $set: { status: 'PENDING', due_date: endOfTodayVn, streak: nextStreak } },
            },
          });
        }
        continue;
      }

      if ((task.status === 'PENDING' || task.status === 'IN_PROGRESS') && task.due_date && new Date(task.due_date) < now) {
        task.status = 'OVERDUE';
        newlyOverdueIds.push(task._id);
      }
    }
    if (dailyResetOps.length > 0) {
      await Task.bulkWrite(dailyResetOps);
    }
    if (newlyOverdueIds.length > 0) {
      await Task.updateMany(
        { _id: { $in: newlyOverdueIds }, user_id: decoded.userId },
        { $set: { status: 'OVERDUE' } }
      );
    }

    return NextResponse.json(tasks, {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      }
    });
  } catch (error) {
    console.error("GET /api/tasks error:", error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const decoded = await verifyToken(token);
    if (!decoded) {
      return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });
    }

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.generalWrite, `tasks:${decoded.userId}`);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { title, description, quest_rank, due_date, is_daily } = body || {};

    const titleStr = typeof title === 'string' ? title.trim() : '';
    if (!titleStr || titleStr.length > 200) {
      return NextResponse.json({ error: 'Tiêu đề nhiệm vụ không hợp lệ (1-200 ký tự)' }, { status: 400 });
    }

    if (!due_date) {
      return NextResponse.json({ error: 'Vui lòng chọn hạn chót nhiệm vụ' }, { status: 400 });
    }

    const dueDateObj = new Date(due_date);
    if (isNaN(dueDateObj.getTime())) {
      return NextResponse.json({ error: 'Hạn chót không hợp lệ' }, { status: 400 });
    }

    const validRank = ['S', 'A', 'B', 'C', 'D'].includes(quest_rank) ? quest_rank : 'C';

    const newTask = await Task.create({
      user_id: decoded.userId,
      title: titleStr,
      description: typeof description === 'string' ? description.trim() : '',
      quest_rank: validRank,
      due_date: dueDateObj,
      status: 'PENDING',
      is_daily: Boolean(is_daily),
      streak: 0,
    });

    return NextResponse.json({ message: 'Đã nhận Quest mới!', task: newTask }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}

// v1.4: Dời hạn hàng loạt các Quest đang OVERDUE sang tương lai & reset về PENDING
export async function PATCH(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.generalWrite, `tasks-patch:${decoded.userId}`);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    if (!body || body.action !== 'reschedule_overdue') {
      return NextResponse.json({ error: 'Thao tác hàng loạt không hợp lệ' }, { status: 400 });
    }
    const daysOffset = Math.max(1, Math.min(30, Math.round(Number(body.daysOffset) || 2)));
    const newDueDate = new Date(getRequestNow(req).getTime() + daysOffset * 24 * 60 * 60 * 1000);
    const result = await Task.updateMany(
      { user_id: decoded.userId, status: 'OVERDUE' },
      { $set: { due_date: newDueDate, status: 'PENDING' } }
    );
    return NextResponse.json({
      message: `Đã dời hạn ${result.modifiedCount} Quest quá hạn!`,
      modifiedCount: result.modifiedCount,
      newDueDate
    });
  } catch (error) {
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
