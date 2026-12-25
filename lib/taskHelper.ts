import Task from '@/models/Task';
import { getVnDateStr } from '@/lib/vnTime';

export interface SyncUserTasksResult {
  overdueCount: number;
  dailyResetCount: number;
  newlyOverdueCount: number;
}

/**
 * Đồng bộ trạng thái nhiệm vụ theo múi giờ Việt Nam (+07:00) cho mọi read-path trên Vercel serverless:
 * 1. Tự động reset tất cả Daily Tasks (is_daily: true) đã qua ngày mới / bị quá hạn / lỡ gắn OVERDUE
 *    về PENDING với hạn chót 23:59:59 hôm nay (và giữ/reset streak đúng quy tắc).
 * 2. Chỉ đánh dấu OVERDUE cho các nhiệm vụ KHÔNG PHẢI daily (is_daily !== true) đã quá hạn.
 * 3. Trả về chính xác `overdueCount` (không bao giờ tính nhầm daily task để trừ MP oan).
 */
export async function syncUserTasksStatus(
  userId: unknown,
  now: Date = new Date()
): Promise<SyncUserTasksResult> {
  const todayKey = getVnDateStr(now);
  const yesterdayKey = getVnDateStr(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const endOfTodayVn = new Date(`${todayKey}T23:59:59+07:00`);

  const relevantTasks = await Task.find({
    user_id: userId,
    $or: [
      { is_daily: true },
      { status: { $in: ['PENDING', 'IN_PROGRESS', 'OVERDUE'] } },
    ],
  })
    .select('_id status due_date is_daily last_completed_date streak')
    .lean();

  const dailyResetOps: any[] = [];
  const newlyOverdueIds: any[] = [];
  let overdueCount = 0;

  for (const task of relevantTasks as any[]) {
    if (task.is_daily) {
      const lastDone = task.last_completed_date || '';
      const isPastDue = Boolean(task.due_date && new Date(task.due_date) < now);

      if (task.status === 'COMPLETED' && lastDone !== todayKey) {
        const nextStreak = lastDone === yesterdayKey ? (task.streak || 0) : 0;
        dailyResetOps.push({
          updateOne: {
            filter: { _id: task._id, user_id: userId },
            update: { $set: { status: 'PENDING', due_date: endOfTodayVn, streak: nextStreak } },
          },
        });
      } else if (task.status !== 'COMPLETED' && (task.status === 'OVERDUE' || isPastDue)) {
        const nextStreak = lastDone === yesterdayKey ? (task.streak || 0) : 0;
        dailyResetOps.push({
          updateOne: {
            filter: { _id: task._id, user_id: userId },
            update: { $set: { status: 'PENDING', due_date: endOfTodayVn, streak: nextStreak } },
          },
        });
      }
      continue;
    }

    if (task.status === 'OVERDUE') {
      overdueCount += 1;
    } else if (
      (task.status === 'PENDING' || task.status === 'IN_PROGRESS') &&
      task.due_date &&
      new Date(task.due_date) < now
    ) {
      newlyOverdueIds.push(task._id);
      overdueCount += 1;
    }
  }

  if (dailyResetOps.length > 0) {
    await Task.bulkWrite(dailyResetOps);
  }
  if (newlyOverdueIds.length > 0) {
    await Task.updateMany(
      { _id: { $in: newlyOverdueIds }, user_id: userId, is_daily: { $ne: true } },
      { $set: { status: 'OVERDUE' } }
    );
  }

  return {
    overdueCount,
    dailyResetCount: dailyResetOps.length,
    newlyOverdueCount: newlyOverdueIds.length,
  };
}
