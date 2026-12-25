import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import dbConnect from '@/lib/db';
import Transaction from '@/models/Transaction';
import MealLog from '@/models/MealLog';
import WeightLog from '@/models/WeightLog';
import Task from '@/models/Task';
import Inventory from '@/models/Inventory';
import { verifyToken } from '@/lib/auth';
import { getRequestNow } from '@/lib/simClock';
import { syncUserTasksStatus } from '@/lib/taskHelper';

export async function GET(req: Request) {
  try {
    await dbConnect();
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const decoded = await verifyToken(token);
    if (!decoded) return NextResponse.json({ error: 'Invalid Token' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const period = searchParams.get('period') === 'month' ? 'month' : 'week';
    const days = period === 'month' ? 30 : 7;

    const now = getRequestNow(req);
    const startDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    await syncUserTasksStatus(decoded.userId, now);

    const [txs, meals, weights, tasks, inventory] = await Promise.all([
      Transaction.find({ user_id: decoded.userId, date: { $gte: startDate } }).lean(),
      MealLog.find({ user_id: decoded.userId, consumed_at: { $gte: startDate } }).lean(),
      WeightLog.find({ user_id: decoded.userId, date: { $gte: startDate } }).sort({ date: 1 }).lean(),
      Task.find({ user_id: decoded.userId }).lean(),
      Inventory.find({ user_id: decoded.userId }).lean(),
    ]);

    // 1. Finance summary
    let totalIncome = 0;
    let totalExpense = 0;
    const categoryTotals: Record<string, number> = {};
    for (const tx of txs) {
      if (tx.type === 'income') totalIncome += Number(tx.amount) || 0;
      if (tx.type === 'expense') {
        const amt = Number(tx.amount) || 0;
        totalExpense += amt;
        const cat = tx.category || 'other';
        categoryTotals[cat] = (categoryTotals[cat] || 0) + amt;
      }
    }
    const topExpenseCategory = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1])[0] || null;

    // 2. Meals & Nutrition (home vs eat_out)
    let homeMealsCount = 0;
    let eatOutMealsCount = 0;
    let homeMealsCost = 0;
    let eatOutMealsCost = 0;
    let totalCalo = 0;
    let totalProtein = 0;
    let totalSugar = 0;
    for (const m of meals) {
      const cost = Number(m.cost) || 0;
      if (m.source === 'eat_out') {
        eatOutMealsCount += 1;
        eatOutMealsCost += cost;
      } else {
        homeMealsCount += 1;
        homeMealsCost += cost;
      }
      totalCalo += Number(m.calo) || 0;
      totalProtein += Number(m.protein) || 0;
      totalSugar += Number(m.sugar) || 0;
    }

    // 3. Weight delta
    const firstWeight = weights.length > 0 ? Number(weights[0].weight) : null;
    const latestWeight = weights.length > 0 ? Number(weights[weights.length - 1].weight) : null;
    const weightDelta =
      firstWeight !== null && latestWeight !== null
        ? Number((latestWeight - firstWeight).toFixed(1))
        : null;

    // 4. Tasks & Daily Streaks
    const periodTasks = tasks.filter((tk) => {
      const updated = tk.completed_at ? new Date(tk.completed_at) : new Date(tk.due_date || tk.createdAt);
      return updated >= startDate;
    });
    const completedTasks = periodTasks.filter((tk) => tk.status === 'COMPLETED').length;
    const overdueTasks = tasks.filter((tk) => tk.status === 'OVERDUE').length;
    const completionRate = periodTasks.length > 0 ? Math.round((completedTasks / periodTasks.length) * 100) : 0;
    const topStreak = tasks.reduce((max, tk) => Math.max(max, Number(tk.streak) || 0), 0);

    // 5. Pantry waste & expiring soon
    const nowMs = now.getTime();
    const threeDaysMs = nowMs + 3 * 24 * 60 * 60 * 1000;
    let expiredCount = 0;
    let expiredWasteValue = 0;
    let expiringSoonCount = 0;
    for (const item of inventory) {
      if (item.category === 'spices' || item.category === 'utilities') continue;
      if ((Number(item.quantity) || 0) <= 0 || !item.expiryDate) continue;
      const expMs = new Date(item.expiryDate).getTime();
      if (expMs < nowMs) {
        expiredCount += 1;
        expiredWasteValue += Number(item.totalValue) || 0;
      } else if (expMs <= threeDaysMs) {
        expiringSoonCount += 1;
      }
    }

    return NextResponse.json(
      {
        period,
        days,
        finance: {
          totalIncome,
          totalExpense,
          netCashflow: totalIncome - totalExpense,
          topExpenseCategory: topExpenseCategory
            ? { category: topExpenseCategory[0], amount: topExpenseCategory[1] }
            : null,
        },
        meals: {
          totalMeals: meals.length,
          homeMealsCount,
          eatOutMealsCount,
          homeMealsCost,
          eatOutMealsCost,
          avgDailyCalo: Math.round(totalCalo / days),
          avgDailyProtein: Math.round(totalProtein / days),
          avgDailySugar: Math.round(totalSugar / days),
        },
        health: {
          latestWeight,
          weightDelta,
          recordsCount: weights.length,
        },
        tasks: {
          completedTasks,
          totalPeriodTasks: periodTasks.length,
          overdueTasks,
          completionRate,
          topStreak,
        },
        pantry: {
          expiredCount,
          expiredWasteValue,
          expiringSoonCount,
        },
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('GET /api/digest error:', error);
    return NextResponse.json({ error: 'Server Error' }, { status: 500 });
  }
}
